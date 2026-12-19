'use strict';

/**
 * Batch-attaches prescription_items to an array of prescription rows in a single query,
 * eliminating N+1 SQLite lookups across patients, visits, consultations, and prescriptions routes.
 */
function attachPrescriptionItems(db, prescriptions) {
  if (!Array.isArray(prescriptions) || prescriptions.length === 0) return [];
  const ids = prescriptions.map((rx) => rx.id);
  const placeholders = ids.map(() => '?').join(',');
  const items = db.prepare(
    `SELECT * FROM prescription_items WHERE prescription_id IN (${placeholders}) ORDER BY prescription_id, sort_order, id`
  ).all(...ids);

  const itemsByRx = new Map();
  for (const item of items) {
    let list = itemsByRx.get(item.prescription_id);
    if (!list) {
      list = [];
      itemsByRx.set(item.prescription_id, list);
    }
    list.push(item);
  }

  return prescriptions.map((rx) => ({
    ...rx,
    items: itemsByRx.get(rx.id) || [],
  }));
}

module.exports = { attachPrescriptionItems };
