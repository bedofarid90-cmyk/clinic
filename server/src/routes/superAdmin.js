'use strict';

/**
 * @file routes/superAdmin.js
 * @description SaaS Platform Super Admin management routes: MRR analytics, tenant clinics, and subscriptions.
 */

const express = require('express');
const { param, validationResult } = require('express-validator');
const { getDb } = require('../database/db');
const { authenticateToken, requireRole, auditLog } = require('../middleware/auth');
const { CLINIC_FEATURES, normalizeFeatures } = require('../utils/clinicFeatures');

const router = express.Router();
router.use(authenticateToken, requireRole('super_admin'));

function parsePlanFeatures(raw) {
  if (Array.isArray(raw)) raw = JSON.stringify(raw);
  if (typeof raw !== 'string' || raw.length > 8000) return null;
  try {
    const value = JSON.parse(raw);
    if (!Array.isArray(value) || value.length > 25 || value.some((item) => typeof item !== 'string' || !item.trim() || item.length > 250)) return null;
    return JSON.stringify(value.map((item) => item.trim()));
  } catch { return null; }
}

function parsePlanFeatureFlags(raw) {
  if (raw === undefined || raw === null) return JSON.stringify(CLINIC_FEATURES);
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch { return null; }
  }
  const normalized = normalizeFeatures(raw);
  return Array.isArray(normalized) ? JSON.stringify(normalized) : null;
}

function validatePlan(body, isCreate) {
  const id = String(body.id || '').trim().toLowerCase();
  const name = String(body.name || '').trim();
  const price = Number(body.price_monthly);
  const maxUsers = Number(body.max_users);
  const maxPatients = Number(body.max_patients);
  const maxStorage = Number(body.max_storage_mb);
  const currency = String(body.currency || 'EGP').trim().toUpperCase();
  const features = parsePlanFeatures(body.features ?? body.features_json);
  const featureFlags = parsePlanFeatureFlags(body.feature_flags ?? body.feature_flags_json);
  if ((isCreate && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) || id.length > 40 || !name || name.length > 100 ||
      !Number.isFinite(price) || price < 0 || price > 100000000 || !/^[A-Z]{3}$/.test(currency) ||
      !Number.isInteger(maxUsers) || maxUsers < 1 || maxUsers > 10000 || !Number.isInteger(maxPatients) || maxPatients < 1 || maxPatients > 10000000 ||
      !Number.isInteger(maxStorage) || maxStorage < 1 || maxStorage > 10000000 || !features || !featureFlags ||
      (body.is_active !== undefined && ![true, false, 0, 1].includes(body.is_active))) return null;
  return { id, name, price_monthly: price, currency, max_users: maxUsers, max_patients: maxPatients, max_storage_mb: maxStorage, features_json: features, feature_flags_json: featureFlags, is_active: body.is_active === undefined ? 1 : Number(body.is_active) };
}

router.get('/plans', (req, res, next) => {
  try {
    const plans = getDb().prepare(`SELECT sp.*, (SELECT COUNT(*) FROM clinics c WHERE c.plan_id = sp.id) AS clinics_count
      FROM subscription_plans sp ORDER BY sp.price_monthly ASC, sp.id ASC`).all()
      .map((plan) => {
        try { return { ...plan, is_active: Boolean(plan.is_active), features: JSON.parse(plan.features_json || '[]'), feature_flags: JSON.parse(plan.feature_flags_json || '[]') }; }
        catch { return { ...plan, is_active: Boolean(plan.is_active), features: [], feature_flags: [] }; }
      });
    res.json({ success: true, data: plans });
  } catch (err) { next(err); }
});

router.post('/plans', (req, res, next) => {
  try {
    const plan = validatePlan(req.body, true);
    if (!plan) return res.status(400).json({ success: false, message: 'Provide a valid plan code, name, price, currency, positive quotas, feature list, and active state.' });
    const db = getDb();
    db.prepare(`INSERT INTO subscription_plans (id, name, price_monthly, currency, max_users, max_patients, max_storage_mb, features_json, feature_flags_json, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(plan.id, plan.name, plan.price_monthly, plan.currency, plan.max_users, plan.max_patients, plan.max_storage_mb, plan.features_json, plan.feature_flags_json, plan.is_active);
    auditLog({ userId: req.user.id, action: 'CREATE_SUBSCRIPTION_PLAN', entityType: 'subscription_plan', details: JSON.stringify({ plan_id: plan.id }), ipAddress: req.ip });
    res.status(201).json({ success: true, data: db.prepare('SELECT * FROM subscription_plans WHERE id = ?').get(plan.id) });
  } catch (err) {
    if (err.code === 'SQLITE_CONSTRAINT_PRIMARYKEY' || err.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ success: false, message: 'A subscription plan with this code already exists.' });
    next(err);
  }
});

router.put('/plans/:id', (req, res, next) => {
  try {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(req.params.id)) return res.status(400).json({ success: false, message: 'Invalid subscription plan code.' });
    const db = getDb();
    const current = db.prepare('SELECT * FROM subscription_plans WHERE id = ?').get(req.params.id);
    if (!current) return res.status(404).json({ success: false, message: 'Subscription plan not found.' });
    const merged = validatePlan({
      id: current.id, name: req.body.name ?? current.name, price_monthly: req.body.price_monthly ?? current.price_monthly,
      currency: req.body.currency ?? current.currency, max_users: req.body.max_users ?? current.max_users,
      max_patients: req.body.max_patients ?? current.max_patients, max_storage_mb: req.body.max_storage_mb ?? current.max_storage_mb,
      features_json: req.body.features ?? req.body.features_json ?? current.features_json,
      feature_flags_json: req.body.feature_flags ?? req.body.feature_flags_json ?? current.feature_flags_json,
      is_active: req.body.is_active === undefined ? Boolean(current.is_active) : req.body.is_active,
    }, false);
    if (!merged) return res.status(400).json({ success: false, message: 'Plan fields are invalid. Check the name, price, currency, positive whole-number quotas, included features and feature dependencies.' });
    if (current.is_active && !merged.is_active && db.prepare('SELECT COUNT(*) AS count FROM subscription_plans WHERE is_active = 1').get().count <= 1) {
      return res.status(422).json({ success: false, message: 'At least one subscription plan must remain active.' });
    }
    db.transaction(() => {
      db.prepare(`UPDATE subscription_plans SET name = ?, price_monthly = ?, currency = ?, max_users = ?, max_patients = ?, max_storage_mb = ?, features_json = ?, feature_flags_json = ?, is_active = ? WHERE id = ?`)
        .run(merged.name, merged.price_monthly, merged.currency, merged.max_users, merged.max_patients, merged.max_storage_mb, merged.features_json, merged.feature_flags_json, merged.is_active, current.id);
      db.prepare(`UPDATE clinics SET max_users = ?, max_patients = ?, max_storage_mb = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE plan_id = ?`)
        .run(merged.max_users, merged.max_patients, merged.max_storage_mb, current.id);
    })();
    auditLog({ userId: req.user.id, action: 'UPDATE_SUBSCRIPTION_PLAN', entityType: 'subscription_plan', details: JSON.stringify({ plan_id: current.id }), ipAddress: req.ip });
    res.json({ success: true, data: db.prepare('SELECT * FROM subscription_plans WHERE id = ?').get(current.id) });
  } catch (err) { next(err); }
});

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
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });
    const db = getDb();
    const clinic = db.prepare('SELECT * FROM clinics WHERE id = ?').get(req.params.id);
    if (!clinic) return res.status(404).json({ success: false, message: 'Clinic not found.' });

    const { plan_id, subscription_status, is_active, extend_days, mark_paid, enabled_features } = req.body;
    let enabledFeaturesJson = null;
    if (enabled_features !== undefined) {
      const normalized = normalizeFeatures(enabled_features);
      if (!Array.isArray(normalized)) return res.status(400).json({ success: false, message: normalized?.error || 'enabled_features must be a valid list of clinic features.' });
      enabledFeaturesJson = JSON.stringify(normalized);
    }
    if (subscription_status !== undefined && !['active', 'past_due', 'suspended', 'cancelled', 'trialing'].includes(subscription_status)) {
      return res.status(400).json({ success: false, message: 'Invalid subscription status.' });
    }
    if (is_active !== undefined && typeof is_active !== 'boolean') {
      return res.status(400).json({ success: false, message: 'is_active must be a boolean.' });
    }
    if (mark_paid !== undefined && typeof mark_paid !== 'boolean') {
      return res.status(400).json({ success: false, message: 'mark_paid must be a boolean.' });
    }
    if (extend_days !== undefined && (typeof extend_days === 'boolean' || !Number.isInteger(Number(extend_days)) || Number(extend_days) < 1 || Number(extend_days) > 365)) {
      return res.status(400).json({ success: false, message: 'extend_days must be between 1 and 365.' });
    }

    const planChanged = Boolean(plan_id && plan_id !== clinic.plan_id);
    if (subscription_status === 'active' && clinic.subscription_status !== 'active' && mark_paid !== true && !planChanged) {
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

    const isRenewal = extend_days !== undefined && Number(extend_days) > 0;
    const recordPayment = mark_paid === true || planChanged;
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
        max_storage_mb = ?,
        enabled_features_json = COALESCE(?, enabled_features_json)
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
        enabledFeaturesJson,
        req.params.id
      );

      const effectiveStatus = recordPayment ? 'active' : (subscription_status || clinic.subscription_status);
      const effectiveActive = recordPayment ? 1 : (is_active !== undefined ? (is_active ? 1 : 0) : clinic.is_active);
      if (effectiveActive === 0 || ['suspended', 'cancelled'].includes(effectiveStatus)) {
        db.prepare(`UPDATE auth_sessions SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE clinic_id = ? AND revoked_at IS NULL`)
          .run(clinic.id);
      }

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
      details: JSON.stringify({ plan_id, subscription_status, is_active, extend_days, enabled_features: enabled_features === undefined ? undefined : JSON.parse(enabledFeaturesJson), payment_recorded: recordPayment, payment_amount: paymentPlan?.price_monthly || null }),
      ipAddress: req.ip,
    });

    res.json({ success: true, message: 'Clinic updated.', data: updated });
  } catch (err) { next(err); }
});

module.exports = router;
