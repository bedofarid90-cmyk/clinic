'use strict';

/**
 * @file routes/saas.js
 * @description Public plan catalog and super-admin-only clinic provisioning.
 */

const express = require('express');
const bcrypt = require('bcryptjs');
const { body, validationResult } = require('express-validator');
const { getDb } = require('../database/db');
const { auditLog, authenticateToken, requireRole } = require('../middleware/auth');
const { createRateLimit } = require('../middleware/rateLimit');
const { CLINIC_CORE_FEATURES, parseFeatures } = require('../utils/clinicFeatures');

const router = express.Router();
const registrationRateLimit = createRateLimit({ windowMs: 60 * 60 * 1000, max: 30, message: 'Too many clinic provisioning requests. Try again later.' });

/**
 * Converts a clinic name into a URL-safe slug.
 */
function toSlug(value) {
  return String(value || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || `clinic-${Date.now()}`;
}

/**
 * @route GET /api/v1/saas/plans
 * @desc Public endpoint returning available SaaS subscription plans
 * @access Public
 */
router.get('/plans', (req, res, next) => {
  try {
    const db = getDb();
    const plans = db.prepare('SELECT * FROM subscription_plans WHERE is_active = 1 ORDER BY price_monthly ASC').all();
    const formatted = plans.map(p => ({
      ...p,
      features: (() => {
        try { return JSON.parse(p.features_json || '[]'); } catch { return []; }
      })(),
    }));
    res.json({ success: true, data: formatted });
  } catch (err) { next(err); }
});

/**
 * @route POST /api/v1/saas/register
 * @desc Creates a clinic workspace and owner account for the authenticated platform administrator.
 * @access super_admin
 */
router.post('/register', authenticateToken, requireRole('super_admin'), registrationRateLimit, [
  body('clinic_name').trim().isLength({ min: 2 }).withMessage('Clinic name must be at least 2 characters.'),
  body('plan_id').trim().notEmpty().withMessage('Select a valid clinic plan.'),
  body('owner_name').trim().isLength({ min: 2 }).withMessage('Doctor/Owner full name is required.'),
  body('email').isEmail().normalizeEmail().withMessage('Valid email address is required.'),
  body('username').trim().isLength({ min: 3 }).matches(/^[a-zA-Z0-9._-]+$/).withMessage('Username must be at least 3 alphanumeric characters.'),
  body('password').isLength({ min: 12 }).withMessage('Password must be at least 12 characters.'),
], async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, message: errors.array()[0].msg, errors: errors.array() });
    }

    const db = getDb();
    const {
      clinic_name,
      plan_id,
      slug: rawSlug,
      owner_name,
      email,
      phone,
      address,
      username,
      password,
    } = req.body;

    const cleanEmail = email.trim().toLowerCase();
    const cleanUsername = username.trim().toLowerCase();
    let slug = toSlug(rawSlug || clinic_name);

    // Ensure unique clinic email and user email
    const existingClinicEmail = db.prepare('SELECT id FROM clinics WHERE LOWER(email) = ?').get(cleanEmail);
    const existingUserEmail = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(cleanEmail);
    if (existingClinicEmail || existingUserEmail) {
      return res.status(409).json({ success: false, message: 'An account with this email already exists.' });
    }

    // Ensure unique slug (append random suffix if taken)
    const slugTaken = db.prepare('SELECT id FROM clinics WHERE slug = ?').get(slug);
    if (slugTaken) {
      slug = `${slug}-${Math.floor(100 + Math.random() * 900)}`;
    }

    // Accounts are provisioned by the platform administrator after an offline
    // payment has been confirmed. New clinics start active; there is no trial.
    const plan = db.prepare('SELECT * FROM subscription_plans WHERE id = ? AND is_active = 1').get(plan_id);
    if (!plan) return res.status(400).json({ success: false, message: 'Selected clinic plan is unavailable.' });

    const passwordHash = await bcrypt.hash(password, 12);
    const now = new Date();
    const periodEndsAt = new Date(now.getTime() + 30 * 86400_000).toISOString();

    const { clinicId, userId } = db.transaction(() => {
      const clinicRes = db.prepare(`
        INSERT INTO clinics (
          name, slug, owner_name, email, phone, address, specialty,
          prescription_header, prescription_footer,
          plan_id, subscription_status, trial_ends_at, current_period_end,
          max_users, max_patients, max_storage_mb, enabled_features_json
        ) VALUES (?, ?, ?, ?, ?, ?, 'Obstetrics & Gynecology', ?, ?, ?, 'active', NULL, ?, ?, ?, ?, ?)
      `).run(
        clinic_name.trim(),
        slug,
        owner_name.trim(),
        cleanEmail,
        phone || null,
        address || null,
        `${clinic_name.trim()} — Obstetrics & Gynecology`,
        'Thank you for choosing our clinic.',
        plan.id,
        periodEndsAt,
        plan.max_users,
        plan.max_patients,
        plan.max_storage_mb,
        JSON.stringify(CLINIC_CORE_FEATURES),
      );

      const newClinicId = clinicRes.lastInsertRowid;

      const userRes = db.prepare(`
        INSERT INTO users (clinic_id, username, email, password_hash, role, full_name, is_owner)
        VALUES (?, ?, ?, ?, 'main_doctor', ?, 1)
      `).run(newClinicId, cleanUsername, cleanEmail, passwordHash, owner_name.trim());

      db.prepare(`
        INSERT INTO subscription_invoices (
          clinic_id, plan_id, amount, currency, status, billing_period_start,
          billing_period_end, paid_at, notes
        ) VALUES (?, ?, ?, ?, 'paid', ?, ?, ?, 'Offline payment confirmed by platform administrator')
      `).run(newClinicId, plan.id, plan.price_monthly, plan.currency, now.toISOString(), periodEndsAt, now.toISOString());

      return { clinicId: newClinicId, userId: userRes.lastInsertRowid };
    })();

    const clinic = db.prepare('SELECT * FROM clinics WHERE id = ?').get(clinicId);
    clinic.enabled_features = parseFeatures(clinic.enabled_features_json);
    delete clinic.enabled_features_json;
    const userPayload = {
      id: userId,
      clinic_id: clinicId,
      username: cleanUsername,
      email: cleanEmail,
      role: 'main_doctor',
      is_owner: true,
      full_name: owner_name.trim(),
    };

    auditLog({
      clinicId,
      userId: req.user.id,
      action: 'SAAS_CLINIC_REGISTERED',
      entityType: 'clinics',
      entityId: clinicId,
      details: JSON.stringify({ slug, plan_id: plan.id, owner_user_id: userId, payment_amount: plan.price_monthly, payment_method: 'offline_admin_confirmed' }),
      ipAddress: req.ip,
    });

    res.status(201).json({
      status: 'success',
      message: 'Clinic workspace created and subscription activated.',
      data: {
        user: userPayload,
        clinic,
      },
    });
  } catch (err) { next(err); }
});

module.exports = router;
