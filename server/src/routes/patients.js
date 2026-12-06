'use strict';

/**
 * @fileoverview Multi-tenant Patient management routes – full CRUD with search,
 * pagination, plan quota enforcement, and EMR history.
 * Receptionists are explicitly restricted from medical history endpoints.
 * @module routes/patients
 */

const express = require('express');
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

const router = express.Router();

router.use(authenticateToken, requireTenant, requireClinicFeature('patients'));

/**
 * Validates and sanitizes patient input fields.
 */
function validatePatientInput(body, isUpdate = false, todayDate = new Date().toISOString().slice(0, 10)) {
  const errors = [];
  const data = {};

  if (!isUpdate || body.full_name !== undefined) {
    if (!body.full_name || typeof body.full_name !== 'string' || body.full_name.trim().length < 2) {
      errors.push('full_name is required and must be at least 2 characters.');
    } else {
      data.full_name = body.full_name.trim();
    }
  }

  if (!isUpdate || body.phone !== undefined) {
    if (!body.phone || typeof body.phone !== 'string' || !body.phone.trim()) {
      errors.push('phone is required.');
    } else {
      data.phone = body.phone.trim();
    }
  }

  const VALID_BLOOD_TYPES = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
  if (body.blood_type !== undefined && body.blood_type !== null && body.blood_type !== '') {
    if (!VALID_BLOOD_TYPES.includes(body.blood_type)) {
      errors.push(`blood_type must be one of: ${VALID_BLOOD_TYPES.join(', ')}`);
    } else {
      data.blood_type = body.blood_type;
    }
  } else if (body.blood_type === null || body.blood_type === '') {
    data.blood_type = null;
  }

  if (body.age !== undefined && body.age !== null && body.age !== '') {
    const age = Number(body.age);
    if (!Number.isInteger(age) || age < 0 || age > 120) errors.push('Age must be a whole number from 0 to 120.');
    else data.age = age;
  } else if (body.age === '' || body.age === null) {
    data.age = null;
  }

  const optionals = [
    'date_of_birth', 'secondary_phone', 'address', 'national_id',
    'emergency_contact_name', 'emergency_contact_phone',
  ];
  for (const field of optionals) {
    if (body[field] !== undefined) {
      data[field] = body[field] === '' ? null : body[field];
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
    const search = req.query.search ? `%${req.query.search.trim()}%` : null;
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
             blood_type, created_at, updated_at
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
    const db = getDb();
    const patientRow = db.prepare(
      `SELECT * FROM patients WHERE id = ? AND clinic_id = ?`
    ).get(req.params.id, req.clinicId);

    if (!patientRow) return next(createNotFoundError(`Patient #${req.params.id} not found.`));

    const patient = { ...patientRow };
    if (req.user.role !== 'main_doctor') delete patient.national_id;
    if (req.user.role === 'assistant_doctor') {
      delete patient.emergency_contact_name;
      delete patient.emergency_contact_phone;
      delete patient.secondary_phone;
    }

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
    const { valid, errors, data } = validatePatientInput(req.body, false, clinicDate(getDb(), req.clinicId));
    if (!valid) return next(createValidationError(errors.join(' | ')));

    const db = getDb();
    const code = generatePatientCode(db, req.clinicId);

    const result = db.prepare(`
      INSERT INTO patients (
        clinic_id, patient_code, full_name, date_of_birth, age, phone, secondary_phone,
        address, national_id, emergency_contact_name, emergency_contact_phone, blood_type
      )
      VALUES (
        @clinic_id, @patient_code, @full_name, @date_of_birth, @age, @phone, @secondary_phone,
        @address, @national_id, @emergency_contact_name, @emergency_contact_phone, @blood_type
      )
    `).run({
      clinic_id:               req.clinicId,
      patient_code:            code,
      full_name:               data.full_name,
      date_of_birth:           data.date_of_birth || null,
      age:                     data.age ?? null,
      phone:                   data.phone,
      secondary_phone:         data.secondary_phone || null,
      address:                 data.address || null,
      national_id:             data.national_id || null,
      emergency_contact_name:  data.emergency_contact_name || null,
      emergency_contact_phone: data.emergency_contact_phone || null,
      blood_type:              data.blood_type || null,
    });

    const newPatient = db.prepare(`SELECT * FROM patients WHERE id = ?`).get(result.lastInsertRowid);

    auditLog({
      clinicId: req.clinicId,
      userId: req.user.id,
      action: 'CREATE',
      entityType: 'patients',
      entityId: result.lastInsertRowid,
      details: `Created patient ${code}`,
      ipAddress: req.ip,
    });

    return res.status(201).json({ status: 'success', data: { patient: newPatient } });
  } catch (err) {
    return next(err);
  }
});

// ---------------------------------------------------------------------------
// PUT /api/v1/patients/:id
// ---------------------------------------------------------------------------
router.put('/:id', requireRole('receptionist', 'assistant_doctor', 'main_doctor'), requireActiveSubscription, (req, res, next) => {
  try {
    const db = getDb();
    const patient = db.prepare(`SELECT id FROM patients WHERE id = ? AND clinic_id = ?`).get(req.params.id, req.clinicId);
    if (!patient) return next(createNotFoundError(`Patient #${req.params.id} not found.`));

    const { valid, errors, data } = validatePatientInput(req.body, true, clinicDate(db, req.clinicId));
    if (!valid) return next(createValidationError(errors.join(' | ')));

    if (Object.keys(data).length === 0) {
      return next(createValidationError('No valid fields provided for update.'));
    }

    const setClauses = Object.keys(data).map(k => `${k} = @${k}`).join(', ');
    db.prepare(`UPDATE patients SET ${setClauses} WHERE id = @id AND clinic_id = @clinic_id`)
      .run({ ...data, id: req.params.id, clinic_id: req.clinicId });

    const updated = db.prepare(`SELECT * FROM patients WHERE id = ?`).get(req.params.id);

    auditLog({
      clinicId: req.clinicId,
      userId: req.user.id,
      action: 'UPDATE',
      entityType: 'patients',
      entityId: req.params.id,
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
      const db = getDb();
      const patient = db.prepare(
        `SELECT id, patient_code, full_name, age, blood_type, phone, address, date_of_birth FROM patients WHERE id = ? AND clinic_id = ?`
      ).get(req.params.id, req.clinicId);
      if (!patient) return next(createNotFoundError(`Patient #${req.params.id} not found.`));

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

          prescriptions = rawRx.map(rx => ({
            ...rx,
            items: db.prepare('SELECT * FROM prescription_items WHERE prescription_id = ? ORDER BY sort_order, id').all(rx.id),
          }));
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
        return {
          ...v,
          requested_labs: Array.isArray(requested_labs) ? requested_labs : [],
          lab_results: lab_results && typeof lab_results === 'object' && !Array.isArray(lab_results) ? lab_results : {},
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
