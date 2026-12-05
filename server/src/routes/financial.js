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
  requireActiveSubscription,
  auditLog,
} = require('../middleware/auth');
const dayjs = require('dayjs');

const router = express.Router();
router.use(authenticateToken, requireTenant, requireRole('receptionist', 'main_doctor'));

/**
 * @route POST /api/v1/financial/record
 * @access receptionist, main_doctor
 */
router.post('/record', requireActiveSubscription, [
  body('service_type').isIn(['new_consultation', 'follow_up', 'pregnancy_check', 'ultrasound_only', 'other']),
  body('amount').isFloat({ min: 0 }).withMessage('Amount must be a positive number'),
  body('payment_method').optional().isIn(['cash', 'insurance', 'card']),
], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, message: errors.array()[0].msg, errors: errors.array() });

    const db = getDb();
    const {
      visit_id, patient_id, appointment_id, service_type,
      amount, payment_method = 'cash',
      is_refund = false, refund_amount = 0, refund_reason, notes,
    } = req.body;

    if (patient_id) {
      const patient = db.prepare('SELECT id FROM patients WHERE id = ? AND clinic_id = ?').get(patient_id, req.clinicId);
      if (!patient) return res.status(404).json({ success: false, message: 'Patient not found in this clinic.' });
    }

    const result = db.prepare(`
      INSERT INTO financial_records
        (clinic_id, visit_id, patient_id, appointment_id, service_type, amount, payment_method, is_refund, refund_amount, refund_reason, notes, recorded_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      req.clinicId,
      visit_id || null, patient_id || null, appointment_id || null,
      service_type, amount, payment_method,
      is_refund ? 1 : 0, refund_amount || 0, refund_reason || null, notes || null,
      req.user.id
    );

    auditLog({
      clinicId: req.clinicId,
      userId: req.user.id,
      action: 'RECORD_PAYMENT',
      entityType: 'financial_record',
      entityId: result.lastInsertRowid,
      details: JSON.stringify({ amount, service_type, payment_method }),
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
    const date = req.query.date || dayjs().format('YYYY-MM-DD');

    const records = db.prepare(`
      SELECT fr.*, p.full_name as patient_name, u.full_name as recorded_by_name
      FROM financial_records fr
      LEFT JOIN patients p ON fr.patient_id = p.id
      LEFT JOIN users u ON fr.recorded_by = u.id
      WHERE fr.clinic_id = ? AND date(fr.recorded_at) = ?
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
      FROM financial_records WHERE clinic_id = ? AND date(recorded_at) = ?
    `).get(req.clinicId, date);

    const byServiceType = db.prepare(`
      SELECT service_type, COUNT(*) as count, COALESCE(SUM(CASE WHEN is_refund=0 THEN amount ELSE 0 END), 0) as total
      FROM financial_records WHERE clinic_id = ? AND date(recorded_at) = ?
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
    const refDate = req.query.week ? dayjs(req.query.week) : dayjs();
    const weekStart = refDate.startOf('week').format('YYYY-MM-DD');
    const weekEnd = refDate.endOf('week').format('YYYY-MM-DD');

    const dailyBreakdown = db.prepare(`
      SELECT date(recorded_at) as day,
        COALESCE(SUM(CASE WHEN is_refund=0 THEN amount ELSE 0 END), 0) as gross,
        COALESCE(SUM(CASE WHEN is_refund=1 THEN refund_amount ELSE 0 END), 0) as refunds,
        COUNT(CASE WHEN is_refund=0 THEN 1 END) as transactions
      FROM financial_records
      WHERE clinic_id = ? AND date(recorded_at) BETWEEN ? AND ?
      GROUP BY day ORDER BY day ASC
    `).all(req.clinicId, weekStart, weekEnd);

    const summary = db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN is_refund=0 THEN amount ELSE 0 END), 0) as gross_income,
        COALESCE(SUM(CASE WHEN is_refund=1 THEN refund_amount ELSE 0 END), 0) as total_refunds,
        COALESCE(SUM(CASE WHEN is_refund=0 THEN amount ELSE 0 END), 0) - COALESCE(SUM(CASE WHEN is_refund=1 THEN refund_amount ELSE 0 END), 0) as net_income
      FROM financial_records WHERE clinic_id = ? AND date(recorded_at) BETWEEN ? AND ?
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
    const month = req.query.month || dayjs().format('YYYY-MM');
    const [year, mon] = month.split('-');
    const startDate = `${year}-${mon}-01`;
    const endDate = dayjs(startDate).endOf('month').format('YYYY-MM-DD');

    const weeklyBreakdown = db.prepare(`
      SELECT strftime('%W', recorded_at) as week_num,
        COALESCE(SUM(CASE WHEN is_refund=0 THEN amount ELSE 0 END), 0) as gross,
        COUNT(CASE WHEN is_refund=0 THEN 1 END) as transactions
      FROM financial_records
      WHERE clinic_id = ? AND date(recorded_at) BETWEEN ? AND ?
      GROUP BY week_num ORDER BY week_num ASC
    `).all(req.clinicId, startDate, endDate);

    const byService = db.prepare(`
      SELECT service_type, COUNT(*) as count,
        COALESCE(SUM(CASE WHEN is_refund=0 THEN amount ELSE 0 END), 0) as total
      FROM financial_records WHERE clinic_id = ? AND date(recorded_at) BETWEEN ? AND ?
      GROUP BY service_type
    `).all(req.clinicId, startDate, endDate);

    const summary = db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN is_refund=0 THEN amount ELSE 0 END), 0) as gross_income,
        COALESCE(SUM(CASE WHEN is_refund=1 THEN refund_amount ELSE 0 END), 0) as total_refunds,
        COALESCE(SUM(CASE WHEN is_refund=0 THEN amount ELSE 0 END), 0) - COALESCE(SUM(CASE WHEN is_refund=1 THEN refund_amount ELSE 0 END), 0) as net_income,
        COUNT(DISTINCT date(recorded_at)) as working_days,
        COUNT(CASE WHEN is_refund=0 THEN 1 END) as total_transactions
      FROM financial_records WHERE clinic_id = ? AND date(recorded_at) BETWEEN ? AND ?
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
    const date = req.query.date || dayjs().format('YYYY-MM-DD');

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
        COALESCE(SUM(CASE WHEN is_refund=1 THEN refund_amount ELSE 0 END), 0) as total_refunds,
        COALESCE(SUM(CASE WHEN is_refund=0 THEN amount ELSE 0 END), 0) as gross_total
      FROM financial_records WHERE clinic_id = ? AND date(recorded_at) = ?
    `).get(req.clinicId, date);

    const netCash = (financial.cash_collected || 0) - (financial.total_refunds || 0);

    const transactions = db.prepare(`
      SELECT fr.*, p.full_name as patient_name, p.patient_code
      FROM financial_records fr
      LEFT JOIN patients p ON fr.patient_id = p.id
      WHERE fr.clinic_id = ? AND date(fr.recorded_at) = ? ORDER BY fr.recorded_at ASC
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
