'use strict';

/**
 * @file routes/prescriptions.js
 * @description Multi-tenant e-Prescription management routes.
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
router.use(authenticateToken, requireTenant, requireClinicFeature('prescriptions'));

/**
 * @route POST /api/v1/prescriptions
 * @access main_doctor
 */
router.post('/', requireRole('main_doctor'), requireActiveSubscription, [
  body('consultation_id').isInt().toInt().withMessage('Consultation ID required'),
  body('items').isArray({ min: 1 }).withMessage('At least one prescription item required'),
  body('items.*.drug_name').notEmpty().withMessage('Drug name required for each item'),
], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });

    const db = getDb();
    const { consultation_id, items } = req.body;

    const consultation = db.prepare('SELECT patient_id FROM consultations WHERE id = ? AND clinic_id = ?').get(consultation_id, req.clinicId);
    if (!consultation) return res.status(404).json({ success: false, message: 'Consultation not found.' });

    const rxId = db.transaction(() => {
      const rxResult = db.prepare(`
        INSERT INTO prescriptions (clinic_id, consultation_id, patient_id, doctor_id)
        VALUES (?, ?, ?, ?)
      `).run(req.clinicId, consultation_id, consultation.patient_id, req.user.id);

      const newRxId = rxResult.lastInsertRowid;

      const insertItem = db.prepare(`
        INSERT INTO prescription_items (prescription_id, drug_name, generic_name, dosage, frequency, duration, instructions, sort_order, is_custom)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      items.forEach((item, idx) => {
        insertItem.run(
          newRxId,
          item.drug_name,
          item.generic_name || null,
          item.dosage || null,
          item.frequency || null,
          item.duration || null,
          item.instructions || null,
          idx,
          item.is_custom ? 1 : 0,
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

    const enriched = prescriptions.map(rx => ({
      ...rx,
      items: db.prepare('SELECT * FROM prescription_items WHERE prescription_id = ? ORDER BY sort_order, id').all(rx.id),
    }));

    res.json({ success: true, data: enriched });
  } catch (err) { next(err); }
});

/**
 * @route GET /api/v1/prescriptions/:id
 * @access main_doctor, assistant_doctor
 */
router.get('/:id', requireRole('main_doctor', 'assistant_doctor'), [param('id').isInt().toInt()], (req, res, next) => {
  try {
    const db = getDb();
    const prescription = db.prepare(`
      SELECT p.*, pa.full_name as patient_name, pa.patient_code, pa.age,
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
  body('items').isArray({ min: 1 }),
], (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, errors: errors.array() });

    const db = getDb();
    const prescription = db.prepare('SELECT * FROM prescriptions WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
    if (!prescription) return res.status(404).json({ success: false, message: 'Prescription not found.' });

    const { items } = req.body;

    db.transaction(() => {
      db.prepare('DELETE FROM prescription_items WHERE prescription_id = ?').run(req.params.id);
      const insertItem = db.prepare(`
        INSERT INTO prescription_items (prescription_id, drug_name, generic_name, dosage, frequency, duration, instructions, sort_order, is_custom)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      items.forEach((item, idx) => {
        insertItem.run(
          req.params.id, item.drug_name, item.generic_name || null,
          item.dosage || null, item.frequency || null, item.duration || null,
          item.instructions || null, idx, item.is_custom ? 1 : 0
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
router.put('/:id/mark-printed', requireRole('main_doctor'), [param('id').isInt().toInt()], (req, res, next) => {
  try {
    const db = getDb();
    const result = db.prepare('UPDATE prescriptions SET is_printed = 1 WHERE id = ? AND clinic_id = ?').run(req.params.id, req.clinicId);
    if (result.changes === 0) return res.status(404).json({ success: false, message: 'Prescription not found.' });
    auditLog({ clinicId: req.clinicId, userId: req.user.id, action: 'MARK_PRESCRIPTION_PRINTED', entityType: 'prescription', entityId: req.params.id, ipAddress: req.ip });
    res.json({ success: true, message: 'Marked as printed.' });
  } catch (err) { next(err); }
});

module.exports = router;
