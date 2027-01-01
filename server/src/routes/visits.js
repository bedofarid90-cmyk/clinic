'use strict';

/**
 * @file routes/visits.js
 * @description Multi-tenant visit management - triage data entry and queue views.
 */

const express = require('express');
const { param, validationResult } = require('express-validator');
const { getDb } = require('../database/db');
const {
  authenticateToken,
  requireRole,
  requireTenant,
  requireClinicFeature,
  requireActiveSubscription,
  auditLog,
} = require('../middleware/auth');
const { calculateEDD, calculateGestationalAge } = require('../utils/pregnancy');
const { clinicDate } = require('../utils/clinicTime');
const { canonicalAssistantLabName, normalizeAssistantLabMap, parseAssistantLabTests } = require('../utils/assistantLabTests');
const { calculateAgeOnDate } = require('../utils/patientAge');
const { attachPrescriptionItems } = require('../utils/prescriptionItems');

const router = express.Router();

function requireTriageAssignment(req, res, next) {
  if (req.user?.role === 'main_doctor') return next();
  if (!['assistant_doctor', 'receptionist'].includes(req.user?.role))
    return res.status(403).json({ success: false, message: 'Your account is not allowed to perform the initial examination.' });
  try {
    const row = getDb().prepare('SELECT triage_settings_json FROM clinics WHERE id = ?').get(req.clinicId);
    let settings = {};
    try { settings = JSON.parse(row?.triage_settings_json || '{}'); } catch { /* Keep reception disabled for malformed or legacy settings. */ }
    const allowedUserIds = Array.isArray(settings.allowed_user_ids) ? settings.allowed_user_ids.map(Number) : null;
    if (allowedUserIds !== null) {
      if (allowedUserIds.includes(Number(req.user.id))) return next();
      return res.status(403).json({ success: false, message: 'Your clinic administrator has not assigned initial-examination access to your account.' });
    }
    if (req.user.role === 'assistant_doctor') return next();
    // Backward compatibility only when allowed_user_ids is null (legacy clinics).
    if (req.user.role === 'receptionist' && settings.reception_can_perform === true) return next();
    return res.status(403).json({ success: false, message: 'Your clinic administrator has not assigned initial-examination access to your account.' });
  } catch (err) { return next(err); }
}

function requireReceptionInitialExamEnabled(req, res, next) {
  if (req.user?.role !== 'receptionist') return next();
  try {
    const row = getDb().prepare('SELECT triage_settings_json FROM clinics WHERE id = ?').get(req.clinicId);
    const settings = JSON.parse(row?.triage_settings_json || '{}');
    const allowedUserIds = Array.isArray(settings.allowed_user_ids) ? settings.allowed_user_ids.map(Number) : null;
    if (allowedUserIds !== null) {
      if (allowedUserIds.includes(Number(req.user.id))) return next();
    } else if (settings.reception_can_perform === true) {
      return next();
    }
    return res.status(403).json({ success: false, message: 'The clinic owner has not enabled initial examinations for reception.' });
  } catch (err) { return next(err); }
}

function attachRequestedLabs(visit, currentUserId) {
  if (!visit) return visit;
  const safeVisit = { ...visit };
  const lockExpiresAt = Date.parse(visit.triage_lock_expires_at || '');
  safeVisit.triage_locked = Number.isFinite(lockExpiresAt) && lockExpiresAt > Date.now();
  safeVisit.triage_lock_owner = safeVisit.triage_locked ? (visit.triage_lock_user_name || null) : null;
  safeVisit.triage_lock_owned_by_current_user = safeVisit.triage_locked && Number(visit.triage_lock_user_id) === Number(currentUserId);
  delete safeVisit.triage_lock_user_id;
  delete safeVisit.triage_lock_user_name;
  delete safeVisit.triage_lock_token;
  delete safeVisit.triage_lock_expires_at;
  let requested_labs = [];
  try { requested_labs = visit.requested_labs_json ? JSON.parse(visit.requested_labs_json) : []; } catch { requested_labs = []; }
  let lab_results = {};
  try { lab_results = visit.lab_results_json ? JSON.parse(visit.lab_results_json) : {}; } catch { lab_results = {}; }
  let lab_result_dates = {};
  try { lab_result_dates = visit.lab_result_dates_json ? JSON.parse(visit.lab_result_dates_json) : {}; } catch { lab_result_dates = {}; }
  return {
    ...safeVisit,
    requested_labs: Array.isArray(requested_labs) ? [...new Set(requested_labs.map(canonicalAssistantLabName))] : [],
    lab_results: normalizeAssistantLabMap(lab_results),
    lab_result_dates: normalizeAssistantLabMap(lab_result_dates),
    other_lab_results: visit.other_lab_results || '',
  };
}

function isValidTriageLockToken(value) {
  return typeof value === 'string' && value.length >= 32 && value.length <= 80 && !/[\u0000-\u001f]/.test(value);
}

function sendTriageLockConflict(res) {
  return res.status(409).json({
    success: false,
    code: 'TRIAGE_LOCKED',
    message: 'This visit is currently being edited by another clinic user. Try again after they finish.',
  });
}
// Queue and visit access must remain available when the owner hides the optional
// triage workflow. Feature checks are applied only to triage mutations below.
router.use(authenticateToken, requireTenant);

/**
 * @route GET /api/v1/visits/queue/triage
 * @access assistant_doctor, main_doctor
 */
router.get('/queue/triage', requireClinicFeature('appointments'), requireRole('assistant_doctor', 'main_doctor', 'receptionist'), requireReceptionInitialExamEnabled, (req, res, next) => {
  try {
    const db = getDb();
    const today = clinicDate(getDb(), req.clinicId);

    const queue = db.prepare(`
      SELECT
        v.*, v.id as visit_id, a.visit_type, a.appointment_time, a.service_fee,
        lock_owner.full_name AS triage_lock_user_name,
        p.full_name, p.patient_code, p.age, p.phone, p.secondary_phone, p.address, p.date_of_birth
      FROM visits v
      LEFT JOIN appointments a ON v.appointment_id = a.id AND a.clinic_id = v.clinic_id
      JOIN patients p ON v.patient_id = p.id AND p.clinic_id = v.clinic_id
      LEFT JOIN users lock_owner ON lock_owner.id = v.triage_lock_user_id AND lock_owner.clinic_id = v.clinic_id
      WHERE v.clinic_id = ? AND v.visit_date = ? AND v.status IN ('checked_in', 'in_triage')
      ORDER BY CASE WHEN a.appointment_time IS NULL THEN 1 ELSE 0 END, a.appointment_time ASC, a.created_at ASC, a.id ASC
    `).all(req.clinicId, today);

    res.json({ success: true, data: queue.map((visit) => attachRequestedLabs(visit, req.user.id)) });
  } catch (err) { next(err); }
});

/**
 * @route GET /api/v1/visits/queue/doctor
 * @access main_doctor
 */
router.get('/queue/doctor', requireClinicFeature('appointments'), requireRole('main_doctor'), (req, res, next) => {
  try {
    const db = getDb();
    const today = clinicDate(getDb(), req.clinicId);

    const queue = db.prepare(`
      SELECT
        v.*, v.id as visit_id, a.visit_type, a.appointment_time, a.service_fee,
        lock_owner.full_name AS triage_lock_user_name,
        p.full_name, p.patient_code, p.age, p.phone, p.secondary_phone, p.address, p.date_of_birth
      FROM visits v
      LEFT JOIN appointments a ON v.appointment_id = a.id AND a.clinic_id = v.clinic_id
      JOIN patients p ON v.patient_id = p.id AND p.clinic_id = v.clinic_id
      LEFT JOIN users lock_owner ON lock_owner.id = v.triage_lock_user_id AND lock_owner.clinic_id = v.clinic_id
      WHERE v.clinic_id = ? AND v.visit_date = ? AND v.status IN ('ready_for_doctor', 'in_consultation')
      ORDER BY CASE WHEN a.appointment_time IS NULL THEN 1 ELSE 0 END,
        a.appointment_time ASC, a.created_at ASC, a.id ASC
    `).all(req.clinicId, today);

    res.json({ success: true, data: queue.map((visit) => attachRequestedLabs(visit, req.user.id)) });
  } catch (err) { next(err); }
});

/**
 * @route GET /api/v1/visits/queue/today
 * @desc Shared appointment and waiting list for both clinic doctors.
 */
router.get('/queue/today', requireRole('assistant_doctor', 'main_doctor', 'receptionist'), requireReceptionInitialExamEnabled, (req, res, next) => {
  try {
    const db = getDb();
    const today = clinicDate(db, req.clinicId);
    const patients = db.prepare(`
      SELECT a.id AS appointment_id, a.appointment_date, a.appointment_time,
             a.visit_type, a.service_fee, a.status AS appointment_status,
             p.id AS patient_id, p.patient_code, p.full_name, p.age, p.date_of_birth,
             p.phone, p.secondary_phone,
             v.id AS visit_id, v.status AS visit_status, v.checked_in_at,
             v.chief_complaint, v.triage_completed_at, v.bp_systolic, v.bp_diastolic,
             v.weight_kg, v.pulse_bpm, v.temperature_celsius, v.lmp_date,
             v.gravida, v.para, v.para_first, v.para_second, v.abortions, v.ectopic_pregnancies,
             v.living_children, v.living_children_male, v.living_children_female, v.past_surgeries,
             v.chronic_conditions, v.allergies, v.current_medications, v.triage_notes,
             v.last_delivery_date, v.last_delivery_interval, v.last_delivery_unit, v.last_delivery_type, v.last_delivery_cs_count,
             v.requested_labs_json, v.other_lab_requested, v.triage_lock_user_id, v.triage_lock_expires_at,
             lock_owner.full_name AS triage_lock_user_name,
             v.lab_results_json, v.lab_result_dates_json, v.other_lab_results,
             v.hsg_notes, v.lap_notes, p.address
      FROM appointments a
      JOIN patients p ON p.id = a.patient_id AND p.clinic_id = a.clinic_id
      LEFT JOIN visits v ON v.appointment_id = a.id AND v.clinic_id = a.clinic_id
      LEFT JOIN users lock_owner ON lock_owner.id = v.triage_lock_user_id AND lock_owner.clinic_id = v.clinic_id
      WHERE a.clinic_id = ? AND a.appointment_date = ? AND a.status != 'cancelled'
      ORDER BY CASE WHEN a.appointment_time IS NULL THEN 1 ELSE 0 END,
        a.appointment_time ASC, a.created_at ASC, a.id ASC
    `).all(req.clinicId, today);
    res.json({ success: true, data: patients.map((visit) => attachRequestedLabs(visit, req.user.id)) });
  } catch (err) { next(err); }
});

/**
 * @route GET /api/v1/visits/:id
 * @access assistant_doctor, main_doctor (receptionists cannot access medical visit details)
 */
router.get('/:id', requireRole('assistant_doctor', 'main_doctor', 'receptionist'), requireReceptionInitialExamEnabled, [param('id').isInt().toInt()], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });
    const db = getDb();

    const visit = db.prepare(`
      SELECT v.*, v.id as visit_id, a.visit_type, a.appointment_time, a.service_fee,
             lock_owner.full_name AS triage_lock_user_name,
             p.full_name, p.patient_code, p.age, p.phone, p.address, p.date_of_birth,
             p.emergency_contact_name, p.emergency_contact_phone
      FROM visits v
      LEFT JOIN appointments a ON v.appointment_id = a.id AND a.clinic_id = v.clinic_id
      JOIN patients p ON v.patient_id = p.id AND p.clinic_id = v.clinic_id
      LEFT JOIN users lock_owner ON lock_owner.id = v.triage_lock_user_id AND lock_owner.clinic_id = v.clinic_id
      WHERE v.id = ? AND v.clinic_id = ?
    `).get(req.params.id, req.clinicId);

    if (!visit) return res.status(404).json({ success: false, message: 'Visit not found.' });

    if (req.user.role === 'receptionist' && !['checked_in', 'in_triage', 'ready_for_doctor', 'in_consultation'].includes(visit.status)) {
      return res.status(403).json({ success: false, message: 'Receptionists can only view active initial-examination visits.' });
    }

    const consultation = req.user.role === 'receptionist' ? null : db.prepare(`
      SELECT c.*, u.full_name as doctor_name
      FROM consultations c
      LEFT JOIN users u ON c.doctor_id = u.id AND u.clinic_id = c.clinic_id
      WHERE c.visit_id = ? AND c.clinic_id = ?
    `).get(req.params.id, req.clinicId);

    let prescriptions = [];
    if (consultation) {
      try { consultation.obgyn_data = consultation.obgyn_data_json ? JSON.parse(consultation.obgyn_data_json) : null; }
      catch { consultation.obgyn_data = null; }
      const rxList = db.prepare('SELECT * FROM prescriptions WHERE consultation_id = ? AND clinic_id = ? ORDER BY prescribed_at DESC').all(consultation.id, req.clinicId);
      prescriptions = attachPrescriptionItems(db, rxList);
    }

    const attachments = req.user.role === 'receptionist' ? [] : db.prepare('SELECT * FROM ultrasound_attachments WHERE visit_id = ? AND clinic_id = ? ORDER BY uploaded_at DESC').all(req.params.id, req.clinicId);

    res.json({
      success: true,
      data: {
        ...attachRequestedLabs(visit, req.user.id),
        consultation: consultation ? { ...consultation, prescriptions } : null,
        attachments,
      },
    });
  } catch (err) { next(err); }
});

/**
 * @route POST /api/v1/visits/:id/triage-lock
 * @desc Acquire or renew the exclusive initial-examination lease for a visit.
 */
router.post(
  '/:id/triage-lock',
  requireActiveSubscription,
  requireClinicFeature('triage'),
  [param('id').isInt().toInt()],
  requireRole('assistant_doctor', 'main_doctor', 'receptionist'),
  requireTriageAssignment,
  (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });
      const token = req.body?.lock_token;
      if (!isValidTriageLockToken(token)) {
        return res.status(400).json({ success: false, message: 'A valid initial-examination lock token is required.' });
      }
      const db = getDb();
      const visit = db.prepare('SELECT id, status FROM visits WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
      if (!visit) return res.status(404).json({ success: false, message: 'Visit not found.' });
      if (!['checked_in', 'in_triage', 'ready_for_doctor', 'in_consultation'].includes(visit.status)) {
        return res.status(422).json({ success: false, message: `The initial examination cannot be opened while the visit is ${visit.status}.` });
      }

      const result = db.prepare(`
        UPDATE visits
        SET triage_lock_user_id = ?, triage_lock_token = ?,
            triage_lock_expires_at = strftime('%Y-%m-%dT%H:%M:%fZ','now','+2 minutes')
        WHERE id = ? AND clinic_id = ? AND status IN ('checked_in', 'in_triage', 'ready_for_doctor', 'in_consultation')
          AND (triage_lock_expires_at IS NULL
            OR triage_lock_expires_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now')
            OR (triage_lock_user_id = ? AND triage_lock_token = ?))
      `).run(req.user.id, token, req.params.id, req.clinicId, req.user.id, token);
      if (result.changes !== 1) return sendTriageLockConflict(res);

      const lock = db.prepare('SELECT triage_lock_expires_at FROM visits WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
      return res.json({ success: true, data: { visit_id: Number(req.params.id), expires_at: lock.triage_lock_expires_at } });
    } catch (err) { return next(err); }
  }
);

/**
 * @route DELETE /api/v1/visits/:id/triage-lock
 * @desc Release only the caller's own initial-examination lease.
 */
router.delete(
  '/:id/triage-lock',
  requireActiveSubscription,
  requireClinicFeature('triage'),
  [param('id').isInt().toInt()],
  requireRole('assistant_doctor', 'main_doctor', 'receptionist'),
  requireTriageAssignment,
  (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });
      const token = req.body?.lock_token;
      if (!isValidTriageLockToken(token)) {
        return res.status(400).json({ success: false, message: 'A valid initial-examination lock token is required.' });
      }
      getDb().prepare(`
        UPDATE visits
        SET triage_lock_user_id = NULL, triage_lock_token = NULL, triage_lock_expires_at = NULL
        WHERE id = ? AND clinic_id = ? AND triage_lock_user_id = ? AND triage_lock_token = ?
      `).run(req.params.id, req.clinicId, req.user.id, token);
      return res.json({ success: true });
    } catch (err) { return next(err); }
  }
);

/**
 * @route PUT /api/v1/visits/:id/triage
 * @access assistant_doctor, main_doctor
 */
router.put(
  '/:id/triage',
  requireActiveSubscription,
  requireClinicFeature('triage'),
  [param('id').isInt().toInt()],
  requireRole('assistant_doctor', 'main_doctor', 'receptionist'),
  requireTriageAssignment,
  (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });
      const db = getDb();
      const visit = db.prepare('SELECT * FROM visits WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
      if (!visit) return res.status(404).json({ success: false, message: 'Visit not found.' });
      if (!['checked_in', 'in_triage', 'ready_for_doctor', 'in_consultation'].includes(visit.status)) {
        return res.status(422).json({ success: false, message: `The initial examination cannot be changed while the visit is ${visit.status}.` });
      }
      const triageLockToken = req.body?.triage_lock_token;
      if (!isValidTriageLockToken(triageLockToken)) return sendTriageLockConflict(res);
      const ownsActiveLock = db.prepare(`
        SELECT 1 FROM visits
        WHERE id = ? AND clinic_id = ? AND triage_lock_user_id = ? AND triage_lock_token = ?
          AND triage_lock_expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')
      `).get(req.params.id, req.clinicId, req.user.id, triageLockToken);
      if (!ownsActiveLock) return sendTriageLockConflict(res);

      const {
        chief_complaint, bp_systolic, bp_diastolic, weight_kg, pulse_bpm, temperature_celsius,
        lmp_date, last_delivery_date, requested_labs, other_lab_requested, lab_results, lab_result_dates, other_lab_results,
        hsg_notes, lap_notes,
        gravida, para, para_first, para_second, abortions, ectopic_pregnancies,
        living_children, living_children_male, living_children_female,
        last_delivery_interval, last_delivery_unit, last_delivery_type, last_delivery_cs_count,
        patient_age, patient_date_of_birth, age_source,
        past_surgeries, chronic_conditions, allergies, current_medications, triage_notes,
        mark_ready,
      } = req.body;

      const numericRanges = {
        bp_systolic: [40, 300, false], bp_diastolic: [20, 200, false], weight_kg: [0.5, 500, false],
        pulse_bpm: [20, 250, true], temperature_celsius: [30, 45, false],
        gravida: [0, 30, true], para: [0, 30, true], para_first: [0, 30, true], para_second: [0, 30, true],
        abortions: [0, 30, true], ectopic_pregnancies: [0, 30, true], living_children: [0, 30, true],
        living_children_male: [0, 30, true], living_children_female: [0, 30, true],
        last_delivery_interval: [0, 120, false], last_delivery_cs_count: [1, 30, true],
      };
      for (const [field, [min, max, integer]] of Object.entries(numericRanges)) {
        const value = req.body[field];
        if (value === undefined || value === null || value === '') continue;
        if (typeof value !== 'number' && typeof value !== 'string') {
          return res.status(400).json({ success: false, message: `Invalid ${field}; expected ${integer ? 'an integer' : 'a number'} from ${min} to ${max}.` });
        }
        if (typeof value === 'string' && !value.trim()) continue;
        const number = Number(value);
        if (!Number.isFinite(number) || number < min || number > max || (integer && !Number.isInteger(number))) {
          return res.status(400).json({ success: false, message: `Invalid ${field}; expected ${integer ? 'an integer' : 'a number'} from ${min} to ${max}.` });
        }
      }
      const hasLastDeliveryInterval = last_delivery_interval !== undefined && last_delivery_interval !== null && last_delivery_interval !== '';
      if (last_delivery_unit !== undefined && last_delivery_unit !== '' && !['M', 'Y'].includes(last_delivery_unit)) {
        return res.status(400).json({ success: false, message: 'last_delivery_unit must be M (months) or Y (years).' });
      }
      if (mark_ready === true && hasLastDeliveryInterval && !['M', 'Y'].includes(last_delivery_unit)) {
        return res.status(400).json({ success: false, message: 'Choose whether LD is measured in months (M) or years (Y).' });
      }
      if (last_delivery_type !== undefined && last_delivery_type !== null && last_delivery_type !== '' && !['N', 'CS', 'VBAC'].includes(last_delivery_type)) {
        return res.status(400).json({ success: false, message: 'Choose a valid last-delivery type.' });
      }
      const clinicTriageRow = db.prepare('SELECT triage_settings_json FROM clinics WHERE id = ?').get(req.clinicId);
      let deliveryIntervalVisible = true;
      try {
        const triageSettings = JSON.parse(clinicTriageRow?.triage_settings_json || '{}');
        if (Array.isArray(triageSettings.visible_fields)) deliveryIntervalVisible = triageSettings.visible_fields.includes('delivery_interval');
      } catch { /* Keep the current default-visible behavior for malformed legacy settings. */ }
      const effectiveCesareanCount = last_delivery_cs_count === undefined
        ? visit.last_delivery_cs_count
        : (last_delivery_cs_count === '' || last_delivery_cs_count === null ? null : Number(last_delivery_cs_count));
      const effectiveDeliveryType = last_delivery_type === undefined ? visit.last_delivery_type : (last_delivery_type || null);
      if (deliveryIntervalVisible && effectiveDeliveryType === 'CS'
        && (!Number.isInteger(effectiveCesareanCount) || effectiveCesareanCount < 1 || effectiveCesareanCount > 30)) {
        return res.status(400).json({ success: false, message: 'Enter the number of previous cesarean deliveries (1-30).' });
      }
      const validBloodTypes = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
      if (mark_ready === true && hasLastDeliveryInterval && !last_delivery_type) {
        return res.status(400).json({ success: false, message: 'Choose the last-delivery type before entering its interval.' });
      }
      const textLimits = {
        chief_complaint: 2000, past_surgeries: 4000, chronic_conditions: 4000,
        allergies: 4000, current_medications: 4000, triage_notes: 4000,
      };
      for (const [field, maxLength] of Object.entries(textLimits)) {
        const value = req.body[field];
        if (value !== undefined && value !== null && (typeof value !== 'string' || value.length > maxLength)) {
          return res.status(400).json({ success: false, message: `${field} must be text no longer than ${maxLength} characters.` });
        }
      }
      if (mark_ready !== undefined && typeof mark_ready !== 'boolean') {
        return res.status(400).json({ success: false, message: 'mark_ready must be a boolean.' });
      }
      const configuredLabsRow = db.prepare('SELECT assistant_lab_tests_json FROM clinics WHERE id = ?').get(req.clinicId);
      const allowedRequestedLabs = new Set(parseAssistantLabTests(configuredLabsRow?.assistant_lab_tests_json));
      if (requested_labs !== undefined && (!Array.isArray(requested_labs) || requested_labs.length > allowedRequestedLabs.size || requested_labs.some((lab) => typeof lab !== 'string' || !allowedRequestedLabs.has(canonicalAssistantLabName(lab))))) {
        return res.status(400).json({ success: false, message: 'requested_labs must match the tests configured for this clinic.' });
      }
      if (other_lab_requested !== undefined && (typeof other_lab_requested !== 'string' || other_lab_requested.length > 2000)) {
        return res.status(400).json({ success: false, message: 'other_lab_requested must be text no longer than 2000 characters.' });
      }
      if (lab_results !== undefined && (!lab_results || typeof lab_results !== 'object' || Array.isArray(lab_results))) {
        return res.status(400).json({ success: false, message: 'lab_results must be an object mapping test names to result text.' });
      }
      if (lab_results !== undefined && (Object.keys(lab_results).length > 25 || Object.entries(lab_results).some(([name, value]) =>
        !name.trim() || name.length > 60 || /[\u0000-\u001f]/.test(name) || typeof value !== 'string' || value.length > 500
      ))) {
        return res.status(400).json({ success: false, message: 'Lab results may contain up to 25 named tests, with names up to 60 characters and results up to 500 characters.' });
      }
      const normalizedIncomingLabs = lab_results === undefined ? undefined : normalizeAssistantLabMap(lab_results);
      const bloodGroupResult = typeof normalizedIncomingLabs?.['Blood Group'] === 'string' ? normalizedIncomingLabs['Blood Group'].trim() : '';
      if (bloodGroupResult && !validBloodTypes.includes(bloodGroupResult)) {
        return res.status(400).json({ success: false, message: 'Blood Group must be one of: A+, A-, B+, B-, AB+, AB-, O+, O-.' });
      }
      if (other_lab_results !== undefined && (typeof other_lab_results !== 'string' || other_lab_results.length > 5000)) {
        return res.status(400).json({ success: false, message: 'other_lab_results must be text no longer than 5000 characters.' });
      }
      if (hsg_notes !== undefined && (typeof hsg_notes !== 'string' || hsg_notes.length > 4000)) {
        return res.status(400).json({ success: false, message: 'hsg_notes must be text no longer than 4000 characters.' });
      }
      if (lap_notes !== undefined && (typeof lap_notes !== 'string' || lap_notes.length > 4000)) {
        return res.status(400).json({ success: false, message: 'lap_notes must be text no longer than 4000 characters.' });
      }
      if (lab_result_dates !== undefined && (!lab_result_dates || typeof lab_result_dates !== 'object' || Array.isArray(lab_result_dates))) {
        return res.status(400).json({ success: false, message: 'lab_result_dates must map test names to ISO dates.' });
      }
      const existingLabResults = normalizeAssistantLabMap((() => {
        try { return JSON.parse(visit.lab_results_json || '{}'); } catch { return {}; }
      })());
      const allowedLabDateNames = new Set([
        ...allowedRequestedLabs,
        ...Object.keys(existingLabResults),
        ...Object.keys(normalizeAssistantLabMap(lab_results)),
      ]);
      const clinicToday = clinicDate(db, req.clinicId);
      const validIsoDate = (value) => typeof value === 'string'
        && /^\d{4}-\d{2}-\d{2}$/.test(value)
        && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
        && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
      const updatesPatientAge = patient_age !== undefined || patient_date_of_birth !== undefined || age_source !== undefined;
      let patientAgeUpdate = null;
      if (updatesPatientAge) {
        const source = age_source || (patient_date_of_birth ? 'date_of_birth' : 'age');
        if (!['age', 'date_of_birth'].includes(source)) {
          return res.status(400).json({ success: false, message: 'Choose age or date of birth as the age source.' });
        }
        if (source === 'date_of_birth') {
          const birthDate = patient_date_of_birth === '' || patient_date_of_birth === null ? null : patient_date_of_birth;
          if (birthDate !== null && (!validIsoDate(birthDate) || birthDate > clinicToday)) {
            return res.status(400).json({ success: false, message: 'Date of birth must be a valid date no later than today.' });
          }
          const calculatedAge = birthDate === null ? null : calculateAgeOnDate(birthDate, clinicToday);
          if (birthDate !== null && calculatedAge === null) {
            return res.status(400).json({ success: false, message: 'Date of birth must indicate an age from 0 to 120.' });
          }
          patientAgeUpdate = {
            age: calculatedAge,
            date_of_birth: birthDate,
          };
        } else {
          const ageValue = patient_age === '' || patient_age === null || patient_age === undefined ? null : Number(patient_age);
          if (ageValue !== null && (!Number.isInteger(ageValue) || ageValue < 0 || ageValue > 120)) {
            return res.status(400).json({ success: false, message: 'Age must be a whole number from 0 to 120.' });
          }
          patientAgeUpdate = { age: ageValue, date_of_birth: null };
        }
      }
      if (lab_result_dates !== undefined && (Object.keys(lab_result_dates).length > 25 || Object.entries(lab_result_dates).some(([name, value]) =>
        !name.trim() || name.length > 60 || /[\u0000-\u001f]/.test(name) || !allowedLabDateNames.has(canonicalAssistantLabName(name))
        || (value !== '' && value !== null && value !== undefined && (!validIsoDate(value) || value > clinicToday))
      ))) {
        return res.status(400).json({ success: false, message: 'Lab dates must match configured tests and be valid dates no later than today in the clinic time zone.' });
      }
      const normalizedLabResultDates = lab_result_dates === undefined ? undefined : Object.fromEntries(
        Object.entries(normalizeAssistantLabMap(lab_result_dates)).filter(([, value]) => value !== '' && value !== null && value !== undefined)
      );
      if (lmp_date !== undefined && lmp_date !== null && lmp_date !== '') {
        if (typeof lmp_date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(lmp_date) || !Number.isFinite(Date.parse(`${lmp_date}T00:00:00Z`)) || new Date(`${lmp_date}T00:00:00Z`).toISOString().slice(0, 10) !== lmp_date || lmp_date > clinicDate(db, req.clinicId)) {
          return res.status(400).json({ success: false, message: 'lmp_date must be a valid ISO date no later than today in the clinic time zone.' });
        }
      }
      if (last_delivery_date !== undefined && last_delivery_date !== null && last_delivery_date !== '') {
        if (typeof last_delivery_date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(last_delivery_date) || !Number.isFinite(Date.parse(`${last_delivery_date}T00:00:00Z`)) || new Date(`${last_delivery_date}T00:00:00Z`).toISOString().slice(0, 10) !== last_delivery_date || last_delivery_date > clinicDate(db, req.clinicId)) {
          return res.status(400).json({ success: false, message: 'last_delivery_date must be a valid ISO date no later than today in the clinic time zone.' });
        }
      }

      let edd_date = visit.edd_date;
      let gestational_age_weeks = visit.gestational_age_weeks;
      let gestational_age_days = visit.gestational_age_days;

      if (lmp_date === null || lmp_date === '') {
        edd_date = null;
        gestational_age_weeks = null;
        gestational_age_days = null;
      }

      if (lmp_date) {
        const eddResult = calculateEDD(lmp_date);
        const gaResult = calculateGestationalAge(lmp_date, clinicDate(db, req.clinicId));
        if (eddResult) edd_date = eddResult.edd;
        if (gaResult) {
          gestational_age_weeks = gaResult.weeks;
          gestational_age_days = gaResult.days;
        }
      }

      const newStatus = mark_ready === true ? (visit.status === 'in_consultation' ? 'in_consultation' : 'ready_for_doctor')
        : (visit.status === 'checked_in' ? 'in_triage' : visit.status);

      const numOrNull = (val) => (val === '' || val === undefined || val === null ? null : Number(val));
      const resolvedParaFirst = para_first === undefined ? (para === undefined ? visit.para_first : null) : numOrNull(para_first);
      const resolvedParaSecond = para_second === undefined ? (para === undefined ? visit.para_second : null) : numOrNull(para_second);
      const hasParaParts = para_first !== undefined || para_second !== undefined;
      const resolvedPara = para !== undefined
        ? numOrNull(para)
        : hasParaParts
        ? (resolvedParaFirst === null && resolvedParaSecond === null ? null : (resolvedParaFirst || 0) + (resolvedParaSecond || 0))
        : visit.para;
      const resolvedMaleChildren = living_children_male === undefined ? visit.living_children_male : numOrNull(living_children_male);
      const resolvedFemaleChildren = living_children_female === undefined ? visit.living_children_female : numOrNull(living_children_female);
      const hasChildSexCounts = living_children_male !== undefined || living_children_female !== undefined;
      const resolvedLivingChildren = hasChildSexCounts
        ? (resolvedMaleChildren === null && resolvedFemaleChildren === null ? null : (resolvedMaleChildren || 0) + (resolvedFemaleChildren || 0))
        : (living_children === undefined ? visit.living_children : numOrNull(living_children));
      const resolvedGravida = gravida === undefined ? visit.gravida : numOrNull(gravida);
      const resolvedAbortions = abortions === undefined ? visit.abortions : numOrNull(abortions);
      const resolvedEctopicPregnancies = ectopic_pregnancies === undefined ? visit.ectopic_pregnancies : numOrNull(ectopic_pregnancies);
      const resolvedLastDeliveryInterval = last_delivery_interval === undefined ? visit.last_delivery_interval : numOrNull(last_delivery_interval);
      const resolvedLastDeliveryUnit = last_delivery_unit === undefined ? visit.last_delivery_unit : (last_delivery_unit || null);
      const resolvedLastDeliveryType = last_delivery_type === undefined ? visit.last_delivery_type : (last_delivery_type || null);
      const resolvedLastDeliveryCsCount = resolvedLastDeliveryType === 'CS'
        ? (last_delivery_cs_count === undefined ? visit.last_delivery_cs_count : numOrNull(last_delivery_cs_count))
        : null;
      const resolvedChiefComplaint = chief_complaint === undefined ? visit.chief_complaint : (chief_complaint || null);
      const resolvedVitals = {
        bp_systolic: bp_systolic === undefined ? visit.bp_systolic : numOrNull(bp_systolic),
        bp_diastolic: bp_diastolic === undefined ? visit.bp_diastolic : numOrNull(bp_diastolic),
        weight_kg: weight_kg === undefined ? visit.weight_kg : numOrNull(weight_kg),
        pulse_bpm: pulse_bpm === undefined ? visit.pulse_bpm : numOrNull(pulse_bpm),
        temperature_celsius: temperature_celsius === undefined ? visit.temperature_celsius : numOrNull(temperature_celsius),
      };
      const resolvedMedicalHistory = {
        past_surgeries: past_surgeries === undefined ? visit.past_surgeries : (past_surgeries || null),
        chronic_conditions: chronic_conditions === undefined ? visit.chronic_conditions : (chronic_conditions || null),
        allergies: allergies === undefined ? visit.allergies : (allergies || null),
        current_medications: current_medications === undefined ? visit.current_medications : (current_medications || null),
        triage_notes: triage_notes === undefined ? visit.triage_notes : (triage_notes || null),
      };

      const saveSucceeded = db.transaction(() => {
        const updateResult = db.prepare(`
          UPDATE visits SET
            chief_complaint = ?,
            bp_systolic = ?,
            bp_diastolic = ?,
            weight_kg = ?,
            pulse_bpm = ?,
            temperature_celsius = ?,
            lmp_date = ?,
            last_delivery_date = ?,
            requested_labs_json = ?,
            other_lab_requested = ?,
            lab_results_json = ?,
            lab_result_dates_json = ?,
            other_lab_results = ?,
            hsg_notes = ?,
            lap_notes = ?,
            edd_date = ?,
            gestational_age_weeks = ?,
            gestational_age_days = ?,
            gravida = ?,
            para = ?,
            para_first = ?,
            para_second = ?,
            abortions = ?,
            ectopic_pregnancies = ?,
            living_children = ?,
            living_children_male = ?,
            living_children_female = ?,
            last_delivery_interval = ?,
            last_delivery_unit = ?,
            last_delivery_type = ?,
            last_delivery_cs_count = ?,
            past_surgeries = ?,
            chronic_conditions = ?,
            allergies = ?,
            current_medications = ?,
            triage_notes = ?,
            status = ?,
            triage_by = ?,
            triage_completed_at = CASE WHEN ? = 1 THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') ELSE triage_completed_at END
          WHERE id = ? AND clinic_id = ? AND status IN ('checked_in', 'in_triage', 'ready_for_doctor', 'in_consultation')
            AND triage_lock_user_id = ? AND triage_lock_token = ?
            AND triage_lock_expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')
        `).run(
          resolvedChiefComplaint,
          resolvedVitals.bp_systolic, resolvedVitals.bp_diastolic, resolvedVitals.weight_kg,
          resolvedVitals.pulse_bpm, resolvedVitals.temperature_celsius, lmp_date === undefined ? visit.lmp_date : (lmp_date || null),
          last_delivery_interval !== undefined ? null : (last_delivery_date === undefined ? visit.last_delivery_date : (last_delivery_date || null)),
          requested_labs === undefined ? visit.requested_labs_json : JSON.stringify([...new Set(requested_labs.map(canonicalAssistantLabName))]),
          other_lab_requested === undefined ? visit.other_lab_requested : (other_lab_requested || null),
          lab_results === undefined ? visit.lab_results_json : JSON.stringify(Object.fromEntries(
            Object.entries(normalizeAssistantLabMap(lab_results)).map(([name, value]) => [name, value.trim()])
          )),
          normalizedLabResultDates === undefined ? visit.lab_result_dates_json : JSON.stringify(normalizedLabResultDates),
          other_lab_results === undefined ? visit.other_lab_results : (other_lab_results.trim() || null),
          hsg_notes === undefined ? visit.hsg_notes : (hsg_notes.trim() || null),
          lap_notes === undefined ? visit.lap_notes : (lap_notes.trim() || null),
          edd_date, gestational_age_weeks, gestational_age_days,
          resolvedGravida, resolvedPara, resolvedParaFirst, resolvedParaSecond,
          resolvedAbortions, resolvedEctopicPregnancies, resolvedLivingChildren,
          resolvedMaleChildren, resolvedFemaleChildren,
          resolvedLastDeliveryInterval, resolvedLastDeliveryUnit,
          resolvedLastDeliveryType, resolvedLastDeliveryCsCount,
          resolvedMedicalHistory.past_surgeries, resolvedMedicalHistory.chronic_conditions,
          resolvedMedicalHistory.allergies, resolvedMedicalHistory.current_medications,
          resolvedMedicalHistory.triage_notes,
          newStatus, req.user.id, mark_ready ? 1 : 0, req.params.id, req.clinicId, req.user.id, triageLockToken
        );
        if (updateResult.changes !== 1) return false;

        if (patientAgeUpdate) {
          const demographicResult = db.prepare(`
            UPDATE patients SET age = ?, date_of_birth = ?
            WHERE id = ? AND clinic_id = ?
          `).run(patientAgeUpdate.age, patientAgeUpdate.date_of_birth, visit.patient_id, req.clinicId);
          if (demographicResult.changes !== 1) throw new Error('Patient demographics could not be updated during the initial examination.');
        }

        if (visit.appointment_id) {
          db.prepare('UPDATE appointments SET status = ? WHERE id = ? AND clinic_id = ?').run(newStatus, visit.appointment_id, req.clinicId);
        }
        if (mark_ready === true) {
          db.prepare(`
            UPDATE visits SET triage_lock_user_id = NULL, triage_lock_token = NULL, triage_lock_expires_at = NULL
            WHERE id = ? AND clinic_id = ? AND triage_lock_user_id = ? AND triage_lock_token = ?
          `).run(req.params.id, req.clinicId, req.user.id, triageLockToken);
        }
        return true;
      })();
      if (!saveSucceeded) return sendTriageLockConflict(res);

      const updated = db.prepare(`
        SELECT v.*, v.id as visit_id, p.full_name, p.patient_code, p.address, p.age, p.date_of_birth
        FROM visits v JOIN patients p ON v.patient_id = p.id AND p.clinic_id = v.clinic_id
        WHERE v.id = ? AND v.clinic_id = ?
      `).get(req.params.id, req.clinicId);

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
        message: mark_ready ? 'Patient marked as Ready for Doctor.' : 'Initial examination data saved.',
        data: attachRequestedLabs(updated, req.user.id),
      });
    } catch (err) { next(err); }
  }
);

module.exports = router;
