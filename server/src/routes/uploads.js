'use strict';

/**
 * @file routes/uploads.js
 * @description Multi-tenant ultrasound image/scan file upload and management.
 * Files are isolated per clinic in `uploads/ultrasounds/clinic_<id>/` and guarded by storage quota checks.
 */

const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const { param, validationResult } = require('express-validator');
const { getDb } = require('../database/db');
const {
  authenticateToken,
  requireRole,
  requireTenant,
  requireClinicFeature,
  requireActiveSubscription,
  auditLog,
} = require('../middleware/auth');

const { resolveUploadPaths, resolveSafePath } = require('../utils/uploadPaths');

const router = express.Router();
router.use(authenticateToken, requireTenant, requireClinicFeature('uploads'));

const UPLOAD_ROOT = resolveUploadPaths().ultrasoundDir;

const MIME_TO_EXTENSION = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
  'image/bmp': '.bmp',
  'image/tiff': '.tiff',
};

function readFileHeader(filePath, length = 12) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buffer = Buffer.alloc(length);
    const bytesRead = fs.readSync(fd, buffer, 0, length, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    fs.closeSync(fd);
  }
}

function safeUnlink(filePath) {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch (err) {
    console.warn('[Uploads] Failed to clean up file:', err.message);
  }
}

if (!fs.existsSync(UPLOAD_ROOT)) {
  fs.mkdirSync(UPLOAD_ROOT, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const clinicDir = path.join(UPLOAD_ROOT, `clinic_${req.clinicId}`);
    if (!fs.existsSync(clinicDir)) {
      fs.mkdirSync(clinicDir, { recursive: true });
    }
    cb(null, clinicDir);
  },
  filename: (req, file, cb) => {
    // Store temporarily without trusting the client-provided extension.
    // After magic-byte verification, the file is renamed with the canonical extension.
    cb(null, `${uuidv4()}.tmp`);
  },
});

const fileFilter = (req, file, cb) => {
  // Some scanners and multipart clients send a generic MIME type. Accept it
  // provisionally, then require the on-disk signature check below to identify
  // a supported image or PDF before the attachment is saved in the database.
  const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/tiff', 'image/bmp', 'application/pdf', 'application/octet-stream'];
  if (allowed.includes(file.mimetype)) {
    cb(null, true);
  } else {
    const error = new Error('Invalid file type. Only JPEG, PNG, WEBP, TIFF, BMP, and PDF files are accepted.');
    error.statusCode = 415;
    cb(error, false);
  }
};

function normalizeOriginalFilename(value) {
  let filename = String(value || 'attachment').replace(/\\/g, '/').split('/').pop();
  if (!/[\u0600-\u06ff]/u.test(filename) && /[ÃÂØÙÐÞ]/u.test(filename)) {
    const codePoints = Array.from(filename, (character) => character.codePointAt(0));
    if (codePoints.every((codePoint) => codePoint <= 0xff)) {
      try {
        const restored = Buffer.from(codePoints).toString('utf8');
        if (!restored.includes('\uFFFD') && /[\u0600-\u06ff]/u.test(restored)) filename = restored;
      } catch { /* Retain the original name if it cannot be safely decoded. */ }
    }
  }
  filename = filename.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 255);
  return filename || 'attachment';
}

function resolveStoredUploadPath(filePath) {
  return resolveSafePath(UPLOAD_ROOT, filePath);
}

const ACTIVE_TRIAGE_STATUSES = new Set(['checked_in', 'in_triage', 'ready_for_doctor', 'in_consultation']);

function isLiveSubscriptionAllowed(clinic) {
  if (!clinic || !clinic.is_active) return { ok: false, status: 403, code: 'CLINIC_SUSPENDED', message: 'This clinic account is suspended or inactive.' };
  const s = clinic.subscription_status;
  if (['suspended', 'cancelled', 'past_due'].includes(s)) {
    return { ok: false, status: 402, code: 'SUBSCRIPTION_INACTIVE', message: `Your clinic subscription is ${s}. Please renew your plan in Billing.` };
  }
  if (s === 'active' && clinic.current_period_end) {
    const end = new Date(clinic.current_period_end).getTime();
    if (!Number.isNaN(end) && Date.now() > end) {
      return { ok: false, status: 402, code: 'SUBSCRIPTION_EXPIRED', message: 'Your subscription period has expired. Please renew to continue.' };
    }
  }
  if (s === 'trialing' && clinic.trial_ends_at) {
    const end = new Date(clinic.trial_ends_at).getTime();
    if (!Number.isNaN(end) && Date.now() > end) {
      return { ok: false, status: 402, code: 'TRIAL_EXPIRED', message: 'Your 14-day free trial has expired. Please upgrade your subscription plan to continue.' };
    }
  }
  return { ok: true };
}

function parseJsonList(value) {
  try {
    const parsed = JSON.parse(value || 'null');
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch { return null; }
}

function checkAssistantAttachmentPermission(db, req, { visit = null, consultation = null }) {
  if (req.user.role !== 'assistant_doctor') return null;
  const clinicRow = db.prepare('SELECT triage_settings_json FROM clinics WHERE id = ?').get(req.clinicId);
  const settings = parseJsonList(clinicRow?.triage_settings_json) || {};
  const allowedUserIds = Array.isArray(settings.allowed_user_ids) ? settings.allowed_user_ids.map(Number) : null;
  if (allowedUserIds !== null && !allowedUserIds.includes(Number(req.user.id))) {
    return { status: 403, message: 'Your clinic administrator has not assigned initial-examination access to your account.' };
  }
  if (Array.isArray(settings.visible_fields) && !settings.visible_fields.includes('attachments')) {
    return { status: 403, message: 'Attachments are disabled in initial-examination settings for your clinic.' };
  }
  if (visit) {
    if (!ACTIVE_TRIAGE_STATUSES.has(visit.status)) {
      return { status: 422, message: `Attachments cannot be modified while the visit is ${visit.status}.` };
    }
    const lockExpiresAt = Date.parse(visit.triage_lock_expires_at || '');
    const lockActive = Number.isFinite(lockExpiresAt) && lockExpiresAt > Date.now();
    if (lockActive && Number(visit.triage_lock_user_id) !== Number(req.user.id)) {
      return { status: 409, code: 'TRIAGE_LOCKED', message: 'This visit is currently being edited by another clinic user. Try again after they finish.' };
    }
  }
  if (consultation && Number(consultation.is_completed) === 1) {
    return { status: 422, message: 'Attachments cannot be modified for a completed consultation.' };
  }
  return null;
}

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 20 * 1024 * 1024,
    files: 1,
    fields: 10,
    parts: 12,
    fieldSize: 64 * 1024,
    fieldNameSize: 64,
    fieldArrayIndexLimit: 10,
    fieldNestingDepth: 2,
  },
});

function parseFeatureList(value) {
  try {
    const parsed = JSON.parse(value || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

/**
 * @route POST /api/v1/uploads/ultrasound
 * @access main_doctor, assistant_doctor
 */
router.post(
  '/ultrasound',
  requireRole('main_doctor', 'assistant_doctor'),
  requireActiveSubscription,
  upload.single('file'),
  (req, res, next) => {
    let finalDiskPath = null;
    try {
      if (!req.file) {
        return res.status(400).json({ success: false, message: 'No file uploaded.' });
      }

      const db = getDb();
      const { visit_id, consultation_id, patient_id, notes } = req.body;

      if (notes !== undefined && notes !== null && (typeof notes !== 'string' || notes.length > 2000)) {
        safeUnlink(req.file.path);
        return res.status(400).json({ success: false, message: 'notes must be text no longer than 2000 characters.' });
      }

      const numericIds = { patient_id, visit_id, consultation_id };
      for (const [name, value] of Object.entries(numericIds)) {
        if (value !== undefined && value !== '' && (typeof value !== 'string' && typeof value !== 'number' || !/^\d+$/.test(String(value)) || Number(value) < 1)) {
          safeUnlink(req.file.path);
          return res.status(400).json({ success: false, message: `${name} must be a positive integer.` });
        }
      }

      const signatures = readFileHeader(req.file.path, 12);
      const signaturesByType = [
        { mime: 'image/jpeg', ok: signatures.length >= 3 && signatures[0] === 0xff && signatures[1] === 0xd8 && signatures[2] === 0xff },
        { mime: 'image/png', ok: signatures.length >= 8 && signatures.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) },
        { mime: 'image/webp', ok: signatures.length >= 12 && signatures.toString('ascii', 0, 4) === 'RIFF' && signatures.toString('ascii', 8, 12) === 'WEBP' },
        { mime: 'application/pdf', ok: signatures.length >= 5 && signatures.toString('ascii', 0, 5) === '%PDF-' },
        { mime: 'image/bmp', ok: signatures.length >= 2 && signatures.toString('ascii', 0, 2) === 'BM' },
        { mime: 'image/tiff', ok: signatures.length >= 4 && (signatures.subarray(0, 4).equals(Buffer.from([0x49, 0x49, 0x2a, 0x00])) || signatures.subarray(0, 4).equals(Buffer.from([0x4d, 0x4d, 0x00, 0x2a]))) },
      ];
      const detected = signaturesByType.find(item => item.ok)?.mime;
      if (!detected || (req.file.mimetype !== detected && req.file.mimetype !== 'application/octet-stream' && !(req.file.mimetype === 'image/jpg' && detected === 'image/jpeg'))) {
        safeUnlink(req.file.path);
        return res.status(415).json({ success: false, message: 'File content does not match an accepted image or PDF type.' });
      }
      const verifiedMimeType = detected;
      const safeExt = MIME_TO_EXTENSION[verifiedMimeType];
      if (!safeExt) {
        safeUnlink(req.file.path);
        return res.status(415).json({ success: false, message: 'Unsupported file type.' });
      }

      if (!patient_id) {
        safeUnlink(req.file.path);
        return res.status(400).json({ success: false, message: 'patient_id is required.' });
      }

      const patient = db.prepare('SELECT id FROM patients WHERE id = ? AND clinic_id = ?').get(patient_id, req.clinicId);
      if (!patient) {
        safeUnlink(req.file.path);
        return res.status(404).json({ success: false, message: 'Patient not found in this clinic.' });
      }

      let visitRow = null;
      if (visit_id) {
        visitRow = db.prepare('SELECT id, patient_id, status, triage_lock_user_id, triage_lock_expires_at FROM visits WHERE id = ? AND clinic_id = ?').get(visit_id, req.clinicId);
        if (!visitRow || String(visitRow.patient_id) !== String(patient_id)) {
          safeUnlink(req.file.path);
          return res.status(422).json({ success: false, message: 'Visit must belong to the selected patient and clinic.' });
        }
      }
      let consultationRow = null;
      if (consultation_id) {
        consultationRow = db.prepare('SELECT id, patient_id, visit_id, is_completed FROM consultations WHERE id = ? AND clinic_id = ?').get(consultation_id, req.clinicId);
        if (!consultationRow || String(consultationRow.patient_id) !== String(patient_id) || (visit_id && String(consultationRow.visit_id) !== String(visit_id))) {
          safeUnlink(req.file.path);
          return res.status(422).json({ success: false, message: 'Consultation must belong to the selected patient and visit.' });
        }
        if (!visitRow && consultationRow.visit_id) {
          visitRow = db.prepare('SELECT id, patient_id, status, triage_lock_user_id, triage_lock_expires_at FROM visits WHERE id = ? AND clinic_id = ?').get(consultationRow.visit_id, req.clinicId);
        }
      }
      const permErr = checkAssistantAttachmentPermission(db, req, { visit: visitRow, consultation: consultationRow });
      if (permErr) {
        safeUnlink(req.file.path);
        return res.status(permErr.status).json({ success: false, ...(permErr.code ? { code: permErr.code } : {}), message: permErr.message });
      }

      const finalFilename = `${uuidv4()}${safeExt}`;
      const relativeStoredPath = path.join(`clinic_${req.clinicId}`, finalFilename);
      finalDiskPath = resolveStoredUploadPath(relativeStoredPath);
      if (!finalDiskPath) {
        safeUnlink(req.file.path);
        return res.status(400).json({ success: false, message: 'Invalid storage path.' });
      }

      const insertAttachment = db.prepare(`
        INSERT INTO ultrasound_attachments
          (clinic_id, visit_id, consultation_id, patient_id, file_path, original_filename, file_size, mime_type, notes, uploaded_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const result = db.transaction(() => {
        const liveClinic = db.prepare(`
          SELECT c.is_active, c.subscription_status, c.trial_ends_at, c.current_period_end,
                 c.max_storage_mb, c.enabled_features_json,
                 sp.feature_flags_json AS plan_feature_flags_json
          FROM clinics c
          LEFT JOIN subscription_plans sp ON sp.id = c.plan_id
          WHERE c.id = ?
        `).get(req.clinicId);
        const subCheck = isLiveSubscriptionAllowed(liveClinic);
        if (!subCheck.ok) {
          const error = new Error(subCheck.message);
          error.statusCode = subCheck.status;
          error.code = subCheck.code;
          throw error;
        }
        const liveEnabled = parseFeatureList(liveClinic.enabled_features_json);
        const livePlan = parseFeatureList(liveClinic.plan_feature_flags_json);
        if (!liveEnabled.includes('uploads') || !livePlan.includes('uploads')) {
          const error = new Error('This feature is disabled for your clinic. Ask the clinic administrator to enable it.');
          error.statusCode = 403;
          error.code = 'FEATURE_DISABLED';
          throw error;
        }
        const liveLimitBytes = Math.max(0, Number(liveClinic.max_storage_mb || 0)) * 1024 * 1024;
        const usedBytes = db.prepare('SELECT COALESCE(SUM(file_size),0) AS total FROM ultrasound_attachments WHERE clinic_id = ?').get(req.clinicId).total;
        if (liveLimitBytes > 0 && usedBytes + req.file.size > liveLimitBytes) {
          const error = new Error('Upload exceeds the remaining clinic storage quota.');
          error.statusCode = 402;
          throw error;
        }
        fs.renameSync(req.file.path, finalDiskPath);
        return insertAttachment.run(
          req.clinicId, visit_id || null, consultation_id || null, patient_id,
          relativeStoredPath, normalizeOriginalFilename(req.file.originalname), req.file.size, verifiedMimeType, notes || null, req.user.id,
        );
      }).immediate();

      const attachment = db.prepare('SELECT * FROM ultrasound_attachments WHERE id = ? AND clinic_id = ?').get(result.lastInsertRowid, req.clinicId);
      auditLog({
        clinicId: req.clinicId,
        userId: req.user.id,
        action: 'UPLOAD_ULTRASOUND',
        entityType: 'ultrasound_attachment',
        entityId: result.lastInsertRowid,
        ipAddress: req.ip,
      });

      res.status(201).json({
        success: true,
        message: 'File uploaded successfully.',
        data: {
          ...attachment,
          url: `/api/v1/uploads/${result.lastInsertRowid}`,
        },
      });
    } catch (err) {
      safeUnlink(req.file?.path);
      if (finalDiskPath && finalDiskPath !== req.file?.path) safeUnlink(finalDiskPath);
      next(err);
    }
  }
);

/**
 * @route GET /api/v1/uploads/:id
 * @access main_doctor, assistant_doctor
 */
router.get(
  '/:id',
  requireRole('main_doctor', 'assistant_doctor'),
  [param('id').isInt().toInt()],
  (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });
      const db = getDb();
      const attachment = db.prepare('SELECT * FROM ultrasound_attachments WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
      if (!attachment) return res.status(404).json({ success: false, message: 'File not found.' });

      let filePath = resolveStoredUploadPath(attachment.file_path);
      if (!filePath) return res.status(400).json({ success: false, message: 'Invalid file path.' });
      if (!fs.existsSync(filePath)) {
        // Fallback for legacy flat path
        filePath = resolveSafePath(UPLOAD_ROOT, path.basename(attachment.file_path));
      }
      if (!filePath || !fs.existsSync(filePath)) {
        return res.status(404).json({ success: false, message: 'File missing from disk.' });
      }

      if (attachment.mime_type) {
        res.setHeader('Content-Type', attachment.mime_type);
      }
      const safeName = normalizeOriginalFilename(attachment.original_filename);
      const asciiFallback = safeName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
      const disposition = attachment.mime_type === 'application/pdf' ? 'attachment' : 'inline';
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Content-Disposition', `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(safeName)}`);
      res.sendFile(filePath, { dotfiles: 'deny' });
    } catch (err) { next(err); }
  }
);

/**
 * @route DELETE /api/v1/uploads/:id
 * @access main_doctor, uploader assistant_doctor
 */
router.delete(
  '/:id',
  requireRole('main_doctor', 'assistant_doctor'),
  requireActiveSubscription,
  [param('id').isInt().toInt()],
  (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });
      const db = getDb();
      const attachment = db.prepare('SELECT * FROM ultrasound_attachments WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
      if (!attachment) return res.status(404).json({ success: false, message: 'File not found.' });

      if (req.user.role === 'assistant_doctor' && Number(attachment.uploaded_by) !== Number(req.user.id)) {
        return res.status(403).json({ success: false, message: 'You can remove only files uploaded by your account.' });
      }
      if (req.user.role === 'assistant_doctor') {
        const visitRow = attachment.visit_id
          ? db.prepare('SELECT id, status, triage_lock_user_id, triage_lock_expires_at FROM visits WHERE id = ? AND clinic_id = ?').get(attachment.visit_id, req.clinicId)
          : null;
        const consultationRow = attachment.consultation_id
          ? db.prepare('SELECT id, is_completed FROM consultations WHERE id = ? AND clinic_id = ?').get(attachment.consultation_id, req.clinicId)
          : null;
        const permErr = checkAssistantAttachmentPermission(db, req, { visit: visitRow, consultation: consultationRow });
        if (permErr) {
          return res.status(permErr.status).json({ success: false, ...(permErr.code ? { code: permErr.code } : {}), message: permErr.message });
        }
      }

      let filePath = resolveStoredUploadPath(attachment.file_path);
      if (!filePath) return res.status(400).json({ success: false, message: 'Invalid file path.' });

      // Delete DB record first so a DB failure never orphans/destroys the file.
      db.prepare('DELETE FROM ultrasound_attachments WHERE id = ? AND clinic_id = ?').run(req.params.id, req.clinicId);

      if (!fs.existsSync(filePath)) {
        filePath = resolveSafePath(UPLOAD_ROOT, path.basename(attachment.file_path));
      }
      safeUnlink(filePath);

      auditLog({
        clinicId: req.clinicId,
        userId: req.user.id,
        action: 'DELETE_UPLOAD',
        entityType: 'ultrasound_attachment',
        entityId: req.params.id,
        ipAddress: req.ip,
      });

      res.json({ success: true, message: 'File deleted.' });
    } catch (err) { next(err); }
  }
);

module.exports = router;
