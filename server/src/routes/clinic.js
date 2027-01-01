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
  requirePlanFeature,
  requireActiveSubscription,
  checkPlanLimit,
  auditLog,
} = require('../middleware/auth');
const { createRateLimit } = require('../middleware/rateLimit');
const staffPasswordRateLimit = createRateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Too many password update attempts. Try again in 15 minutes.',
});
const { normalizeFeatures, parseFeatures } = require('../utils/clinicFeatures');
const { canonicalAssistantLabName, DEFAULT_ASSISTANT_LAB_TESTS, parseAssistantLabTests } = require('../utils/assistantLabTests');
const { resolveUploadPaths, resolveSafePath } = require('../utils/uploadPaths');

const router = express.Router();
router.use(authenticateToken, requireTenant);
const OBSTETRIC_TRIAGE_FIELDS = ['gravida', 'para', 'abortions', 'ectopic_pregnancies', 'living_children_male', 'living_children_female'];
const TRIAGE_FIELDS = new Set(['chief_complaint', 'lab_results', 'vital_signs', 'lmp_date', ...OBSTETRIC_TRIAGE_FIELDS, 'obstetric_history', 'delivery_interval', 'medical_history', 'attachments']);
const DEFAULT_TRIAGE_FIELDS = ['chief_complaint', 'lab_results', 'vital_signs', 'lmp_date', ...OBSTETRIC_TRIAGE_FIELDS, 'delivery_interval', 'medical_history', 'attachments'];

function parseTriageSettings(value) {
  try {
    const settings = JSON.parse(value || 'null');
    if (settings && typeof settings === 'object' && !Array.isArray(settings)) {
      const visibleFields = Array.isArray(settings.visible_fields)
        ? [...new Set(settings.visible_fields.filter((field) => TRIAGE_FIELDS.has(field) && field !== 'obstetric_history'))]
        : [...DEFAULT_TRIAGE_FIELDS];
      if (Array.isArray(settings.visible_fields) && settings.visible_fields.includes('obstetric_history')) {
        visibleFields.push(...OBSTETRIC_TRIAGE_FIELDS.filter((field) => !visibleFields.includes(field)));
      }
      return {
        visible_fields: visibleFields,
        allowed_user_ids: settings.allowed_user_ids === null || settings.allowed_user_ids === undefined
          ? null
          : Array.isArray(settings.allowed_user_ids)
            ? [...new Set(settings.allowed_user_ids.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))]
            : null,
        reception_can_perform: settings.reception_can_perform === true,
      };
    }
  } catch { /* Use defaults for clinics created before triage settings existed. */ }
  return { visible_fields: DEFAULT_TRIAGE_FIELDS, allowed_user_ids: null };
}

function parsePositiveIdList(value) {
  try {
    const ids = JSON.parse(value || '[]');
    return Array.isArray(ids) ? [...new Set(ids.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))] : [];
  } catch { return []; }
}

function pruneUserFromClinicAllowLists(db, clinicId, userId) {
  const numericUserId = Number(userId);
  const clinic = db.prepare('SELECT patient_delete_user_ids_json, triage_settings_json FROM clinics WHERE id = ?').get(clinicId);
  if (!clinic) return;

  const deleteIds = parsePositiveIdList(clinic.patient_delete_user_ids_json);
  const nextDeleteIds = deleteIds.filter((id) => id !== numericUserId);
  const deleteChanged = nextDeleteIds.length !== deleteIds.length;

  let triageChanged = false;
  let nextTriageJson = clinic.triage_settings_json;
  try {
    const rawTriage = JSON.parse(clinic.triage_settings_json || 'null');
    if (rawTriage && typeof rawTriage === 'object' && Array.isArray(rawTriage.allowed_user_ids)) {
      const nextAllowed = rawTriage.allowed_user_ids.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0 && id !== numericUserId);
      const activeReceptionists = new Set(db.prepare(`SELECT id FROM users WHERE clinic_id = ? AND role = 'receptionist' AND is_active = 1`).all(clinicId).map((row) => row.id));
      const nextReceptionFlag = nextAllowed.some((id) => activeReceptionists.has(id));
      if (nextAllowed.length !== rawTriage.allowed_user_ids.length || rawTriage.reception_can_perform !== nextReceptionFlag) {
        nextTriageJson = JSON.stringify({ ...rawTriage, allowed_user_ids: nextAllowed, reception_can_perform: nextReceptionFlag });
        triageChanged = true;
      }
    }
  } catch { /* Preserve legacy malformed settings untouched. */ }

  if (deleteChanged || triageChanged) {
    db.prepare(`
      UPDATE clinics
      SET patient_delete_user_ids_json = ?, triage_settings_json = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
      WHERE id = ?
    `).run(deleteChanged ? JSON.stringify(nextDeleteIds) : clinic.patient_delete_user_ids_json, nextTriageJson, clinicId);
  }
}

const TEMPLATE_ROOT = resolveUploadPaths().templatesDir;
const templateUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 12 * 1024 * 1024,
    files: 1,
    fields: 0,
    parts: 1,
    fieldSize: 0,
    fieldNameSize: 32,
  },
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

function validImageSignature(buffer, mimeType) {
  if (mimeType === 'image/jpeg') return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (mimeType === 'image/png') return buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (mimeType === 'image/webp') return buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
  return false;
}

function getTemplateFile(relativePath) {
  return resolveSafePath(TEMPLATE_ROOT, relativePath);
}

router.get('/templates/:kind', requireRole('main_doctor', 'assistant_doctor'), requirePlanFeature('clinic_printing'), (req, res, next) => {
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
    res.sendFile(filePath, { dotfiles: 'deny' });
  } catch (err) { next(err); }
});

function validateTemplateKindParam(req, res, next) {
  if (!getTemplateField(req.params.kind)) {
    return res.status(404).json({ success: false, message: 'Template type is invalid.' });
  }
  return next();
}

router.put('/templates/:kind', requireRole('main_doctor'), requireClinicOwner, requireActiveSubscription, requirePlanFeature('clinic_printing'), validateTemplateKindParam, templateUpload.single('file'), (req, res, next) => {
  try {
    const field = getTemplateField(req.params.kind);
    if (!field) return res.status(404).json({ success: false, message: 'Template type is invalid.' });
    if (!req.file) return res.status(400).json({ success: false, message: 'Choose a template image first.' });
    if (!validImageSignature(req.file.buffer, req.file.mimetype)) return res.status(415).json({ success: false, message: 'The image content does not match its file type.' });

    const db = getDb();
    const liveClinic = db.prepare(`
      SELECT c.is_active, c.subscription_status, c.trial_ends_at, c.current_period_end,
             sp.feature_flags_json AS plan_feature_flags_json
      FROM clinics c
      LEFT JOIN subscription_plans sp ON sp.id = c.plan_id
      WHERE c.id = ?
    `).get(req.clinicId);
    if (!liveClinic || !liveClinic.is_active) {
      return res.status(403).json({ success: false, code: 'CLINIC_SUSPENDED', message: 'This clinic account is suspended or inactive.' });
    }
    if (['suspended', 'cancelled', 'past_due'].includes(liveClinic.subscription_status)) {
      return res.status(402).json({ success: false, code: 'SUBSCRIPTION_INACTIVE', message: `Your clinic subscription is ${liveClinic.subscription_status}. Please renew your plan in Billing.` });
    }
    if (!parseFeatures(liveClinic.plan_feature_flags_json).includes('clinic_printing')) {
      return res.status(403).json({ success: false, code: 'PLAN_FEATURE_NOT_INCLUDED', message: 'This feature is not included in the clinic subscription plan.' });
    }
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
    if (oldFile && fs.existsSync(oldFile)) {
      try { fs.unlinkSync(oldFile); } catch (unlinkErr) { console.warn('[ClinicTemplates] Could not remove old template file:', unlinkErr.message); }
    }
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'UPLOAD_CLINIC_PRINT_TEMPLATE', entityType: 'clinics', entityId: req.clinicId, details: JSON.stringify({ kind: req.params.kind }), ipAddress: req.ip });
    res.json({ success: true, message: 'Clinic print template saved.', data: { kind: req.params.kind, has_template: true } });
  } catch (err) { next(err); }
});

router.put('/templates/:kind/layout', requireRole('main_doctor'), requireClinicOwner, requireActiveSubscription, requirePlanFeature('clinic_printing'), (req, res, next) => {
  try {
    const field = getTemplateLayoutField(req.params.kind);
    if (!field) return res.status(404).json({ success: false, message: 'Template type is invalid.' });
    const { layout } = req.body || {};
    if (!layout || typeof layout !== 'object' || Array.isArray(layout)) return res.status(400).json({ success: false, message: 'A print layout object is required.' });
    const keys = req.params.kind === 'prescription'
      ? ['logo', 'patient_name', 'patient_code', 'date', 'address', 'p', 'a', 'e', 'male_children', 'female_children', 'ld', 'lmp', 'labs', 'medical_history', 'ultrasound', 'previous_ultrasound', 'medications']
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
      if (position.visible !== undefined && typeof position.visible !== 'boolean') {
        return res.status(400).json({ success: false, message: `The ${key} visibility must be true or false.` });
      }
      if (position.show_label !== undefined && typeof position.show_label !== 'boolean') {
        return res.status(400).json({ success: false, message: `The ${key} label setting must be true or false.` });
      }
      if (position.show_label_customized !== undefined && typeof position.show_label_customized !== 'boolean') {
        return res.status(400).json({ success: false, message: `The ${key} label customization marker must be true or false.` });
      }
    }
    const normalized = Object.fromEntries(keys.map((key) => [key, {
      x: Number(layout[key].x), y: Number(layout[key].y), width: Number(layout[key].width),
      visible: layout[key].visible !== false,
      show_label: layout[key].show_label !== false,
      show_label_customized: layout[key].show_label_customized === true,
    }]));
    const json = JSON.stringify(normalized);
    getDb().prepare(`UPDATE clinics SET ${field} = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(json, req.clinicId);
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'UPDATE_CLINIC_PRINT_LAYOUT', entityType: 'clinics', entityId: req.clinicId, details: JSON.stringify({ kind: req.params.kind }), ipAddress: req.ip });
    res.json({ success: true, message: 'Print layout positions saved.', data: { kind: req.params.kind, layout: normalized } });
  } catch (err) { next(err); }
});

router.delete('/templates/:kind', requireRole('main_doctor'), requireClinicOwner, requireActiveSubscription, requirePlanFeature('clinic_printing'), (req, res, next) => {
  try {
    const field = getTemplateField(req.params.kind);
    if (!field) return res.status(404).json({ success: false, message: 'Template type is invalid.' });
    const db = getDb();
    const liveClinic = db.prepare(`
      SELECT c.is_active, c.subscription_status, c.trial_ends_at, c.current_period_end,
             sp.feature_flags_json AS plan_feature_flags_json
      FROM clinics c
      LEFT JOIN subscription_plans sp ON sp.id = c.plan_id
      WHERE c.id = ?
    `).get(req.clinicId);
    if (!liveClinic || !liveClinic.is_active) {
      return res.status(403).json({ success: false, code: 'CLINIC_SUSPENDED', message: 'This clinic account is suspended or inactive.' });
    }
    if (['suspended', 'cancelled', 'past_due'].includes(liveClinic.subscription_status)) {
      return res.status(402).json({ success: false, code: 'SUBSCRIPTION_INACTIVE', message: `Your clinic subscription is ${liveClinic.subscription_status}. Please renew your plan in Billing.` });
    }
    if (!parseFeatures(liveClinic.plan_feature_flags_json).includes('clinic_printing')) {
      return res.status(403).json({ success: false, code: 'PLAN_FEATURE_NOT_INCLUDED', message: 'This feature is not included in the clinic subscription plan.' });
    }
    const clinic = db.prepare(`SELECT ${field} AS template_path FROM clinics WHERE id = ?`).get(req.clinicId);
    const layoutField = getTemplateLayoutField(req.params.kind);
    if (layoutField) db.prepare(`UPDATE clinics SET ${field} = NULL, ${layoutField} = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(req.clinicId);
    else db.prepare(`UPDATE clinics SET ${field} = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(req.clinicId);
    const oldFile = clinic?.template_path && getTemplateFile(clinic.template_path);
    if (oldFile && fs.existsSync(oldFile)) {
      try { fs.unlinkSync(oldFile); } catch (unlinkErr) { console.warn('[ClinicTemplates] Could not remove template file:', unlinkErr.message); }
    }
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'DELETE_CLINIC_PRINT_TEMPLATE', entityType: 'clinics', entityId: req.clinicId, details: JSON.stringify({ kind: req.params.kind }), ipAddress: req.ip });
    res.json({ success: true, message: 'Clinic print template removed.' });
  } catch (err) { next(err); }
});

router.put('/assistant-labs', requireRole('main_doctor'), requireClinicOwner, requireActiveSubscription, requirePlanFeature('assistant_lab_customization'), (req, res, next) => {
  try {
    const tests = req.body?.tests;
    if (!Array.isArray(tests) || tests.length > 25 || tests.some((test) =>
      typeof test !== 'string' || !test.trim() || test.trim().length > 60 || /[\u0000-\u001f<>]/.test(test)
    )) {
      return res.status(400).json({ success: false, message: 'Provide up to 25 test names, each between 1 and 60 safe characters.' });
    }
    const normalized = tests.map(canonicalAssistantLabName);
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
             assistant_lab_tests_json, triage_settings_json, patient_delete_user_ids_json,
             prescription_paper_size, report_paper_size, prescription_print_mode,
             default_consultation_fee, default_followup_fee, default_ultrasound_fee,
             currency, timezone, enabled_features_json, plan_id, subscription_status,
             (SELECT feature_flags_json FROM subscription_plans WHERE id = clinics.plan_id) AS plan_feature_flags_json,
             trial_ends_at, current_period_end, max_users, max_patients, max_storage_mb, is_active, created_at
      FROM clinics WHERE id = ?
    `).get(req.clinicId);

    const enabled = parseFeatures(clinic.enabled_features_json);
    const planFeatures = parseFeatures(clinic.plan_feature_flags_json);
    const currentPlan = db.prepare('SELECT price_monthly FROM subscription_plans WHERE id = ?').get(clinic.plan_id);
    const higherPlanFeatures = currentPlan ? db.prepare(`SELECT feature_flags_json FROM subscription_plans
      WHERE is_active = 1 AND price_monthly > ?`).all(currentPlan.price_monthly)
      .flatMap((plan) => parseFeatures(plan.feature_flags_json)) : [];
    const data = {
      ...clinic,
      plan_features: planFeatures,
      higher_plan_features: [...new Set(higherPlanFeatures)],
      enabled_features: enabled.filter((feature) => planFeatures.includes(feature)),
      assistant_lab_tests: parseAssistantLabTests(clinic.assistant_lab_tests_json),
      triage_settings: parseTriageSettings(clinic.triage_settings_json),
      patient_delete_user_ids: parsePositiveIdList(clinic.patient_delete_user_ids_json),
    };
    delete data.enabled_features_json;
    delete data.plan_feature_flags_json;
    delete data.triage_settings_json;
    delete data.patient_delete_user_ids_json;
    res.json({ success: true, data });
  } catch (err) { next(err); }
});

router.put('/patient-delete-access', requireRole('main_doctor'), requireClinicOwner, requireActiveSubscription, (req, res, next) => {
  try {
    const ids = req.body?.allowed_user_ids;
    if (!Array.isArray(ids) || ids.some((id) => !Number.isSafeInteger(Number(id)) || Number(id) <= 0)) {
      return res.status(400).json({ success: false, message: 'Choose valid clinic accounts for patient deletion access.' });
    }
    const normalized = [...new Set(ids.map(Number))];
    const eligible = new Set(getDb().prepare(`
      SELECT id FROM users WHERE clinic_id = ? AND role IN ('assistant_doctor', 'receptionist') AND is_active = 1
    `).all(req.clinicId).map((row) => row.id));
    if (normalized.some((id) => !eligible.has(id))) {
      return res.status(400).json({ success: false, message: 'Only active assistant doctor and reception accounts in this clinic can be selected.' });
    }
    getDb().prepare(`UPDATE clinics SET patient_delete_user_ids_json = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`)
      .run(JSON.stringify(normalized), req.clinicId);
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'UPDATE_PATIENT_DELETE_ACCESS', entityType: 'clinics', entityId: req.clinicId, details: JSON.stringify({ account_count: normalized.length }), ipAddress: req.ip });
    res.json({ success: true, message: 'Patient deletion access saved.', data: { patient_delete_user_ids: normalized } });
  } catch (err) { next(err); }
});

router.put('/triage-settings', requireRole('main_doctor'), requireClinicOwner, requireActiveSubscription, (req, res, next) => {
  try {
    const { visible_fields, allowed_user_ids, reception_can_perform } = req.body || {};
    if (!Array.isArray(visible_fields) || visible_fields.some((field) => !TRIAGE_FIELDS.has(field))) {
      return res.status(400).json({ success: false, message: 'Choose only supported initial-examination sections.' });
    }
    if (allowed_user_ids !== null && (!Array.isArray(allowed_user_ids) || allowed_user_ids.some((id) => !Number.isSafeInteger(Number(id)) || Number(id) <= 0))) {
      return res.status(400).json({ success: false, message: 'Choose valid assistant accounts for initial-examination access.' });
    }
    if (reception_can_perform !== undefined && typeof reception_can_perform !== 'boolean') {
      return res.status(400).json({ success: false, message: 'Reception initial-examination access must be enabled or disabled.' });
    }

    const db = getDb();
    const clinic = db.prepare('SELECT triage_settings_json FROM clinics WHERE id = ?').get(req.clinicId);
    const currentSettings = parseTriageSettings(clinic?.triage_settings_json);
    const allowedInitialExamStaff = new Set(db.prepare(`
      SELECT id FROM users
      WHERE clinic_id = ? AND role IN ('assistant_doctor', 'receptionist') AND is_active = 1
    `).all(req.clinicId).map((row) => row.id));
    const selectedIds = allowed_user_ids === null ? null : [...new Set(allowed_user_ids.map(Number))];
    if (selectedIds?.some((id) => !allowedInitialExamStaff.has(id))) {
      return res.status(400).json({ success: false, message: 'Only active assistant doctor and reception accounts can be selected.' });
    }

    const receptionistIds = new Set(db.prepare(`SELECT id FROM users WHERE clinic_id = ? AND role = 'receptionist' AND is_active = 1`).all(req.clinicId).map((row) => row.id));
    const receptionSelected = selectedIds === null
      ? currentSettings.reception_can_perform
      : selectedIds.some((id) => receptionistIds.has(id));
    const settings = {
      visible_fields: [...new Set(visible_fields)],
      allowed_user_ids: selectedIds,
      // Keep the legacy flag synchronized for old clients while the account list is authoritative.
      reception_can_perform: receptionSelected,
    };
    db.prepare(`UPDATE clinics SET triage_settings_json = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`)
      .run(JSON.stringify(settings), req.clinicId);
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'UPDATE_TRIAGE_SETTINGS', entityType: 'clinics', entityId: req.clinicId, ipAddress: req.ip });
    res.json({ success: true, message: 'Initial examination settings saved.', data: settings });
  } catch (err) { next(err); }
});

/**
 * @route PUT /api/v1/clinic/profile
 * @access main_doctor
 */
router.put('/profile', requireRole('main_doctor'), requireClinicOwner, requireActiveSubscription, (req, res, next) => {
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

    const stringLimits = {
      name: 200, owner_name: 200, phone: 50, address: 500, specialty: 200,
      prescription_header: 500, prescription_footer: 500, report_header: 500, report_footer: 500,
      currency: 10,
    };
    for (const [field, maxLen] of Object.entries(stringLimits)) {
      const value = req.body[field];
      if (value !== undefined && value !== null && (typeof value !== 'string' || value.length > maxLen)) {
        return res.status(400).json({ success: false, message: `${field} must be text no longer than ${maxLen} characters.` });
      }
    }
    for (const [field, value] of [
      ['default_consultation_fee', default_consultation_fee],
      ['default_followup_fee', default_followup_fee],
      ['default_ultrasound_fee', default_ultrasound_fee],
    ]) {
      if (value !== undefined && value !== null && value !== '') {
        const parsed = Number(value);
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1_000_000) {
          return res.status(400).json({ success: false, message: `${field} must be a non-negative number.` });
        }
      }
    }

    if (prescription_paper_size !== undefined && !['A4', 'A5'].includes(prescription_paper_size)) return res.status(400).json({ success: false, message: 'Prescription paper size must be A4 or A5.' });
    if (report_paper_size !== undefined && !['A4', 'A5'].includes(report_paper_size)) return res.status(400).json({ success: false, message: 'Report paper size must be A4 or A5.' });
    if (prescription_print_mode !== undefined && !['system', 'clinic'].includes(prescription_print_mode)) return res.status(400).json({ success: false, message: 'Prescription print mode must be system or clinic.' });

    let enabledFeaturesJson = null;
    if (enabled_features !== undefined) {
      const normalized = normalizeFeatures(enabled_features);
      if (!Array.isArray(normalized)) {
        return res.status(normalized?.error ? 422 : 400).json({ success: false, message: normalized?.error || 'enabled_features must contain only known clinic feature keys.' });
      }
      const requiredWorkflowFeatures = ['patients', 'appointments', 'triage', 'consultations'];
      if (requiredWorkflowFeatures.some((feature) => !normalized.includes(feature))) {
        return res.status(422).json({ success: false, message: 'Patient records, appointments, the initial examination, and consultations are required for the clinic visit workflow.' });
      }
      const plan = db.prepare(`SELECT sp.feature_flags_json FROM clinics c
        JOIN subscription_plans sp ON sp.id = c.plan_id WHERE c.id = ?`).get(req.clinicId);
      const planFeatures = parseFeatures(plan?.feature_flags_json);
      if (normalized.some((feature) => !planFeatures.includes(feature))) {
        return res.status(422).json({ success: false, message: 'One or more selected features are not included in the current plan. Upgrade the plan to enable them.' });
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
             (SELECT feature_flags_json FROM subscription_plans WHERE id = clinics.plan_id) AS plan_feature_flags_json,
             trial_ends_at, current_period_end, max_users, max_patients, max_storage_mb, is_active, created_at
      FROM clinics WHERE id = ?
    `).get(req.clinicId);
    const planFeatures = parseFeatures(updated.plan_feature_flags_json);
    updated.enabled_features = parseFeatures(updated.enabled_features_json).filter((feature) => planFeatures.includes(feature));
    updated.plan_features = planFeatures;
    delete updated.enabled_features_json;
    delete updated.plan_feature_flags_json;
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
    const clinic = db.prepare(`
      SELECT id, name, slug, owner_name, email, phone, address, specialty,
             currency, timezone, plan_id, subscription_status,
             trial_ends_at, current_period_end, max_users, max_patients, max_storage_mb,
             is_active, created_at, updated_at
      FROM clinics WHERE id = ?
    `).get(req.clinicId);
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
router.post('/staff', requireRole('main_doctor'), requireClinicOwner, requireActiveSubscription, requireClinicFeature('team_management'), checkPlanLimit('users'), [
  body('full_name').trim().isLength({ min: 2, max: 120 }).withMessage('Full name is required'),
  body('username').trim().isLength({ min: 3, max: 60 }).matches(/^[a-zA-Z0-9._-]+$/).withMessage('Valid username required'),
  body('password').isString().isLength({ min: 12, max: 128 }).withMessage('Password must be between 12 and 128 characters'),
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

    const passwordHash = await bcrypt.hash(password, 12);
    const result = db.transaction(() => {
      const liveClinic = db.prepare(`
        SELECT c.max_users, c.is_active, c.subscription_status, c.enabled_features_json,
               sp.feature_flags_json AS plan_feature_flags_json
        FROM clinics c
        LEFT JOIN subscription_plans sp ON sp.id = c.plan_id
        WHERE c.id = ?
      `).get(req.clinicId);
      if (!liveClinic || !liveClinic.is_active) {
        const suspErr = new Error('This clinic account has been deactivated. Please contact support.');
        suspErr.statusCode = 403;
        throw suspErr;
      }
      const liveEnabled = parseFeatures(liveClinic.enabled_features_json);
      const livePlan = parseFeatures(liveClinic.plan_feature_flags_json);
      if (!liveEnabled.includes('team_management') || !livePlan.includes('team_management')) {
        const featErr = new Error('This feature is disabled for your clinic. Ask the clinic administrator to enable it.');
        featErr.statusCode = 403;
        throw featErr;
      }
      const maxUsers = Number(liveClinic.max_users) || 0;
      const activeUsers = db.prepare('SELECT COUNT(*) AS cnt FROM users WHERE clinic_id = ? AND is_active = 1').get(req.clinicId).cnt;
      if (maxUsers > 0 && activeUsers >= maxUsers) {
        const limitErr = new Error(`Staff user limit reached (${activeUsers}/${maxUsers}) for your current plan. Please upgrade to add more team members.`);
        limitErr.statusCode = 402;
        throw limitErr;
      }
      return db.prepare(`
        INSERT INTO users (clinic_id, username, email, password_hash, role, full_name)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(req.clinicId, cleanUsername, cleanEmail, passwordHash, role, full_name.trim());
    }).immediate();

    const created = db.prepare('SELECT id, clinic_id, username, email, role, full_name, is_active, created_at FROM users WHERE id = ? AND clinic_id = ?').get(result.lastInsertRowid, req.clinicId);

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
function conditionalStaffPasswordLimit(req, res, next) {
  if (req.body && req.body.password !== undefined) {
    return staffPasswordRateLimit(req, res, next);
  }
  return next();
}

router.put('/staff/:id', requireRole('main_doctor'), requireClinicOwner, requireActiveSubscription, requireClinicFeature('team_management'), [param('id').isInt().toInt()], conditionalStaffPasswordLimit, async (req, res, next) => {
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
    const newHash = passwordChanged ? await bcrypt.hash(password, 12) : null;
    db.transaction(() => {
      const freshMember = db.prepare('SELECT * FROM users WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
      if (!freshMember) {
        const notFoundErr = new Error('Staff member not found.');
        notFoundErr.statusCode = 404;
        throw notFoundErr;
      }
      const freshClinic = db.prepare('SELECT max_users, is_active, subscription_status FROM clinics WHERE id = ?').get(req.clinicId);
      if (!freshClinic || !freshClinic.is_active) {
        const suspErr = new Error('This clinic account has been deactivated. Please contact support.');
        suspErr.statusCode = 403;
        throw suspErr;
      }
      const effectiveActive = is_active === undefined ? freshMember.is_active : (is_active ? 1 : 0);
      const effectiveRole = role === undefined ? freshMember.role : role;
      const effectiveUsername = username === undefined ? freshMember.username : username.trim().toLowerCase();
      const effectiveEmail = email === undefined ? freshMember.email : (email ? email.trim().toLowerCase() : null);
      const effectiveFullName = full_name === undefined ? freshMember.full_name : full_name.trim();
      const effectiveHash = passwordChanged ? newHash : freshMember.password_hash;

      if (freshMember.is_owner && (effectiveActive === 0 || (role !== undefined && role !== 'main_doctor'))) {
        const ownerErr = new Error('The clinic owner cannot be deactivated or changed to another role.');
        ownerErr.statusCode = 422;
        throw ownerErr;
      }
      if (freshMember.id === req.user.id && effectiveActive === 0) {
        const selfErr = new Error('You cannot deactivate your own account.');
        selfErr.statusCode = 422;
        throw selfErr;
      }
      if (effectiveUsername !== freshMember.username) {
        const dupU = db.prepare('SELECT id FROM users WHERE clinic_id = ? AND LOWER(username) = ? AND id != ?').get(req.clinicId, effectiveUsername, freshMember.id);
        if (dupU) {
          const dupErr = new Error('Username already exists in your clinic.');
          dupErr.statusCode = 409;
          throw dupErr;
        }
      }
      if (effectiveEmail && effectiveEmail !== freshMember.email) {
        const dupE = db.prepare('SELECT id FROM users WHERE LOWER(email) = ? AND id != ?').get(effectiveEmail, freshMember.id);
        if (dupE) {
          const dupErr = new Error('Email is already used by another account.');
          dupErr.statusCode = 409;
          throw dupErr;
        }
      }
      if (freshMember.is_active === 0 && effectiveActive === 1) {
        const maxUsers = Number(freshClinic.max_users) || 0;
        const activeUsers = db.prepare('SELECT COUNT(*) AS cnt FROM users WHERE clinic_id = ? AND is_active = 1').get(req.clinicId).cnt;
        if (maxUsers > 0 && activeUsers >= maxUsers) {
          const limitErr = new Error(`Staff user limit reached (${activeUsers}/${maxUsers}) for your current plan. Please upgrade to reactivate this account.`);
          limitErr.statusCode = 402;
          throw limitErr;
        }
      }
      db.prepare(`
        UPDATE users SET username = ?, email = ?, full_name = ?, role = ?, is_active = ?, password_hash = ?
        WHERE id = ? AND clinic_id = ?
      `).run(effectiveUsername, effectiveEmail, effectiveFullName, effectiveRole, effectiveActive, effectiveHash, freshMember.id, req.clinicId);
      const identityOrRoleChanged = effectiveRole !== freshMember.role || effectiveUsername !== freshMember.username || effectiveEmail !== freshMember.email;
      if (passwordChanged || effectiveActive === 0 || identityOrRoleChanged) {
        db.prepare(`UPDATE auth_sessions SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE user_id = ? AND revoked_at IS NULL`).run(freshMember.id);
      }
      if (effectiveActive === 0 || !['assistant_doctor', 'receptionist'].includes(effectiveRole)) {
        pruneUserFromClinicAllowLists(db, req.clinicId, freshMember.id);
      }
    }).immediate();

    const updated = db.prepare('SELECT id, clinic_id, username, email, role, full_name, is_owner, is_active, created_at FROM users WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: passwordChanged ? 'RESET_STAFF_PASSWORD' : 'UPDATE_STAFF', entityType: 'user', entityId: req.params.id, details: JSON.stringify({ role: updated.role, is_active: updated.is_active, password_changed: passwordChanged }), ipAddress: req.ip });
    res.json({ success: true, message: 'Staff member updated.', data: updated });
  } catch (err) { next(err); }
});

router.delete('/staff/:id', requireRole('main_doctor'), requireClinicOwner, requireActiveSubscription, requireClinicFeature('team_management'), [param('id').isInt().toInt()], (req, res, next) => {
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
      pruneUserFromClinicAllowLists(db, req.clinicId, member.id);
    }).immediate();
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'DEACTIVATE_STAFF', entityType: 'user', entityId: member.id, details: JSON.stringify({ username: member.username }), ipAddress: req.ip });
    res.json({ success: true, message: 'Staff account disabled and active sessions revoked.' });
  } catch (err) { next(err); }
});

module.exports = router;
