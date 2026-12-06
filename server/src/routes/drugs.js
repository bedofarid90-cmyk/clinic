'use strict';

/**
 * @file routes/drugs.js
 * @description Multi-tenant drug database management - global Egyptian catalog + clinic custom drugs + per-clinic favorites.
 */

const express = require('express');
const { body, param, query, validationResult } = require('express-validator');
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
router.use(authenticateToken, requireTenant, requireClinicFeature('drugs'));

/**
 * @route GET /api/v1/drugs
 * @desc Search global + clinic-custom drugs with per-clinic favorite flag
 */
router.get('/', [
  query('search').optional().trim(),
  query('category').optional(),
], (req, res, next) => {
  try {
    const db = getDb();
    const { search, category } = req.query;

    let sql = `
      SELECT d.id, d.clinic_id, d.trade_name, d.generic_name, d.category, d.strength, d.form,
             d.manufacturer, d.is_custom, d.trade_name_ar,
             d.default_dosage, d.default_frequency, d.default_duration,
             d.default_dosage_ar, d.default_frequency_ar, d.default_duration_ar, d.default_instructions_ar,
             d.created_at,
             CASE WHEN cdf.clinic_id IS NOT NULL THEN 1 ELSE 0 END AS is_favorite
      FROM drugs d
      LEFT JOIN clinic_drug_favorites cdf ON cdf.drug_id = d.id AND cdf.clinic_id = ?
      WHERE (d.clinic_id IS NULL OR d.clinic_id = ?)
    `;
    const params = [req.clinicId, req.clinicId];

    if (search) {
      sql += ` AND (d.trade_name LIKE ? OR d.generic_name LIKE ? OR d.trade_name_ar LIKE ?)`;
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (category) {
      sql += ` AND d.category = ?`;
      params.push(category);
    }

    sql += ` ORDER BY is_favorite DESC, d.trade_name ASC`;

    res.json({ success: true, data: db.prepare(sql).all(...params) });
  } catch (err) { next(err); }
});

/**
 * @route GET /api/v1/drugs/favorites
 * @access main_doctor
 */
router.get('/favorites', requireRole('main_doctor'), (req, res, next) => {
  try {
    const db = getDb();
    const drugs = db.prepare(`
      SELECT d.*, 1 AS is_favorite
      FROM drugs d
      JOIN clinic_drug_favorites cdf ON cdf.drug_id = d.id
      WHERE cdf.clinic_id = ? AND (d.clinic_id IS NULL OR d.clinic_id = ?)
      ORDER BY d.category, d.trade_name
    `).all(req.clinicId, req.clinicId);
    res.json({ success: true, data: drugs });
  } catch (err) { next(err); }
});

/**
 * @route GET /api/v1/drugs/categories
 */
router.get('/categories', (req, res, next) => {
  try {
    const db = getDb();
    const categories = db.prepare(`
      SELECT category, COUNT(*) as count
      FROM drugs
      WHERE clinic_id IS NULL OR clinic_id = ?
      GROUP BY category
      ORDER BY count DESC
    `).all(req.clinicId);
    res.json({ success: true, data: categories });
  } catch (err) { next(err); }
});

/**
 * @route POST /api/v1/drugs
 * @access main_doctor
 */
router.post('/', requireRole('main_doctor'), requireActiveSubscription, [
  body('trade_name').trim().notEmpty().withMessage('Trade name required'),
  body('category').isIn(['obstetric', 'gynecologic', 'supplement', 'analgesic', 'antibiotic', 'other']),
  body('trade_name_ar').optional({ checkFalsy: true }).isString().trim().isLength({ max: 120 }),
  body('default_dosage_ar').optional({ checkFalsy: true }).isString().trim().isLength({ max: 300 }),
  body('default_frequency_ar').optional({ checkFalsy: true }).isString().trim().isLength({ max: 300 }),
  body('default_duration_ar').optional({ checkFalsy: true }).isString().trim().isLength({ max: 300 }),
  body('default_instructions_ar').optional({ checkFalsy: true }).isString().trim().isLength({ max: 1000 }),
], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });

    const db = getDb();
    const {
      trade_name, generic_name, category, strength, form,
      manufacturer, default_dosage, default_frequency, default_duration, is_favorite,
      trade_name_ar, default_dosage_ar, default_frequency_ar, default_duration_ar, default_instructions_ar,
    } = req.body;

    const result = db.prepare(`
      INSERT INTO drugs (
        clinic_id, trade_name, generic_name, category, strength, form,
        manufacturer, default_dosage, default_frequency, default_duration, is_custom,
        trade_name_ar, default_dosage_ar, default_frequency_ar, default_duration_ar, default_instructions_ar
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)
    `).run(
      req.clinicId, trade_name, generic_name || null, category,
      strength || null, form || null, manufacturer || null,
      default_dosage || null, default_frequency || null, default_duration || null,
      trade_name_ar || null, default_dosage_ar || null, default_frequency_ar || null,
      default_duration_ar || null, default_instructions_ar || null
    );

    if (is_favorite) {
      db.prepare('INSERT OR IGNORE INTO clinic_drug_favorites (clinic_id, drug_id) VALUES (?, ?)').run(req.clinicId, result.lastInsertRowid);
    }

    const drug = db.prepare('SELECT * FROM drugs WHERE id = ?').get(result.lastInsertRowid);
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'CREATE_DRUG', entityType: 'drug', entityId: result.lastInsertRowid, details: JSON.stringify({ category }), ipAddress: req.ip });
    res.status(201).json({ success: true, message: 'Drug added.', data: { ...drug, is_favorite: is_favorite ? 1 : 0 } });
  } catch (err) { next(err); }
});

router.put('/:id', requireRole('main_doctor'), requireActiveSubscription, [
  param('id').isInt().toInt(),
  body('trade_name').trim().notEmpty().withMessage('Trade name required'),
  body('category').isIn(['obstetric', 'gynecologic', 'supplement', 'analgesic', 'antibiotic', 'other']),
  body('trade_name_ar').optional({ checkFalsy: true }).isString().trim().isLength({ max: 120 }),
  body('default_dosage_ar').optional({ checkFalsy: true }).isString().trim().isLength({ max: 300 }),
  body('default_frequency_ar').optional({ checkFalsy: true }).isString().trim().isLength({ max: 300 }),
  body('default_duration_ar').optional({ checkFalsy: true }).isString().trim().isLength({ max: 300 }),
  body('default_instructions_ar').optional({ checkFalsy: true }).isString().trim().isLength({ max: 1000 }),
], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });
    const db = getDb();
    const current = db.prepare('SELECT id FROM drugs WHERE id = ? AND clinic_id = ? AND is_custom = 1').get(req.params.id, req.clinicId);
    if (!current) return res.status(404).json({ success: false, message: 'Custom clinic drug not found.' });
    const values = req.body;
    db.prepare(`UPDATE drugs SET trade_name = ?, generic_name = ?, category = ?, strength = ?, form = ?, manufacturer = ?,
      default_dosage = ?, default_frequency = ?, default_duration = ?, trade_name_ar = ?, default_dosage_ar = ?,
      default_frequency_ar = ?, default_duration_ar = ?, default_instructions_ar = ? WHERE id = ? AND clinic_id = ?`)
      .run(values.trade_name, values.generic_name || null, values.category, values.strength || null, values.form || null,
        values.manufacturer || null, values.default_dosage || null, values.default_frequency || null, values.default_duration || null,
        values.trade_name_ar || null, values.default_dosage_ar || null, values.default_frequency_ar || null,
        values.default_duration_ar || null, values.default_instructions_ar || null, req.params.id, req.clinicId);
    const drug = db.prepare('SELECT * FROM drugs WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'UPDATE_DRUG', entityType: 'drug', entityId: req.params.id, details: JSON.stringify({ category: drug.category }), ipAddress: req.ip });
    res.json({ success: true, message: 'Drug updated.', data: drug });
  } catch (err) { next(err); }
});

/**
 * @route PUT /api/v1/drugs/:id/favorite
 * @access main_doctor
 */
router.put('/:id/favorite', requireRole('main_doctor'), [param('id').isInt().toInt()], (req, res, next) => {
  try {
    const db = getDb();
    const drug = db.prepare('SELECT * FROM drugs WHERE id = ? AND (clinic_id IS NULL OR clinic_id = ?)').get(req.params.id, req.clinicId);
    if (!drug) return res.status(404).json({ success: false, message: 'Drug not found.' });

    const existing = db.prepare('SELECT 1 FROM clinic_drug_favorites WHERE clinic_id = ? AND drug_id = ?').get(req.clinicId, req.params.id);
    let newFavorite = 0;

    if (existing) {
      db.prepare('DELETE FROM clinic_drug_favorites WHERE clinic_id = ? AND drug_id = ?').run(req.clinicId, req.params.id);
      newFavorite = 0;
    } else {
      db.prepare('INSERT INTO clinic_drug_favorites (clinic_id, drug_id) VALUES (?, ?)').run(req.clinicId, req.params.id);
      newFavorite = 1;
    }

    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'TOGGLE_DRUG_FAVORITE', entityType: 'drug', entityId: req.params.id, details: JSON.stringify({ is_favorite: newFavorite }), ipAddress: req.ip });

    res.json({
      success: true,
      message: newFavorite ? 'Added to favorites.' : 'Removed from favorites.',
      is_favorite: newFavorite,
    });
  } catch (err) { next(err); }
});

module.exports = router;
