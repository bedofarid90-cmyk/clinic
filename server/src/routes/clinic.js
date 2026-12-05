'use strict';

/**
 * @file routes/clinic.js
 * @description Tenant clinic settings, staff user management, quota usage, and subscription billing.
 */

const express = require('express');
const bcrypt = require('bcryptjs');
const { body, param, validationResult } = require('express-validator');
const { getDb } = require('../database/db');
const {
  authenticateToken,
  requireRole,
  requireTenant,
  checkPlanLimit,
  auditLog,
} = require('../middleware/auth');

const router = express.Router();
router.use(authenticateToken, requireTenant);

/**
 * @route GET /api/v1/clinic/profile
 * @desc Returns current clinic branding, pricing, and subscription summary for any clinic member
 */
router.get('/profile', (req, res, next) => {
  try {
    const db = getDb();
    const clinic = db.prepare(`
      SELECT id, name, slug, owner_name, email, phone, address, specialty,
             prescription_header, prescription_footer,
             default_consultation_fee, default_followup_fee, default_ultrasound_fee,
             currency, timezone, plan_id, subscription_status,
             trial_ends_at, current_period_end, max_users, max_patients, max_storage_mb, is_active, created_at
      FROM clinics WHERE id = ?
    `).get(req.clinicId);

    res.json({ success: true, data: clinic });
  } catch (err) { next(err); }
});

/**
 * @route PUT /api/v1/clinic/profile
 * @access main_doctor
 */
router.put('/profile', requireRole('main_doctor'), (req, res, next) => {
  try {
    const db = getDb();
    const {
      name, owner_name, phone, address, specialty,
      prescription_header, prescription_footer,
      default_consultation_fee, default_followup_fee, default_ultrasound_fee,
      currency, timezone,
    } = req.body;

    db.prepare(`
      UPDATE clinics SET
        name = COALESCE(?, name),
        owner_name = COALESCE(?, owner_name),
        phone = COALESCE(?, phone),
        address = COALESCE(?, address),
        specialty = COALESCE(?, specialty),
        prescription_header = COALESCE(?, prescription_header),
        prescription_footer = COALESCE(?, prescription_footer),
        default_consultation_fee = COALESCE(?, default_consultation_fee),
        default_followup_fee = COALESCE(?, default_followup_fee),
        default_ultrasound_fee = COALESCE(?, default_ultrasound_fee),
        currency = COALESCE(?, currency),
        timezone = COALESCE(?, timezone)
      WHERE id = ?
    `).run(
      name || null, owner_name || null, phone ?? null, address ?? null, specialty || null,
      prescription_header ?? null, prescription_footer ?? null,
      default_consultation_fee !== undefined && default_consultation_fee !== '' ? Number(default_consultation_fee) : null,
      default_followup_fee !== undefined && default_followup_fee !== '' ? Number(default_followup_fee) : null,
      default_ultrasound_fee !== undefined && default_ultrasound_fee !== '' ? Number(default_ultrasound_fee) : null,
      currency || null, timezone || null,
      req.clinicId
    );

    const updated = db.prepare('SELECT * FROM clinics WHERE id = ?').get(req.clinicId);
    auditLog({
      clinicId: req.clinicId,
      userId: req.user.id,
      action: 'UPDATE_CLINIC_PROFILE',
      entityType: 'clinics',
      entityId: req.clinicId,
      ipAddress: req.ip,
    });

    res.json({ success: true, message: 'Clinic settings saved.', data: updated });
  } catch (err) { next(err); }
});

/**
 * @route GET /api/v1/clinic/usage
 * @desc Returns current resource usage vs subscription limits and billing invoices
 * @access main_doctor
 */
router.get('/usage', requireRole('main_doctor'), (req, res, next) => {
  try {
    const db = getDb();
    const clinic = db.prepare('SELECT * FROM clinics WHERE id = ?').get(req.clinicId);
    const plan = db.prepare('SELECT * FROM subscription_plans WHERE id = ?').get(clinic.plan_id);
    const plans = db.prepare('SELECT * FROM subscription_plans WHERE is_active = 1 ORDER BY price_monthly ASC').all();

    const patientsCount = db.prepare('SELECT COUNT(*) as cnt FROM patients WHERE clinic_id = ?').get(req.clinicId).cnt;
    const usersCount = db.prepare('SELECT COUNT(*) as cnt FROM users WHERE clinic_id = ? AND is_active = 1').get(req.clinicId).cnt;
    const storageBytes = db.prepare('SELECT COALESCE(SUM(file_size), 0) as total FROM ultrasound_attachments WHERE clinic_id = ?').get(req.clinicId).total;
    const appointmentsCount = db.prepare('SELECT COUNT(*) as cnt FROM appointments WHERE clinic_id = ?').get(req.clinicId).cnt;

    const invoices = db.prepare(`
      SELECT si.*, sp.name as plan_name
      FROM subscription_invoices si
      LEFT JOIN subscription_plans sp ON si.plan_id = sp.id
      WHERE si.clinic_id = ?
      ORDER BY si.created_at DESC
      LIMIT 20
    `).all(req.clinicId);

    res.json({
      success: true,
      data: {
        clinic,
        currentPlan: plan,
        availablePlans: plans.map(p => ({
          ...p,
          features: (() => { try { return JSON.parse(p.features_json || '[]'); } catch { return []; } })(),
        })),
        usage: {
          patients_count: patientsCount,
          max_patients: clinic.max_patients,
          users_count: usersCount,
          max_users: clinic.max_users,
          storage_used_mb: Number((storageBytes / (1024 * 1024)).toFixed(2)),
          max_storage_mb: clinic.max_storage_mb,
          appointments_count: appointmentsCount,
        },
        invoices,
      },
    });
  } catch (err) { next(err); }
});

/**
 * @route POST /api/v1/clinic/subscription/upgrade
 * @desc Upgrades or renews the clinic's subscription plan
 * @access main_doctor
 */
router.post('/subscription/upgrade', requireRole('main_doctor'), [
  body('plan_id').isIn(['starter', 'pro', 'enterprise']).withMessage('Invalid plan ID'),
], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, message: errors.array()[0].msg });

    const db = getDb();
    const { plan_id } = req.body;
    const plan = db.prepare('SELECT * FROM subscription_plans WHERE id = ?').get(plan_id);
    if (!plan) return res.status(404).json({ success: false, message: 'Plan not found.' });

    const now = new Date();
    const periodEnd = new Date(now.getTime() + 30 * 86400_000).toISOString();

    db.transaction(() => {
      db.prepare(`
        UPDATE clinics SET
          plan_id = ?,
          subscription_status = 'active',
          current_period_end = ?,
          max_users = ?,
          max_patients = ?,
          max_storage_mb = ?
        WHERE id = ?
      `).run(plan.id, periodEnd, plan.max_users, plan.max_patients, plan.max_storage_mb, req.clinicId);

      db.prepare(`
        INSERT INTO subscription_invoices (
          clinic_id, plan_id, amount, currency, status,
          billing_period_start, billing_period_end, paid_at, notes
        ) VALUES (?, ?, ?, ?, 'paid', ?, ?, ?, ?)
      `).run(
        req.clinicId, plan.id, plan.price_monthly, plan.currency,
        now.toISOString(), periodEnd, now.toISOString(),
        `Subscribed to ${plan.name} (30 days)`
      );
    })();

    const updatedClinic = db.prepare('SELECT * FROM clinics WHERE id = ?').get(req.clinicId);
    auditLog({
      clinicId: req.clinicId,
      userId: req.user.id,
      action: 'SUBSCRIPTION_UPGRADED',
      entityType: 'clinics',
      entityId: req.clinicId,
      details: JSON.stringify({ plan_id: plan.id, amount: plan.price_monthly }),
      ipAddress: req.ip,
    });

    res.json({
      success: true,
      message: `Successfully activated ${plan.name} plan!`,
      data: { clinic: updatedClinic },
    });
  } catch (err) { next(err); }
});

// ---------------------------------------------------------------------------
// Staff Management (Scoped to req.clinicId, enforced by max_users quota)
// ---------------------------------------------------------------------------

/**
 * @route GET /api/v1/clinic/staff
 * @access main_doctor
 */
router.get('/staff', requireRole('main_doctor'), (req, res, next) => {
  try {
    const db = getDb();
    const staff = db.prepare(`
      SELECT id, clinic_id, username, email, role, full_name, is_active, created_at
      FROM users
      WHERE clinic_id = ?
      ORDER BY created_at ASC
    `).all(req.clinicId);

    res.json({ success: true, data: staff });
  } catch (err) { next(err); }
});

/**
 * @route POST /api/v1/clinic/staff
 * @access main_doctor
 */
router.post('/staff', requireRole('main_doctor'), checkPlanLimit('users'), [
  body('full_name').trim().isLength({ min: 2 }).withMessage('Full name is required'),
  body('username').trim().isLength({ min: 3 }).matches(/^[a-zA-Z0-9._-]+$/).withMessage('Valid username required'),
  body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),
  body('role').isIn(['receptionist', 'assistant_doctor', 'main_doctor']).withMessage('Invalid role'),
  body('email').optional({ values: 'falsy' }).isEmail().normalizeEmail(),
], async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, message: errors.array()[0].msg, errors: errors.array() });

    const db = getDb();
    const { full_name, username, email, password, role } = req.body;
    const cleanUsername = username.trim().toLowerCase();
    const cleanEmail = email ? email.trim().toLowerCase() : null;

    const dupUser = db.prepare('SELECT id FROM users WHERE clinic_id = ? AND LOWER(username) = ?').get(req.clinicId, cleanUsername);
    if (dupUser) return res.status(409).json({ success: false, message: 'Username already exists in your clinic.' });

    if (cleanEmail) {
      const dupEmail = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(cleanEmail);
      if (dupEmail) return res.status(409).json({ success: false, message: 'Email is already used by another account.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const result = db.prepare(`
      INSERT INTO users (clinic_id, username, email, password_hash, role, full_name)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(req.clinicId, cleanUsername, cleanEmail, passwordHash, role, full_name.trim());

    const created = db.prepare('SELECT id, clinic_id, username, email, role, full_name, is_active, created_at FROM users WHERE id = ?').get(result.lastInsertRowid);

    auditLog({
      clinicId: req.clinicId,
      userId: req.user.id,
      action: 'CREATE_STAFF',
      entityType: 'users',
      entityId: result.lastInsertRowid,
      details: JSON.stringify({ username: cleanUsername, role }),
      ipAddress: req.ip,
    });

    res.status(201).json({ success: true, message: 'Staff member added.', data: created });
  } catch (err) { next(err); }
});

/**
 * @route PUT /api/v1/clinic/staff/:id
 * @access main_doctor
 */
router.put('/staff/:id', requireRole('main_doctor'), [param('id').isInt().toInt()], async (req, res, next) => {
  try {
    const db = getDb();
    const member = db.prepare('SELECT * FROM users WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
    if (!member) return res.status(404).json({ success: false, message: 'Staff member not found.' });

    const { full_name, role, is_active, password } = req.body;

    if (member.id === req.user.id && is_active === 0) {
      return res.status(422).json({ success: false, message: 'You cannot deactivate your own account.' });
    }

    let newHash = member.password_hash;
    if (password && typeof password === 'string' && password.length >= 6) {
      newHash = await bcrypt.hash(password, 10);
    }

    db.prepare(`
      UPDATE users SET
        full_name = COALESCE(?, full_name),
        role = COALESCE(?, role),
        is_active = COALESCE(?, is_active),
        password_hash = ?
      WHERE id = ? AND clinic_id = ?
    `).run(
      full_name || null,
      role && ['receptionist', 'assistant_doctor', 'main_doctor'].includes(role) ? role : null,
      is_active !== undefined ? (is_active ? 1 : 0) : null,
      newHash,
      req.params.id,
      req.clinicId
    );

    const updated = db.prepare('SELECT id, clinic_id, username, email, role, full_name, is_active, created_at FROM users WHERE id = ?').get(req.params.id);
    res.json({ success: true, message: 'Staff member updated.', data: updated });
  } catch (err) { next(err); }
});

module.exports = router;
