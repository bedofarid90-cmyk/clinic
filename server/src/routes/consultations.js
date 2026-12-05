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
  requireActiveSubscription,
  auditLog,
} = require('../middleware/auth');

const router = express.Router();
router.use(authenticateToken, requireTenant);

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
      return res.status(200).json({ success: true, message: 'Consultation resumed.', data: existing });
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

    const { diagnosis, clinical_notes, ultrasound_report, operative_notes, follow_up_date, follow_up_instructions } = req.body;

    db.prepare(`
      UPDATE consultations SET
        diagnosis = ?,
        clinical_notes = ?,
        ultrasound_report = ?,
        operative_notes = ?,
        follow_up_date = ?,
        follow_up_instructions = ?,
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
      WHERE id = ? AND clinic_id = ?
    `).run(
      diagnosis ?? consultation.diagnosis,
      clinical_notes ?? consultation.clinical_notes,
      ultrasound_report ?? consultation.ultrasound_report,
      operative_notes ?? consultation.operative_notes,
      follow_up_date ?? consultation.follow_up_date,
      follow_up_instructions ?? consultation.follow_up_instructions,
      req.params.id,
      req.clinicId
    );

    const updated = db.prepare('SELECT * FROM consultations WHERE id = ?').get(req.params.id);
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
      JOIN visits v ON c.visit_id = v.id
      JOIN patients p ON c.patient_id = p.id
      LEFT JOIN users u ON c.doctor_id = u.id
      LEFT JOIN appointments a ON v.appointment_id = a.id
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

    res.json({ success: true, data: { ...consultation, prescriptions, attachments } });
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

    db.transaction(() => {
      db.prepare(`
        UPDATE consultations
        SET is_completed = 1,
            completed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
            updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
        WHERE id = ? AND clinic_id = ?
      `).run(req.params.id, req.clinicId);

      const visit = db.prepare('SELECT * FROM visits WHERE id = ? AND clinic_id = ?').get(consultation.visit_id, req.clinicId);
      db.prepare("UPDATE visits SET status = 'completed' WHERE id = ? AND clinic_id = ?").run(consultation.visit_id, req.clinicId);
      if (visit && visit.appointment_id) {
        db.prepare("UPDATE appointments SET status = 'completed' WHERE id = ? AND clinic_id = ?").run(visit.appointment_id, req.clinicId);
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
