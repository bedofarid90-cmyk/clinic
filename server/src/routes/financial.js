'use strict';

/**
 * @file routes/financial.js
 * @description Multi-tenant financial recording and reporting routes.
 * Covers daily/weekly/monthly income and shift-end reconciliation.
 */

const express = require('express');
const { body, validationResult } = require('express-validator');
const { getDb } = require('../database/db');
const {
  authenticateToken,
  requireRole,
  requireTenant,
  requireClinicFeature,
  requireActiveSubscription,
  auditLog,
} = require('../middleware/auth');
const dayjs = require('dayjs');
const { clinicDate } = require('../utils/clinicTime');

const router = express.Router();
router.use(authenticateToken, requireTenant, requireRole('receptionist', 'main_doctor'), requireClinicFeature('financial'));

router.get('/refundable/:patientId', (req, res, next) => {
  try {
    const db = getDb();
    const patient = db.prepare('SELECT id FROM patients WHERE id = ? AND clinic_id = ?').get(req.params.patientId, req.clinicId);
    if (!patient) return res.status(404).json({ success: false, message: 'Patient not found.' });
    const payments = db.prepare(`
      SELECT p.id, p.appointment_id, p.visit_id, p.service_type, p.amount, p.payment_method, p.recorded_at,
        p.amount - COALESCE((SELECT SUM(r.refund_amount) FROM financial_records r WHERE r.refund_of_id = p.id AND r.clinic_id = p.clinic_id), 0) AS refundable_amount
      FROM financial_records p
      WHERE p.clinic_id = ? AND p.patient_id = ? AND p.is_refund = 0
        AND p.amount > COALESCE((SELECT SUM(r.refund_amount) FROM financial_records r WHERE r.refund_of_id = p.id AND r.clinic_id = p.clinic_id), 0)
      ORDER BY p.recorded_at DESC
    `).all(req.clinicId, patient.id);
    res.json({ success: true, data: payments });
  } catch (err) { next(err); }
});

/**
 * @route POST /api/v1/financial/record
 * @access receptionist, main_doctor
 */
router.post('/record', requireRole('receptionist'), requireActiveSubscription, [
  body('service_type')
    .if((value, { req }) => ![true, 1, 'true'].includes(req.body.is_refund))
    .isIn(['new_consultation', 'follow_up', 'pregnancy_check', 'ultrasound_only', 'other']),
  body('amount').optional().isFloat({ min: 0 }).toFloat().withMessage('Amount must be a positive number'),
  body('payment_method').optional().isIn(['cash', 'insurance', 'card']),
  body('is_refund').optional().isBoolean().toBoolean(),
  body('refund_amount').optional().isFloat({ min: 0.01 }).toFloat(),
  body('refund_of_id').optional().isInt({ min: 1 }).toInt(),
  body('appointment_id').optional().isInt({ min: 1 }).toInt(),
  body('visit_id').optional().isInt({ min: 1 }).toInt(),
], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, message: errors.array()[0].msg, errors: errors.array() });

    const db = getDb();
    const {
      visit_id, patient_id, appointment_id, service_type,
      amount, payment_method = 'cash',
      is_refund = false, refund_amount = 0, refund_reason, refund_of_id, notes,
    } = req.body;

    const refund = is_refund === true || is_refund === 1 || is_refund === 'true';
    if (!refund && !(Number(amount) > 0)) return res.status(400).json({ success: false, message: 'Payment amount must be greater than zero.' });
    if (refund) {
      if (!patient_id || !refund_of_id || !(Number(refund_amount) > 0)) {
        return res.status(400).json({ success: false, message: 'Refund requires a patient, original payment, and positive refund amount.' });
      }
      const original = db.prepare(`SELECT * FROM financial_records WHERE id = ? AND clinic_id = ? AND patient_id = ? AND is_refund = 0`)
        .get(refund_of_id, req.clinicId, patient_id);
      if (!original) return res.status(404).json({ success: false, message: 'Original payment not found for this patient.' });
      req.originalPayment = original;
    } else if (Number(refund_amount || 0) !== 0 || refund_of_id) {
      return res.status(400).json({ success: false, message: 'Refund fields are only valid for a refund transaction.' });
    }

    if (patient_id) {
      const patient = db.prepare('SELECT id FROM patients WHERE id = ? AND clinic_id = ?').get(patient_id, req.clinicId);
      if (!patient) return res.status(404).json({ success: false, message: 'Patient not found in this clinic.' });
    }

    if (visit_id) {
      const visit = db.prepare('SELECT patient_id FROM visits WHERE id = ? AND clinic_id = ?').get(visit_id, req.clinicId);
      if (!visit || (patient_id && String(visit.patient_id) !== String(patient_id))) return res.status(422).json({ success: false, message: 'Visit must belong to the selected patient and clinic.' });
    }
    if (appointment_id) {
      const appointment = db.prepare('SELECT patient_id FROM appointments WHERE id = ? AND clinic_id = ?').get(appointment_id, req.clinicId);
      if (!appointment || (patient_id && String(appointment.patient_id) !== String(patient_id))) return res.status(422).json({ success: false, message: 'Appointment must belong to the selected patient and clinic.' });
    }

    const insertRecord = db.prepare(`
      INSERT INTO financial_records
        (clinic_id, visit_id, patient_id, appointment_id, service_type, amount, payment_method, is_refund, refund_amount, refund_reason, refund_of_id, notes, recorded_by, recorded_local_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const create = db.transaction(() => {
      if (refund) {
        const alreadyRefunded = db.prepare('SELECT COALESCE(SUM(refund_amount),0) AS amount FROM financial_records WHERE refund_of_id = ? AND clinic_id = ?')
          .get(req.originalPayment.id, req.clinicId).amount;
        if (Number(refund_amount) > req.originalPayment.amount - alreadyRefunded + 0.000001) {
          const err = new Error('Refund exceeds the remaining refundable amount.'); err.statusCode = 422; throw err;
        }
      } else if (appointment_id) {
        const paid = db.prepare(`
          SELECT COALESCE(SUM(payment.amount - COALESCE(refunds.refunded_amount, 0)), 0) AS amount
          FROM financial_records payment
          LEFT JOIN (
            SELECT refund_of_id, SUM(refund_amount) AS refunded_amount
            FROM financial_records WHERE clinic_id = ? AND is_refund = 1
            GROUP BY refund_of_id
          ) refunds ON refunds.refund_of_id = payment.id
          WHERE payment.clinic_id = ? AND payment.appointment_id = ? AND payment.is_refund = 0
        `).get(req.clinicId, req.clinicId, appointment_id).amount;
        const appointment = db.prepare('SELECT service_fee FROM appointments WHERE id = ? AND clinic_id = ?').get(appointment_id, req.clinicId);
        const remaining = Math.max(0, Number(appointment.service_fee || 0) - Number(paid || 0));
        if (Number(amount) > remaining + 0.000001) {
          const err = new Error('Payment exceeds the remaining appointment balance.'); err.statusCode = 422; throw err;
        }
      }
      return insertRecord.run(
      req.clinicId,
      refund ? (visit_id || req.originalPayment.visit_id || null) : (visit_id || null),
      patient_id || null,
      refund ? (appointment_id || req.originalPayment.appointment_id || null) : (appointment_id || null),
      refund ? req.originalPayment.service_type : service_type,
      refund ? 0 : amount, refund ? req.originalPayment.payment_method : payment_method,
      refund ? 1 : 0, refund ? Number(refund_amount) : 0, refund_reason || null, refund ? refund_of_id : null, notes || null,
      req.user.id, clinicDate(db, req.clinicId)
      );
    });
    const result = create.immediate();

    auditLog({
      clinicId: req.clinicId,
      userId: req.user.id,
      action: refund ? 'RECORD_REFUND' : 'RECORD_PAYMENT',
      entityType: 'financial_record',
      entityId: result.lastInsertRowid,
      details: JSON.stringify(refund
        ? { refund_amount: Number(refund_amount), refund_of_id, payment_method: req.originalPayment.payment_method }
        : { amount, service_type, payment_method }),
      ipAddress: req.ip,
    });

    const record = db.prepare('SELECT * FROM financial_records WHERE id = ?').get(result.lastInsertRowid);
    res.status(201).json({ success: true, message: 'Payment recorded.', data: record });
  } catch (err) { next(err); }
});

/**
 * @route GET /api/v1/financial/report/daily
 */
router.get('/report/daily', (req, res, next) => {
  try {
    const db = getDb();
    const date = req.query.date || clinicDate(getDb(), req.clinicId);

    const records = db.prepare(`
      SELECT fr.*, p.full_name as patient_name, u.full_name as recorded_by_name
      FROM financial_records fr
      LEFT JOIN patients p ON fr.patient_id = p.id AND p.clinic_id = fr.clinic_id
      LEFT JOIN users u ON fr.recorded_by = u.id AND u.clinic_id = fr.clinic_id
      WHERE fr.clinic_id = ? AND fr.recorded_local_date = ?
      ORDER BY fr.recorded_at ASC
    `).all(req.clinicId, date);

    const summary = db.prepare(`
      SELECT
        COUNT(*) as total_transactions,
        COALESCE(SUM(CASE WHEN is_refund = 0 THEN amount ELSE 0 END), 0) as gross_income,
        COALESCE(SUM(CASE WHEN is_refund = 1 THEN refund_amount ELSE 0 END), 0) as total_refunds,
        COALESCE(SUM(CASE WHEN is_refund = 0 THEN amount ELSE 0 END), 0) - COALESCE(SUM(CASE WHEN is_refund = 1 THEN refund_amount ELSE 0 END), 0) as net_income,
        COALESCE(SUM(CASE WHEN payment_method = 'cash' AND is_refund = 0 THEN amount ELSE 0 END), 0) as cash_income,
        COALESCE(SUM(CASE WHEN payment_method = 'insurance' AND is_refund = 0 THEN amount ELSE 0 END), 0) as insurance_income,
        COALESCE(SUM(CASE WHEN payment_method = 'card' AND is_refund = 0 THEN amount ELSE 0 END), 0) as card_income
      FROM financial_records WHERE clinic_id = ? AND recorded_local_date = ?
    `).get(req.clinicId, date);

    const byServiceType = db.prepare(`
      SELECT service_type, COUNT(*) as count, COALESCE(SUM(CASE WHEN is_refund=0 THEN amount ELSE 0 END), 0) as total
      FROM financial_records WHERE clinic_id = ? AND recorded_local_date = ?
      GROUP BY service_type
    `).all(req.clinicId, date);

    res.json({ success: true, data: { date, summary, byServiceType, records } });
  } catch (err) { next(err); }
});

/**
 * @route GET /api/v1/financial/report/weekly
 */
router.get('/report/weekly', (req, res, next) => {
  try {
    const db = getDb();
    const refDate = req.query.week ? dayjs(req.query.week) : dayjs(clinicDate(getDb(), req.clinicId));
    const weekStart = refDate.startOf('week').format('YYYY-MM-DD');
    const weekEnd = refDate.endOf('week').format('YYYY-MM-DD');

    const dailyBreakdown = db.prepare(`
      SELECT recorded_local_date as day,
        COALESCE(SUM(CASE WHEN is_refund=0 THEN amount ELSE 0 END), 0) as gross,
        COALESCE(SUM(CASE WHEN is_refund=1 THEN refund_amount ELSE 0 END), 0) as refunds,
        COUNT(CASE WHEN is_refund=0 THEN 1 END) as transactions
      FROM financial_records
      WHERE clinic_id = ? AND recorded_local_date BETWEEN ? AND ?
      GROUP BY day ORDER BY day ASC
    `).all(req.clinicId, weekStart, weekEnd);

    const summary = db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN is_refund=0 THEN amount ELSE 0 END), 0) as gross_income,
        COALESCE(SUM(CASE WHEN is_refund=1 THEN refund_amount ELSE 0 END), 0) as total_refunds,
        COALESCE(SUM(CASE WHEN is_refund=0 THEN amount ELSE 0 END), 0) - COALESCE(SUM(CASE WHEN is_refund=1 THEN refund_amount ELSE 0 END), 0) as net_income
      FROM financial_records WHERE clinic_id = ? AND recorded_local_date BETWEEN ? AND ?
    `).get(req.clinicId, weekStart, weekEnd);

    res.json({ success: true, data: { weekStart, weekEnd, summary, dailyBreakdown } });
  } catch (err) { next(err); }
});

/**
 * @route GET /api/v1/financial/report/monthly
 */
router.get('/report/monthly', (req, res, next) => {
  try {
    const db = getDb();
    const month = req.query.month || clinicDate(getDb(), req.clinicId).slice(0, 7);
    const [year, mon] = month.split('-');
    const startDate = `${year}-${mon}-01`;
    const endDate = dayjs(startDate).endOf('month').format('YYYY-MM-DD');

    const weeklyBreakdown = db.prepare(`
      SELECT strftime('%W', recorded_local_date) as week_num,
        COALESCE(SUM(CASE WHEN is_refund=0 THEN amount ELSE 0 END), 0) as gross,
        COUNT(CASE WHEN is_refund=0 THEN 1 END) as transactions
      FROM financial_records
      WHERE clinic_id = ? AND recorded_local_date BETWEEN ? AND ?
      GROUP BY week_num ORDER BY week_num ASC
    `).all(req.clinicId, startDate, endDate);

    const byService = db.prepare(`
      SELECT service_type, COUNT(*) as count,
        COALESCE(SUM(CASE WHEN is_refund=0 THEN amount ELSE 0 END), 0) as total
      FROM financial_records WHERE clinic_id = ? AND recorded_local_date BETWEEN ? AND ?
      GROUP BY service_type
    `).all(req.clinicId, startDate, endDate);

    const summary = db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN is_refund=0 THEN amount ELSE 0 END), 0) as gross_income,
        COALESCE(SUM(CASE WHEN is_refund=1 THEN refund_amount ELSE 0 END), 0) as total_refunds,
        COALESCE(SUM(CASE WHEN is_refund=0 THEN amount ELSE 0 END), 0) - COALESCE(SUM(CASE WHEN is_refund=1 THEN refund_amount ELSE 0 END), 0) as net_income,
        COUNT(DISTINCT recorded_local_date) as working_days,
        COUNT(CASE WHEN is_refund=0 THEN 1 END) as total_transactions
      FROM financial_records WHERE clinic_id = ? AND recorded_local_date BETWEEN ? AND ?
    `).get(req.clinicId, startDate, endDate);

    res.json({ success: true, data: { month, startDate, endDate, summary, byService, weeklyBreakdown } });
  } catch (err) { next(err); }
});

/**
 * @route GET /api/v1/financial/report/shift-end
 */
router.get('/report/shift-end', (req, res, next) => {
  try {
    const db = getDb();
    const date = req.query.date || clinicDate(getDb(), req.clinicId);

    const visitCounts = db.prepare(`
      SELECT a.visit_type, COUNT(*) as count, COALESCE(SUM(a.service_fee), 0) as expected_revenue
      FROM appointments a
      WHERE a.clinic_id = ? AND a.appointment_date = ? AND a.status NOT IN ('cancelled','booked')
      GROUP BY a.visit_type
    `).all(req.clinicId, date);

    const completedCount = db.prepare(`
      SELECT COUNT(*) as count FROM appointments
      WHERE clinic_id = ? AND appointment_date = ? AND status = 'completed'
    `).get(req.clinicId, date);

    const financial = db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN is_refund=0 AND payment_method='cash' THEN amount ELSE 0 END), 0) as cash_collected,
        COALESCE(SUM(CASE WHEN is_refund=0 AND payment_method='insurance' THEN amount ELSE 0 END), 0) as insurance_collected,
        COALESCE(SUM(CASE WHEN is_refund=0 AND payment_method='card' THEN amount ELSE 0 END), 0) as card_collected,
        COALESCE(SUM(CASE WHEN is_refund=1 AND payment_method='cash' THEN refund_amount ELSE 0 END), 0) as cash_refunds,
        COALESCE(SUM(CASE WHEN is_refund=1 THEN refund_amount ELSE 0 END), 0) as total_refunds,
        COALESCE(SUM(CASE WHEN is_refund=0 THEN amount ELSE 0 END), 0) as gross_total
      FROM financial_records WHERE clinic_id = ? AND recorded_local_date = ?
    `).get(req.clinicId, date);

    const netCash = (financial.cash_collected || 0) - (financial.cash_refunds || 0);

    const transactions = db.prepare(`
      SELECT fr.*, p.full_name as patient_name, p.patient_code
      FROM financial_records fr
      LEFT JOIN patients p ON fr.patient_id = p.id AND p.clinic_id = fr.clinic_id
      WHERE fr.clinic_id = ? AND fr.recorded_local_date = ? ORDER BY fr.recorded_at ASC
    `).all(req.clinicId, date);

    res.json({
      success: true,
      data: {
        date,
        visitCounts,
        completedVisits: completedCount.count,
        financial: {
          ...financial,
          net_cash_in_drawer: netCash,
        },
        transactions,
        generatedAt: new Date().toISOString(),
        generatedBy: req.user.full_name,
      },
    });
  } catch (err) { next(err); }
});

module.exports = router;
