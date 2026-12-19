'use strict';

/**
 * @file routes/templates.js
 * @description Multi-tenant clinical text templates for ultrasound reports and operative notes.
 */

const express = require('express');
const { body, param, validationResult } = require('express-validator');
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
router.use(authenticateToken, requireTenant, requireRole('main_doctor', 'assistant_doctor'), requireClinicFeature('templates'));

/**
 * @route GET /api/v1/templates
 * @desc Returns clinic templates plus global starter templates
 */
router.get('/', (req, res, next) => {
  try {
    const db = getDb();
    const category = typeof req.query.category === 'string' && req.query.category.trim() ? req.query.category.trim() : null;
    let sql = `
      SELECT id, clinic_id, title, category, content, is_report_template, source_template_id, created_at, updated_at
      FROM templates
      WHERE ((clinic_id = ? AND is_hidden = 0) OR (clinic_id IS NULL AND NOT EXISTS (
        SELECT 1 FROM templates AS clinic_copy
        WHERE clinic_copy.clinic_id = ? AND clinic_copy.source_template_id = templates.id
      )))
    `;
    const params = [req.clinicId, req.clinicId];
    if (category) {
      sql += ` AND category = ?`;
      params.push(category);
    }
    sql += ` ORDER BY clinic_id DESC, category, title ASC`;
    res.json({ success: true, data: db.prepare(sql).all(...params) });
  } catch (err) { next(err); }
});

router.get('/hidden', (req, res, next) => {
  try {
    const hidden = getDb().prepare(`SELECT id, clinic_id, title, category, is_report_template, source_template_id
      FROM templates WHERE clinic_id = ? AND is_hidden = 1 ORDER BY title ASC`).all(req.clinicId);
    res.json({ success: true, data: hidden });
  } catch (err) { next(err); }
});

/**
 * @route GET /api/v1/templates/:id
 */
router.get('/:id', [param('id').isInt().toInt()], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });
    const db = getDb();
    const tmpl = db.prepare('SELECT * FROM templates WHERE id = ? AND (clinic_id IS NULL OR clinic_id = ?)').get(req.params.id, req.clinicId);
    if (!tmpl) return res.status(404).json({ success: false, message: 'Template not found.' });
    res.json({ success: true, data: tmpl });
  } catch (err) { next(err); }
});

/** Create a clinic-owned, editable copy of a shared starter template. */
router.post('/:id/copy', requireActiveSubscription, [param('id').isInt().toInt()], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });
    const db = getDb();
    const source = db.prepare('SELECT * FROM templates WHERE id = ? AND clinic_id IS NULL').get(req.params.id);
    if (!source) return res.status(404).json({ success: false, message: 'Starter template not found.' });
    if (source.is_report_template && req.user.role !== 'main_doctor') {
      return res.status(403).json({ success: false, message: 'Only the lead doctor can customize printable report templates.' });
    }

    const existing = db.prepare('SELECT * FROM templates WHERE clinic_id = ? AND source_template_id = ?').get(req.clinicId, source.id);
    if (existing) return res.json({ success: true, data: existing, already_customized: true });

    const result = db.prepare(`
      INSERT INTO templates (clinic_id, title, category, content, created_by, is_report_template, source_template_id)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(req.clinicId, source.title, source.category, source.content, req.user.id, source.is_report_template ? 1 : 0, source.id);
    const copy = db.prepare('SELECT * FROM templates WHERE id = ? AND clinic_id = ?').get(result.lastInsertRowid, req.clinicId);
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'COPY_STARTER_TEMPLATE', entityType: 'template', entityId: copy.id, details: JSON.stringify({ source_template_id: source.id }), ipAddress: req.ip });
    res.status(201).json({ success: true, data: copy, already_customized: false });
  } catch (err) { next(err); }
});

router.post('/:id/hide', requireActiveSubscription, [param('id').isInt().toInt()], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });
    const db = getDb();
    const source = db.prepare('SELECT * FROM templates WHERE id = ? AND clinic_id IS NULL').get(req.params.id);
    if (!source) return res.status(404).json({ success: false, message: 'Starter template not found.' });
    if (source.is_report_template && req.user.role !== 'main_doctor') return res.status(403).json({ success: false, message: 'Only the lead doctor can manage printable report templates.' });
    const existing = db.prepare('SELECT id FROM templates WHERE clinic_id = ? AND source_template_id = ?').get(req.clinicId, source.id);
    if (existing) {
      db.prepare(`UPDATE templates SET is_hidden = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND clinic_id = ?`).run(existing.id, req.clinicId);
    } else {
      db.prepare(`INSERT INTO templates (clinic_id, title, category, content, created_by, is_report_template, source_template_id, is_hidden)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1)`).run(req.clinicId, source.title, source.category, source.content, req.user.id, source.is_report_template ? 1 : 0, source.id);
    }
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'HIDE_STARTER_TEMPLATE', entityType: 'template', entityId: source.id, ipAddress: req.ip });
    res.json({ success: true, hidden: true });
  } catch (err) { next(err); }
});

router.post('/:id/restore', requireActiveSubscription, [param('id').isInt().toInt()], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });
    const db = getDb();
    const hidden = db.prepare('SELECT id, is_report_template FROM templates WHERE id = ? AND clinic_id = ? AND is_hidden = 1').get(req.params.id, req.clinicId);
    if (!hidden) return res.status(404).json({ success: false, message: 'Hidden template not found.' });
    if (hidden.is_report_template && req.user.role !== 'main_doctor') return res.status(403).json({ success: false, message: 'Only the lead doctor can manage printable report templates.' });
    db.prepare(`UPDATE templates SET is_hidden = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND clinic_id = ?`).run(hidden.id, req.clinicId);
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'RESTORE_TEMPLATE', entityType: 'template', entityId: hidden.id, ipAddress: req.ip });
    res.json({ success: true });
  } catch (err) { next(err); }
});

/**
 * @route POST /api/v1/templates
 */
router.post('/', requireActiveSubscription, [
  body('title').trim().notEmpty().withMessage('Title required'),
  body('category').isIn(['ultrasound_report', 'operative_notes', 'prescription', 'general']),
  body('content').trim().notEmpty().isLength({ max: 20000 }).withMessage('Content required and must not exceed 20,000 characters.'),
], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });

    const db = getDb();
    const { title, category, content } = req.body;
    const isReportTemplate = req.body.is_report_template === true || req.body.is_report_template === 1 || req.body.is_report_template === 'true';
    if (isReportTemplate && req.user.role !== 'main_doctor') return res.status(403).json({ success: false, message: 'Only the lead doctor can manage printable report templates.' });
    if (isReportTemplate && (!/[\u0600-\u06FF]/.test(title) || !/[\u0600-\u06FF]/.test(content))) return res.status(422).json({ success: false, message: 'Printable medical report title and content must include Arabic text.' });
    const result = db.prepare(`
      INSERT INTO templates (clinic_id, title, category, content, created_by, is_report_template)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(req.clinicId, title, category, content, req.user.id, isReportTemplate ? 1 : 0);

    const tmpl = db.prepare('SELECT * FROM templates WHERE id = ?').get(result.lastInsertRowid);
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'CREATE_TEMPLATE', entityType: 'template', entityId: result.lastInsertRowid, details: JSON.stringify({ category }), ipAddress: req.ip });
    res.status(201).json({ success: true, message: 'Template created.', data: tmpl });
  } catch (err) { next(err); }
});

/**
 * @route PUT /api/v1/templates/:id
 */
router.put('/:id', requireActiveSubscription, [
  param('id').isInt().toInt(),
  body('title').optional().isString().trim().notEmpty().isLength({ max: 200 }).withMessage('Title must be between 1 and 200 characters.'),
  body('category').optional().isIn(['ultrasound_report', 'operative_notes', 'prescription', 'general']).withMessage('Invalid template category.'),
  body('content').optional().isString().trim().notEmpty().isLength({ max: 20000 }).withMessage('Content must be between 1 and 20,000 characters.'),
], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, message: errors.array()[0].msg, errors: errors.array() });
    const db = getDb();
    const tmpl = db.prepare('SELECT * FROM templates WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
    if (!tmpl) return res.status(404).json({ success: false, message: 'Clinic template not found.' });
    const nextIsReport = req.body.is_report_template === undefined ? Boolean(tmpl.is_report_template) : (req.body.is_report_template === true || req.body.is_report_template === 1 || req.body.is_report_template === 'true');
    if ((tmpl.is_report_template || nextIsReport) && req.user.role !== 'main_doctor') return res.status(403).json({ success: false, message: 'Only the lead doctor can manage printable report templates.' });

    const { title, category, content } = req.body;
    const nextTitle = title ?? tmpl.title;
    const nextContent = content ?? tmpl.content;
    if (nextIsReport && (!/[\u0600-\u06FF]/.test(nextTitle) || !/[\u0600-\u06FF]/.test(nextContent))) return res.status(422).json({ success: false, message: 'Printable medical report title and content must include Arabic text.' });
    db.prepare(`
      UPDATE templates SET
        title = COALESCE(?, title),
        category = COALESCE(?, category),
        content = COALESCE(?, content),
        is_report_template = COALESCE(?, is_report_template),
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
      WHERE id = ? AND clinic_id = ?
    `).run(title ?? null, category ?? null, content ?? null, req.body.is_report_template === undefined ? null : (nextIsReport ? 1 : 0), req.params.id, req.clinicId);

    const updated = db.prepare('SELECT * FROM templates WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'UPDATE_TEMPLATE', entityType: 'template', entityId: req.params.id, details: JSON.stringify({ fields: Object.keys(req.body) }), ipAddress: req.ip });
    res.json({ success: true, message: 'Template updated.', data: updated });
  } catch (err) { next(err); }
});

/**
 * @route DELETE /api/v1/templates/:id
 */
router.delete('/:id', requireActiveSubscription, [param('id').isInt().toInt()], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });
    const db = getDb();
    const tmpl = db.prepare('SELECT id, is_report_template, source_template_id FROM templates WHERE id = ? AND clinic_id = ? AND is_hidden = 0').get(req.params.id, req.clinicId);
    if (!tmpl) return res.status(404).json({ success: false, message: 'Clinic template not found.' });
    if (tmpl.is_report_template && req.user.role !== 'main_doctor') return res.status(403).json({ success: false, message: 'Only the lead doctor can manage printable report templates.' });
    if (tmpl.source_template_id) {
      db.prepare(`UPDATE templates SET is_hidden = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND clinic_id = ?`).run(req.params.id, req.clinicId);
      auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'HIDE_STARTER_TEMPLATE', entityType: 'template', entityId: req.params.id, ipAddress: req.ip });
      return res.json({ success: true, hidden: true, message: 'Template hidden for this clinic.' });
    }
    db.prepare('DELETE FROM templates WHERE id = ? AND clinic_id = ?').run(req.params.id, req.clinicId);
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'DELETE_TEMPLATE', entityType: 'template', entityId: req.params.id, ipAddress: req.ip });
    res.json({ success: true, hidden: false, message: 'Template deleted.' });
  } catch (err) { next(err); }
});

module.exports = router;
