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
  requireActiveSubscription,
} = require('../middleware/auth');

const router = express.Router();
router.use(authenticateToken, requireTenant, requireRole('main_doctor', 'assistant_doctor'));

/**
 * @route GET /api/v1/templates
 * @desc Returns clinic templates plus global starter templates
 */
router.get('/', (req, res, next) => {
  try {
    const db = getDb();
    const { category } = req.query;
    let sql = `
      SELECT id, clinic_id, title, category, content, created_at, updated_at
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
  body('content').trim().notEmpty().withMessage('Content required'),
], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });

    const db = getDb();
    const { title, category, content } = req.body;
    const result = db.prepare(`
      INSERT INTO templates (clinic_id, title, category, content, created_by)
      VALUES (?, ?, ?, ?, ?)
    `).run(req.clinicId, title, category, content, req.user.id);

    const tmpl = db.prepare('SELECT * FROM templates WHERE id = ?').get(result.lastInsertRowid);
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

    const { title, category, content } = req.body;
    db.prepare(`
      UPDATE templates SET
        title = COALESCE(?, title),
        category = COALESCE(?, category),
        content = COALESCE(?, content),
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
      WHERE id = ? AND clinic_id = ?
    `).run(title || null, category || null, content || null, req.params.id, req.clinicId);

    const updated = db.prepare('SELECT * FROM templates WHERE id = ?').get(req.params.id);
    res.json({ success: true, message: 'Template updated.', data: updated });
  } catch (err) { next(err); }
});

/**
 * @route DELETE /api/v1/templates/:id
 */
router.delete('/:id', requireRole('main_doctor'), requireActiveSubscription, [param('id').isInt().toInt()], (req, res, next) => {
  try {
    const db = getDb();
    const tmpl = db.prepare('SELECT id FROM templates WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
    if (!tmpl) return res.status(404).json({ success: false, message: 'Clinic template not found.' });
    db.prepare('DELETE FROM templates WHERE id = ? AND clinic_id = ?').run(req.params.id, req.clinicId);
    res.json({ success: true, message: 'Template deleted.' });
  } catch (err) { next(err); }
});

module.exports = router;
