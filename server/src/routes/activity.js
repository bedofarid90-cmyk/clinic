'use strict';

const express = require('express');
const { getDb } = require('../database/db');
const { authenticateToken, requireRole, requireTenant, requirePlanFeature } = require('../middleware/auth');
const { clinicDate, clinicTimeZone } = require('../utils/clinicTime');

const router = express.Router();
router.use(authenticateToken, requireTenant, requireRole('main_doctor', 'assistant_doctor', 'receptionist'));

function nextDate(date) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + 1);
  return value.toISOString().slice(0, 10);
}

function utcBoundary(date, timeZone) {
  const [year, month, day] = date.split('-').map(Number);
  const target = Date.UTC(year, month - 1, day);
  let guess = target;
  for (let i = 0; i < 3; i += 1) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(guess));
    const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    const observed = Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day), Number(values.hour), Number(values.minute), Number(values.second));
    guess += target - observed;
  }
  return new Date(guess).toISOString();
}

function validateDate(value, db, clinicId) {
  const date = value || clinicDate(db, clinicId);
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return null;
  return date;
}

router.get('/mine', (req, res, next) => {
  try {
    const db = getDb();
    const date = validateDate(req.query.date, db, req.clinicId);
    if (!date) return res.status(400).json({ success: false, message: 'Choose a valid activity date.' });
    const timeZone = clinicTimeZone(db, req.clinicId);
    const start = utcBoundary(date, timeZone);
    const end = utcBoundary(nextDate(date), timeZone);
    const activities = db.prepare(`
      SELECT id, action, entity_type, entity_id,
        CASE WHEN entity_type = 'patients' AND action = 'CREATE' THEN 'Patient record created' ELSE details END AS details,
        created_at
      FROM audit_log
      WHERE clinic_id = ? AND user_id = ? AND created_at >= ? AND created_at < ?
      ORDER BY created_at DESC, id DESC
      LIMIT 500
    `).all(req.clinicId, req.user.id, start, end);
    res.json({ success: true, data: { date, activities } });
  } catch (err) { next(err); }
});

router.get('/daily-summary', requireRole('main_doctor'), requirePlanFeature('daily_summary'), (req, res, next) => {
  try {
    const db = getDb();
    const date = validateDate(req.query.date, db, req.clinicId);
    if (!date) return res.status(400).json({ success: false, message: 'Choose a valid summary date.' });
    const timeZone = clinicTimeZone(db, req.clinicId);
    const start = utcBoundary(date, timeZone);
    const end = utcBoundary(nextDate(date), timeZone);
    const counts = {
      patients_registered: db.prepare('SELECT COUNT(*) AS total FROM patients WHERE clinic_id = ? AND created_at >= ? AND created_at < ?').get(req.clinicId, start, end).total,
      appointments: db.prepare("SELECT COUNT(*) AS total FROM appointments WHERE clinic_id = ? AND appointment_date = ? AND status <> 'cancelled'").get(req.clinicId, date).total,
      checked_in: db.prepare("SELECT COUNT(*) AS total FROM visits WHERE clinic_id = ? AND visit_date = ? AND status <> 'cancelled'").get(req.clinicId, date).total,
      triage_completed: db.prepare('SELECT COUNT(*) AS total FROM visits WHERE clinic_id = ? AND triage_completed_at >= ? AND triage_completed_at < ?').get(req.clinicId, start, end).total,
      consultations_completed: db.prepare('SELECT COUNT(*) AS total FROM consultations WHERE clinic_id = ? AND is_completed = 1 AND completed_at >= ? AND completed_at < ?').get(req.clinicId, start, end).total,
      prescriptions: db.prepare('SELECT COUNT(*) AS total FROM prescriptions WHERE clinic_id = ? AND prescribed_at >= ? AND prescribed_at < ?').get(req.clinicId, start, end).total,
      follow_ups: db.prepare("SELECT COUNT(*) AS total FROM appointments WHERE clinic_id = ? AND appointment_date = ? AND visit_type = 'follow_up' AND status <> 'cancelled'").get(req.clinicId, date).total,
      payments_collected: db.prepare('SELECT COALESCE(SUM(amount), 0) AS total FROM financial_records WHERE clinic_id = ? AND recorded_local_date = ? AND is_refund = 0').get(req.clinicId, date).total,
      refunds_issued: db.prepare('SELECT COALESCE(SUM(refund_amount), 0) AS total FROM financial_records WHERE clinic_id = ? AND recorded_local_date = ? AND is_refund = 1').get(req.clinicId, date).total,
    };
    res.json({ success: true, data: { date, counts } });
  } catch (err) { next(err); }
});

module.exports = router;
