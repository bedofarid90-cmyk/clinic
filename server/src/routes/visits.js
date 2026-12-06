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
  requireClinicFeature,
  requireActiveSubscription,
  auditLog,
} = require('../middleware/auth');
const { calculateEDD, calculateGestationalAge } = require('../utils/pregnancy');
const { clinicDate } = require('../utils/clinicTime');

const router = express.Router();
const ALLOWED_REQUESTED_LABS = new Set(['RH', 'HB', 'TSH', 'PRL', 'D-Dimer', 'HbA1c', 'RBS', 'CBC', 'FBS', 'Urine Analysis', 'Urine Culture', 'Ferritin', 'Blood Group', 'HIV', 'HBsAg']);

function attachRequestedLabs(visit) {
  if (!visit) return visit;
  let requested_labs = [];
  try { requested_labs = visit.requested_labs_json ? JSON.parse(visit.requested_labs_json) : []; } catch { requested_labs = []; }
  let lab_results = {};
  try { lab_results = visit.lab_results_json ? JSON.parse(visit.lab_results_json) : {}; } catch { lab_results = {}; }
  return {
    ...visit,
    requested_labs: Array.isArray(requested_labs) ? requested_labs : [],
    lab_results: lab_results && typeof lab_results === 'object' && !Array.isArray(lab_results) ? lab_results : {},
    other_lab_results: visit.other_lab_results || '',
  };
}
// Queue and visit access must remain available when the owner hides the optional
// triage workflow. Feature checks are applied only to triage mutations below.
router.use(authenticateToken, requireTenant);

/**
 * @route GET /api/v1/visits/queue/triage
 * @access assistant_doctor, main_doctor
 */
router.get('/queue/triage', requireClinicFeature('appointments'), requireRole('assistant_doctor', 'main_doctor'), (req, res, next) => {
  try {
    const db = getDb();
    const today = clinicDate(getDb(), req.clinicId);

    const queue = db.prepare(`
      SELECT
        v.*, v.id as visit_id, a.visit_type, a.appointment_time, a.service_fee,
        p.full_name, p.patient_code, p.age, p.phone, p.secondary_phone, p.address, p.date_of_birth, p.blood_type
      FROM visits v
      LEFT JOIN appointments a ON v.appointment_id = a.id AND a.clinic_id = v.clinic_id
      JOIN patients p ON v.patient_id = p.id AND p.clinic_id = v.clinic_id
      WHERE v.clinic_id = ? AND v.visit_date = ? AND v.status IN ('checked_in', 'in_triage')
      ORDER BY CASE WHEN a.appointment_time IS NULL THEN 1 ELSE 0 END, a.appointment_time ASC, a.created_at ASC, a.id ASC
    `).all(req.clinicId, today);

    res.json({ success: true, data: queue.map(attachRequestedLabs) });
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
        p.full_name, p.patient_code, p.age, p.phone, p.secondary_phone, p.address, p.date_of_birth, p.blood_type
      FROM visits v
      LEFT JOIN appointments a ON v.appointment_id = a.id AND a.clinic_id = v.clinic_id
      JOIN patients p ON v.patient_id = p.id AND p.clinic_id = v.clinic_id
      WHERE v.clinic_id = ? AND v.visit_date = ? AND v.status IN ('ready_for_doctor', 'in_consultation')
      ORDER BY CASE WHEN a.appointment_time IS NULL THEN 1 ELSE 0 END,
        a.appointment_time ASC, a.created_at ASC, a.id ASC
    `).all(req.clinicId, today);

    res.json({ success: true, data: queue.map(attachRequestedLabs) });
  } catch (err) { next(err); }
});

/**
 * @route GET /api/v1/visits/queue/today
 * @desc Shared appointment and waiting list for both clinic doctors.
 */
router.get('/queue/today', requireRole('assistant_doctor', 'main_doctor'), (req, res, next) => {
  try {
    const db = getDb();
    const today = clinicDate(db, req.clinicId);
    const patients = db.prepare(`
      SELECT a.id AS appointment_id, a.appointment_date, a.appointment_time,
             a.visit_type, a.service_fee, a.status AS appointment_status,
             p.id AS patient_id, p.patient_code, p.full_name, p.age, p.date_of_birth,
             p.phone, p.secondary_phone, p.blood_type,
             v.id AS visit_id, v.status AS visit_status, v.checked_in_at,
             v.chief_complaint, v.triage_completed_at, v.bp_systolic, v.bp_diastolic,
             v.weight_kg, v.pulse_bpm, v.temperature_celsius, v.lmp_date,
             v.gravida, v.para, v.para_first, v.para_second, v.abortions, v.ectopic_pregnancies,
             v.living_children, v.living_children_male, v.living_children_female, v.past_surgeries,
             v.chronic_conditions, v.allergies, v.current_medications, v.triage_notes,
             v.last_delivery_date, v.last_delivery_interval, v.last_delivery_unit,
             v.requested_labs_json, v.other_lab_requested,
             v.lab_results_json, v.other_lab_results, p.address
      FROM appointments a
      JOIN patients p ON p.id = a.patient_id AND p.clinic_id = a.clinic_id
      LEFT JOIN visits v ON v.appointment_id = a.id AND v.clinic_id = a.clinic_id
      WHERE a.clinic_id = ? AND a.appointment_date = ? AND a.status != 'cancelled'
      ORDER BY CASE WHEN a.appointment_time IS NULL THEN 1 ELSE 0 END,
        a.appointment_time ASC, a.created_at ASC, a.id ASC
    `).all(req.clinicId, today);
    res.json({ success: true, data: patients.map(attachRequestedLabs) });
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
             p.full_name, p.patient_code, p.age, p.phone, p.address, p.blood_type, p.date_of_birth,
             p.emergency_contact_name, p.emergency_contact_phone
      FROM visits v
      LEFT JOIN appointments a ON v.appointment_id = a.id AND a.clinic_id = v.clinic_id
      JOIN patients p ON v.patient_id = p.id AND p.clinic_id = v.clinic_id
      WHERE v.id = ? AND v.clinic_id = ?
    `).get(req.params.id, req.clinicId);

    if (!visit) return res.status(404).json({ success: false, message: 'Visit not found.' });

    const consultation = db.prepare(`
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
      prescriptions = rxList.map(rx => ({
        ...rx,
        items: db.prepare('SELECT * FROM prescription_items WHERE prescription_id = ? ORDER BY sort_order, id').all(rx.id),
      }));
    }

    const attachments = db.prepare('SELECT * FROM ultrasound_attachments WHERE visit_id = ? AND clinic_id = ? ORDER BY uploaded_at DESC').all(req.params.id, req.clinicId);

    res.json({
      success: true,
      data: {
        ...attachRequestedLabs(visit),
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
  requireClinicFeature('triage'),
  [param('id').isInt().toInt()],
  requireRole('assistant_doctor', 'main_doctor'),
  (req, res, next) => {
    try {
      const db = getDb();
      const visit = db.prepare('SELECT * FROM visits WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
      if (!visit) return res.status(404).json({ success: false, message: 'Visit not found.' });
      if (!['checked_in', 'in_triage', 'ready_for_doctor'].includes(visit.status)) {
        return res.status(422).json({ success: false, message: `Triage cannot be changed while visit is ${visit.status}.` });
      }

      const {
        chief_complaint, bp_systolic, bp_diastolic, weight_kg, pulse_bpm, temperature_celsius,
        lmp_date, last_delivery_date, requested_labs, other_lab_requested, lab_results, other_lab_results,
        gravida, para, para_first, para_second, abortions, ectopic_pregnancies,
        living_children, living_children_male, living_children_female,
        last_delivery_interval, last_delivery_unit,
        past_surgeries, chronic_conditions, allergies, current_medications, triage_notes,
        mark_ready,
      } = req.body;

      const numericRanges = {
        bp_systolic: [40, 300, false], bp_diastolic: [20, 200, false], weight_kg: [0.5, 500, false],
        pulse_bpm: [20, 250, true], temperature_celsius: [30, 45, false],
        gravida: [0, 30, true], para: [0, 30, true], para_first: [0, 30, true], para_second: [0, 30, true],
        abortions: [0, 30, true], ectopic_pregnancies: [0, 30, true], living_children: [0, 30, true],
        living_children_male: [0, 30, true], living_children_female: [0, 30, true],
        last_delivery_interval: [0, 120, false],
      };
      for (const [field, [min, max, integer]] of Object.entries(numericRanges)) {
        const value = req.body[field];
        if (value === undefined || value === null || value === '') continue;
        const number = Number(value);
        if (!Number.isFinite(number) || number < min || number > max || (integer && !Number.isInteger(number))) {
          return res.status(400).json({ success: false, message: `Invalid ${field}; expected ${integer ? 'an integer' : 'a number'} from ${min} to ${max}.` });
        }
      }
      if (last_delivery_unit !== undefined && !['M', 'Y', ''].includes(last_delivery_unit)) {
        return res.status(400).json({ success: false, message: 'last_delivery_unit must be M (months) or Y (years).' });
      }
      if (last_delivery_interval !== undefined && last_delivery_interval !== '' && !['M', 'Y'].includes(last_delivery_unit)) {
        return res.status(400).json({ success: false, message: 'Choose whether LD is measured in months (M) or years (Y).' });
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
      if (requested_labs !== undefined && (!Array.isArray(requested_labs) || requested_labs.length > ALLOWED_REQUESTED_LABS.size || requested_labs.some((lab) => !ALLOWED_REQUESTED_LABS.has(lab)))) {
        return res.status(400).json({ success: false, message: 'requested_labs must contain only supported test names.' });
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
      if (other_lab_results !== undefined && (typeof other_lab_results !== 'string' || other_lab_results.length > 5000)) {
        return res.status(400).json({ success: false, message: 'other_lab_results must be text no longer than 5000 characters.' });
      }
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

      const newStatus = mark_ready === true ? 'ready_for_doctor'
        : (visit.status === 'checked_in' ? 'in_triage' : visit.status);

      const numOrNull = (val) => (val === '' || val === undefined || val === null ? null : Number(val));
      const resolvedParaFirst = para_first === undefined ? visit.para_first : numOrNull(para_first);
      const resolvedParaSecond = para_second === undefined ? visit.para_second : numOrNull(para_second);
      const hasParaParts = [para_first, para_second].some((value) => value !== undefined && value !== null && value !== '');
      const resolvedPara = hasParaParts
        ? (resolvedParaFirst || 0) + (resolvedParaSecond || 0)
        : (para === undefined ? visit.para : numOrNull(para));
      const resolvedMaleChildren = living_children_male === undefined ? visit.living_children_male : numOrNull(living_children_male);
      const resolvedFemaleChildren = living_children_female === undefined ? visit.living_children_female : numOrNull(living_children_female);
      const hasChildSexCounts = [living_children_male, living_children_female]
        .some((value) => value !== undefined && value !== null && value !== '');
      const resolvedLivingChildren = hasChildSexCounts
        ? (resolvedMaleChildren || 0) + (resolvedFemaleChildren || 0)
        : (living_children === undefined ? visit.living_children : numOrNull(living_children));
      const resolvedGravida = gravida === undefined ? visit.gravida : numOrNull(gravida);
      const resolvedAbortions = abortions === undefined ? visit.abortions : numOrNull(abortions);
      const resolvedEctopicPregnancies = ectopic_pregnancies === undefined ? visit.ectopic_pregnancies : numOrNull(ectopic_pregnancies);
      const resolvedLastDeliveryInterval = last_delivery_interval === undefined ? visit.last_delivery_interval : numOrNull(last_delivery_interval);
      const resolvedLastDeliveryUnit = last_delivery_unit === undefined ? visit.last_delivery_unit : (last_delivery_unit || null);

      db.transaction(() => {
        db.prepare(`
          UPDATE visits SET
            chief_complaint = COALESCE(?, chief_complaint),
            bp_systolic = COALESCE(?, bp_systolic),
            bp_diastolic = COALESCE(?, bp_diastolic),
            weight_kg = COALESCE(?, weight_kg),
            pulse_bpm = COALESCE(?, pulse_bpm),
            temperature_celsius = COALESCE(?, temperature_celsius),
            lmp_date = ?,
            last_delivery_date = ?,
            requested_labs_json = ?,
            other_lab_requested = ?,
            lab_results_json = ?,
            other_lab_results = ?,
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
          chief_complaint === undefined ? null : (chief_complaint || null),
          numOrNull(bp_systolic), numOrNull(bp_diastolic), numOrNull(weight_kg),
          numOrNull(pulse_bpm), numOrNull(temperature_celsius), lmp_date === undefined ? visit.lmp_date : (lmp_date || null),
          last_delivery_interval !== undefined ? null : (last_delivery_date === undefined ? visit.last_delivery_date : (last_delivery_date || null)),
          requested_labs === undefined ? visit.requested_labs_json : JSON.stringify(requested_labs),
          other_lab_requested === undefined ? visit.other_lab_requested : (other_lab_requested || null),
          lab_results === undefined ? visit.lab_results_json : JSON.stringify(Object.fromEntries(
            Object.entries(lab_results).map(([name, value]) => [name, value.trim()])
          )),
          other_lab_results === undefined ? visit.other_lab_results : (other_lab_results.trim() || null),
          edd_date, gestational_age_weeks, gestational_age_days,
          resolvedGravida, resolvedPara, resolvedParaFirst, resolvedParaSecond,
          resolvedAbortions, resolvedEctopicPregnancies, resolvedLivingChildren,
          resolvedMaleChildren, resolvedFemaleChildren,
          resolvedLastDeliveryInterval, resolvedLastDeliveryUnit,
          past_surgeries || null, chronic_conditions || null, allergies || null,
          current_medications || null, triage_notes || null,
          newStatus, req.user.id, mark_ready ? 1 : 0, req.params.id, req.clinicId
        );

        if (visit.appointment_id) {
          db.prepare('UPDATE appointments SET status = ? WHERE id = ? AND clinic_id = ?').run(newStatus, visit.appointment_id, req.clinicId);
        }
      })();

      const updated = db.prepare(`
        SELECT v.*, v.id as visit_id, p.full_name, p.patient_code, p.address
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
        message: mark_ready ? 'Patient marked as Ready for Doctor.' : 'Triage data saved.',
        data: attachRequestedLabs(updated),
      });
    } catch (err) { next(err); }
  }
);

module.exports = router;
