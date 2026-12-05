'use strict';

/**
 * @file routes/superAdmin.js
 * @description SaaS Platform Super Admin management routes: MRR analytics, tenant clinics, and subscriptions.
 */

const express = require('express');
const { param } = require('express-validator');
const { getDb } = require('../database/db');
const { authenticateToken, requireRole, auditLog } = require('../middleware/auth');

const router = express.Router();
router.use(authenticateToken, requireRole('super_admin'));

/**
 * @route GET /api/v1/super-admin/overview
 * @desc Platform-wide SaaS KPIs (tenants, MRR, patients, visits, recent invoices)
 */
router.get('/overview', (req, res, next) => {
  try {
    const db = getDb();

    const clinicStats = db.prepare(`
      SELECT
        COUNT(*) as total_clinics,
        SUM(CASE WHEN subscription_status = 'active' AND is_active = 1 THEN 1 ELSE 0 END) as active_clinics,
        SUM(CASE WHEN subscription_status = 'trialing' AND is_active = 1 THEN 1 ELSE 0 END) as trialing_clinics,
        SUM(CASE WHEN subscription_status = 'suspended' OR is_active = 0 THEN 1 ELSE 0 END) as suspended_clinics
      FROM clinics
    `).get();

    const mrrRow = db.prepare(`
      SELECT COALESCE(SUM(sp.price_monthly), 0) as mrr
      FROM clinics c
      JOIN subscription_plans sp ON c.plan_id = sp.id
      WHERE c.subscription_status = 'active' AND c.is_active = 1
    `).get();

    const totalRevenueRow = db.prepare(`
      SELECT COALESCE(SUM(amount), 0) as total_billing_revenue
      FROM subscription_invoices WHERE status = 'paid'
    `).get();

    const platformCounts = {
      total_patients: db.prepare('SELECT COUNT(*) as cnt FROM patients').get().cnt,
      total_visits: db.prepare('SELECT COUNT(*) as cnt FROM visits').get().cnt,
      total_users: db.prepare("SELECT COUNT(*) as cnt FROM users WHERE role != 'super_admin'").get().cnt,
    };

    const recentInvoices = db.prepare(`
      SELECT si.*, c.name as clinic_name, c.slug as clinic_slug, sp.name as plan_name
      FROM subscription_invoices si
      JOIN clinics c ON si.clinic_id = c.id
      LEFT JOIN subscription_plans sp ON si.plan_id = sp.id
      ORDER BY si.created_at DESC
      LIMIT 15
    `).all();

    res.json({
      success: true,
      data: {
        ...clinicStats,
        mrr: mrrRow.mrr,
        total_billing_revenue: totalRevenueRow.total_billing_revenue,
        ...platformCounts,
        recentInvoices,
      },
    });
  } catch (err) { next(err); }
});

/**
 * @route GET /api/v1/super-admin/clinics
 * @desc List all tenant clinics with live usage stats
 */
router.get('/clinics', (req, res, next) => {
  try {
    const db = getDb();
    const clinics = db.prepare(`
      SELECT c.*, sp.name as plan_name, sp.price_monthly,
        (SELECT COUNT(*) FROM patients p WHERE p.clinic_id = c.id) as patients_count,
        (SELECT COUNT(*) FROM users u WHERE u.clinic_id = c.id AND u.is_active = 1) as users_count,
        (SELECT COUNT(*) FROM visits v WHERE v.clinic_id = c.id) as visits_count,
        (SELECT COALESCE(SUM(file_size), 0) FROM ultrasound_attachments ua WHERE ua.clinic_id = c.id) as storage_bytes
      FROM clinics c
      LEFT JOIN subscription_plans sp ON c.plan_id = sp.id
      ORDER BY c.created_at DESC
    `).all();

    res.json({ success: true, data: clinics });
  } catch (err) { next(err); }
});

/**
 * @route PATCH /api/v1/super-admin/clinics/:id
 * @desc Update clinic subscription status, plan, or active state
 */
router.patch('/clinics/:id', [param('id').isInt().toInt()], (req, res, next) => {
  try {
    const db = getDb();
    const clinic = db.prepare('SELECT * FROM clinics WHERE id = ?').get(req.params.id);
    if (!clinic) return res.status(404).json({ success: false, message: 'Clinic not found.' });

    const { plan_id, subscription_status, is_active, extend_days } = req.body;

    let maxUsers = clinic.max_users;
    let maxPatients = clinic.max_patients;
    let maxStorageMb = clinic.max_storage_mb;

    if (plan_id) {
      const plan = db.prepare('SELECT * FROM subscription_plans WHERE id = ?').get(plan_id);
      if (!plan) return res.status(400).json({ success: false, message: 'Invalid plan_id.' });
      maxUsers = plan.max_users;
      maxPatients = plan.max_patients;
      maxStorageMb = plan.max_storage_mb;
    }

    let nextPeriodEnd = clinic.current_period_end;
    if (extend_days && Number(extend_days) > 0) {
      const base = clinic.current_period_end ? Math.max(Date.now(), new Date(clinic.current_period_end).getTime()) : Date.now();
      nextPeriodEnd = new Date(base + Number(extend_days) * 86400_000).toISOString();
    }

    db.prepare(`
      UPDATE clinics SET
        plan_id = COALESCE(?, plan_id),
        subscription_status = COALESCE(?, subscription_status),
        is_active = COALESCE(?, is_active),
        current_period_end = ?,
        max_users = ?,
        max_patients = ?,
        max_storage_mb = ?
      WHERE id = ?
    `).run(
      plan_id || null,
      subscription_status || null,
      is_active !== undefined ? (is_active ? 1 : 0) : null,
      nextPeriodEnd,
      maxUsers,
      maxPatients,
      maxStorageMb,
      req.params.id
    );

    const updated = db.prepare('SELECT * FROM clinics WHERE id = ?').get(req.params.id);
    auditLog({
      clinicId: clinic.id,
      userId: req.user.id,
      action: 'SUPER_ADMIN_UPDATE_CLINIC',
      entityType: 'clinics',
      entityId: clinic.id,
      details: JSON.stringify({ plan_id, subscription_status, is_active, extend_days }),
      ipAddress: req.ip,
    });

    res.json({ success: true, message: 'Clinic updated.', data: updated });
  } catch (err) { next(err); }
});

module.exports = router;
