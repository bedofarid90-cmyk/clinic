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

router.get('/updates', (req, res, next) => {
  try {
    const updates = getDb().prepare('SELECT * FROM platform_updates ORDER BY created_at DESC LIMIT 50').all();
    res.json({ success: true, data: updates });
  } catch (err) { next(err); }
});

router.post('/updates', (req, res, next) => {
  try {
    const { title, version, body, is_published = true } = req.body;
    if (typeof title !== 'string' || !title.trim() || title.length > 160 || typeof body !== 'string' || !body.trim() || body.length > 5000 || (version != null && (typeof version !== 'string' || version.length > 40)) || typeof is_published !== 'boolean') {
      return res.status(400).json({ success: false, message: 'Provide a title (max 160), body (max 5000), optional version (max 40), and a valid publish state.' });
    }
    const db = getDb();
    const result = db.prepare(`INSERT INTO platform_updates (title, version, body, is_published, created_by, published_at)
      VALUES (?, ?, ?, ?, ?, CASE WHEN ? = 1 THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') ELSE NULL END)`)
      .run(title.trim(), version?.trim() || null, body.trim(), is_published ? 1 : 0, req.user.id, is_published ? 1 : 0);
    const update = db.prepare('SELECT * FROM platform_updates WHERE id = ?').get(result.lastInsertRowid);
    auditLog({ userId: req.user.id, action: 'PLATFORM_UPDATE_PUBLISHED', entityType: 'platform_update', entityId: update.id, details: JSON.stringify({ title: update.title, is_published: update.is_published }), ipAddress: req.ip });
    res.status(201).json({ success: true, data: update });
  } catch (err) { next(err); }
});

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
      FROM clinics WHERE slug NOT IN ('demo-clinic','demo-showcase')
    `).get();

    const mrrRow = db.prepare(`
      SELECT COALESCE(SUM(sp.price_monthly), 0) as mrr
      FROM clinics c
      JOIN subscription_plans sp ON c.plan_id = sp.id
      WHERE c.slug NOT IN ('demo-clinic','demo-showcase') AND c.subscription_status = 'active' AND c.is_active = 1
        AND c.current_period_end IS NOT NULL
        AND datetime(c.current_period_end) >= datetime('now')
        AND EXISTS (
          SELECT 1 FROM subscription_invoices si
          WHERE si.clinic_id = c.id AND si.plan_id = c.plan_id
            AND si.status = 'paid' AND si.amount > 0
        )
    `).get();

    const totalRevenueRow = db.prepare(`
      SELECT COALESCE(SUM(si.amount), 0) as total_billing_revenue
      FROM subscription_invoices si
      JOIN clinics c ON c.id = si.clinic_id
      WHERE c.slug NOT IN ('demo-clinic','demo-showcase') AND si.status = 'paid' AND si.amount > 0
    `).get();

    const platformCounts = {
      total_patients: db.prepare("SELECT COUNT(*) as cnt FROM patients p JOIN clinics c ON c.id = p.clinic_id WHERE c.slug NOT IN ('demo-clinic','demo-showcase')").get().cnt,
      total_visits: db.prepare("SELECT COUNT(*) as cnt FROM visits v JOIN clinics c ON c.id = v.clinic_id WHERE c.slug NOT IN ('demo-clinic','demo-showcase') AND v.status <> 'cancelled'").get().cnt,
      total_users: db.prepare("SELECT COUNT(*) as cnt FROM users u JOIN clinics c ON c.id = u.clinic_id WHERE u.role <> 'super_admin' AND c.slug NOT IN ('demo-clinic','demo-showcase')").get().cnt,
    };

    const recentInvoices = db.prepare(`
      SELECT si.*, c.name as clinic_name, c.slug as clinic_slug, sp.name as plan_name
      FROM subscription_invoices si
      JOIN clinics c ON si.clinic_id = c.id
      LEFT JOIN subscription_plans sp ON si.plan_id = sp.id
      WHERE c.slug NOT IN ('demo-clinic','demo-showcase') AND si.status <> 'trial' AND si.amount > 0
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
      WHERE c.slug <> 'demo-clinic'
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

    const { plan_id, subscription_status, is_active, extend_days, mark_paid } = req.body;
    if (subscription_status !== undefined && !['active', 'past_due', 'suspended', 'cancelled', 'trialing'].includes(subscription_status)) {
      return res.status(400).json({ success: false, message: 'Invalid subscription status.' });
    }
    if (is_active !== undefined && typeof is_active !== 'boolean') {
      return res.status(400).json({ success: false, message: 'is_active must be a boolean.' });
    }
    if (mark_paid !== undefined && typeof mark_paid !== 'boolean') {
      return res.status(400).json({ success: false, message: 'mark_paid must be a boolean.' });
    }
    if (extend_days !== undefined && (!Number.isInteger(Number(extend_days)) || Number(extend_days) < 1 || Number(extend_days) > 365)) {
      return res.status(400).json({ success: false, message: 'extend_days must be between 1 and 365.' });
    }
    if (subscription_status === 'active' && clinic.subscription_status !== 'active' && mark_paid !== true && !plan_id) {
      return res.status(400).json({ success: false, message: 'Confirm the offline subscription payment before activating this clinic.' });
    }
    if (extend_days !== undefined && (clinic.subscription_status !== 'active' || !clinic.is_active)) {
      return res.status(400).json({ success: false, message: 'Activate and record payment before extending this subscription.' });
    }

    let maxUsers = clinic.max_users;
    let maxPatients = clinic.max_patients;
    let maxStorageMb = clinic.max_storage_mb;

    let paymentPlan = null;
    if (plan_id) {
      paymentPlan = db.prepare('SELECT * FROM subscription_plans WHERE id = ? AND is_active = 1').get(plan_id);
      if (!paymentPlan) return res.status(400).json({ success: false, message: 'Invalid plan_id.' });
      maxUsers = paymentPlan.max_users;
      maxPatients = paymentPlan.max_patients;
      maxStorageMb = paymentPlan.max_storage_mb;
    }

    const planChanged = Boolean(plan_id && plan_id !== clinic.plan_id);
    const isRenewal = extend_days !== undefined && Number(extend_days) > 0;
    const recordPayment = mark_paid === true || planChanged || isRenewal;
    const paidAt = recordPayment ? new Date() : null;
    if (recordPayment && !paymentPlan) {
      paymentPlan = db.prepare('SELECT * FROM subscription_plans WHERE id = ? AND is_active = 1').get(clinic.plan_id);
      if (!paymentPlan) return res.status(400).json({ success: false, message: 'Invalid clinic plan.' });
    }

    let nextPeriodEnd = clinic.current_period_end;
    if (extend_days && Number(extend_days) > 0) {
      const base = clinic.current_period_end ? Math.max(Date.now(), new Date(clinic.current_period_end).getTime()) : Date.now();
      nextPeriodEnd = new Date(base + Number(extend_days) * 86400_000).toISOString();
    }
    if (recordPayment) {
      const base = isRenewal && clinic.current_period_end
        ? Math.max(paidAt.getTime(), new Date(clinic.current_period_end).getTime())
        : paidAt.getTime();
      nextPeriodEnd = new Date(base + (isRenewal ? Number(extend_days) : 30) * 86400_000).toISOString();
    }

    const updateClinicStatement = db.prepare(`
      UPDATE clinics SET
        plan_id = COALESCE(?, plan_id),
        subscription_status = COALESCE(?, subscription_status),
        is_active = COALESCE(?, is_active),
        current_period_end = ?,
        trial_ends_at = CASE WHEN ? = 1 THEN NULL ELSE trial_ends_at END,
        max_users = ?,
        max_patients = ?,
        max_storage_mb = ?
      WHERE id = ?
    `);

    db.transaction(() => {
      updateClinicStatement.run(
        plan_id || null,
        recordPayment ? 'active' : (subscription_status || null),
        recordPayment ? 1 : (is_active !== undefined ? (is_active ? 1 : 0) : null),
        nextPeriodEnd,
        recordPayment ? 1 : 0,
        maxUsers,
        maxPatients,
        maxStorageMb,
        req.params.id
      );

      if (recordPayment) {
        db.prepare(`
          INSERT INTO subscription_invoices (
            clinic_id, plan_id, amount, currency, status, billing_period_start,
            billing_period_end, paid_at, notes
          ) VALUES (?, ?, ?, ?, 'paid', ?, ?, ?, ?)
        `).run(
          clinic.id,
          paymentPlan.id,
          paymentPlan.price_monthly,
          paymentPlan.currency,
          isRenewal && clinic.current_period_end && new Date(clinic.current_period_end).getTime() > paidAt.getTime()
            ? clinic.current_period_end
            : paidAt.toISOString(),
          nextPeriodEnd,
          paidAt.toISOString(),
          isRenewal ? 'Offline renewal payment confirmed by platform administrator' : 'Offline payment confirmed by platform administrator',
        );
      }
    })();

    const updated = db.prepare('SELECT * FROM clinics WHERE id = ?').get(req.params.id);
    auditLog({
      clinicId: clinic.id,
      userId: req.user.id,
      action: 'SUPER_ADMIN_UPDATE_CLINIC',
      entityType: 'clinics',
      entityId: clinic.id,
      details: JSON.stringify({ plan_id, subscription_status, is_active, extend_days, payment_recorded: recordPayment, payment_amount: paymentPlan?.price_monthly || null }),
      ipAddress: req.ip,
    });

    res.json({ success: true, message: 'Clinic updated.', data: updated });
  } catch (err) { next(err); }
});

module.exports = router;
