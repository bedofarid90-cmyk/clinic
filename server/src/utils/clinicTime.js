'use strict';

const { getDb } = require('../database/db');

function localDate(date = new Date(), timeZone = 'Africa/Cairo') {
  try {
    const parts = new Intl.DateTimeFormat('en', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(date);
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
  } catch {
    throw new Error(`Invalid clinic time zone: ${timeZone}`);
  }
}

function clinicTimeZone(db, clinicId) {
  const clinic = db.prepare('SELECT timezone FROM clinics WHERE id = ?').get(clinicId);
  return clinic?.timezone || 'Africa/Cairo';
}

function clinicDate(db, clinicId, date = new Date()) {
  return localDate(date, clinicTimeZone(db, clinicId));
}

module.exports = { localDate, clinicTimeZone, clinicDate };
