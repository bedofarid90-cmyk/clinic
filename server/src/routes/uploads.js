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

const router = express.Router();
router.use(authenticateToken, requireTenant, requireClinicFeature('uploads'));

const UPLOAD_ROOT = process.env.UPLOAD_PATH
  ? path.resolve(process.env.UPLOAD_PATH)
  : path.join(__dirname, '..', '..', 'uploads', 'ultrasounds');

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
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${uuidv4()}${ext}`);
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

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 20 * 1024 * 1024 },
});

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
    try {
      if (!req.file) {
        return res.status(400).json({ success: false, message: 'No file uploaded.' });
      }

      const db = getDb();
      const { visit_id, consultation_id, patient_id, notes } = req.body;

      const numericIds = { patient_id, visit_id, consultation_id };
      for (const [name, value] of Object.entries(numericIds)) {
        if (value !== undefined && value !== '' && (!/^\d+$/.test(String(value)) || Number(value) < 1)) {
          fs.unlinkSync(req.file.path);
          return res.status(400).json({ success: false, message: `${name} must be a positive integer.` });
        }
      }

      const signatures = fs.readFileSync(req.file.path).subarray(0, 12);
      const signaturesByType = [
        { mime: 'image/jpeg', ok: signatures[0] === 0xff && signatures[1] === 0xd8 && signatures[2] === 0xff },
        { mime: 'image/png', ok: signatures.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) },
        { mime: 'image/webp', ok: signatures.toString('ascii', 0, 4) === 'RIFF' && signatures.toString('ascii', 8, 12) === 'WEBP' },
        { mime: 'application/pdf', ok: signatures.toString('ascii', 0, 5) === '%PDF-' },
        { mime: 'image/bmp', ok: signatures.toString('ascii', 0, 2) === 'BM' },
        { mime: 'image/tiff', ok: signatures.subarray(0, 4).equals(Buffer.from([0x49, 0x49, 0x2a, 0x00])) || signatures.subarray(0, 4).equals(Buffer.from([0x4d, 0x4d, 0x00, 0x2a])) },
      ];
      const detected = signaturesByType.find(item => item.ok)?.mime;
      if (!detected || (req.file.mimetype !== detected && req.file.mimetype !== 'application/octet-stream' && !(req.file.mimetype === 'image/jpg' && detected === 'image/jpeg'))) {
        fs.unlinkSync(req.file.path);
        return res.status(415).json({ success: false, message: 'File content does not match an accepted image or PDF type.' });
      }
      const verifiedMimeType = detected;

      const limitBytes = Math.max(0, Number(req.user.max_storage_mb || 0)) * 1024 * 1024;

      if (!patient_id) {
        fs.unlinkSync(req.file.path);
        return res.status(400).json({ success: false, message: 'patient_id is required.' });
      }

      const patient = db.prepare('SELECT id FROM patients WHERE id = ? AND clinic_id = ?').get(patient_id, req.clinicId);
      if (!patient) {
        fs.unlinkSync(req.file.path);
        return res.status(404).json({ success: false, message: 'Patient not found in this clinic.' });
      }

      if (visit_id) {
        const visit = db.prepare('SELECT id, patient_id FROM visits WHERE id = ? AND clinic_id = ?').get(visit_id, req.clinicId);
        if (!visit || String(visit.patient_id) !== String(patient_id)) {
          fs.unlinkSync(req.file.path);
          return res.status(422).json({ success: false, message: 'Visit must belong to the selected patient and clinic.' });
        }
      }
      if (consultation_id) {
        const consultation = db.prepare('SELECT id, patient_id, visit_id FROM consultations WHERE id = ? AND clinic_id = ?').get(consultation_id, req.clinicId);
        if (!consultation || String(consultation.patient_id) !== String(patient_id) || (visit_id && String(consultation.visit_id) !== String(visit_id))) {
          fs.unlinkSync(req.file.path);
          return res.status(422).json({ success: false, message: 'Consultation must belong to the selected patient and visit.' });
        }
      }

      const relativeStoredPath = path.join(`clinic_${req.clinicId}`, req.file.filename);

      const insertAttachment = db.prepare(`
        INSERT INTO ultrasound_attachments
          (clinic_id, visit_id, consultation_id, patient_id, file_path, original_filename, file_size, mime_type, notes, uploaded_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const result = db.transaction(() => {
        const usedBytes = db.prepare('SELECT COALESCE(SUM(file_size),0) AS total FROM ultrasound_attachments WHERE clinic_id = ?').get(req.clinicId).total;
        if (limitBytes > 0 && usedBytes + req.file.size > limitBytes) {
          const error = new Error('Upload exceeds the remaining clinic storage quota.');
          error.statusCode = 402;
          throw error;
        }
        return insertAttachment.run(
          req.clinicId, visit_id || null, consultation_id || null, patient_id,
          relativeStoredPath, req.file.originalname, req.file.size, verifiedMimeType, notes || null, req.user.id,
        );
      }).immediate();

      const attachment = db.prepare('SELECT * FROM ultrasound_attachments WHERE id = ?').get(result.lastInsertRowid);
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
      if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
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

      let filePath = path.join(UPLOAD_ROOT, attachment.file_path);
      if (!fs.existsSync(filePath)) {
        // Fallback for legacy flat path
        filePath = path.join(UPLOAD_ROOT, path.basename(attachment.file_path));
      }
      if (!fs.existsSync(filePath)) {
        return res.status(404).json({ success: false, message: 'File missing from disk.' });
      }

      if (attachment.mime_type) {
        res.setHeader('Content-Type', attachment.mime_type);
      }
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(attachment.original_filename)}"`);
      res.sendFile(filePath);
    } catch (err) { next(err); }
  }
);

/**
 * @route DELETE /api/v1/uploads/:id
 * @access main_doctor
 */
router.delete(
  '/:id',
  requireRole('main_doctor'),
  requireActiveSubscription,
  [param('id').isInt().toInt()],
  (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });
      const db = getDb();
      const attachment = db.prepare('SELECT * FROM ultrasound_attachments WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
      if (!attachment) return res.status(404).json({ success: false, message: 'File not found.' });

      const filePath = path.join(UPLOAD_ROOT, attachment.file_path);
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }

      db.prepare('DELETE FROM ultrasound_attachments WHERE id = ? AND clinic_id = ?').run(req.params.id, req.clinicId);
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
