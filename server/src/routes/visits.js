'use strict';

/**
 * @file routes/visits.js
 * @description Multi-tenant visit management - triage data entry and queue views.
 */

const express = require('express');
const { param } = require('express-validator');
const { getDb } = require('../database/db');
const {
  authenticateToken,
  requireRole,
  requireTenant,
  requireActiveSubscription,
  auditLog,
} = require('../middleware/auth');
const { calculateEDD, calculateGestationalAge } = require('../utils/pregnancy');
const dayjs = require('dayjs');

const router = express.Router();
router.use(authenticateToken, requireTenant);

/**
 * @route GET /api/v1/visits/queue/triage
 * @access assistant_doctor, main_doctor
 */
router.get('/queue/triage', requireRole('assistant_doctor', 'main_doctor'), (req, res, next) => {
  try {
    const db = getDb();
    const today = dayjs().format('YYYY-MM-DD');

    const queue = db.prepare(`
      SELECT
        v.*, v.id as visit_id, a.visit_type, a.appointment_time, a.service_fee,
        p.full_name, p.patient_code, p.age, p.phone, p.date_of_birth, p.blood_type
      FROM visits v
      LEFT JOIN appointments a ON v.appointment_id = a.id
      JOIN patients p ON v.patient_id = p.id
      WHERE v.clinic_id = ? AND v.visit_date = ? AND v.status IN ('checked_in', 'in_triage')
      ORDER BY v.checked_in_at ASC, v.id ASC
    `).all(req.clinicId, today);

    res.json({ success: true, data: queue });
  } catch (err) { next(err); }
});

/**
 * @route GET /api/v1/visits/queue/doctor
 * @access main_doctor
 */
router.get('/queue/doctor', requireRole('main_doctor'), (req, res, next) => {
  try {
    const db = getDb();
    const today = dayjs().format('YYYY-MM-DD');

    const queue = db.prepare(`
      SELECT
        v.*, v.id as visit_id, a.visit_type, a.appointment_time, a.service_fee,
        p.full_name, p.patient_code, p.age, p.phone, p.date_of_birth, p.blood_type
      FROM visits v
      LEFT JOIN appointments a ON v.appointment_id = a.id
      JOIN patients p ON v.patient_id = p.id
      WHERE v.clinic_id = ? AND v.visit_date = ? AND v.status IN ('ready_for_doctor', 'in_consultation')
      ORDER BY
        CASE v.status WHEN 'in_consultation' THEN 1 WHEN 'ready_for_doctor' THEN 2 END,
        v.triage_completed_at ASC, v.id ASC
    `).all(req.clinicId, today);

    res.json({ success: true, data: queue });
  } catch (err) { next(err); }
});

/**
 * @route GET /api/v1/visits/:id
 * @access assistant_doctor, main_doctor (receptionists cannot access medical visit details)
 */
router.get('/:id', requireRole('assistant_doctor', 'main_doctor'), [param('id').isInt().toInt()], (req, res, next) => {
  try {
    const db = getDb();

    const visit = db.prepare(`
      SELECT v.*, v.id as visit_id, a.visit_type, a.appointment_time, a.service_fee,
             p.full_name, p.patient_code, p.age, p.phone, p.blood_type, p.date_of_birth,
             p.emergency_contact_name, p.emergency_contact_phone
      FROM visits v
      LEFT JOIN appointments a ON v.appointment_id = a.id
      JOIN patients p ON v.patient_id = p.id
      WHERE v.id = ? AND v.clinic_id = ?
    `).get(req.params.id, req.clinicId);

    if (!visit) return res.status(404).json({ success: false, message: 'Visit not found.' });

    const consultation = db.prepare(`
      SELECT c.*, u.full_name as doctor_name
      FROM consultations c
      LEFT JOIN users u ON c.doctor_id = u.id
      WHERE c.visit_id = ? AND c.clinic_id = ?
    `).get(req.params.id, req.clinicId);

    let prescriptions = [];
    if (consultation) {
      const rxList = db.prepare('SELECT * FROM prescriptions WHERE consultation_id = ? AND clinic_id = ? ORDER BY prescribed_at DESC').all(consultation.id, req.clinicId);
      prescriptions = rxList.map(rx => ({
        ...rx,
        items: db.prepare('SELECT * FROM prescription_items WHERE prescription_id = ? ORDER BY sort_order, id').all(rx.id),
      }));
    }

    const attachments = db.prepare('SELECT * FROM ultrasound_attachments WHERE visit_id = ? AND clinic_id = ? ORDER BY uploaded_at DESC').all(req.params.id, req.clinicId);

    res.json({
      success: true,
      data: {
        ...visit,
        consultation: consultation ? { ...consultation, prescriptions } : null,
        attachments,
      },
    });
  } catch (err) { next(err); }
});

/**
 * @route PUT /api/v1/visits/:id/triage
 * @access assistant_doctor, main_doctor
 */
router.put(
  '/:id/triage',
  requireActiveSubscription,
  [param('id').isInt().toInt()],
  requireRole('assistant_doctor', 'main_doctor'),
  (req, res, next) => {
    try {
      const db = getDb();
      const visit = db.prepare('SELECT * FROM visits WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
      if (!visit) return res.status(404).json({ success: false, message: 'Visit not found.' });

      const {
        chief_complaint, bp_systolic, bp_diastolic, weight_kg, pulse_bpm, temperature_celsius,
        lmp_date, gravida, para, abortions, living_children,
        past_surgeries, chronic_conditions, allergies, current_medications, triage_notes,
        mark_ready,
      } = req.body;

      let edd_date = visit.edd_date;
      let gestational_age_weeks = visit.gestational_age_weeks;
      let gestational_age_days = visit.gestational_age_days;

      if (lmp_date) {
        const eddResult = calculateEDD(lmp_date);
        const gaResult = calculateGestationalAge(lmp_date);
        if (eddResult) edd_date = eddResult.edd;
        if (gaResult) {
          gestational_age_weeks = gaResult.weeks;
          gestational_age_days = gaResult.days;
        }
      }

      const newStatus = mark_ready
        ? 'ready_for_doctor'
        : (visit.status === 'checked_in' ? 'in_triage' : visit.status);

      const numOrNull = (val) => (val === '' || val === undefined || val === null ? null : Number(val));

      db.transaction(() => {
        db.prepare(`
          UPDATE visits SET
            chief_complaint = COALESCE(?, chief_complaint),
            bp_systolic = COALESCE(?, bp_systolic),
            bp_diastolic = COALESCE(?, bp_diastolic),
            weight_kg = COALESCE(?, weight_kg),
            pulse_bpm = COALESCE(?, pulse_bpm),
            temperature_celsius = COALESCE(?, temperature_celsius),
            lmp_date = COALESCE(?, lmp_date),
            edd_date = ?,
            gestational_age_weeks = ?,
            gestational_age_days = ?,
            gravida = COALESCE(?, gravida),
            para = COALESCE(?, para),
            abortions = COALESCE(?, abortions),
            living_children = COALESCE(?, living_children),
            past_surgeries = COALESCE(?, past_surgeries),
            chronic_conditions = COALESCE(?, chronic_conditions),
            allergies = COALESCE(?, allergies),
            current_medications = COALESCE(?, current_medications),
            triage_notes = COALESCE(?, triage_notes),
            status = ?,
            triage_by = ?,
            triage_completed_at = CASE WHEN ? = 1 THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') ELSE triage_completed_at END
          WHERE id = ? AND clinic_id = ?
        `).run(
          chief_complaint || null,
          numOrNull(bp_systolic), numOrNull(bp_diastolic), numOrNull(weight_kg),
          numOrNull(pulse_bpm), numOrNull(temperature_celsius), lmp_date || null,
          edd_date, gestational_age_weeks, gestational_age_days,
          numOrNull(gravida), numOrNull(para), numOrNull(abortions), numOrNull(living_children),
          past_surgeries || null, chronic_conditions || null, allergies || null,
          current_medications || null, triage_notes || null,
          newStatus, req.user.id, mark_ready ? 1 : 0, req.params.id, req.clinicId
        );

        if (visit.appointment_id) {
          db.prepare('UPDATE appointments SET status = ? WHERE id = ? AND clinic_id = ?').run(newStatus, visit.appointment_id, req.clinicId);
        }
      })();

      const updated = db.prepare(`
        SELECT v.*, v.id as visit_id, p.full_name, p.patient_code
        FROM visits v JOIN patients p ON v.patient_id = p.id WHERE v.id = ?
      `).get(req.params.id);

      auditLog({
        clinicId: req.clinicId,
        userId: req.user.id,
        action: 'TRIAGE_SAVED',
        entityType: 'visit',
        entityId: req.params.id,
        ipAddress: req.ip,
      });

      res.json({
        success: true,
        message: mark_ready ? 'Patient marked as Ready for Doctor.' : 'Triage data saved.',
        data: updated,
      });
    } catch (err) { next(err); }
  }
);

module.exports = router;
