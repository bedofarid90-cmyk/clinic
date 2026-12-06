'use strict';

/**
 * @fileoverview Multi-tenant authentication routes: login, logout, and current user/clinic info.
 * Supports login via email or username (with optional clinic_slug for multi-tenant disambiguation).
 * @module routes/auth
 */

const express = require('express');
const bcrypt  = require('bcryptjs');
const { getDb } = require('../database/db');
const { signToken, authenticateToken, auditLog } = require('../middleware/auth');
const { createValidationError } = require('../middleware/errorHandler');
const { createRateLimit } = require('../middleware/rateLimit');
const { parseFeatures } = require('../utils/clinicFeatures');

const router = express.Router();
const loginRateLimit = createRateLimit({ windowMs: 15 * 60 * 1000, max: 8, message: 'Too many login attempts. Try again in 15 minutes.' });

// ---------------------------------------------------------------------------
// POST /api/v1/auth/login
// ---------------------------------------------------------------------------
router.post('/login', loginRateLimit, async (req, res, next) => {
  try {
    const { username, password, clinic_slug } = req.body;

    if (!username || typeof username !== 'string' || !username.trim()) {
      return next(createValidationError('Username or email is required.'));
    }
    if (!password || typeof password !== 'string') {
      return next(createValidationError('Password is required.'));
    }

    const identifier = username.trim().toLowerCase();
    const db = getDb();

    let user = null;

    if (clinic_slug && typeof clinic_slug === 'string' && clinic_slug.trim()) {
      const slug = clinic_slug.trim().toLowerCase();
      user = db.prepare(`
        SELECT u.id, u.clinic_id, u.username, u.email, u.password_hash, u.role, u.full_name, u.is_owner, u.is_active
        FROM users u
        JOIN clinics c ON u.clinic_id = c.id
        WHERE LOWER(c.slug) = ? AND (LOWER(u.username) = ? OR LOWER(u.email) = ?)
      `).get(slug, identifier, identifier);
    } else {
      // Try exact email match first (emails are globally unique), then username
      const matches = db.prepare(`
        SELECT u.id, u.clinic_id, u.username, u.email, u.password_hash, u.role, u.full_name, u.is_owner, u.is_active
        FROM users u
        WHERE LOWER(u.email) = ? OR LOWER(u.username) = ?
      `).all(identifier, identifier);

      if (matches.length > 1) {
        return res.status(400).json({
          status: 'error',
          code: 'CLINIC_SLUG_REQUIRED',
          message: 'Multiple clinics have this username. Please enter your Clinic Code (slug) or sign in with your email.',
        });
      }
      user = matches[0] || null;
    }

    if (!user) {
      return res.status(401).json({ status: 'error', message: 'Invalid credentials.' });
    }

    if (!user.is_active) {
      return res.status(403).json({ status: 'error', message: 'Account is deactivated. Contact your clinic administrator.' });
    }

    const passwordMatch = await bcrypt.compare(password, user.password_hash);
    if (!passwordMatch) {
      return res.status(401).json({ status: 'error', message: 'Invalid credentials.' });
    }

    let clinic = null;
    if (user.clinic_id) {
      clinic = db.prepare(`
        SELECT id, name, slug, owner_name, email, phone, address, specialty,
               prescription_header, prescription_footer,
               default_consultation_fee, default_followup_fee, default_ultrasound_fee,
               currency, timezone, plan_id, subscription_status,
               enabled_features_json,
               trial_ends_at, current_period_end, max_users, max_patients, max_storage_mb, is_active
        FROM clinics WHERE id = ?
      `).get(user.clinic_id);

      if (!clinic || !clinic.is_active) {
        return res.status(403).json({
          status: 'error',
          code: 'CLINIC_SUSPENDED',
          message: 'This clinic account is suspended or inactive.',
        });
      }
      clinic.enabled_features = parseFeatures(clinic.enabled_features_json);
      delete clinic.enabled_features_json;
    }

    const payload = {
      id:        user.id,
      clinic_id: user.clinic_id || null,
      username:  user.username,
      email:     user.email || null,
      role:      user.role,
      is_owner:  Boolean(user.is_owner),
      full_name: user.full_name,
    };

    const token = signToken(payload);

    auditLog({
      clinicId: user.clinic_id || null,
      userId: user.id,
      action: 'LOGIN',
      entityType: 'users',
      entityId: user.id,
      details: 'User logged in',
      ipAddress: req.ip,
    });

    return res.status(200).json({
      status: 'success',
      data: {
        token,
        user: payload,
        clinic,
      },
    });
  } catch (err) {
    return next(err);
  }
});

// ---------------------------------------------------------------------------
// POST /api/v1/auth/logout
// ---------------------------------------------------------------------------
router.post('/logout', authenticateToken, (req, res, next) => {
  try {
    getDb().prepare("UPDATE auth_sessions SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE jti = ? AND revoked_at IS NULL").run(req.authJti);
    auditLog({
      clinicId: req.clinicId,
      userId: req.user.id,
      action: 'LOGOUT',
      entityType: 'users',
      entityId: req.user.id,
      details: 'User logged out',
      ipAddress: req.ip,
    });

    return res.status(200).json({
      status: 'success',
      message: 'Logged out successfully.',
    });
  } catch (err) {
    return next(err);
  }
});

// ---------------------------------------------------------------------------
// GET /api/v1/auth/me
// ---------------------------------------------------------------------------
router.get('/me', authenticateToken, (req, res, next) => {
  try {
    const db = getDb();
    const user = db.prepare(`
      SELECT id, clinic_id, username, email, role, full_name, is_owner, is_active, created_at
      FROM users WHERE id = ?
    `).get(req.user.id);

    if (!user) {
      return res.status(404).json({ status: 'error', message: 'User not found.' });
    }

    let clinic = null;
    if (user.clinic_id) {
      clinic = db.prepare(`
        SELECT id, name, slug, owner_name, email, phone, address, specialty,
               prescription_header, prescription_footer,
               default_consultation_fee, default_followup_fee, default_ultrasound_fee,
               currency, timezone, enabled_features_json, plan_id, subscription_status,
               trial_ends_at, current_period_end, max_users, max_patients, max_storage_mb, is_active
        FROM clinics WHERE id = ?
      `).get(user.clinic_id);
      if (clinic) {
        clinic.enabled_features = parseFeatures(clinic.enabled_features_json);
        delete clinic.enabled_features_json;
      }
    }

    return res.status(200).json({
      status: 'success',
      data: { user, clinic },
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
