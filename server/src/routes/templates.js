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
    const { category } = req.query;
    let sql = `
      SELECT id, clinic_id, title, category, content, is_report_template, created_at, updated_at
      FROM templates
      WHERE (clinic_id IS NULL OR clinic_id = ?)
    `;
    const params = [req.clinicId];
    if (category) {
      sql += ` AND category = ?`;
      params.push(category);
    }
    sql += ` ORDER BY clinic_id DESC, category, title ASC`;
    res.json({ success: true, data: db.prepare(sql).all(...params) });
  } catch (err) { next(err); }
});

/**
 * @route GET /api/v1/templates/:id
 */
router.get('/:id', [param('id').isInt().toInt()], (req, res, next) => {
  try {
    const db = getDb();
    const tmpl = db.prepare('SELECT * FROM templates WHERE id = ? AND (clinic_id IS NULL OR clinic_id = ?)').get(req.params.id, req.clinicId);
    if (!tmpl) return res.status(404).json({ success: false, message: 'Template not found.' });
    res.json({ success: true, data: tmpl });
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
router.put('/:id', requireActiveSubscription, [param('id').isInt().toInt()], (req, res, next) => {
  try {
    const db = getDb();
    const tmpl = db.prepare('SELECT * FROM templates WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
    if (!tmpl) return res.status(404).json({ success: false, message: 'Clinic template not found.' });
    const nextIsReport = req.body.is_report_template === undefined ? Boolean(tmpl.is_report_template) : (req.body.is_report_template === true || req.body.is_report_template === 1 || req.body.is_report_template === 'true');
    if ((tmpl.is_report_template || nextIsReport) && req.user.role !== 'main_doctor') return res.status(403).json({ success: false, message: 'Only the lead doctor can manage printable report templates.' });

    const { title, category, content } = req.body;
    const nextTitle = title || tmpl.title;
    const nextContent = content || tmpl.content;
    if (nextIsReport && (!/[\u0600-\u06FF]/.test(nextTitle) || !/[\u0600-\u06FF]/.test(nextContent))) return res.status(422).json({ success: false, message: 'Printable medical report title and content must include Arabic text.' });
    db.prepare(`
      UPDATE templates SET
        title = COALESCE(?, title),
        category = COALESCE(?, category),
        content = COALESCE(?, content),
        is_report_template = COALESCE(?, is_report_template),
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
      WHERE id = ? AND clinic_id = ?
    `).run(title || null, category || null, content || null, req.body.is_report_template === undefined ? null : (nextIsReport ? 1 : 0), req.params.id, req.clinicId);

    const updated = db.prepare('SELECT * FROM templates WHERE id = ?').get(req.params.id);
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'UPDATE_TEMPLATE', entityType: 'template', entityId: req.params.id, details: JSON.stringify({ fields: Object.keys(req.body) }), ipAddress: req.ip });
    res.json({ success: true, message: 'Template updated.', data: updated });
  } catch (err) { next(err); }
});

/**
 * @route DELETE /api/v1/templates/:id
 */
router.delete('/:id', requireRole('main_doctor'), requireActiveSubscription, [param('id').isInt().toInt()], (req, res, next) => {
  try {
    const db = getDb();
    const tmpl = db.prepare('SELECT id, is_report_template FROM templates WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
    if (!tmpl) return res.status(404).json({ success: false, message: 'Clinic template not found.' });
    if (tmpl.is_report_template && req.user.role !== 'main_doctor') return res.status(403).json({ success: false, message: 'Only the lead doctor can manage printable report templates.' });
    db.prepare('DELETE FROM templates WHERE id = ? AND clinic_id = ?').run(req.params.id, req.clinicId);
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'DELETE_TEMPLATE', entityType: 'template', entityId: req.params.id, ipAddress: req.ip });
    res.json({ success: true, message: 'Template deleted.' });
  } catch (err) { next(err); }
});

module.exports = router;
