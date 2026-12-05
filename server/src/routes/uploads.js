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
const { param } = require('express-validator');
const { getDb } = require('../database/db');
const {
  authenticateToken,
  requireRole,
  requireTenant,
  requireActiveSubscription,
  checkPlanLimit,
  auditLog,
} = require('../middleware/auth');

const router = express.Router();
router.use(authenticateToken, requireTenant);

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
  const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/tiff', 'image/bmp', 'application/pdf'];
  if (allowed.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Invalid file type. Only JPEG, PNG, WEBP, TIFF, BMP, and PDF files are accepted.'), false);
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
  checkPlanLimit('storage'),
  upload.single('file'),
  (req, res, next) => {
    try {
      if (!req.file) {
        return res.status(400).json({ success: false, message: 'No file uploaded.' });
      }

      const db = getDb();
      const { visit_id, consultation_id, patient_id, notes } = req.body;

      if (!patient_id) {
        fs.unlinkSync(req.file.path);
        return res.status(400).json({ success: false, message: 'patient_id is required.' });
      }

      const patient = db.prepare('SELECT id FROM patients WHERE id = ? AND clinic_id = ?').get(patient_id, req.clinicId);
      if (!patient) {
        fs.unlinkSync(req.file.path);
        return res.status(404).json({ success: false, message: 'Patient not found in this clinic.' });
      }

      const relativeStoredPath = path.join(`clinic_${req.clinicId}`, req.file.filename);

      const result = db.prepare(`
        INSERT INTO ultrasound_attachments
          (clinic_id, visit_id, consultation_id, patient_id, file_path, original_filename, file_size, mime_type, notes, uploaded_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        req.clinicId,
        visit_id || null,
        consultation_id || null,
        patient_id,
        relativeStoredPath,
        req.file.originalname,
        req.file.size,
        req.file.mimetype,
        notes || null,
        req.user.id,
      );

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
    } catch (err) { next(err); }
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
