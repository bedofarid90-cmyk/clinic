'use strict';

/**
 * @fileoverview Multi-tenant Patient management routes – full CRUD with search,
 * pagination, plan quota enforcement, and EMR history.
 * Receptionists are explicitly restricted from medical history endpoints.
 * @module routes/patients
 */

const express = require('express');
const fs = require('fs');
const path = require('path');
const { getDb } = require('../database/db');
const { generatePatientCode } = require('../database/schema');
const {
  authenticateToken,
  requireRole,
  requireTenant,
  requireClinicFeature,
  requireActiveSubscription,
  checkPlanLimit,
  auditLog,
} = require('../middleware/auth');
const { createValidationError, createNotFoundError } = require('../middleware/errorHandler');
const { clinicDate } = require('../utils/clinicTime');
const { canonicalAssistantLabName, normalizeAssistantLabMap } = require('../utils/assistantLabTests');
const { resolveUploadPaths, resolveSafePath } = require('../utils/uploadPaths');
const { attachPrescriptionItems } = require('../utils/prescriptionItems');

const router = express.Router();

router.use(authenticateToken, requireTenant, requireClinicFeature('patients'));

function parsePositiveIntId(raw) {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const text = String(raw);
  if (!/^\d+$/.test(text)) return null;
  const num = Number(text);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

function sanitizePatientForRole(patientRow, role, { stripCode = true } = {}) {
  if (!patientRow) return patientRow;
  const patient = { ...patientRow };
  if (stripCode) delete patient.patient_code;
  delete patient.blood_type; // Legacy column; blood group is recorded only as an initial-examination lab result.
  if (role !== 'main_doctor') delete patient.national_id;
  if (role === 'assistant_doctor') {
    delete patient.emergency_contact_name;
    delete patient.emergency_contact_phone;
    delete patient.secondary_phone;
  }
  return patient;
}

function requirePatientDeleteAccess(req, res, next) {
  if (req.user?.role === 'main_doctor') return next();
  if (!['assistant_doctor', 'receptionist'].includes(req.user?.role)) {
    return res.status(403).json({ success: false, message: 'Your account is not allowed to delete patient records.' });
  }
  try {
    const clinic = getDb().prepare('SELECT patient_delete_user_ids_json FROM clinics WHERE id = ?').get(req.clinicId);
    let allowedIds = [];
    try { allowedIds = JSON.parse(clinic?.patient_delete_user_ids_json || '[]'); } catch { allowedIds = []; }
    if (!Array.isArray(allowedIds) || !allowedIds.map(Number).includes(Number(req.user.id))) {
      return res.status(403).json({ success: false, message: 'Your account is not allowed to delete patient records.' });
    }
    return next();
  } catch (err) { return next(err); }
}

/**
 * Validates and sanitizes patient input fields.
 */
function validatePatientInput(body, isUpdate = false, todayDate = new Date().toISOString().slice(0, 10)) {
  const errors = [];
  const data = {};

  if (!isUpdate || body.full_name !== undefined) {
    if (!body.full_name || typeof body.full_name !== 'string' || body.full_name.trim().length < 2 || body.full_name.trim().length > 200) {
      errors.push('full_name is required and must be between 2 and 200 characters.');
    } else {
      data.full_name = body.full_name.trim();
    }
  }

  if (!isUpdate || body.phone !== undefined) {
    if (body.phone == null || body.phone === '') {
      data.phone = '';
    } else if (typeof body.phone !== 'string' || body.phone.trim().length > 50) {
      errors.push('phone must be text up to 50 characters when provided.');
    } else {
      data.phone = body.phone.trim();
    }
  }

  if (body.age !== undefined && body.age !== null && body.age !== '') {
    const age = Number(body.age);
    if (!Number.isInteger(age) || age < 0 || age > 120) errors.push('Age must be a whole number from 0 to 120.');
    else data.age = age;
  } else if (body.age === '' || body.age === null) {
    data.age = null;
  }

  const optionalMaxLengths = {
    secondary_phone: 50,
    address: 500,
    national_id: 50,
    emergency_contact_name: 200,
    emergency_contact_phone: 50,
  };
  for (const [field, maxLen] of Object.entries(optionalMaxLengths)) {
    if (body[field] === undefined) continue;
    if (body[field] === null || body[field] === '') {
      data[field] = null;
    } else if (typeof body[field] !== 'string' || body[field].trim().length > maxLen) {
      errors.push(`${field} must be text up to ${maxLen} characters.`);
    } else {
      data[field] = body[field].trim() || null;
    }
  }
  if (body.date_of_birth !== undefined) {
    if (body.date_of_birth === null || body.date_of_birth === '') {
      data.date_of_birth = null;
    } else if (typeof body.date_of_birth === 'string') {
      data.date_of_birth = body.date_of_birth;
    } else {
      errors.push('Date of birth must be a valid ISO date string.');
    }
  }

  if (body.date_of_birth !== undefined && body.date_of_birth !== null && body.date_of_birth !== '') {
    const value = body.date_of_birth;
    const parsed = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : null;
    if (!parsed || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value || value > todayDate) {
      errors.push('Date of birth must be a valid date that is not in the future.');
    } else {
      const today = new Date(`${todayDate}T00:00:00Z`);
      let age = today.getUTCFullYear() - parsed.getUTCFullYear();
      if (today.getUTCMonth() < parsed.getUTCMonth() || (today.getUTCMonth() === parsed.getUTCMonth() && today.getUTCDate() < parsed.getUTCDate())) age -= 1;
      data.age = age;
    }
  }

  return { valid: errors.length === 0, errors, data };
}

// ---------------------------------------------------------------------------
// GET /api/v1/patients
// ---------------------------------------------------------------------------
router.get('/', requireRole('receptionist', 'assistant_doctor', 'main_doctor'), (req, res, next) => {
  try {
    const db = getDb();
    const rawSearch = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
    const search = rawSearch ? `%${rawSearch}%` : null;
    const page   = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit  = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const offset = (page - 1) * limit;

    let whereClause = 'WHERE clinic_id = ?';
    const params = [req.clinicId];

    if (search) {
      whereClause += ` AND (full_name LIKE ? OR phone LIKE ? OR secondary_phone LIKE ? OR patient_code LIKE ?)`;
      params.push(search, search, search, search);
    }

    const totalRow = db.prepare(`SELECT COUNT(*) as total FROM patients ${whereClause}`).get(...params);

    const patients = db.prepare(`
       SELECT id, patient_code, full_name, date_of_birth, age, phone, secondary_phone,
             created_at, updated_at
      FROM patients ${whereClause}
      ORDER BY created_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, limit, offset);

    return res.status(200).json({
      status: 'success',
      data: {
        patients,
        pagination: {
          total: totalRow.total,
          page,
          limit,
          pages: Math.ceil(totalRow.total / limit) || 1,
        },
      },
    });
  } catch (err) {
    return next(err);
  }
});

// ---------------------------------------------------------------------------
// GET /api/v1/patients/:id
// ---------------------------------------------------------------------------
router.get('/:id', requireRole('receptionist', 'assistant_doctor', 'main_doctor'), (req, res, next) => {
  try {
    const patientId = parsePositiveIntId(req.params.id);
    if (!patientId) return next(createValidationError('Invalid patient ID.'));
    const db = getDb();
    const patientRow = db.prepare(
      `SELECT * FROM patients WHERE id = ? AND clinic_id = ?`
    ).get(patientId, req.clinicId);

    if (!patientRow) return next(createNotFoundError(`Patient #${patientId} not found.`));

    const patient = sanitizePatientForRole(patientRow, req.user.role, { stripCode: true });

    const recentAppointments = db.prepare(`
      SELECT id, visit_type, appointment_date, appointment_time, status
      FROM appointments WHERE patient_id = ? AND clinic_id = ?
      ORDER BY appointment_date DESC, appointment_time DESC LIMIT 5
    `).all(patientRow.id, req.clinicId);

    return res.status(200).json({
      status: 'success',
      data: { patient, recentAppointments },
    });
  } catch (err) {
    return next(err);
  }
});

// ---------------------------------------------------------------------------
// POST /api/v1/patients
// ---------------------------------------------------------------------------
router.post('/', requireRole('receptionist', 'main_doctor'), requireActiveSubscription, checkPlanLimit('patients'), (req, res, next) => {
  try {
    if (Object.hasOwn(req.body, 'age') || Object.hasOwn(req.body, 'date_of_birth')) {
      return res.status(400).json({ success: false, message: 'Age and date of birth are recorded by the assistant doctor during the initial examination.' });
    }
    if (req.user.role !== 'main_doctor' && Object.hasOwn(req.body, 'national_id')) {
      return res.status(403).json({ status: 'error', message: 'Only the lead doctor can record national ID.' });
    }
    const { valid, errors, data } = validatePatientInput(req.body, false, clinicDate(getDb(), req.clinicId));
    if (!valid) return next(createValidationError(errors.join(' | ')));

    const db = getDb();
    const createPatient = db.transaction(() => {
      const code = generatePatientCode(db, req.clinicId);
      const result = db.prepare(`
      INSERT INTO patients (
        clinic_id, patient_code, full_name, date_of_birth, age, phone, secondary_phone,
        address, national_id, emergency_contact_name, emergency_contact_phone
      )
      VALUES (
        @clinic_id, @patient_code, @full_name, @date_of_birth, @age, @phone, @secondary_phone,
        @address, @national_id, @emergency_contact_name, @emergency_contact_phone
      )
      `).run({
        clinic_id:               req.clinicId,
        patient_code:            code,
        full_name:               data.full_name,
        date_of_birth:           data.date_of_birth || null,
        age:                     data.age ?? null,
        phone:                   data.phone || '',
        secondary_phone:         data.secondary_phone || null,
        address:                 data.address || null,
        national_id:             data.national_id || null,
        emergency_contact_name:  data.emergency_contact_name || null,
        emergency_contact_phone: data.emergency_contact_phone || null,
      });
      return { id: result.lastInsertRowid, code };
    });
    const created = createPatient.immediate();

    const rawPatient = db.prepare(`SELECT * FROM patients WHERE id = ? AND clinic_id = ?`).get(created.id, req.clinicId);
    const newPatient = sanitizePatientForRole(rawPatient, req.user.role, { stripCode: false });

    auditLog({
      clinicId: req.clinicId,
      userId: req.user.id,
      action: 'CREATE',
      entityType: 'patients',
      entityId: created.id,
      details: 'Patient record created',
      ipAddress: req.ip,
    });

    return res.status(201).json({ status: 'success', data: { patient: newPatient } });
  } catch (err) {
    return next(err);
  }
});

// ---------------------------------------------------------------------------
// DELETE /api/v1/patients/:id – permanent clinic-scoped patient purge
// ---------------------------------------------------------------------------
router.delete('/:id', requireActiveSubscription, requireRole('main_doctor', 'assistant_doctor', 'receptionist'), requirePatientDeleteAccess, (req, res, next) => {
  try {
    const patientId = parsePositiveIntId(req.params.id);
    if (!patientId) return next(createValidationError('Invalid patient ID.'));
    const db = getDb();
    const patient = db.prepare('SELECT id FROM patients WHERE id = ? AND clinic_id = ?').get(patientId, req.clinicId);
    if (!patient) return next(createNotFoundError(`Patient #${patientId} not found.`));

    const crossClinicLinks = [
      ['appointments', 'patient_id'],
      ['visits', 'patient_id'],
      ['consultations', 'patient_id'],
      ['prescriptions', 'patient_id'],
      ['financial_records', 'patient_id'],
      ['ultrasound_attachments', 'patient_id'],
    ].some(([table, patientColumn]) => db.prepare(
      `SELECT 1 FROM ${table} WHERE ${patientColumn} = ? AND clinic_id IS NOT ? LIMIT 1`
    ).get(patient.id, req.clinicId));
    if (crossClinicLinks) {
      return res.status(409).json({
        success: false,
        message: 'Patient data is linked to a different clinic and cannot be safely deleted.',
      });
    }

    const uploadRoot = resolveUploadPaths().ultrasoundDir;
    const attachments = db.prepare(`
      SELECT id, file_path FROM ultrasound_attachments
      WHERE clinic_id = ? AND (
        patient_id = ?
        OR visit_id IN (SELECT id FROM visits WHERE clinic_id = ? AND patient_id = ?)
        OR consultation_id IN (SELECT id FROM consultations WHERE clinic_id = ? AND patient_id = ?)
      )
    `).all(req.clinicId, patient.id, req.clinicId, patient.id, req.clinicId, patient.id);

    const purgePatient = db.transaction(() => {
      // Remove audit rows tied to the patient's existing records. A generic,
      // non-identifying deletion event is recorded after the purge succeeds.
      db.prepare(`
        DELETE FROM audit_log
        WHERE clinic_id = ? AND (
          (entity_type = 'patients' AND entity_id = ?)
          OR (entity_type = 'appointment' AND entity_id IN (SELECT id FROM appointments WHERE clinic_id = ? AND patient_id = ?))
          OR (entity_type = 'visit' AND entity_id IN (SELECT id FROM visits WHERE clinic_id = ? AND patient_id = ?))
          OR (entity_type = 'consultation' AND entity_id IN (SELECT id FROM consultations WHERE clinic_id = ? AND patient_id = ?))
          OR (entity_type = 'prescription' AND entity_id IN (SELECT id FROM prescriptions WHERE clinic_id = ? AND patient_id = ?))
          OR (entity_type = 'financial_record' AND entity_id IN (
            SELECT id FROM financial_records WHERE clinic_id = ? AND (
              patient_id = ?
              OR visit_id IN (SELECT id FROM visits WHERE clinic_id = ? AND patient_id = ?)
              OR appointment_id IN (SELECT id FROM appointments WHERE clinic_id = ? AND patient_id = ?)
            )
          ))
          OR (entity_type = 'ultrasound_attachment' AND entity_id IN (
            SELECT id FROM ultrasound_attachments WHERE clinic_id = ? AND (
              patient_id = ?
              OR visit_id IN (SELECT id FROM visits WHERE clinic_id = ? AND patient_id = ?)
              OR consultation_id IN (SELECT id FROM consultations WHERE clinic_id = ? AND patient_id = ?)
            )
          ))
        )
      `).run(...Array.from({ length: 11 }, () => [req.clinicId, patient.id]).flat());

      // Remove money records rather than leaving patient-less rows in the clinic ledger.
      db.prepare(`
        WITH RECURSIVE related_financial(id) AS (
          SELECT id FROM financial_records
          WHERE clinic_id = ? AND (
            patient_id = ?
            OR visit_id IN (SELECT id FROM visits WHERE clinic_id = ? AND patient_id = ?)
            OR appointment_id IN (SELECT id FROM appointments WHERE clinic_id = ? AND patient_id = ?)
          )
          UNION
          SELECT f.id FROM financial_records f
          JOIN related_financial related ON f.refund_of_id = related.id
          WHERE f.clinic_id = ?
        )
        DELETE FROM financial_records WHERE clinic_id = ? AND id IN (SELECT id FROM related_financial)
      `).run(req.clinicId, patient.id, req.clinicId, patient.id, req.clinicId, patient.id, req.clinicId, req.clinicId);

      // Delete dependent rows explicitly before the patient row. Relying on
      // SQLite cascades here causes the tenant-link UPDATE triggers to reject
      // FK actions such as visits.appointment_id = NULL during the cascade.
      db.prepare(`
        DELETE FROM ultrasound_attachments
        WHERE clinic_id = ? AND (
          patient_id = ?
          OR visit_id IN (SELECT id FROM visits WHERE clinic_id = ? AND patient_id = ?)
          OR consultation_id IN (SELECT id FROM consultations WHERE clinic_id = ? AND patient_id = ?)
        )
      `).run(req.clinicId, patient.id, req.clinicId, patient.id, req.clinicId, patient.id);
      db.prepare('DELETE FROM prescriptions WHERE clinic_id = ? AND patient_id = ?').run(req.clinicId, patient.id);
      db.prepare('DELETE FROM consultations WHERE clinic_id = ? AND patient_id = ?').run(req.clinicId, patient.id);
      db.prepare('DELETE FROM visits WHERE clinic_id = ? AND patient_id = ?').run(req.clinicId, patient.id);
      db.prepare('DELETE FROM appointments WHERE clinic_id = ? AND patient_id = ?').run(req.clinicId, patient.id);

      const result = db.prepare('DELETE FROM patients WHERE id = ? AND clinic_id = ?').run(patient.id, req.clinicId);
      if (result.changes !== 1) throw new Error('Patient record changed during deletion.');
    });
    purgePatient.immediate();

    const resolveUploadPath = (storedPath) => resolveSafePath(uploadRoot, storedPath);
    let attachmentCleanupPending = false;
    for (const attachment of attachments) {
      try {
        const stillReferenced = db.prepare('SELECT 1 FROM ultrasound_attachments WHERE clinic_id = ? AND file_path = ? LIMIT 1').get(req.clinicId, attachment.file_path);
        if (stillReferenced) continue;
        let filePath = resolveUploadPath(attachment.file_path);
        if (filePath && !fs.existsSync(filePath)) {
          const legacyPath = path.join(uploadRoot, path.basename(attachment.file_path));
          const root = path.resolve(uploadRoot);
          if (legacyPath.startsWith(`${root}${path.sep}`)) filePath = legacyPath;
        }
        if (filePath) fs.rmSync(filePath, { force: true });
      } catch (fileError) {
        attachmentCleanupPending = true;
        console.error('[PatientPurge] Could not remove an attachment file:', fileError.message);
      }
    }

    auditLog({
      clinicId: req.clinicId,
      userId: req.user.id,
      action: 'DELETE_PATIENT_RECORD',
      entityType: 'patients',
      details: 'Patient record and linked clinic data permanently deleted.',
      ipAddress: req.ip,
    });

    return res.json({
      success: true,
      attachment_cleanup_pending: attachmentCleanupPending,
      message: 'Patient record and linked clinic data permanently deleted.',
    });
  } catch (err) {
    return next(err);
  }
});

// ---------------------------------------------------------------------------
// PUT /api/v1/patients/:id
// ---------------------------------------------------------------------------
router.put('/:id', requireRole('receptionist', 'assistant_doctor', 'main_doctor'), requireActiveSubscription, (req, res, next) => {
  try {
    const patientId = parsePositiveIntId(req.params.id);
    if (!patientId) return next(createValidationError('Invalid patient ID.'));
    if (Object.hasOwn(req.body, 'age') || Object.hasOwn(req.body, 'date_of_birth')) {
      return res.status(400).json({ success: false, message: 'Age and date of birth can only be changed by the assistant doctor during the initial examination.' });
    }
    if (req.user.role !== 'main_doctor' && Object.hasOwn(req.body, 'national_id')) {
      return res.status(403).json({ status: 'error', message: 'Only the lead doctor can update national ID.' });
    }
    if (req.user.role === 'assistant_doctor' && ['emergency_contact_name', 'emergency_contact_phone', 'secondary_phone'].some((field) => Object.hasOwn(req.body, field))) {
      return res.status(403).json({ status: 'error', message: 'Your role cannot modify contact fields.' });
    }
    const db = getDb();
    const patient = db.prepare(`SELECT id FROM patients WHERE id = ? AND clinic_id = ?`).get(patientId, req.clinicId);
    if (!patient) return next(createNotFoundError(`Patient #${patientId} not found.`));

    const { valid, errors, data } = validatePatientInput(req.body, true, clinicDate(db, req.clinicId));
    if (!valid) return next(createValidationError(errors.join(' | ')));

    if (Object.keys(data).length === 0) {
      return next(createValidationError('No valid fields provided for update.'));
    }

    const setClauses = Object.keys(data).map(k => `${k} = @${k}`).join(', ');
    db.prepare(`UPDATE patients SET ${setClauses} WHERE id = @id AND clinic_id = @clinic_id`)
      .run({ ...data, id: patientId, clinic_id: req.clinicId });

    const rawUpdated = db.prepare(`SELECT * FROM patients WHERE id = ? AND clinic_id = ?`).get(patientId, req.clinicId);
    const updated = sanitizePatientForRole(rawUpdated, req.user.role, { stripCode: true });

    auditLog({
      clinicId: req.clinicId,
      userId: req.user.id,
      action: 'UPDATE',
      entityType: 'patients',
      entityId: patientId,
      details: `Updated fields: ${Object.keys(data).join(', ')}`,
      ipAddress: req.ip,
    });

    return res.status(200).json({ status: 'success', data: { patient: updated } });
  } catch (err) {
    return next(err);
  }
});

// ---------------------------------------------------------------------------
// GET /api/v1/patients/:id/visits – Full EMR history (doctor + assistant only)
// ---------------------------------------------------------------------------
router.get(
  '/:id/visits',
  requireRole('assistant_doctor', 'main_doctor'),
  (req, res, next) => {
    try {
      const patientId = parsePositiveIntId(req.params.id);
      if (!patientId) return next(createValidationError('Invalid patient ID.'));
      const db = getDb();
      const patient = db.prepare(
        `SELECT id, patient_code, full_name, age, phone, address, date_of_birth FROM patients WHERE id = ? AND clinic_id = ?`
      ).get(patientId, req.clinicId);
      if (!patient) return next(createNotFoundError(`Patient #${patientId} not found.`));

      const visits = db.prepare(`
        SELECT v.*,
               a.visit_type,
               u.full_name AS triage_by_name
        FROM visits v
        LEFT JOIN appointments a ON v.appointment_id = a.id AND a.clinic_id = v.clinic_id
        LEFT JOIN users u ON v.triage_by = u.id AND u.clinic_id = v.clinic_id
        WHERE v.patient_id = ? AND v.clinic_id = ?
        ORDER BY v.visit_date DESC, v.id DESC
      `).all(patient.id, req.clinicId);

      const visitIds = visits.map(v => v.id);
      let consultations = [];
      let prescriptions = [];
      let attachments = [];

      if (visitIds.length > 0) {
        const placeholders = visitIds.map(() => '?').join(',');
        consultations = db.prepare(`
          SELECT c.*, u.full_name AS doctor_name
          FROM consultations c
          LEFT JOIN users u ON c.doctor_id = u.id AND u.clinic_id = c.clinic_id
          WHERE c.visit_id IN (${placeholders}) AND c.clinic_id = ?
        `).all(...visitIds, req.clinicId);

        const consultIds = consultations.map(c => c.id);
        if (consultIds.length > 0) {
          const cPlaceholders = consultIds.map(() => '?').join(',');
          const rawRx = db.prepare(`
            SELECT p.* FROM prescriptions p
            WHERE p.consultation_id IN (${cPlaceholders}) AND p.clinic_id = ?
          `).all(...consultIds, req.clinicId);

          prescriptions = attachPrescriptionItems(db, rawRx);
        }

        attachments = db.prepare(`
          SELECT * FROM ultrasound_attachments
          WHERE visit_id IN (${placeholders}) AND clinic_id = ?
        `).all(...visitIds, req.clinicId);
      }

      const consultByVisit = {};
      for (const c of consultations) {
        if (!consultByVisit[c.visit_id]) consultByVisit[c.visit_id] = [];
        consultByVisit[c.visit_id].push(c);
      }

      const rxByConsult = {};
      for (const rx of prescriptions) {
        if (!rxByConsult[rx.consultation_id]) rxByConsult[rx.consultation_id] = [];
        rxByConsult[rx.consultation_id].push(rx);
      }

      const attachByVisit = {};
      for (const att of attachments) {
        if (!attachByVisit[att.visit_id]) attachByVisit[att.visit_id] = [];
        attachByVisit[att.visit_id].push(att);
      }

      const emr = visits.map(v => {
        const vConsults = (consultByVisit[v.id] || []).map((consultation) => {
          let obgyn_data = null;
          try { obgyn_data = consultation.obgyn_data_json ? JSON.parse(consultation.obgyn_data_json) : null; } catch { /* Preserve malformed legacy JSON as unavailable. */ }
          return { ...consultation, obgyn_data };
        });
        const primaryConsult = vConsults[0] || null;
        const vRx = vConsults.flatMap(c => rxByConsult[c.id] || []);
        let requested_labs = [];
        try { requested_labs = v.requested_labs_json ? JSON.parse(v.requested_labs_json) : []; } catch { requested_labs = []; }
        let lab_results = {};
        try { lab_results = v.lab_results_json ? JSON.parse(v.lab_results_json) : {}; } catch { lab_results = {}; }
        let lab_result_dates = {};
        try { lab_result_dates = v.lab_result_dates_json ? JSON.parse(v.lab_result_dates_json) : {}; } catch { lab_result_dates = {}; }
        return {
          ...v,
          requested_labs: Array.isArray(requested_labs) ? [...new Set(requested_labs.map(canonicalAssistantLabName))] : [],
          lab_results: normalizeAssistantLabMap(lab_results),
          lab_result_dates: normalizeAssistantLabMap(lab_result_dates),
          other_lab_results: v.other_lab_results || '',
          diagnosis: primaryConsult?.diagnosis || null,
          clinical_notes: primaryConsult?.clinical_notes || null,
          ultrasound_report: primaryConsult?.ultrasound_report || null,
          operative_notes: primaryConsult?.operative_notes || null,
          doctor_name: primaryConsult?.doctor_name || null,
          is_completed: v.status === 'completed' || Boolean(primaryConsult?.is_completed),
          consultations: vConsults,
          prescriptions: vRx,
          attachments: attachByVisit[v.id] || [],
        };
      });

      return res.status(200).json({
        status: 'success',
        data: { patient, emr, visits: emr },
      });
    } catch (err) {
      return next(err);
    }
  }
);

module.exports = router;
