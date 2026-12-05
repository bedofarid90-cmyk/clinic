'use strict';

/**
 * @file routes/appointments.js
 * @description Multi-tenant appointment management with state machine enforcement.
 * Status flow: booked -> checked_in -> in_triage -> ready_for_doctor -> in_consultation -> completed
 */

const express = require('express');
const { body, param, query, validationResult } = require('express-validator');
const { getDb } = require('../database/db');
const {
  authenticateToken,
  requireTenant,
  requireActiveSubscription,
  auditLog,
} = require('../middleware/auth');
const dayjs = require('dayjs');

const router = express.Router();
router.use(authenticateToken, requireTenant);

const VALID_TRANSITIONS = {
  booked:           ['checked_in', 'cancelled'],
  checked_in:       ['in_triage', 'cancelled'],
  in_triage:        ['ready_for_doctor'],
  ready_for_doctor: ['in_consultation'],
  in_consultation:  ['completed'],
  completed:        [],
  cancelled:        [],
};

/**
 * @route GET /api/v1/appointments
 */
router.get('/', [
  query('date').optional().isISO8601(),
  query('status').optional(),
  query('patient_id').optional().isInt().toInt(),
], (req, res, next) => {
  try {
    const db = getDb();
    const { date, status, patient_id } = req.query;

    let sql = `
      SELECT a.*, p.full_name as patient_name, p.phone as patient_phone, p.patient_code,
             u.full_name as booked_by_name
      FROM appointments a
      JOIN patients p ON a.patient_id = p.id
      LEFT JOIN users u ON a.booked_by = u.id
      WHERE a.clinic_id = ?
    `;
    const params = [req.clinicId];

    if (date) { sql += ' AND a.appointment_date = ?'; params.push(date); }
    if (status) { sql += ' AND a.status = ?'; params.push(status); }
    if (patient_id) { sql += ' AND a.patient_id = ?'; params.push(patient_id); }

    sql += ' ORDER BY a.appointment_date ASC, a.appointment_time ASC';

    res.json({ success: true, data: db.prepare(sql).all(...params) });
  } catch (err) { next(err); }
});

/**
 * @route GET /api/v1/appointments/today
 */
router.get('/today', (req, res, next) => {
  try {
    const db = getDb();
    const today = dayjs().format('YYYY-MM-DD');

    const appointments = db.prepare(`
      SELECT a.*, p.full_name as patient_name, p.phone as patient_phone, p.patient_code, p.age,
             p.date_of_birth, u.full_name as booked_by_name
      FROM appointments a
      JOIN patients p ON a.patient_id = p.id
      LEFT JOIN users u ON a.booked_by = u.id
      WHERE a.clinic_id = ? AND a.appointment_date = ? AND a.status != 'cancelled'
      ORDER BY
        CASE a.status
          WHEN 'in_consultation' THEN 1
          WHEN 'ready_for_doctor' THEN 2
          WHEN 'in_triage' THEN 3
          WHEN 'checked_in' THEN 4
          WHEN 'booked' THEN 5
          WHEN 'completed' THEN 6
        END,
        a.appointment_time ASC
    `).all(req.clinicId, today);

    res.json({ success: true, data: appointments });
  } catch (err) { next(err); }
});

/**
 * @route GET /api/v1/appointments/queue
 */
router.get('/queue', (req, res, next) => {
  try {
    const db = getDb();
    const today = dayjs().format('YYYY-MM-DD');

    // Note: intentionally omit sensitive clinical/medical fields so reception can view queue safely
    const queue = db.prepare(`
      SELECT
        a.id as appointment_id, a.status, a.visit_type, a.appointment_time, a.service_fee,
        p.id as patient_id, p.full_name, p.patient_code, p.age, p.phone,
        v.id as visit_id, v.triage_completed_at, v.checked_in_at
      FROM appointments a
      JOIN patients p ON a.patient_id = p.id
      LEFT JOIN visits v ON v.appointment_id = a.id
      WHERE a.clinic_id = ? AND a.appointment_date = ? AND a.status NOT IN ('cancelled', 'booked')
      ORDER BY
        CASE a.status
          WHEN 'in_consultation' THEN 1
          WHEN 'ready_for_doctor' THEN 2
          WHEN 'in_triage' THEN 3
          WHEN 'checked_in' THEN 4
          WHEN 'completed' THEN 5
        END,
        v.checked_in_at ASC
    `).all(req.clinicId, today);

    res.json({ success: true, data: queue });
  } catch (err) { next(err); }
});

/**
 * @route POST /api/v1/appointments
 */
router.post('/', requireActiveSubscription, [
  body('patient_id').isInt().toInt().withMessage('Patient ID required'),
  body('visit_type').isIn(['new_consultation', 'follow_up', 'pregnancy_check', 'ultrasound_only']),
  body('appointment_date').isISO8601().withMessage('Valid date required'),
  body('appointment_time').optional({ values: 'falsy' }).matches(/^\d{2}:\d{2}$/),
  body('service_fee').optional({ values: 'falsy' }).isFloat({ min: 0 }).toFloat(),
], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, message: errors.array()[0].msg, errors: errors.array() });

    const db = getDb();
    const { patient_id, visit_type, appointment_date, appointment_time, service_fee, notes } = req.body;

    const patient = db.prepare('SELECT id FROM patients WHERE id = ? AND clinic_id = ?').get(patient_id, req.clinicId);
    if (!patient) return res.status(404).json({ success: false, message: 'Patient not found in this clinic.' });

    const result = db.prepare(`
      INSERT INTO appointments (clinic_id, patient_id, visit_type, appointment_date, appointment_time, service_fee, notes, booked_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(req.clinicId, patient_id, visit_type, appointment_date, appointment_time || null, service_fee || 0, notes || null, req.user.id);

    const appointment = db.prepare(`
      SELECT a.*, p.full_name as patient_name, p.patient_code
      FROM appointments a JOIN patients p ON a.patient_id = p.id
      WHERE a.id = ?
    `).get(result.lastInsertRowid);

    auditLog({
      clinicId: req.clinicId,
      userId: req.user.id,
      action: 'CREATE_APPOINTMENT',
      entityType: 'appointment',
      entityId: result.lastInsertRowid,
      ipAddress: req.ip,
    });

    res.status(201).json({ success: true, message: 'Appointment booked.', data: appointment });
  } catch (err) { next(err); }
});

/**
 * @route PUT /api/v1/appointments/:id/status
 */
router.put('/:id/status', requireActiveSubscription, [
  param('id').isInt().toInt(),
  body('status').notEmpty().withMessage('New status required'),
], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });

    const db = getDb();
    const { status: newStatus } = req.body;
    const apptId = req.params.id;

    const appointment = db.prepare('SELECT * FROM appointments WHERE id = ? AND clinic_id = ?').get(apptId, req.clinicId);
    if (!appointment) return res.status(404).json({ success: false, message: 'Appointment not found.' });

    const allowedNext = VALID_TRANSITIONS[appointment.status] || [];
    if (!allowedNext.includes(newStatus)) {
      return res.status(422).json({
        success: false,
        message: `Invalid status transition: ${appointment.status} -> ${newStatus}. Allowed: ${allowedNext.join(', ') || 'none'}`,
      });
    }

    const today = dayjs().format('YYYY-MM-DD');

    db.transaction(() => {
      db.prepare('UPDATE appointments SET status = ? WHERE id = ? AND clinic_id = ?').run(newStatus, apptId, req.clinicId);

      if (newStatus === 'checked_in') {
        const existingVisit = db.prepare('SELECT id FROM visits WHERE appointment_id = ? AND clinic_id = ?').get(apptId, req.clinicId);
        if (!existingVisit) {
          db.prepare(`
            INSERT INTO visits (clinic_id, appointment_id, patient_id, visit_date, status, checked_in_at)
            VALUES (?, ?, ?, ?, 'checked_in', strftime('%Y-%m-%dT%H:%M:%fZ','now'))
          `).run(req.clinicId, apptId, appointment.patient_id, today);
        } else {
          db.prepare(`UPDATE visits SET status = 'checked_in', checked_in_at = COALESCE(checked_in_at, strftime('%Y-%m-%dT%H:%M:%fZ','now')) WHERE appointment_id = ?`).run(apptId);
        }
      } else if (newStatus !== 'cancelled') {
        db.prepare('UPDATE visits SET status = ? WHERE appointment_id = ? AND clinic_id = ?').run(newStatus, apptId, req.clinicId);
      }
    })();

    const updated = db.prepare(`
      SELECT a.*, p.full_name as patient_name, p.patient_code
      FROM appointments a JOIN patients p ON a.patient_id = p.id WHERE a.id = ?
    `).get(apptId);

    auditLog({
      clinicId: req.clinicId,
      userId: req.user.id,
      action: `STATUS_${newStatus.toUpperCase()}`,
      entityType: 'appointment',
      entityId: apptId,
      ipAddress: req.ip,
    });

    res.json({ success: true, message: `Status updated to ${newStatus}.`, data: updated });
  } catch (err) { next(err); }
});

/**
 * @route DELETE /api/v1/appointments/:id
 */
router.delete('/:id', requireActiveSubscription, [param('id').isInt().toInt()], (req, res, next) => {
  try {
    const db = getDb();
    const appointment = db.prepare('SELECT * FROM appointments WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
    if (!appointment) return res.status(404).json({ success: false, message: 'Appointment not found.' });

    if (['completed', 'in_consultation'].includes(appointment.status)) {
      return res.status(422).json({ success: false, message: 'Cannot cancel a completed or active consultation.' });
    }

    db.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ? AND clinic_id = ?").run(req.params.id, req.clinicId);
    auditLog({
      clinicId: req.clinicId,
      userId: req.user.id,
      action: 'CANCEL_APPOINTMENT',
      entityType: 'appointment',
      entityId: req.params.id,
      ipAddress: req.ip,
    });

    res.json({ success: true, message: 'Appointment cancelled.' });
  } catch (err) { next(err); }
});

module.exports = router;
