'use strict';

/**
 * @file routes/clinic.js
 * @description Tenant clinic settings, staff user management, quota usage, and subscription billing.
 */

const express = require('express');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { body, param, validationResult } = require('express-validator');
const { getDb } = require('../database/db');
const {
  authenticateToken,
  requireRole,
  requireClinicOwner,
  requireTenant,
  requireClinicFeature,
  checkPlanLimit,
  auditLog,
} = require('../middleware/auth');
const { normalizeFeatures, parseFeatures } = require('../utils/clinicFeatures');

const router = express.Router();
router.use(authenticateToken, requireTenant);
const DEFAULT_ASSISTANT_LAB_TESTS = ['HB', 'TSH', 'PRL', 'D-Dimer', 'HbA1c', 'RBS', 'PLT', 'FBS', 'Urine Analysis', 'Ferritin', 'Blood Group', 'HIV', 'HBsAg'];

function parseAssistantLabTests(value) {
  try {
    const tests = JSON.parse(value || '[]');
    if (Array.isArray(tests)) return [...new Set(tests.filter((test) => typeof test === 'string' && test.trim()).map((test) => test.trim()))];
  } catch { /* Use clinic defaults for malformed legacy settings. */ }
  return [...DEFAULT_ASSISTANT_LAB_TESTS];
}

const TEMPLATE_ROOT = process.env.UPLOAD_PATH
  ? path.resolve(process.env.UPLOAD_PATH, 'clinic-templates')
  : path.join(__dirname, '..', '..', 'uploads', 'clinic-templates');
const templateUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) return cb(null, true);
    const error = new Error('Template must be a JPG, PNG, or WEBP image.');
    error.statusCode = 415;
    cb(error);
  },
});

function getTemplateField(kind) {
  if (kind === 'prescription') return 'prescription_template_path';
  if (kind === 'report') return 'report_template_path';
  if (kind === 'logo') return 'clinic_logo_path';
  return null;
}

function getTemplateLayoutField(kind) {
  if (kind === 'prescription') return 'prescription_template_layout_json';
  if (kind === 'report') return 'report_template_layout_json';
  return null;
}

function requireProPlan(req, res, next) {
  const clinic = getDb().prepare('SELECT plan_id FROM clinics WHERE id = ?').get(req.clinicId);
  if (!clinic || !['pro', 'enterprise'].includes(clinic.plan_id)) {
    return res.status(403).json({ success: false, code: 'PRO_PLAN_REQUIRED', message: 'Clinic branding and custom print layouts require the Professional plan.' });
  }
  next();
}

function validImageSignature(buffer, mimeType) {
  if (mimeType === 'image/jpeg') return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (mimeType === 'image/png') return buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (mimeType === 'image/webp') return buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
  return false;
}

function getTemplateFile(relativePath) {
  const resolvedRoot = path.resolve(TEMPLATE_ROOT);
  const resolvedFile = path.resolve(resolvedRoot, relativePath);
  if (!resolvedFile.startsWith(`${resolvedRoot}${path.sep}`)) return null;
  return resolvedFile;
}

router.get('/templates/:kind', requireRole('main_doctor', 'assistant_doctor'), requireProPlan, (req, res, next) => {
  try {
    const field = getTemplateField(req.params.kind);
    if (!field) return res.status(404).json({ success: false, message: 'Template not found.' });
    const clinic = getDb().prepare(`SELECT ${field} AS template_path FROM clinics WHERE id = ?`).get(req.clinicId);
    if (!clinic?.template_path) return res.status(404).json({ success: false, message: 'No clinic template uploaded.' });
    const filePath = getTemplateFile(clinic.template_path);
    if (!filePath || !fs.existsSync(filePath)) return res.status(404).json({ success: false, message: 'Clinic template file is missing.' });
    const ext = path.extname(filePath).toLowerCase();
    res.setHeader('Content-Type', ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(filePath);
  } catch (err) { next(err); }
});

router.put('/templates/:kind', requireRole('main_doctor'), requireClinicOwner, requireProPlan, templateUpload.single('file'), (req, res, next) => {
  try {
    const field = getTemplateField(req.params.kind);
    if (!field) return res.status(404).json({ success: false, message: 'Template type is invalid.' });
    if (!req.file) return res.status(400).json({ success: false, message: 'Choose a template image first.' });
    if (!validImageSignature(req.file.buffer, req.file.mimetype)) return res.status(415).json({ success: false, message: 'The image content does not match its file type.' });

    const db = getDb();
    const clinic = db.prepare(`SELECT ${field} AS template_path FROM clinics WHERE id = ?`).get(req.clinicId);
    const extension = req.file.mimetype === 'image/png' ? '.png' : req.file.mimetype === 'image/webp' ? '.webp' : '.jpg';
    const clinicDir = path.join(TEMPLATE_ROOT, `clinic_${req.clinicId}`);
    fs.mkdirSync(clinicDir, { recursive: true });
    const filename = `${req.params.kind}-${randomUUID()}${extension}`;
    const absolutePath = path.join(clinicDir, filename);
    const relativePath = path.join(`clinic_${req.clinicId}`, filename);
    fs.writeFileSync(absolutePath, req.file.buffer, { flag: 'wx' });
    try {
      const layoutField = getTemplateLayoutField(req.params.kind);
      if (layoutField) {
        db.prepare(`UPDATE clinics SET ${field} = ?, ${layoutField} = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(relativePath, req.clinicId);
      } else {
        db.prepare(`UPDATE clinics SET ${field} = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(relativePath, req.clinicId);
      }
    } catch (err) {
      fs.unlinkSync(absolutePath);
      throw err;
    }
    const oldFile = clinic?.template_path && getTemplateFile(clinic.template_path);
    if (oldFile && fs.existsSync(oldFile)) fs.unlinkSync(oldFile);
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'UPLOAD_CLINIC_PRINT_TEMPLATE', entityType: 'clinics', entityId: req.clinicId, details: JSON.stringify({ kind: req.params.kind }), ipAddress: req.ip });
    res.json({ success: true, message: 'Clinic print template saved.', data: { kind: req.params.kind, has_template: true } });
  } catch (err) { next(err); }
});

router.put('/templates/:kind/layout', requireRole('main_doctor'), requireClinicOwner, requireProPlan, (req, res, next) => {
  try {
    const field = getTemplateLayoutField(req.params.kind);
    if (!field) return res.status(404).json({ success: false, message: 'Template type is invalid.' });
    const { layout } = req.body || {};
    if (!layout || typeof layout !== 'object' || Array.isArray(layout)) return res.status(400).json({ success: false, message: 'A print layout object is required.' });
    const keys = req.params.kind === 'prescription'
      ? ['patient_name', 'date', 'address', 'p', 'ld', 'lmp', 'labs', 'ultrasound', 'medications']
      : ['patient_name', 'date'];
    for (const key of keys) {
      const position = layout[key];
      if (!position || typeof position !== 'object' || Array.isArray(position)) return res.status(400).json({ success: false, message: `The ${key} print position is missing.` });
      for (const coordinate of ['x', 'y', 'width']) {
        const value = Number(position[coordinate]);
        const max = coordinate === 'width' ? 90 : 100;
        const min = coordinate === 'width' ? 5 : 0;
        if (!Number.isFinite(value) || value < min || value > max) return res.status(400).json({ success: false, message: `The ${key} ${coordinate} must be between ${min} and ${max}.` });
      }
    }
    const normalized = Object.fromEntries(keys.map((key) => [key, {
      x: Number(layout[key].x), y: Number(layout[key].y), width: Number(layout[key].width),
    }]));
    const json = JSON.stringify(normalized);
    getDb().prepare(`UPDATE clinics SET ${field} = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(json, req.clinicId);
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'UPDATE_CLINIC_PRINT_LAYOUT', entityType: 'clinics', entityId: req.clinicId, details: JSON.stringify({ kind: req.params.kind }), ipAddress: req.ip });
    res.json({ success: true, message: 'Print layout positions saved.', data: { kind: req.params.kind, layout: normalized } });
  } catch (err) { next(err); }
});

router.delete('/templates/:kind', requireRole('main_doctor'), requireClinicOwner, requireProPlan, (req, res, next) => {
  try {
    const field = getTemplateField(req.params.kind);
    if (!field) return res.status(404).json({ success: false, message: 'Template type is invalid.' });
    const db = getDb();
    const clinic = db.prepare(`SELECT ${field} AS template_path FROM clinics WHERE id = ?`).get(req.clinicId);
    const layoutField = getTemplateLayoutField(req.params.kind);
    if (layoutField) db.prepare(`UPDATE clinics SET ${field} = NULL, ${layoutField} = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(req.clinicId);
    else db.prepare(`UPDATE clinics SET ${field} = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(req.clinicId);
    const oldFile = clinic?.template_path && getTemplateFile(clinic.template_path);
    if (oldFile && fs.existsSync(oldFile)) fs.unlinkSync(oldFile);
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'DELETE_CLINIC_PRINT_TEMPLATE', entityType: 'clinics', entityId: req.clinicId, details: JSON.stringify({ kind: req.params.kind }), ipAddress: req.ip });
    res.json({ success: true, message: 'Clinic print template removed.' });
  } catch (err) { next(err); }
});

router.put('/assistant-labs', requireRole('main_doctor'), requireClinicOwner, requireProPlan, (req, res, next) => {
  try {
    const tests = req.body?.tests;
    if (!Array.isArray(tests) || tests.length > 25 || tests.some((test) =>
      typeof test !== 'string' || !test.trim() || test.trim().length > 60 || /[\u0000-\u001f<>]/.test(test)
    )) {
      return res.status(400).json({ success: false, message: 'Provide up to 25 test names, each between 1 and 60 safe characters.' });
    }
    const normalized = tests.map((test) => test.trim());
    const keys = normalized.map((test) => test.toLocaleLowerCase('en'));
    if (new Set(keys).size !== keys.length) return res.status(400).json({ success: false, message: 'Lab test names must be unique.' });
    const json = JSON.stringify(normalized);
    getDb().prepare(`UPDATE clinics SET assistant_lab_tests_json = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`)
      .run(json, req.clinicId);
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'UPDATE_ASSISTANT_LAB_SETTINGS', entityType: 'clinics', entityId: req.clinicId, details: JSON.stringify({ count: normalized.length }), ipAddress: req.ip });
    res.json({ success: true, message: 'Assistant lab tests updated.', data: { assistant_lab_tests: normalized } });
  } catch (err) { next(err); }
});

/**
 * @route GET /api/v1/clinic/profile
 * @desc Returns current clinic branding, pricing, and subscription summary for any clinic member
 */
router.get('/profile', (req, res, next) => {
  try {
    const db = getDb();
    const clinic = db.prepare(`
      SELECT id, name, slug, owner_name, email, phone, address, specialty,
             prescription_header, prescription_footer, report_header, report_footer,
             prescription_template_path IS NOT NULL AS has_prescription_template,
             report_template_path IS NOT NULL AS has_report_template,
             clinic_logo_path IS NOT NULL AS has_clinic_logo,
             prescription_template_layout_json, report_template_layout_json,
             assistant_lab_tests_json,
             prescription_paper_size, report_paper_size, prescription_print_mode,
             default_consultation_fee, default_followup_fee, default_ultrasound_fee,
             currency, timezone, enabled_features_json, plan_id, subscription_status,
             trial_ends_at, current_period_end, max_users, max_patients, max_storage_mb, is_active, created_at
      FROM clinics WHERE id = ?
    `).get(req.clinicId);

    res.json({ success: true, data: { ...clinic, enabled_features: parseFeatures(clinic.enabled_features_json), assistant_lab_tests: parseAssistantLabTests(clinic.assistant_lab_tests_json) } });
  } catch (err) { next(err); }
});

/**
 * @route PUT /api/v1/clinic/profile
 * @access main_doctor
 */
router.put('/profile', requireRole('main_doctor'), requireClinicOwner, (req, res, next) => {
  try {
    const db = getDb();
    const {
      name, owner_name, phone, address, specialty,
      prescription_header, prescription_footer, report_header, report_footer,
      default_consultation_fee, default_followup_fee, default_ultrasound_fee,
      currency, timezone,
      enabled_features,
      prescription_paper_size, report_paper_size, prescription_print_mode,
    } = req.body;

    if (prescription_paper_size !== undefined && !['A4', 'A5'].includes(prescription_paper_size)) return res.status(400).json({ success: false, message: 'Prescription paper size must be A4 or A5.' });
    if (report_paper_size !== undefined && !['A4', 'A5'].includes(report_paper_size)) return res.status(400).json({ success: false, message: 'Report paper size must be A4 or A5.' });
    if (prescription_print_mode !== undefined && !['system', 'clinic'].includes(prescription_print_mode)) return res.status(400).json({ success: false, message: 'Prescription print mode must be system or clinic.' });

    let enabledFeaturesJson = null;
    if (enabled_features !== undefined) {
      const normalized = normalizeFeatures(enabled_features);
      if (!Array.isArray(normalized)) {
        return res.status(normalized?.error ? 422 : 400).json({ success: false, message: normalized?.error || 'enabled_features must contain only known clinic feature keys.' });
      }
      enabledFeaturesJson = JSON.stringify(normalized);
    }

    if (timezone !== undefined && timezone !== null && timezone !== '') {
      try { new Intl.DateTimeFormat('en', { timeZone: timezone }).format(); }
      catch { return res.status(400).json({ success: false, message: 'timezone must be a valid IANA time zone.' }); }
    }

    db.prepare(`
      UPDATE clinics SET
        name = COALESCE(?, name),
        owner_name = COALESCE(?, owner_name),
        phone = COALESCE(?, phone),
        address = COALESCE(?, address),
        specialty = COALESCE(?, specialty),
        prescription_header = COALESCE(?, prescription_header),
        prescription_footer = COALESCE(?, prescription_footer),
        report_header = COALESCE(?, report_header),
        report_footer = COALESCE(?, report_footer),
        default_consultation_fee = COALESCE(?, default_consultation_fee),
        default_followup_fee = COALESCE(?, default_followup_fee),
        default_ultrasound_fee = COALESCE(?, default_ultrasound_fee),
        currency = COALESCE(?, currency),
        timezone = COALESCE(?, timezone),
        enabled_features_json = COALESCE(?, enabled_features_json),
        prescription_paper_size = COALESCE(?, prescription_paper_size),
        report_paper_size = COALESCE(?, report_paper_size),
        prescription_print_mode = COALESCE(?, prescription_print_mode)
      WHERE id = ?
    `).run(
      name || null, owner_name || null, phone ?? null, address ?? null, specialty || null,
      prescription_header ?? null, prescription_footer ?? null,
      report_header ?? null, report_footer ?? null,
      default_consultation_fee !== undefined && default_consultation_fee !== '' ? Number(default_consultation_fee) : null,
      default_followup_fee !== undefined && default_followup_fee !== '' ? Number(default_followup_fee) : null,
      default_ultrasound_fee !== undefined && default_ultrasound_fee !== '' ? Number(default_ultrasound_fee) : null,
      currency || null, timezone || null, enabledFeaturesJson,
      prescription_paper_size || null, report_paper_size || null, prescription_print_mode || null,
      req.clinicId
    );

    const updated = db.prepare(`
      SELECT id, name, slug, owner_name, email, phone, address, specialty,
             prescription_header, prescription_footer, report_header, report_footer,
             prescription_template_path IS NOT NULL AS has_prescription_template,
             report_template_path IS NOT NULL AS has_report_template,
             clinic_logo_path IS NOT NULL AS has_clinic_logo,
             prescription_template_layout_json, report_template_layout_json,
             assistant_lab_tests_json,
             prescription_paper_size, report_paper_size, prescription_print_mode,
             default_consultation_fee, default_followup_fee, default_ultrasound_fee,
             currency, timezone, enabled_features_json, plan_id, subscription_status,
             trial_ends_at, current_period_end, max_users, max_patients, max_storage_mb, is_active, created_at
      FROM clinics WHERE id = ?
    `).get(req.clinicId);
    updated.enabled_features = parseFeatures(updated.enabled_features_json);
    updated.assistant_lab_tests = parseAssistantLabTests(updated.assistant_lab_tests_json);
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
router.get('/usage', requireRole('main_doctor'), requireClinicOwner, requireClinicFeature('billing'), (req, res, next) => {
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
      SELECT si.*,
        CASE WHEN si.status = 'trial' THEN 'pending' ELSE si.status END AS display_status,
        CASE WHEN si.status = 'trial' THEN 'Subscription awaiting offline payment confirmation' ELSE si.notes END AS display_notes,
        sp.name as plan_name
      FROM subscription_invoices si
      LEFT JOIN subscription_plans sp ON si.plan_id = sp.id
      WHERE si.clinic_id = ?
      ORDER BY COALESCE(si.paid_at, si.created_at) DESC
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
router.post('/subscription/upgrade', requireRole('main_doctor'), requireClinicOwner, requireClinicFeature('billing'), [
  body('plan_id').isIn(['starter', 'pro', 'enterprise']).withMessage('Invalid plan ID'),
], (req, res, next) => {
  return res.status(503).json({
    success: false,
    code: 'PAYMENT_PROVIDER_NOT_CONFIGURED',
    message: 'Plan changes are unavailable until a payment provider is configured and payment is verified.',
  });
});

// ---------------------------------------------------------------------------
// Staff Management (Scoped to req.clinicId, enforced by max_users quota)
// ---------------------------------------------------------------------------

/**
 * @route GET /api/v1/clinic/staff
 * @access main_doctor
 */
router.get('/staff', requireRole('main_doctor'), requireClinicOwner, requireClinicFeature('team_management'), (req, res, next) => {
  try {
    const db = getDb();
    const staff = db.prepare(`
      SELECT id, clinic_id, username, email, role, full_name, is_owner, is_active, created_at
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
router.post('/staff', requireRole('main_doctor'), requireClinicOwner, requireClinicFeature('team_management'), checkPlanLimit('users'), [
  body('full_name').trim().isLength({ min: 2 }).withMessage('Full name is required'),
  body('username').trim().isLength({ min: 3 }).matches(/^[a-zA-Z0-9._-]+$/).withMessage('Valid username required'),
  body('password').isLength({ min: 12 }).withMessage('Password must be at least 12 characters'),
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
router.put('/staff/:id', requireRole('main_doctor'), requireClinicOwner, requireClinicFeature('team_management'), [param('id').isInt().toInt()], async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });
    const db = getDb();
    const member = db.prepare('SELECT * FROM users WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
    if (!member) return res.status(404).json({ success: false, message: 'Staff member not found.' });

    const { full_name, username, email, role, is_active, password } = req.body;
    if (full_name !== undefined && (typeof full_name !== 'string' || full_name.trim().length < 2 || full_name.trim().length > 120)) {
      return res.status(400).json({ success: false, message: 'Full name must be between 2 and 120 characters.' });
    }
    if (username !== undefined && (typeof username !== 'string' || !/^[a-zA-Z0-9._-]{3,60}$/.test(username.trim()))) {
      return res.status(400).json({ success: false, message: 'Username must contain 3 to 60 letters, numbers, dots, underscores, or hyphens.' });
    }
    if (email !== undefined && email !== null && email !== '' && (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))) {
      return res.status(400).json({ success: false, message: 'Enter a valid email address.' });
    }
    if (role !== undefined && !['receptionist', 'assistant_doctor', 'main_doctor'].includes(role)) {
      return res.status(400).json({ success: false, message: 'Invalid team role.' });
    }
    if (is_active !== undefined && typeof is_active !== 'boolean' && ![0, 1].includes(is_active)) {
      return res.status(400).json({ success: false, message: 'is_active must be a boolean.' });
    }
    if (password !== undefined && (typeof password !== 'string' || password.length < 12 || password.length > 128)) {
      return res.status(400).json({ success: false, message: 'Password must be between 12 and 128 characters.' });
    }

    const activeValue = is_active === undefined ? member.is_active : (is_active ? 1 : 0);
    if (member.is_owner && (activeValue === 0 || (role !== undefined && role !== 'main_doctor'))) {
      return res.status(422).json({ success: false, message: 'The clinic owner cannot be deactivated or changed to another role.' });
    }
    if (member.id === req.user.id && activeValue === 0) {
      return res.status(422).json({ success: false, message: 'You cannot deactivate your own account.' });
    }

    const nextUsername = username === undefined ? member.username : username.trim().toLowerCase();
    const nextEmail = email === undefined ? member.email : (email ? email.trim().toLowerCase() : null);
    const duplicateUsername = db.prepare('SELECT id FROM users WHERE clinic_id = ? AND LOWER(username) = ? AND id != ?').get(req.clinicId, nextUsername, member.id);
    if (duplicateUsername) return res.status(409).json({ success: false, message: 'Username already exists in your clinic.' });
    if (nextEmail) {
      const duplicateEmail = db.prepare('SELECT id FROM users WHERE LOWER(email) = ? AND id != ?').get(nextEmail, member.id);
      if (duplicateEmail) return res.status(409).json({ success: false, message: 'Email is already used by another account.' });
    }

    const passwordChanged = password !== undefined;
    const newHash = passwordChanged ? await bcrypt.hash(password, 12) : member.password_hash;
    db.transaction(() => {
      db.prepare(`
        UPDATE users SET username = ?, email = ?, full_name = ?, role = ?, is_active = ?, password_hash = ?
        WHERE id = ? AND clinic_id = ?
      `).run(nextUsername, nextEmail, full_name === undefined ? member.full_name : full_name.trim(), role || member.role, activeValue, newHash, member.id, req.clinicId);
      if (passwordChanged || activeValue === 0) {
        db.prepare(`UPDATE auth_sessions SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE user_id = ? AND revoked_at IS NULL`).run(member.id);
      }
    })();

    const updated = db.prepare('SELECT id, clinic_id, username, email, role, full_name, is_owner, is_active, created_at FROM users WHERE id = ?').get(req.params.id);
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: passwordChanged ? 'RESET_STAFF_PASSWORD' : 'UPDATE_STAFF', entityType: 'user', entityId: req.params.id, details: JSON.stringify({ role: updated.role, is_active: updated.is_active, password_changed: passwordChanged }), ipAddress: req.ip });
    res.json({ success: true, message: 'Staff member updated.', data: updated });
  } catch (err) { next(err); }
});

router.delete('/staff/:id', requireRole('main_doctor'), requireClinicOwner, requireClinicFeature('team_management'), [param('id').isInt().toInt()], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });
    const db = getDb();
    const member = db.prepare('SELECT id, username, is_owner, is_active FROM users WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
    if (!member) return res.status(404).json({ success: false, message: 'Staff member not found.' });
    if (member.is_owner) return res.status(422).json({ success: false, message: 'The clinic owner account cannot be removed.' });
    if (member.id === req.user.id) return res.status(422).json({ success: false, message: 'You cannot remove your own account.' });
    db.transaction(() => {
      db.prepare('UPDATE users SET is_active = 0 WHERE id = ? AND clinic_id = ?').run(member.id, req.clinicId);
      db.prepare(`UPDATE auth_sessions SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE user_id = ? AND revoked_at IS NULL`).run(member.id);
    })();
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'DEACTIVATE_STAFF', entityType: 'user', entityId: member.id, details: JSON.stringify({ username: member.username }), ipAddress: req.ip });
    res.json({ success: true, message: 'Staff account disabled and active sessions revoked.' });
  } catch (err) { next(err); }
});

module.exports = router;
