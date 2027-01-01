'use strict';

/**
 * @file routes/prescriptions.js
 * @description Multi-tenant e-Prescription management routes.
 */

const express = require('express');
const { body, param, validationResult } = require('express-validator');
const { getDb } = require('../database/db');
const { attachPrescriptionItems } = require('../utils/prescriptionItems');
const {
  authenticateToken,
  requireRole,
  requireTenant,
  requireClinicFeature,
  requireActiveSubscription,
  auditLog,
} = require('../middleware/auth');

const router = express.Router();
router.use(authenticateToken, requireTenant, requireClinicFeature('prescriptions'));

function normalizeTemplateItems(items) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 100) return null;
  const normalized = [];
  for (const item of items) {
    if (!item || typeof item !== 'object' || typeof item.drug_name !== 'string' || !item.drug_name.trim() || item.drug_name.length > 300) return null;
    const next = { drug_name: item.drug_name.trim() };
    for (const field of ['generic_name', 'dosage', 'frequency', 'duration', 'instructions']) {
      if (item[field] != null && (typeof item[field] !== 'string' || item[field].length > 1000)) return null;
      next[field] = optionalText(item[field]);
    }
    if (item.drug_id != null && (!Number.isInteger(Number(item.drug_id)) || Number(item.drug_id) < 1)) return null;
    next.drug_id = item.drug_id == null ? null : Number(item.drug_id);
    next.is_custom = item.is_custom ? 1 : 0;
    normalized.push(next);
  }
  return normalized;
}

router.get('/templates', requireRole('main_doctor'), (req, res, next) => {
  try {
    const rows = getDb().prepare(`SELECT id, name, items_json, created_at, updated_at
      FROM prescription_templates WHERE clinic_id = ? ORDER BY name COLLATE NOCASE`).all(req.clinicId);
    const data = rows.map((row) => {
      let items = [];
      try { items = JSON.parse(row.items_json); } catch { /* Skip malformed items as unavailable. */ }
      return { id: row.id, name: row.name, items: Array.isArray(items) ? items : [], created_at: row.created_at, updated_at: row.updated_at };
    });
    return res.json({ success: true, data });
  } catch (err) { return next(err); }
});

router.post('/templates', requireRole('main_doctor'), requireActiveSubscription, (req, res, next) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const items = normalizeTemplateItems(req.body?.items);
    if (!name || name.length > 120 || !items) return res.status(400).json({ success: false, message: 'Enter a template name and 1 to 100 valid medicines.' });
    const db = getDb();
    if (!hasOnlyAccessibleDrugs(db, items, req.clinicId)) return res.status(400).json({ success: false, message: 'A saved medicine is not available to this clinic.' });
    const result = db.prepare('INSERT INTO prescription_templates (clinic_id, name, items_json, created_by) VALUES (?, ?, ?, ?)')
      .run(req.clinicId, name, JSON.stringify(items), req.user.id);
    const data = db.prepare('SELECT id, name, created_at, updated_at FROM prescription_templates WHERE id = ? AND clinic_id = ?').get(result.lastInsertRowid, req.clinicId);
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'CREATE_PRESCRIPTION_TEMPLATE', entityType: 'prescription_template', entityId: result.lastInsertRowid, ipAddress: req.ip });
    return res.status(201).json({ success: true, data: { ...data, items } });
  } catch (err) {
    if (String(err?.message || '').includes('UNIQUE constraint failed: prescription_templates.clinic_id, prescription_templates.name')) {
      return res.status(409).json({ success: false, message: 'A saved prescription with this name already exists.' });
    }
    return next(err);
  }
});

router.put('/templates/:id', requireRole('main_doctor'), requireActiveSubscription, [param('id').isInt().toInt()], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const items = normalizeTemplateItems(req.body?.items);
    if (!name || name.length > 120 || !items) return res.status(400).json({ success: false, message: 'Enter a template name and 1 to 100 valid medicines.' });
    const db = getDb();
    if (!hasOnlyAccessibleDrugs(db, items, req.clinicId)) return res.status(400).json({ success: false, message: 'A saved medicine is not available to this clinic.' });
    const result = db.prepare(`UPDATE prescription_templates SET name = ?, items_json = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
      WHERE id = ? AND clinic_id = ?`).run(name, JSON.stringify(items), req.params.id, req.clinicId);
    if (!result.changes) return res.status(404).json({ success: false, message: 'Saved prescription not found.' });
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'UPDATE_PRESCRIPTION_TEMPLATE', entityType: 'prescription_template', entityId: req.params.id, ipAddress: req.ip });
    return res.json({ success: true, data: { id: Number(req.params.id), name, items } });
  } catch (err) {
    if (String(err?.message || '').includes('UNIQUE constraint failed: prescription_templates.clinic_id, prescription_templates.name')) {
      return res.status(409).json({ success: false, message: 'A saved prescription with this name already exists.' });
    }
    return next(err);
  }
});

router.delete('/templates/:id', requireRole('main_doctor'), requireActiveSubscription, [param('id').isInt().toInt()], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });
    const result = getDb().prepare('DELETE FROM prescription_templates WHERE id = ? AND clinic_id = ?').run(req.params.id, req.clinicId);
    if (!result.changes) return res.status(404).json({ success: false, message: 'Saved prescription not found.' });
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'DELETE_PRESCRIPTION_TEMPLATE', entityType: 'prescription_template', entityId: req.params.id, ipAddress: req.ip });
    return res.json({ success: true, message: 'Saved prescription deleted.' });
  } catch (err) { return next(err); }
});

// Keep optional regimen fields as empty strings. Older clinic databases have
// NOT NULL constraints on dosage/frequency/duration, while newer databases may
// allow NULL; a consistent empty-string representation works for both.
function optionalText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function nullableText(value) {
  const normalized = optionalText(value);
  return normalized || null;
}

const prescriptionItemValidators = [
  body('items').isArray({ min: 1, max: 100 }).withMessage('Add between 1 and 100 prescription items.'),
  body('items.*.drug_name').isString().trim().notEmpty().isLength({ max: 300 }).withMessage('Each medicine must have a name no longer than 300 characters.'),
  ...['generic_name', 'dosage', 'frequency', 'duration', 'instructions'].map((field) =>
    body(`items.*.${field}`).optional({ nullable: true }).isString().isLength({ max: 1000 }).withMessage(`${field} must be text no longer than 1000 characters.`)
  ),
  body('items.*.drug_id').optional({ nullable: true }).isInt({ min: 1 }).toInt(),
  body('items.*.is_custom').optional().isBoolean().toBoolean(),
];

function hasOnlyAccessibleDrugs(db, items, clinicId) {
  const drugIds = [...new Set(items.map((item) => item.drug_id).filter((id) => id != null).map(Number))];
  if (drugIds.length === 0) return true;
  const placeholders = drugIds.map(() => '?').join(',');
  const found = db.prepare(
    `SELECT COUNT(*) AS cnt FROM drugs WHERE id IN (${placeholders}) AND (clinic_id IS NULL OR clinic_id = ?)`
  ).get(...drugIds, clinicId).cnt;
  return found === drugIds.length;
}

/**
 * @route POST /api/v1/prescriptions
 * @access main_doctor
 */
router.post('/', requireRole('main_doctor'), requireActiveSubscription, [
  body('consultation_id').isInt().toInt().withMessage('Consultation ID required'),
  ...prescriptionItemValidators,
], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });

    const db = getDb();
    const { consultation_id, items } = req.body;

    const consultation = db.prepare('SELECT patient_id FROM consultations WHERE id = ? AND clinic_id = ?').get(consultation_id, req.clinicId);
    if (!consultation) return res.status(404).json({ success: false, message: 'Consultation not found.' });
    if (!hasOnlyAccessibleDrugs(db, items, req.clinicId)) return res.status(400).json({ success: false, message: 'A prescription medicine is not available to this clinic.' });

    const rxId = db.transaction(() => {
      const rxResult = db.prepare(`
        INSERT INTO prescriptions (clinic_id, consultation_id, patient_id, doctor_id)
        VALUES (?, ?, ?, ?)
      `).run(req.clinicId, consultation_id, consultation.patient_id, req.user.id);

      const newRxId = rxResult.lastInsertRowid;

      const insertItem = db.prepare(`
        INSERT INTO prescription_items (prescription_id, drug_name, generic_name, dosage, frequency, duration, instructions, sort_order, is_custom, drug_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      items.forEach((item, idx) => {
        insertItem.run(
          newRxId,
          optionalText(item.drug_name),
          nullableText(item.generic_name),
          optionalText(item.dosage),
          optionalText(item.frequency),
          optionalText(item.duration),
          nullableText(item.instructions),
          idx,
          item.is_custom ? 1 : 0,
          item.drug_id || null,
        );
      });

      return newRxId;
    })();

    const prescription = db.prepare('SELECT * FROM prescriptions WHERE id = ?').get(rxId);
    const rxItems = db.prepare('SELECT * FROM prescription_items WHERE prescription_id = ? ORDER BY sort_order, id').all(rxId);

    auditLog({
      clinicId: req.clinicId,
      userId: req.user.id,
      action: 'CREATE_PRESCRIPTION',
      entityType: 'prescription',
      entityId: rxId,
      ipAddress: req.ip,
    });

    res.status(201).json({ success: true, message: 'Prescription created.', data: { ...prescription, items: rxItems } });
  } catch (err) { next(err); }
});

/**
 * @route GET /api/v1/prescriptions/patient/:patientId
 * @access main_doctor
 * Note: Registered BEFORE /:id so 'patient' is not parsed as :id
 */
router.get('/patient/:patientId', requireRole('main_doctor'), [param('patientId').isInt().toInt()], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });
    const db = getDb();
    const prescriptions = db.prepare(`
      SELECT p.*, u.full_name as doctor_name, c.diagnosis,
             v.visit_date, a.visit_type
      FROM prescriptions p
      LEFT JOIN users u ON p.doctor_id = u.id AND u.clinic_id = p.clinic_id
      LEFT JOIN consultations c ON p.consultation_id = c.id AND c.clinic_id = p.clinic_id
      LEFT JOIN visits v ON c.visit_id = v.id AND v.clinic_id = p.clinic_id
      LEFT JOIN appointments a ON v.appointment_id = a.id AND a.clinic_id = p.clinic_id
      WHERE p.patient_id = ? AND p.clinic_id = ?
      ORDER BY p.prescribed_at DESC
    `).all(req.params.patientId, req.clinicId);

    const enriched = attachPrescriptionItems(db, prescriptions);

    res.json({ success: true, data: enriched });
  } catch (err) { next(err); }
});

/**
 * @route GET /api/v1/prescriptions/:id
 * @access main_doctor, assistant_doctor
 */
router.get('/:id', requireRole('main_doctor', 'assistant_doctor'), [param('id').isInt().toInt()], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });
    const db = getDb();
    const prescription = db.prepare(`
      SELECT p.*, pa.full_name as patient_name, pa.age,
             u.full_name as doctor_name, c.diagnosis
      FROM prescriptions p
      JOIN patients pa ON p.patient_id = pa.id AND pa.clinic_id = p.clinic_id
      LEFT JOIN users u ON p.doctor_id = u.id AND u.clinic_id = p.clinic_id
      LEFT JOIN consultations c ON p.consultation_id = c.id AND c.clinic_id = p.clinic_id
      WHERE p.id = ? AND p.clinic_id = ?
    `).get(req.params.id, req.clinicId);

    if (!prescription) return res.status(404).json({ success: false, message: 'Prescription not found.' });

    const items = db.prepare('SELECT * FROM prescription_items WHERE prescription_id = ? ORDER BY sort_order, id').all(req.params.id);

    res.json({ success: true, data: { ...prescription, items } });
  } catch (err) { next(err); }
});

/**
 * @route PUT /api/v1/prescriptions/:id
 * @access main_doctor
 */
router.put('/:id', requireRole('main_doctor'), requireActiveSubscription, [
  param('id').isInt().toInt(),
  ...prescriptionItemValidators,
], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });

    const db = getDb();
    const prescription = db.prepare('SELECT * FROM prescriptions WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
    if (!prescription) return res.status(404).json({ success: false, message: 'Prescription not found.' });
    if (Number(prescription.is_printed) === 1) {
      return res.status(409).json({ success: false, message: 'Printed prescriptions cannot be modified. Issue a new prescription instead.' });
    }
    if (prescription.consultation_id) {
      const consultation = db.prepare('SELECT is_completed FROM consultations WHERE id = ? AND clinic_id = ?').get(prescription.consultation_id, req.clinicId);
      if (consultation && Number(consultation.is_completed) === 1) {
        return res.status(409).json({ success: false, message: 'Prescriptions on a completed consultation cannot be modified.' });
      }
    }

    const { items } = req.body;
    if (!hasOnlyAccessibleDrugs(db, items, req.clinicId)) return res.status(400).json({ success: false, message: 'A prescription medicine is not available to this clinic.' });

    db.transaction(() => {
      db.prepare('DELETE FROM prescription_items WHERE prescription_id = ?').run(req.params.id);
      const insertItem = db.prepare(`
        INSERT INTO prescription_items (prescription_id, drug_name, generic_name, dosage, frequency, duration, instructions, sort_order, is_custom, drug_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      items.forEach((item, idx) => {
        insertItem.run(
          req.params.id, optionalText(item.drug_name), nullableText(item.generic_name),
          optionalText(item.dosage), optionalText(item.frequency), optionalText(item.duration),
          nullableText(item.instructions), idx, item.is_custom ? 1 : 0, item.drug_id || null
        );
      });
    })();

    const updatedItems = db.prepare('SELECT * FROM prescription_items WHERE prescription_id = ? ORDER BY sort_order, id').all(req.params.id);

    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'UPDATE_PRESCRIPTION', entityType: 'prescription', entityId: req.params.id, details: JSON.stringify({ item_count: items.length }), ipAddress: req.ip });

    res.json({ success: true, message: 'Prescription updated.', data: { ...prescription, items: updatedItems } });
  } catch (err) { next(err); }
});

/**
 * @route PUT /api/v1/prescriptions/:id/mark-printed
 * @access main_doctor
 */
router.put('/:id/mark-printed', requireRole('main_doctor'), requireActiveSubscription, [param('id').isInt().toInt()], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });
    const db = getDb();
    const result = db.prepare('UPDATE prescriptions SET is_printed = 1 WHERE id = ? AND clinic_id = ?').run(req.params.id, req.clinicId);
    if (result.changes === 0) return res.status(404).json({ success: false, message: 'Prescription not found.' });
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'MARK_PRESCRIPTION_PRINTED', entityType: 'prescription', entityId: req.params.id, ipAddress: req.ip });
    res.json({ success: true, message: 'Marked as printed.' });
  } catch (err) { next(err); }
});

module.exports = router;
