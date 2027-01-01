'use strict';

/**
 * @file routes/appointments.js
 * @description Multi-tenant appointment management with state machine enforcement.
 * Status flow: booked -> checked_in -> in_triage -> ready_for_doctor -> in_consultation -> completed
 */

const express = require('express');
const { body, param, query, validationResult } = require('express-validator');
const { getDb } = require('../database/db');
const { generatePatientCode } = require('../database/schema');
const {
  authenticateToken,
  requireRole,
  requireTenant,
  requireClinicFeature,
  requireActiveSubscription,
  auditLog,
} = require('../middleware/auth');
const { clinicDate } = require('../utils/clinicTime');

const router = express.Router();

function attachTriageLockState(appointments, currentUserId) {
  return appointments.map((appointment) => {
    const expiresAt = Date.parse(appointment.triage_lock_expires_at || '');
    const triage_locked = Number.isFinite(expiresAt) && expiresAt > Date.now();
    const result = {
      ...appointment,
      triage_locked,
      triage_lock_owner: triage_locked ? (appointment.triage_lock_user_name || null) : null,
      triage_lock_owned_by_current_user: triage_locked && Number(appointment.triage_lock_user_id) === Number(currentUserId),
    };
    delete result.triage_lock_expires_at;
    delete result.triage_lock_user_name;
    return result;
  });
}
router.use(authenticateToken, requireTenant, requireClinicFeature('appointments'));

const APPOINTMENT_PAYMENT_JOIN = `
  LEFT JOIN (
    SELECT payment.clinic_id, payment.appointment_id,
      SUM(payment.amount - COALESCE(refund.refunded_amount, 0)) AS paid_amount
    FROM financial_records payment
    LEFT JOIN (
      SELECT clinic_id, refund_of_id, SUM(refund_amount) AS refunded_amount
      FROM financial_records WHERE is_refund = 1
      GROUP BY clinic_id, refund_of_id
    ) refund ON refund.clinic_id = payment.clinic_id AND refund.refund_of_id = payment.id
    WHERE payment.is_refund = 0 AND payment.appointment_id IS NOT NULL
    GROUP BY payment.clinic_id, payment.appointment_id
  ) appointment_payment ON appointment_payment.clinic_id = a.clinic_id AND appointment_payment.appointment_id = a.id
`;

const APPOINTMENT_PAYMENT_FIELDS = `
  COALESCE(appointment_payment.paid_amount, 0) AS paid_amount,
  MAX(COALESCE(a.service_fee, 0) - COALESCE(appointment_payment.paid_amount, 0), 0) AS remaining_balance,
  CASE
    WHEN COALESCE(a.service_fee, 0) <= 0 THEN 'not_required'
    WHEN COALESCE(appointment_payment.paid_amount, 0) >= a.service_fee THEN 'paid'
    WHEN COALESCE(appointment_payment.paid_amount, 0) > 0 THEN 'partial'
    ELSE 'unpaid'
  END AS payment_status
`;

const VALID_TRANSITIONS = {
  booked:           ['checked_in', 'cancelled'],
  checked_in:       ['in_triage', 'cancelled'],
  in_triage:        ['ready_for_doctor', 'cancelled'],
  ready_for_doctor: ['in_consultation', 'cancelled'],
  in_consultation:  ['completed'],
  completed:        [],
  cancelled:        [],
};
const TRANSITION_ROLES = {
  'booked:checked_in': ['receptionist', 'main_doctor'],
  'booked:cancelled': ['receptionist', 'main_doctor'],
  'checked_in:in_triage': ['assistant_doctor', 'main_doctor'],
  'in_triage:ready_for_doctor': ['assistant_doctor', 'main_doctor'],
  'ready_for_doctor:in_consultation': ['main_doctor'],
  'in_consultation:completed': ['main_doctor'],
  'checked_in:cancelled': ['receptionist', 'main_doctor'],
  'in_triage:cancelled': ['receptionist', 'main_doctor'],
  'ready_for_doctor:cancelled': ['receptionist', 'main_doctor'],
};

/**
 * @route GET /api/v1/appointments
 */
router.get('/', [
  query('date').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
  query('status').optional().isString().isIn(['booked', 'checked_in', 'in_triage', 'ready_for_doctor', 'in_consultation', 'completed', 'cancelled']),
  query('patient_id').optional().isInt().toInt(),
], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });
    const db = getDb();
    const { date, status, patient_id } = req.query;

    let sql = `
      SELECT a.*, p.full_name as patient_name, p.phone as patient_phone,
             ${APPOINTMENT_PAYMENT_FIELDS},
             u.full_name as booked_by_name,
              v.checked_in_at, v.triage_lock_user_id, v.triage_lock_expires_at, lock_owner.full_name AS triage_lock_user_name
      FROM appointments a
      JOIN patients p ON a.patient_id = p.id AND p.clinic_id = a.clinic_id
      LEFT JOIN users u ON a.booked_by = u.id AND u.clinic_id = a.clinic_id
      LEFT JOIN visits v ON v.appointment_id = a.id AND v.clinic_id = a.clinic_id
      LEFT JOIN users lock_owner ON lock_owner.id = v.triage_lock_user_id AND lock_owner.clinic_id = v.clinic_id
      ${APPOINTMENT_PAYMENT_JOIN}
      WHERE a.clinic_id = ?
    `;
    const params = [req.clinicId];

    if (date) { sql += ' AND a.appointment_date = ?'; params.push(date); }
    if (status) { sql += ' AND a.status = ?'; params.push(status); }
    if (patient_id) { sql += ' AND a.patient_id = ?'; params.push(patient_id); }

    sql += ' ORDER BY a.appointment_date ASC, CASE WHEN a.appointment_time IS NULL THEN 1 ELSE 0 END, a.appointment_time ASC, a.created_at ASC, a.id ASC';

    res.json({ success: true, data: attachTriageLockState(db.prepare(sql).all(...params), req.user.id) });
  } catch (err) { next(err); }
});

/**
 * @route GET /api/v1/appointments/today
 */
router.get('/today', (req, res, next) => {
  try {
    const db = getDb();
    const today = clinicDate(getDb(), req.clinicId);

    const appointments = db.prepare(`
      SELECT a.*, p.full_name as patient_name, p.phone as patient_phone, p.age,
             ${APPOINTMENT_PAYMENT_FIELDS},
             p.date_of_birth, u.full_name as booked_by_name,
              v.checked_in_at, v.triage_lock_user_id, v.triage_lock_expires_at, lock_owner.full_name AS triage_lock_user_name
      FROM appointments a
      JOIN patients p ON a.patient_id = p.id AND p.clinic_id = a.clinic_id
      LEFT JOIN users u ON a.booked_by = u.id AND u.clinic_id = a.clinic_id
      LEFT JOIN visits v ON v.appointment_id = a.id AND v.clinic_id = a.clinic_id
      LEFT JOIN users lock_owner ON lock_owner.id = v.triage_lock_user_id AND lock_owner.clinic_id = v.clinic_id
      ${APPOINTMENT_PAYMENT_JOIN}
      WHERE a.clinic_id = ? AND a.appointment_date = ? AND a.status != 'cancelled'
      ORDER BY CASE WHEN a.appointment_time IS NULL THEN 1 ELSE 0 END,
        a.appointment_time ASC, a.created_at ASC, a.id ASC
    `).all(req.clinicId, today);

    res.json({ success: true, data: attachTriageLockState(appointments, req.user.id) });
  } catch (err) { next(err); }
});

/**
 * @route GET /api/v1/appointments/queue
 */
router.get('/queue', (req, res, next) => {
  try {
    const db = getDb();
    const today = clinicDate(getDb(), req.clinicId);

    // Note: intentionally omit sensitive clinical/medical fields so reception can view queue safely
    const queue = db.prepare(`
      SELECT
        a.id as appointment_id, a.status, a.visit_type, a.appointment_time, a.service_fee,
        ${APPOINTMENT_PAYMENT_FIELDS},
        p.id as patient_id, p.full_name, p.age, p.phone,
        v.id as visit_id, v.triage_completed_at, v.checked_in_at,
        v.triage_lock_user_id, v.triage_lock_expires_at, lock_owner.full_name AS triage_lock_user_name
      FROM appointments a
      JOIN patients p ON a.patient_id = p.id AND p.clinic_id = a.clinic_id
      LEFT JOIN visits v ON v.appointment_id = a.id AND v.clinic_id = a.clinic_id
      LEFT JOIN users lock_owner ON lock_owner.id = v.triage_lock_user_id AND lock_owner.clinic_id = v.clinic_id
      ${APPOINTMENT_PAYMENT_JOIN}
      WHERE a.clinic_id = ? AND a.appointment_date = ? AND a.status NOT IN ('cancelled', 'booked')
      ORDER BY CASE WHEN a.appointment_time IS NULL THEN 1 ELSE 0 END,
        a.appointment_time ASC, a.created_at ASC, a.id ASC
    `).all(req.clinicId, today);

    res.json({ success: true, data: attachTriageLockState(queue, req.user.id) });
  } catch (err) { next(err); }
});

/**
 * @route POST /api/v1/appointments
 */
router.post('/', requireRole('receptionist', 'main_doctor'), requireActiveSubscription, [
  body('patient_id').optional({ values: 'falsy' }).isInt({ min: 1 }).toInt().withMessage('Choose a valid existing patient.'),
  body('new_patient').optional({ values: 'falsy' }).isObject().withMessage('New patient details must be provided as an object.'),
  body('new_patient.full_name').if((_value, { req }) => req.body?.new_patient !== undefined)
    .isString().withMessage('Enter the patient name.')
    .bail().trim().isLength({ min: 2, max: 200 }).withMessage('Patient name must be between 2 and 200 characters.'),
  body('new_patient.phone').optional({ values: 'falsy' }).isString().bail().trim().isLength({ max: 50 })
    .withMessage('Phone number must be 50 characters or fewer.'),
  body('visit_type').isIn(['new_consultation', 'follow_up', 'pregnancy_check', 'ultrasound_only']),
  body('appointment_date').matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('Valid YYYY-MM-DD date required'),
      body('appointment_time').custom((value) => (
        value === undefined || value === null || value === '' ||
        (typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value))
      )).withMessage('Enter a valid appointment time, or leave it blank to book without a time.'),
  body('service_fee').optional({ values: 'falsy' }).isFloat({ min: 0 }).toFloat(),
  body('notes').optional({ values: 'falsy' }).isString().bail().isLength({ max: 1000 }).withMessage('Appointment notes must be 1000 characters or fewer.'),
], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, message: errors.array()[0].msg, errors: errors.array() });

    const hasPatientId = req.body.patient_id !== undefined && req.body.patient_id !== null && req.body.patient_id !== '';
    const hasNewPatient = req.body.new_patient !== undefined && req.body.new_patient !== null;
    if (hasPatientId === hasNewPatient) {
      return res.status(400).json({ success: false, message: 'Choose an existing patient or enter new patient details.' });
    }

    const db = getDb();
    const { patient_id, new_patient: newPatientInput, visit_type, appointment_date, service_fee, notes } = req.body;
    const appointmentTime = typeof req.body.appointment_time === 'string' && req.body.appointment_time.trim()
      ? req.body.appointment_time.trim()
      : null;

    const booked = db.transaction(() => {
      let patientId = Number(patient_id) || null;
      let patientCode = null;
      let patientCreated = false;
      if (newPatientInput) {
        const maxPatients = Number(req.user.max_patients) || 0;
        const patientCount = db.prepare('SELECT COUNT(*) AS count FROM patients WHERE clinic_id = ?').get(req.clinicId).count;
        if (maxPatients > 0 && patientCount >= maxPatients) {
          return { limitReached: true, patientCount, maxPatients };
        }
        const fullName = newPatientInput.full_name.trim();
        const phone = typeof newPatientInput.phone === 'string' ? newPatientInput.phone.trim() : '';
        patientCode = generatePatientCode(db, req.clinicId);
        const createdPatient = db.prepare(`
          INSERT INTO patients (clinic_id, patient_code, full_name, phone)
          VALUES (?, ?, ?, ?)
        `).run(req.clinicId, patientCode, fullName, phone);
        patientId = Number(createdPatient.lastInsertRowid);
        patientCreated = true;
      } else {
        const patient = db.prepare('SELECT id, patient_code FROM patients WHERE id = ? AND clinic_id = ?').get(patientId, req.clinicId);
        if (!patient) return { patientNotFound: true };
        patientCode = patient.patient_code;
      }

      const result = db.prepare(`
        INSERT INTO appointments (clinic_id, patient_id, visit_type, appointment_date, appointment_time, service_fee, notes, booked_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(req.clinicId, patientId, visit_type, appointment_date, appointmentTime, Number(service_fee) || 0, notes?.trim() || null, req.user.id);
      return { appointmentId: Number(result.lastInsertRowid), patientId, patientCode, patientCreated };
    }).immediate();

    if (booked.limitReached) {
      return res.status(402).json({
        success: false,
        code: 'PLAN_LIMIT_REACHED',
        message: 'Patient limit reached for your current plan. Upgrade your plan to add more patients.',
        data: { current_count: booked.patientCount, max_patients: booked.maxPatients },
      });
    }
    if (booked.patientNotFound) return res.status(404).json({ success: false, message: 'Patient not found in this clinic.' });

    if (booked.patientCreated) {
      auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'CREATE', entityType: 'patients', entityId: booked.patientId, details: 'Patient record created while booking an appointment.', ipAddress: req.ip });
    }

    const appointment = db.prepare(`
      SELECT a.*, p.patient_code, p.full_name as patient_name
      FROM appointments a JOIN patients p ON a.patient_id = p.id AND p.clinic_id = a.clinic_id
      WHERE a.id = ? AND a.clinic_id = ? AND a.patient_id = ?
    `).get(booked.appointmentId, req.clinicId, booked.patientId);

    auditLog({
      clinicId: req.clinicId,
      userId: req.user.id,
      action: 'CREATE_APPOINTMENT',
      entityType: 'appointment',
      entityId: booked.appointmentId,
      ipAddress: req.ip,
    });

    res.status(201).json({ success: true, message: 'Appointment booked.', data: { ...appointment, patient_created: booked.patientCreated } });
  } catch (err) { next(err); }
});

/**
 * Idempotently repairs/opens a checked-in appointment that has no linked visit.
 * This keeps the doctor queue usable for older or partially migrated records.
 */
router.post('/:id/ensure-visit', requireRole('assistant_doctor', 'main_doctor', 'receptionist'), requireActiveSubscription, (req, res, next) => {
  try {
    const appointmentId = Number(req.params.id);
    if (!Number.isSafeInteger(appointmentId) || appointmentId < 1) {
      return res.status(400).json({ success: false, message: 'A valid appointment is required.' });
    }
    const db = getDb();
    const appointment = db.prepare('SELECT * FROM appointments WHERE id = ? AND clinic_id = ?').get(appointmentId, req.clinicId);
    if (!appointment) return res.status(404).json({ success: false, message: 'Appointment not found in this clinic.' });
    if (!['checked_in', 'in_triage', 'ready_for_doctor', 'in_consultation'].includes(appointment.status)) {
      return res.status(422).json({ success: false, message: 'Check the patient in at reception before opening the visit.' });
    }

    const ensuredVisit = db.transaction(() => {
      const existing = db.prepare('SELECT id FROM visits WHERE appointment_id = ? AND clinic_id = ? ORDER BY id LIMIT 1').get(appointmentId, req.clinicId);
      if (existing) return { id: existing.id, created: false };
      const result = db.prepare(`
        INSERT INTO visits (clinic_id, appointment_id, patient_id, visit_date, status, checked_in_at)
        VALUES (?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      `).run(req.clinicId, appointmentId, appointment.patient_id, clinicDate(db, req.clinicId), appointment.status);
      return { id: result.lastInsertRowid, created: true };
    })();
    if (!ensuredVisit?.id) return res.status(409).json({ success: false, message: 'The visit state changed. Refresh the patient list and try again.' });
    if (ensuredVisit.created) {
      auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'RESTORE_APPOINTMENT_VISIT_LINK', entityType: 'visit', entityId: ensuredVisit.id, ipAddress: req.ip });
    }

    res.json({ success: true, data: { visit_id: ensuredVisit.id, appointment_id: appointmentId } });
  } catch (err) { next(err); }
});

/**
 * @route PUT /api/v1/appointments/:id/visit-type
 * @desc Correct the visit category without changing its fee, payments, or medical record.
 */
router.put('/:id/visit-type', requireActiveSubscription, requireRole('assistant_doctor', 'main_doctor'), [
  param('id').isInt().toInt(),
  body('visit_type').isIn(['new_consultation', 'follow_up', 'pregnancy_check', 'ultrasound_only']),
], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, message: 'Choose a valid visit type.', errors: errors.array() });

    const db = getDb();
    const appointment = db.prepare('SELECT id, status, visit_type FROM appointments WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
    if (!appointment) return res.status(404).json({ success: false, message: 'Appointment not found.' });
    if (['completed', 'cancelled'].includes(appointment.status)) {
      return res.status(422).json({ success: false, message: 'The visit type cannot be changed after the appointment is completed or cancelled.' });
    }
    db.prepare('UPDATE appointments SET visit_type = ? WHERE id = ? AND clinic_id = ?').run(req.body.visit_type, appointment.id, req.clinicId);
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'UPDATE_VISIT_TYPE', entityType: 'appointment', entityId: appointment.id, details: JSON.stringify({ from: appointment.visit_type, to: req.body.visit_type }), ipAddress: req.ip });
    const updated = db.prepare('SELECT id, patient_id, visit_type, appointment_date, appointment_time, status, service_fee FROM appointments WHERE id = ? AND clinic_id = ?').get(appointment.id, req.clinicId);
    return res.json({ success: true, data: updated });
  } catch (err) { return next(err); }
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

    const allowedRoles = TRANSITION_ROLES[`${appointment.status}:${newStatus}`] || [];
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ success: false, message: 'Your role cannot perform this appointment status transition.' });
    }

    if (['in_triage', 'ready_for_doctor'].includes(newStatus) && ['assistant_doctor', 'receptionist'].includes(req.user.role)) {
      const clinicRow = db.prepare('SELECT triage_settings_json FROM clinics WHERE id = ?').get(req.clinicId);
      let settings = {};
      try { settings = JSON.parse(clinicRow?.triage_settings_json || '{}'); } catch { settings = {}; }
      const allowedUserIds = Array.isArray(settings.allowed_user_ids) ? settings.allowed_user_ids.map(Number) : null;
      const isAllowed = allowedUserIds !== null
        ? allowedUserIds.includes(Number(req.user.id))
        : (req.user.role === 'assistant_doctor' || settings.reception_can_perform === true);
      if (!isAllowed) {
        return res.status(403).json({ success: false, message: 'Your clinic administrator has not assigned initial-examination access to your account.' });
      }
      const linkedVisit = db.prepare('SELECT id, triage_lock_user_id, triage_lock_expires_at FROM visits WHERE appointment_id = ? AND clinic_id = ?').get(apptId, req.clinicId);
      if (linkedVisit) {
        const lockExpiresAt = Date.parse(linkedVisit.triage_lock_expires_at || '');
        if (Number.isFinite(lockExpiresAt) && lockExpiresAt > Date.now() && Number(linkedVisit.triage_lock_user_id) !== Number(req.user.id)) {
          return res.status(409).json({
            success: false,
            code: 'TRIAGE_LOCKED',
            message: 'This visit is currently being edited by another clinic user. Try again after they finish.',
          });
        }
      }
    }

    const today = clinicDate(db, req.clinicId);

    db.transaction(() => {
      const apptUpdate = db.prepare('UPDATE appointments SET status = ? WHERE id = ? AND clinic_id = ? AND status = ?')
        .run(newStatus, apptId, req.clinicId, appointment.status);
      if (apptUpdate.changes !== 1) {
        const conflict = new Error('Appointment status changed concurrently. Refresh and try again.');
        conflict.statusCode = 409;
        throw conflict;
      }

      if (newStatus === 'checked_in') {
        const existingVisit = db.prepare('SELECT id FROM visits WHERE appointment_id = ? AND clinic_id = ?').get(apptId, req.clinicId);
        if (!existingVisit) {
          db.prepare(`
            INSERT INTO visits (clinic_id, appointment_id, patient_id, visit_date, status, checked_in_at)
            VALUES (?, ?, ?, ?, 'checked_in', strftime('%Y-%m-%dT%H:%M:%fZ','now'))
          `).run(req.clinicId, apptId, appointment.patient_id, today);
        } else {
          db.prepare(`UPDATE visits SET status = 'checked_in', checked_in_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE appointment_id = ? AND clinic_id = ?`).run(apptId, req.clinicId);
        }
      } else if (newStatus === 'cancelled') {
        db.prepare("UPDATE visits SET status = 'cancelled' WHERE appointment_id = ? AND clinic_id = ? AND status != 'completed'").run(apptId, req.clinicId);
      } else {
        db.prepare('UPDATE visits SET status = ? WHERE appointment_id = ? AND clinic_id = ?').run(newStatus, apptId, req.clinicId);
      }
    }).immediate();

    const updated = db.prepare(`
      SELECT a.*, p.full_name as patient_name, v.checked_in_at
      FROM appointments a
      JOIN patients p ON a.patient_id = p.id AND p.clinic_id = a.clinic_id
      LEFT JOIN visits v ON v.appointment_id = a.id AND v.clinic_id = a.clinic_id
      WHERE a.id = ? AND a.clinic_id = ?
    `).get(apptId, req.clinicId);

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
router.delete('/:id', requireRole('receptionist', 'main_doctor'), requireActiveSubscription, [param('id').isInt().toInt()], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });
    const db = getDb();
    const appointment = db.prepare('SELECT * FROM appointments WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
    if (!appointment) return res.status(404).json({ success: false, message: 'Appointment not found.' });

    if (!['booked', 'checked_in', 'in_triage', 'ready_for_doctor'].includes(appointment.status)) {
      return res.status(422).json({ success: false, message: 'Appointments can be cancelled only before consultation starts.' });
    }

    db.transaction(() => {
      const cancelResult = db.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ? AND clinic_id = ? AND status IN ('booked','checked_in','in_triage','ready_for_doctor')")
        .run(req.params.id, req.clinicId);
      if (cancelResult.changes !== 1) {
        const conflict = new Error('Appointment status changed concurrently. Refresh and try again.');
        conflict.statusCode = 409;
        throw conflict;
      }
      db.prepare("UPDATE visits SET status = 'cancelled' WHERE appointment_id = ? AND clinic_id = ? AND status != 'completed'").run(req.params.id, req.clinicId);
    }).immediate();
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
