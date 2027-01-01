'use strict';

/**
 * @fileoverview JWT authentication, multi-tenant isolation, RBAC, subscription enforcement,
 * plan quota checks, and audit logging middleware.
 * @module middleware/auth
 */

const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { getDb } = require('../database/db');
const { parseFeatures } = require('../utils/clinicFeatures');

/** @type {string} JWT secret pulled from environment variable */
const JWT_SECRET = process.env.JWT_SECRET;

/** @type {string} JWT expiry duration */
const JWT_EXPIRY = process.env.JWT_EXPIRY || '24h';
const AUTH_COOKIE_NAME = 'clinic_session';
const TAB_ID_HEADER = 'x-clinic-tab-id';

function getTabSessionId(req) {
  const value = req.headers[TAB_ID_HEADER];
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
    ? value.toLowerCase()
    : null;
}

function getAuthCookieName(req) {
  const tabId = getTabSessionId(req);
  return tabId ? `${AUTH_COOKIE_NAME}_${tabId}` : AUTH_COOKIE_NAME;
}

function authCookieOptions() {
  const requestedSameSite = String(process.env.COOKIE_SAME_SITE || 'lax').toLowerCase();
  const sameSite = ['strict', 'lax', 'none'].includes(requestedSameSite) ? requestedSameSite : 'lax';
  const secureOverride = String(process.env.COOKIE_SECURE || '').trim().toLowerCase();
  let secure = process.env.NODE_ENV === 'production' || sameSite === 'none';
  if (sameSite !== 'none' && secureOverride === 'false') secure = false;
  if (sameSite !== 'none' && secureOverride === 'true') secure = true;
  return {
    httpOnly: true,
    secure,
    sameSite,
    path: '/api/v1',
  };
}

function isTrustedCookieOrigin(origin, req) {
  let parsed;
  try { parsed = new URL(origin); } catch { return false; }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.origin !== origin) return false;
  const configured = (process.env.CORS_ORIGINS || '').split(',').map((value) => value.trim()).filter(Boolean);
  if (configured.includes(origin)) return true;
  const requestHost = String(req.headers.host || '').toLowerCase();
  if (requestHost && parsed.host.toLowerCase() === requestHost) return true;
  const allowLocalOrigins = process.env.NODE_ENV !== 'production'
    || process.env.ALLOW_LAN_ORIGINS === 'true'
    || configured.length === 0;
  if (!allowLocalOrigins) return false;
  const host = parsed.hostname.toLowerCase();
  if (['localhost', '127.0.0.1', '[::1]'].includes(host)) return true;
  const octets = host.split('.').map(Number);
  return octets.length === 4 && !octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255) &&
    (octets[0] === 10 || (octets[0] === 192 && octets[1] === 168) || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31));
}

function getAuthCookie(req) {
  const cookieHeader = req.headers.cookie || '';
  const cookieName = getAuthCookieName(req);
  for (const part of cookieHeader.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0 || part.slice(0, separator).trim() !== cookieName) continue;
    try { return decodeURIComponent(part.slice(separator + 1).trim()); } catch { return null; }
  }
  return null;
}

/**
 * Signs a JWT payload and returns the token string.
 *
 * @param {{ id: number, clinic_id?: number|null, username: string, role: string, full_name: string }} payload
 * @returns {string} Signed JWT token.
 */
function signToken(payload, options = {}) {
  const jti = crypto.randomUUID();
  const db = getDb();
  const token = db.transaction(() => {
    let effectivePayload = payload;
    if (options.expectedPasswordHash !== undefined) {
      const freshUser = db.prepare(`
        SELECT u.id, u.clinic_id, u.username, u.email, u.password_hash, u.role, u.full_name, u.is_owner, u.is_active,
               c.is_active AS clinic_is_active
        FROM users u
        LEFT JOIN clinics c ON u.clinic_id = c.id
        WHERE u.id = ?
      `).get(payload.id);
      if (!freshUser || !freshUser.is_active || freshUser.password_hash !== options.expectedPasswordHash) {
        const err = new Error('Invalid credentials.');
        err.statusCode = 401;
        throw err;
      }
      if (freshUser.role !== 'super_admin' && (!freshUser.clinic_id || !freshUser.clinic_is_active)) {
        const err = new Error('This clinic account is suspended or inactive.');
        err.statusCode = 403;
        err.code = 'CLINIC_SUSPENDED';
        throw err;
      }
      effectivePayload = {
        id: freshUser.id,
        clinic_id: freshUser.clinic_id || null,
        username: freshUser.username,
        email: freshUser.email || null,
        role: freshUser.role,
        is_owner: Boolean(freshUser.is_owner),
        full_name: freshUser.full_name,
      };
    }
    const signed = jwt.sign({ ...effectivePayload, jti }, JWT_SECRET, { algorithm: 'HS256', expiresIn: JWT_EXPIRY });
    const { exp } = jwt.decode(signed);
    db.prepare(`DELETE FROM auth_sessions WHERE expires_at <= ? OR (revoked_at IS NOT NULL AND julianday(revoked_at) < julianday('now', '-30 days'))`)
      .run(Math.floor(Date.now() / 1000));
    db.prepare(`
      INSERT INTO auth_sessions (jti, user_id, clinic_id, expires_at)
      VALUES (?, ?, ?, ?)
    `).run(jti, effectivePayload.id, effectivePayload.clinic_id || null, exp);
    if (options.onSigned) options.onSigned(effectivePayload);
    return signed;
  }).immediate();
  return token;
}

/**
 * Writes an entry to audit_log safely without breaking the main request flow.
 *
 * @param {object} entry
 * @param {number|null} [entry.clinicId]
 * @param {number|null} [entry.userId]
 * @param {string} entry.action
 * @param {string} entry.entityType
 * @param {number|null} [entry.entityId]
 * @param {string|null} [entry.details]
 * @param {string|null} [entry.ipAddress]
 */
function auditLog({ clinicId = null, userId = null, action, entityType, entityId = null, details = null, ipAddress = null }) {
  try {
    const db = getDb();
    db.prepare(`
      INSERT INTO audit_log (clinic_id, user_id, action, entity_type, entity_id, details, ip_address)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(clinicId, userId, action, entityType, entityId, details, ipAddress);
  } catch (err) {
    console.warn('[AuditLog] Failed to write audit entry:', err.message);
  }
}

/**
 * Express middleware that authenticates requests via JWT Bearer token and checks its live session.
 * Verifies live user and clinic status from SQLite, and attaches `req.user` and `req.clinicId`.
 */
function authenticateToken(req, res, next) {
  try {
    let token = null;
    const authHeader = req.headers['authorization'];
    if (authHeader) {
      const parts = authHeader.split(' ');
      if (parts.length !== 2 || parts[0] !== 'Bearer') {
        return res.status(401).json({ status: 'error', message: 'Invalid Authorization header format. Use: Bearer <token>' });
      }
      token = parts[1];
    }

    const cookieToken = !token ? getAuthCookie(req) : null;
    if (cookieToken && !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase())) {
      let origin = req.headers.origin;
      if (!origin && req.headers.referer) {
        try { origin = new URL(req.headers.referer).origin; } catch { origin = ''; }
      }
      if (origin && !isTrustedCookieOrigin(origin, req)) {
        return res.status(403).json({ status: 'error', code: 'UNTRUSTED_ORIGIN', message: 'Request origin is not allowed.' });
      }
    }
    if (!token) token = cookieToken;
    if (!token) {
      return res.status(401).json({ status: 'error', message: 'Authorization token missing.' });
    }

    const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
    const db = getDb();

    const session = decoded.jti && db.prepare(`
      SELECT 1 FROM auth_sessions
      WHERE jti = ? AND user_id = ? AND revoked_at IS NULL AND expires_at > ?
    `).get(decoded.jti, decoded.id, Math.floor(Date.now() / 1000));
    if (!session) {
      return res.status(401).json({ status: 'error', message: 'Session is invalid or has been revoked.' });
    }
    req.authJti = decoded.jti;

    const user = db.prepare(`
      SELECT u.id, u.clinic_id, u.username, u.email, u.role, u.full_name, u.is_owner, u.is_active,
             c.name AS clinic_name, c.slug AS clinic_slug, c.plan_id, sp.feature_flags_json AS plan_feature_flags_json,
             c.enabled_features_json,
             c.subscription_status, c.trial_ends_at, c.current_period_end,
             c.max_users, c.max_patients, c.max_storage_mb,
             c.currency AS clinic_currency, c.is_active AS clinic_is_active
      FROM users u
      LEFT JOIN clinics c ON u.clinic_id = c.id
      LEFT JOIN subscription_plans sp ON sp.id = c.plan_id
      WHERE u.id = ?
    `).get(decoded.id);

    if (!user || !user.is_active) {
      return res.status(401).json({ status: 'error', message: 'User account not found or deactivated.' });
    }

    if (user.role !== 'super_admin') {
      if (!user.clinic_id || !user.clinic_is_active) {
        return res.status(403).json({
          status: 'error',
          code: 'CLINIC_SUSPENDED',
          message: 'This clinic account has been deactivated. Please contact support.',
        });
      }
    }

    req.user = user;
    req.clinicId = user.clinic_id || null;
    req.clinicFeatures = user.clinic_id ? parseFeatures(user.enabled_features_json) : [];
    req.planFeatures = user.clinic_id ? parseFeatures(user.plan_feature_flags_json) : [];
    return next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({ status: 'error', message: 'Token has expired. Please log in again.' });
    }
    if (err.name === 'JsonWebTokenError') {
      return res.status(401).json({ status: 'error', message: 'Invalid token signature.' });
    }
    return res.status(401).json({ status: 'error', message: 'Authentication failed.' });
  }
}

/**
 * Factory function enforcing role-based access control.
 * @param {...string} roles
 * @returns {import('express').RequestHandler}
 */
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ status: 'error', message: 'Not authenticated.' });
    }

    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        status: 'error',
        message: 'Access denied. Insufficient permissions.',
      });
    }

    return next();
  };
}

function requireClinicOwner(req, res, next) {
  if (!req.user || !req.user.is_owner) {
    return res.status(403).json({
      status: 'error',
      code: 'CLINIC_OWNER_REQUIRED',
      message: 'Only the clinic owner can manage clinic settings, billing, and team accounts.',
    });
  }
  return next();
}

/**
 * Ensures the request belongs to a tenant clinic (blocks super_admin from clinic-only routes
 * unless operating within a clinic context).
 */
function requireTenant(req, res, next) {
  if (!req.clinicId) {
    return res.status(403).json({
      status: 'error',
      message: 'This endpoint requires a clinic tenant context.',
    });
  }
  return next();
}

function requireClinicFeature(feature) {
  return (req, res, next) => {
    if (!req.clinicId) return res.status(403).json({ status: 'error', code: 'CLINIC_REQUIRED', message: 'This feature requires a clinic workspace.' });
    const enabled = req.clinicFeatures || parseFeatures(req.user?.enabled_features_json);
    if (!enabled.includes(feature) || !(req.planFeatures || []).includes(feature)) {
      return res.status(403).json({ status: 'error', code: 'FEATURE_DISABLED', feature, message: 'This feature is disabled for your clinic. Ask the clinic administrator to enable it.' });
    }
    return next();
  };
}

function requirePlanFeature(feature) {
  return (req, res, next) => {
    if (!req.clinicId || !(req.planFeatures || []).includes(feature)) {
      return res.status(403).json({ status: 'error', code: 'PLAN_FEATURE_NOT_INCLUDED', feature, message: 'This feature is not included in the clinic subscription plan.' });
    }
    return next();
  };
}

/**
 * Enforces an active or valid-trial subscription before permitting write operations.
 */
function requireActiveSubscription(req, res, next) {
  if (!req.user || req.user.role === 'super_admin') return next();

  const status = req.user.subscription_status;
  if (status === 'suspended' || status === 'cancelled' || status === 'past_due') {
    return res.status(402).json({
      status: 'error',
      code: 'SUBSCRIPTION_INACTIVE',
      message: `Your clinic subscription is ${status}. Please renew your plan in Billing.`,
    });
  }

  if (status === 'active' && req.user.current_period_end) {
    const periodEnd = new Date(req.user.current_period_end).getTime();
    if (!Number.isNaN(periodEnd) && Date.now() > periodEnd) {
      return res.status(402).json({ status: 'error', code: 'SUBSCRIPTION_EXPIRED', message: 'Your subscription period has expired. Please renew to continue.' });
    }
  }

  if (status === 'trialing' && req.user.trial_ends_at) {
    const trialEnd = new Date(req.user.trial_ends_at).getTime();
    if (!Number.isNaN(trialEnd) && Date.now() > trialEnd) {
      return res.status(402).json({
        status: 'error',
        code: 'TRIAL_EXPIRED',
        message: 'Your 14-day free trial has expired. Please upgrade your subscription plan to continue.',
      });
    }
  }

  return next();
}

/**
 * Checks SaaS plan quota limits before creating a patient, staff user, or upload.
 * @param {'patients'|'users'|'storage'} resource
 * @returns {import('express').RequestHandler}
 */
function checkPlanLimit(resource) {
  return (req, res, next) => {
    if (!req.clinicId) return next();
    const db = getDb();

    if (resource === 'patients') {
      const count = db.prepare('SELECT COUNT(*) as cnt FROM patients WHERE clinic_id = ?').get(req.clinicId).cnt;
      if (req.user.max_patients > 0 && count >= req.user.max_patients) {
        return res.status(402).json({
          status: 'error',
          code: 'PLAN_LIMIT_REACHED',
          message: `Patient limit reached (${count}/${req.user.max_patients}) for your current plan. Please upgrade to add more patients.`,
        });
      }
    }

    if (resource === 'users') {
      const count = db.prepare('SELECT COUNT(*) as cnt FROM users WHERE clinic_id = ? AND is_active = 1').get(req.clinicId).cnt;
      if (req.user.max_users > 0 && count >= req.user.max_users) {
        return res.status(402).json({
          status: 'error',
          code: 'PLAN_LIMIT_REACHED',
          message: `Staff user limit reached (${count}/${req.user.max_users}) for your current plan. Please upgrade to add more team members.`,
        });
      }
    }

    if (resource === 'storage') {
      const bytes = db.prepare('SELECT COALESCE(SUM(file_size), 0) as total FROM ultrasound_attachments WHERE clinic_id = ?').get(req.clinicId).total;
      const usedMb = bytes / (1024 * 1024);
      if (req.user.max_storage_mb > 0 && usedMb >= req.user.max_storage_mb) {
        return res.status(402).json({
          status: 'error',
          code: 'PLAN_LIMIT_REACHED',
          message: `Storage limit reached (${usedMb.toFixed(1)} MB / ${req.user.max_storage_mb} MB). Please upgrade your plan.`,
        });
      }
    }

    return next();
  };
}

module.exports = {
  authenticateToken,
  requireRole,
  requireClinicOwner,
  requireTenant,
  requireClinicFeature,
  requirePlanFeature,
  requireActiveSubscription,
  checkPlanLimit,
  signToken,
  auditLog,
  AUTH_COOKIE_NAME,
  getAuthCookie,
  getAuthCookieName,
  getTabSessionId,
  authCookieOptions,
};
