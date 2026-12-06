'use strict';

/**
 * @file routes/consultations.js
 * @description Multi-tenant main doctor consultation, EMR notes, and completion workflow.
 */

const express = require('express');
const { body, param, validationResult } = require('express-validator');
const { getDb } = require('../database/db');
const {
  authenticateToken,
  requireRole,
  requireTenant,
  requireClinicFeature,
  requireActiveSubscription,
  auditLog,
} = require('../middleware/auth');

const router = express.Router();
router.use(authenticateToken, requireTenant, requireClinicFeature('consultations'));

const ALLOWED_LABS = new Set(['RH', 'HB', 'TSH', 'PRL', 'D-Dimer', 'HbA1c', 'RBS', 'CBC', 'FBS', 'Urine Analysis', 'Urine Culture', 'Ferritin', 'Blood Group', 'HIV', 'HBsAg']);
const ALLOWED_GYN_FINDINGS = new Set(['PCO', 'left_ovary', 'right_ovary', 'myoma', 'other']);

function parseObgynData(value) {
  if (!value) return null;
  try { return JSON.parse(value); } catch { return null; }
}

function validateObgynData(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return 'OB/GYN data must be an object.';
  const textFields = ['other_lab', 'ultrasound_notes', 'gyn_notes'];
  for (const key of textFields) {
    if (input[key] !== undefined && input[key] !== null && (typeof input[key] !== 'string' || input[key].length > 4000)) return `${key} must be text no longer than 4000 characters.`;
  }
  if (input.labs !== undefined && (!Array.isArray(input.labs) || input.labs.some((item) => !ALLOWED_LABS.has(item)))) return 'labs contains an unsupported test.';
  if (input.type !== undefined && !['obs', 'gyn'].includes(input.type)) return 'type must be obs or gyn.';
  if (input.fetus_sex !== undefined && !['male', 'female'].includes(input.fetus_sex)) return 'fetus_sex must be male or female.';
  if (input.report_date !== undefined && input.report_date !== '' && (typeof input.report_date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input.report_date) || !Number.isFinite(Date.parse(`${input.report_date}T00:00:00Z`)) || new Date(`${input.report_date}T00:00:00Z`).toISOString().slice(0, 10) !== input.report_date)) return 'report_date must be a valid ISO date.';
  for (const key of ['male_fetuses', 'female_fetuses']) {
    const value = input[key];
    if (value !== undefined && value !== '' && (!Number.isInteger(Number(value)) || Number(value) < 0 || Number(value) > 10)) return `${key} must be a whole number from 0 to 10.`;
  }
  if (input.gyn_findings !== undefined && (!Array.isArray(input.gyn_findings) || input.gyn_findings.some((item) => !ALLOWED_GYN_FINDINGS.has(item)))) return 'gyn_findings contains an unsupported value.';
  const measurements = input.measurements || {};
  if (typeof measurements !== 'object' || Array.isArray(measurements)) return 'measurements must be an object.';
  for (const key of ['bpd', 'ac', 'fl', 'bpd_week', 'ac_week', 'fl_week', 'weight']) {
    const value = measurements[key];
    if (value !== undefined && value !== null && value !== '' && (typeof value !== 'string' && typeof value !== 'number')) return `measurements.${key} must be numeric.`;
    if (String(value ?? '').length > 20) return `measurements.${key} is too long.`;
    if (value !== '' && value !== null && value !== undefined && !Number.isFinite(Number(value))) return `measurements.${key} must be numeric.`;
    if (value !== '' && value !== null && value !== undefined) {
      const number = Number(value);
      if (key.endsWith('_week') && (!Number.isInteger(number) || number < 0 || number > 45)) return `measurements.${key} must be a whole number from 0 to 45.`;
      if (key === 'weight' && (number <= 0 || number > 10000)) return 'Estimated weight must be greater than 0 and no more than 10000.';
      if (['bpd', 'ac', 'fl'].includes(key) && (number <= 0 || number > 45)) return `measurements.${key} must be greater than 0 and no more than 45 weeks.`;
      if (key.endsWith('_week') && (number <= 0 || number > 500)) return `measurements.${key} must be greater than 0 and no more than 500.`;
      if (!key.endsWith('_week') && !['weight', 'bpd', 'ac', 'fl'].includes(key) && (number <= 0 || number > 500)) return `measurements.${key} must be greater than 0 and no more than 500.`;
    }
  }
  if (Buffer.byteLength(JSON.stringify(input), 'utf8') > 20_000) return 'OB/GYN data exceeds the 20 KB limit.';
  return null;
}

/**
 * @route POST /api/v1/consultations
 * @access main_doctor
 */
router.post('/', requireRole('main_doctor'), requireActiveSubscription, [
  body('visit_id').isInt().toInt().withMessage('Visit ID required'),
], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });

    const db = getDb();
    const { visit_id, diagnosis, clinical_notes, ultrasound_report, operative_notes, follow_up_date, follow_up_instructions } = req.body;

    const visit = db.prepare('SELECT * FROM visits WHERE id = ? AND clinic_id = ?').get(visit_id, req.clinicId);
    if (!visit) return res.status(404).json({ success: false, message: 'Visit not found.' });

    const existing = db.prepare('SELECT * FROM consultations WHERE visit_id = ? AND clinic_id = ?').get(visit_id, req.clinicId);
    if (existing) {
      if (existing.is_completed || visit.status !== 'in_consultation') {
        return res.status(422).json({ success: false, message: 'This visit is no longer in an active consultation.' });
      }
      return res.status(200).json({ success: true, message: 'Consultation resumed.', data: existing });
    }
    if (visit.status !== 'ready_for_doctor') {
      return res.status(422).json({ success: false, message: 'Visit must be ready for the doctor before consultation can start.' });
    }

    const consultationId = db.transaction(() => {
      const result = db.prepare(`
        INSERT INTO consultations (
          clinic_id, visit_id, patient_id, diagnosis, clinical_notes,
          ultrasound_report, operative_notes, follow_up_date, follow_up_instructions, doctor_id
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        req.clinicId, visit_id, visit.patient_id,
        diagnosis || null, clinical_notes || null,
        ultrasound_report || null, operative_notes || null,
        follow_up_date || null, follow_up_instructions || null, req.user.id
      );

      db.prepare("UPDATE visits SET status = 'in_consultation' WHERE id = ? AND clinic_id = ?").run(visit_id, req.clinicId);
      if (visit.appointment_id) {
        db.prepare("UPDATE appointments SET status = 'in_consultation' WHERE id = ? AND clinic_id = ?").run(visit.appointment_id, req.clinicId);
      }

      return result.lastInsertRowid;
    })();

    const consultation = db.prepare('SELECT * FROM consultations WHERE id = ?').get(consultationId);

    auditLog({
      clinicId: req.clinicId,
      userId: req.user.id,
      action: 'START_CONSULTATION',
      entityType: 'consultation',
      entityId: consultationId,
      ipAddress: req.ip,
    });

    res.status(201).json({ success: true, message: 'Consultation started.', data: consultation });
  } catch (err) { next(err); }
});

/**
 * @route PUT /api/v1/consultations/:id
 * @access main_doctor
 */
router.put('/:id', requireRole('main_doctor'), requireActiveSubscription, [param('id').isInt().toInt()], (req, res, next) => {
  try {
    const db = getDb();
    const consultation = db.prepare('SELECT * FROM consultations WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
    if (!consultation) return res.status(404).json({ success: false, message: 'Consultation not found.' });
    if (consultation.is_completed) return res.status(422).json({ success: false, message: 'Cannot edit a completed consultation.' });
    const visit = db.prepare('SELECT status FROM visits WHERE id = ? AND clinic_id = ?').get(consultation.visit_id, req.clinicId);
    if (!visit || visit.status !== 'in_consultation') return res.status(422).json({ success: false, message: 'Consultation can only be edited while its visit is in progress.' });

    const { diagnosis, clinical_notes, ultrasound_report, operative_notes, follow_up_date, follow_up_instructions, obgyn_data } = req.body;

    let obgynJson;
    if (Object.prototype.hasOwnProperty.call(req.body, 'obgyn_data')) {
      const plan = db.prepare('SELECT plan_id FROM clinics WHERE id = ?').get(req.clinicId);
      if (!['pro', 'enterprise'].includes(plan?.plan_id)) return res.status(403).json({ success: false, code: 'PRO_PLAN_REQUIRED', message: 'Structured OB/GYN prescriptions require the Professional plan.' });
      const validationMessage = validateObgynData(obgyn_data);
      if (validationMessage) return res.status(400).json({ success: false, message: validationMessage });
      obgynJson = JSON.stringify(obgyn_data);
    }

    db.prepare(`
      UPDATE consultations SET
        diagnosis = ?,
        clinical_notes = ?,
        ultrasound_report = ?,
        operative_notes = ?,
        follow_up_date = ?,
        follow_up_instructions = ?,
        obgyn_data_json = COALESCE(?, obgyn_data_json),
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
      WHERE id = ? AND clinic_id = ?
    `).run(
      diagnosis ?? consultation.diagnosis,
      clinical_notes ?? consultation.clinical_notes,
      ultrasound_report ?? consultation.ultrasound_report,
      operative_notes ?? consultation.operative_notes,
      follow_up_date ?? consultation.follow_up_date,
      follow_up_instructions ?? consultation.follow_up_instructions,
      obgynJson ?? null,
      req.params.id,
      req.clinicId
    );

    const updated = db.prepare('SELECT * FROM consultations WHERE id = ?').get(req.params.id);
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'UPDATE_CONSULTATION', entityType: 'consultation', entityId: req.params.id, details: JSON.stringify({ fields: Object.keys(req.body) }), ipAddress: req.ip });
    res.json({ success: true, message: 'Consultation updated.', data: updated });
  } catch (err) { next(err); }
});

/**
 * @route GET /api/v1/consultations/:id
 * @access main_doctor, assistant_doctor
 */
router.get('/:id', requireRole('main_doctor', 'assistant_doctor'), [param('id').isInt().toInt()], (req, res, next) => {
  try {
    const db = getDb();
    const consultation = db.prepare(`
      SELECT c.*, v.bp_systolic, v.bp_diastolic, v.weight_kg, v.pulse_bpm, v.lmp_date,
             v.edd_date, v.gestational_age_weeks, v.gestational_age_days, v.chief_complaint,
             v.gravida, v.para, v.abortions, v.chronic_conditions, v.past_surgeries, v.allergies,
             p.full_name, p.patient_code, p.age, p.phone, p.blood_type,
             u.full_name as doctor_name, a.visit_type
      FROM consultations c
      JOIN visits v ON c.visit_id = v.id AND v.clinic_id = c.clinic_id
      JOIN patients p ON c.patient_id = p.id AND p.clinic_id = c.clinic_id
      LEFT JOIN users u ON c.doctor_id = u.id AND u.clinic_id = c.clinic_id
      LEFT JOIN appointments a ON v.appointment_id = a.id AND a.clinic_id = c.clinic_id
      WHERE c.id = ? AND c.clinic_id = ?
    `).get(req.params.id, req.clinicId);

    if (!consultation) return res.status(404).json({ success: false, message: 'Consultation not found.' });

    const prescriptions = db.prepare(`
      SELECT p.* FROM prescriptions p WHERE p.consultation_id = ? AND p.clinic_id = ?
    `).all(req.params.id, req.clinicId).map(rx => ({
      ...rx,
      items: db.prepare('SELECT * FROM prescription_items WHERE prescription_id = ? ORDER BY sort_order, id').all(rx.id),
    }));

    const attachments = db.prepare('SELECT * FROM ultrasound_attachments WHERE consultation_id = ? AND clinic_id = ?').all(req.params.id, req.clinicId);

    res.json({ success: true, data: { ...consultation, obgyn_data: parseObgynData(consultation.obgyn_data_json), prescriptions, attachments } });
  } catch (err) { next(err); }
});

/**
 * @route POST /api/v1/consultations/:id/complete
 * @access main_doctor
 */
router.post('/:id/complete', requireRole('main_doctor'), requireActiveSubscription, [param('id').isInt().toInt()], (req, res, next) => {
  try {
    const db = getDb();
    const consultation = db.prepare('SELECT * FROM consultations WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
    if (!consultation) return res.status(404).json({ success: false, message: 'Consultation not found.' });
    if (consultation.is_completed) return res.status(422).json({ success: false, message: 'Already completed.' });
    const visitState = db.prepare('SELECT * FROM visits WHERE id = ? AND clinic_id = ?').get(consultation.visit_id, req.clinicId);
    if (!visitState || visitState.status !== 'in_consultation') return res.status(422).json({ success: false, message: 'Only an active consultation can be completed.' });

    db.transaction(() => {
      db.prepare(`
        UPDATE consultations
        SET is_completed = 1,
            completed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
            updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
        WHERE id = ? AND clinic_id = ?
      `).run(req.params.id, req.clinicId);

      db.prepare("UPDATE visits SET status = 'completed' WHERE id = ? AND clinic_id = ?").run(consultation.visit_id, req.clinicId);
      if (visitState.appointment_id) {
        db.prepare("UPDATE appointments SET status = 'completed' WHERE id = ? AND clinic_id = ? AND status = 'in_consultation'").run(visitState.appointment_id, req.clinicId);
      }
    })();

    auditLog({
      clinicId: req.clinicId,
      userId: req.user.id,
      action: 'COMPLETE_CONSULTATION',
      entityType: 'consultation',
      entityId: req.params.id,
      ipAddress: req.ip,
    });

    res.json({ success: true, message: 'Consultation completed successfully.' });
  } catch (err) { next(err); }
});

module.exports = router;
