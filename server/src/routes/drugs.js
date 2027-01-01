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

function buildFtsPrefixQuery(rawSearch) {
  const tokens = String(rawSearch || '')
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/[^\p{L}\p{N}_-]+/gu, ''))
    .filter((t) => t.length >= 2);
  if (tokens.length === 0) return null;
  // Quote each token safely and append prefix wildcard
  return tokens.map((t) => `"${t.replace(/"/g, '""')}"*`).join(' AND ');
}

function hasDrugsFts(db) {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'drugs_fts'").get());
}

/**
 * @route GET /api/v1/drugs
 * @desc Search global + clinic-custom drugs with per-clinic favorite flag
 */
router.get('/', [
  query('search').optional().isString().trim().isLength({ max: 120 }),
  query('category').optional().isString().trim().isLength({ max: 60 }),
], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });
    const db = getDb();
    const { search, category } = req.query;

    let whereSql = `
      WHERE (d.clinic_id IS NULL OR d.clinic_id = ?)
    `;
    const whereParams = [req.clinicId];

    if (search) {
      const ftsQuery = hasDrugsFts(db) ? buildFtsPrefixQuery(search) : null;
      if (ftsQuery) {
        whereSql += ` AND d.id IN (SELECT rowid FROM drugs_fts WHERE drugs_fts MATCH ?)`;
        whereParams.push(ftsQuery);
      } else {
        whereSql += ` AND (d.trade_name LIKE ? OR d.generic_name LIKE ? OR d.trade_name_ar LIKE ? OR d.search_alias_ar LIKE ?)`;
        whereParams.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
      }
    }
    if (category) {
      whereSql += ` AND d.category = ?`;
      whereParams.push(category);
    }

    const page = Math.max(1, Math.floor(Number(req.query.page) || 1));
    const limit = Math.min(100, Math.max(1, Math.floor(Number(req.query.limit) || 50)));
    const offset = (page - 1) * limit;
    const total = db.prepare(`SELECT COUNT(*) AS total FROM drugs d ${whereSql}`).get(...whereParams).total;
    const sql = `
      SELECT d.id, d.clinic_id, d.trade_name, d.generic_name, d.category, d.strength, d.form,
             d.manufacturer, d.is_custom, d.trade_name_ar, d.search_alias_ar,
             d.default_dosage, d.default_frequency, d.default_duration,
             COALESCE(cdr.default_dosage_ar, d.default_dosage_ar) AS default_dosage_ar,
             COALESCE(cdr.default_frequency_ar, d.default_frequency_ar) AS default_frequency_ar,
             COALESCE(cdr.default_duration_ar, d.default_duration_ar) AS default_duration_ar,
             COALESCE(cdr.default_instructions_ar, d.default_instructions_ar) AS default_instructions_ar,
             d.created_at,
             CASE WHEN cdf.clinic_id IS NOT NULL THEN 1 ELSE 0 END AS is_favorite
      FROM drugs d
      LEFT JOIN clinic_drug_favorites cdf ON cdf.drug_id = d.id AND cdf.clinic_id = ?
      LEFT JOIN clinic_drug_regimens cdr ON cdr.drug_id = d.id AND cdr.clinic_id = ?
      ${whereSql}
      ORDER BY is_favorite DESC, d.trade_name COLLATE NOCASE ASC
      LIMIT ? OFFSET ?
    `;
    const params = [req.clinicId, req.clinicId, ...whereParams, limit, offset];
    res.json({ success: true, data: db.prepare(sql).all(...params), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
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
      SELECT d.id, d.clinic_id, d.trade_name, d.generic_name, d.category, d.strength, d.form,
             d.manufacturer, d.is_custom, d.trade_name_ar, d.search_alias_ar,
             COALESCE(cdr.default_dosage_ar, d.default_dosage_ar) AS default_dosage_ar,
             COALESCE(cdr.default_frequency_ar, d.default_frequency_ar) AS default_frequency_ar,
             COALESCE(cdr.default_duration_ar, d.default_duration_ar) AS default_duration_ar,
             COALESCE(cdr.default_instructions_ar, d.default_instructions_ar) AS default_instructions_ar,
             1 AS is_favorite
      FROM drugs d
      JOIN clinic_drug_favorites cdf ON cdf.drug_id = d.id
      LEFT JOIN clinic_drug_regimens cdr ON cdr.drug_id = d.id AND cdr.clinic_id = ?
      WHERE cdf.clinic_id = ? AND (d.clinic_id IS NULL OR d.clinic_id = ?)
      ORDER BY d.category, d.trade_name
    `).all(req.clinicId, req.clinicId, req.clinicId);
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

/**
 * Import a doctor-prepared clinic catalog in one transaction. The accepted
 * regimen fields are optional and remain blank until the clinic confirms them.
 */
router.post('/bulk', requireRole('main_doctor'), requireActiveSubscription, (req, res, next) => {
  try {
    const rows = req.body?.drugs;
    const categories = new Set(['obstetric', 'gynecologic', 'supplement', 'analgesic', 'antibiotic', 'other']);
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > 500) {
      return res.status(400).json({ success: false, message: 'Provide between 1 and 500 medicine rows.' });
    }
    for (const [index, drug] of rows.entries()) {
      if (!drug || typeof drug !== 'object' || typeof drug.trade_name !== 'string' || !drug.trade_name.trim() || drug.trade_name.trim().length > 120
        || !categories.has(drug.category) || ['generic_name', 'strength', 'form', 'manufacturer'].some((field) => drug[field] != null && (typeof drug[field] !== 'string' || drug[field].length > 300))
        || (drug.trade_name_ar != null && (typeof drug.trade_name_ar !== 'string' || drug.trade_name_ar.length > 120))
        || ['default_dosage_ar', 'default_frequency_ar', 'default_duration_ar'].some((field) => drug[field] != null && (typeof drug[field] !== 'string' || drug[field].length > 300))
        || (drug.default_instructions_ar != null && (typeof drug.default_instructions_ar !== 'string' || drug.default_instructions_ar.length > 1000))) {
        return res.status(400).json({ success: false, message: `Medicine row ${index + 1} has invalid fields.` });
      }
    }

    const db = getDb();
    const insert = db.prepare(`
      INSERT INTO drugs (clinic_id, trade_name, generic_name, category, strength, form, manufacturer, is_custom,
        trade_name_ar, default_dosage_ar, default_frequency_ar, default_duration_ar, default_instructions_ar)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)
    `);
    let added = 0;
    let skipped = 0;
    db.transaction(() => {
      for (const drug of rows) {
        const tradeName = drug.trade_name.trim();
        const strength = String(drug.strength || '').trim();
        const form = String(drug.form || '').trim();
        const duplicate = db.prepare(`
          SELECT id FROM drugs WHERE clinic_id = ? AND is_custom = 1
            AND LOWER(TRIM(trade_name)) = LOWER(?)
            AND LOWER(TRIM(COALESCE(strength,''))) = LOWER(?)
            AND LOWER(TRIM(COALESCE(form,''))) = LOWER(?) LIMIT 1
        `).get(req.clinicId, tradeName, strength, form);
        if (duplicate) { skipped += 1; continue; }
        insert.run(req.clinicId, tradeName, String(drug.generic_name || '').trim() || null, drug.category,
          strength || null, form || null, String(drug.manufacturer || '').trim() || null,
          String(drug.trade_name_ar || '').trim() || null, String(drug.default_dosage_ar || '').trim() || null,
          String(drug.default_frequency_ar || '').trim() || null, String(drug.default_duration_ar || '').trim() || null,
          String(drug.default_instructions_ar || '').trim() || null);
        added += 1;
      }
    })();
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'BULK_IMPORT_DRUGS', entityType: 'drug_catalog', details: JSON.stringify({ added, skipped }), ipAddress: req.ip });
    return res.status(201).json({ success: true, message: 'Medicine catalog imported.', data: { added, skipped } });
  } catch (err) { return next(err); }
});

router.put('/:id/regimen', requireRole('main_doctor'), requireActiveSubscription, [param('id').isInt().toInt()], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });
    const limits = { default_dosage_ar: 300, default_frequency_ar: 300, default_duration_ar: 300, default_instructions_ar: 1000 };
    for (const [field, maxLength] of Object.entries(limits)) {
      if (req.body?.[field] !== undefined && (typeof req.body[field] !== 'string' || req.body[field].length > maxLength)) {
        return res.status(400).json({ success: false, message: `${field} must be text no longer than ${maxLength} characters.` });
      }
    }
    const db = getDb();
    const drug = db.prepare('SELECT id FROM drugs WHERE id = ? AND (clinic_id IS NULL OR clinic_id = ?)').get(req.params.id, req.clinicId);
    if (!drug) return res.status(404).json({ success: false, message: 'Drug not found.' });
    const values = req.body || {};
    db.prepare(`
      INSERT INTO clinic_drug_regimens (clinic_id, drug_id, default_dosage_ar, default_frequency_ar, default_duration_ar, default_instructions_ar, updated_by, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      ON CONFLICT (clinic_id, drug_id) DO UPDATE SET
        default_dosage_ar = excluded.default_dosage_ar, default_frequency_ar = excluded.default_frequency_ar,
        default_duration_ar = excluded.default_duration_ar, default_instructions_ar = excluded.default_instructions_ar,
        updated_by = excluded.updated_by, updated_at = excluded.updated_at
    `).run(req.clinicId, req.params.id,
      String(values.default_dosage_ar || '').trim() || null, String(values.default_frequency_ar || '').trim() || null,
      String(values.default_duration_ar || '').trim() || null, String(values.default_instructions_ar || '').trim() || null, req.user.id);
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'SAVE_CLINIC_DRUG_REGIMEN', entityType: 'drug', entityId: req.params.id, ipAddress: req.ip });
    return res.json({ success: true, message: 'Arabic regimen saved for this clinic.', data: db.prepare(`
      SELECT default_dosage_ar, default_frequency_ar, default_duration_ar, default_instructions_ar
      FROM clinic_drug_regimens WHERE clinic_id = ? AND drug_id = ?
    `).get(req.clinicId, req.params.id) });
  } catch (err) { return next(err); }
});

router.get('/:id/alternatives', requireRole('main_doctor'), [param('id').isInt().toInt()], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });
    const db = getDb();
    const selected = db.prepare('SELECT * FROM drugs WHERE id = ? AND (clinic_id IS NULL OR clinic_id = ?)').get(req.params.id, req.clinicId);
    if (!selected) return res.status(404).json({ success: false, message: 'Drug not found.' });
    if (!selected.generic_name) return res.json({ success: true, data: [] });
    const alternatives = db.prepare(`
      SELECT d.id, d.clinic_id, d.trade_name, d.trade_name_ar, d.search_alias_ar, d.generic_name, d.strength, d.form, d.category,
        d.default_dosage, d.default_frequency, d.default_duration,
        COALESCE(cdr.default_dosage_ar, d.default_dosage_ar) AS default_dosage_ar,
        COALESCE(cdr.default_frequency_ar, d.default_frequency_ar) AS default_frequency_ar,
        COALESCE(cdr.default_duration_ar, d.default_duration_ar) AS default_duration_ar,
        COALESCE(cdr.default_instructions_ar, d.default_instructions_ar) AS default_instructions_ar
      FROM drugs d
      LEFT JOIN clinic_drug_regimens cdr ON cdr.drug_id = d.id AND cdr.clinic_id = ?
      WHERE (d.clinic_id IS NULL OR d.clinic_id = ?) AND d.id != ?
        AND LOWER(TRIM(d.generic_name)) = LOWER(TRIM(?))
      ORDER BY CASE
          WHEN LOWER(TRIM(COALESCE(d.strength,''))) = LOWER(TRIM(COALESCE(?,'')))
           AND LOWER(TRIM(COALESCE(d.form,''))) = LOWER(TRIM(COALESCE(?,''))) THEN 0
          WHEN LOWER(TRIM(COALESCE(d.form,''))) = LOWER(TRIM(COALESCE(?,''))) THEN 1
          ELSE 2
        END, d.is_custom DESC, d.trade_name COLLATE NOCASE
      LIMIT 20
    `).all(req.clinicId, req.clinicId, selected.id, selected.generic_name, selected.strength, selected.form, selected.form);
    return res.json({ success: true, data: alternatives });
  } catch (err) { return next(err); }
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
    // Custom drugs store clinic defaults directly on the drug row. Remove any
    // redundant override created from the prescription picker so edits remain visible.
    db.prepare('DELETE FROM clinic_drug_regimens WHERE clinic_id = ? AND drug_id = ?').run(req.clinicId, req.params.id);
    const drug = db.prepare('SELECT * FROM drugs WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'UPDATE_DRUG', entityType: 'drug', entityId: req.params.id, details: JSON.stringify({ category: drug.category }), ipAddress: req.ip });
    res.json({ success: true, message: 'Drug updated.', data: drug });
  } catch (err) { next(err); }
});

/**
 * @route PUT /api/v1/drugs/:id/favorite
 * @access main_doctor
 */
router.put('/:id/favorite', requireActiveSubscription, requireRole('main_doctor'), [param('id').isInt().toInt()], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });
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
