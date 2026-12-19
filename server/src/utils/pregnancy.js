'use strict';

/**
 * @file pregnancy.js
 * @description Obstetric calculation utilities for the Ob/Gyn Clinic Management System.
 * Uses strict YYYY-MM-DD calendar validation and UTC day math to avoid DST off-by-one drift.
 *
 * Standard References:
 * - EDD by LMP: Naegele's Rule (LMP + 280 days = 40 weeks)
 * - Gestational Age: Counted from first day of LMP
 * - Trimesters (ACOG): 1st (0–13w), 2nd (14–27w), 3rd (28w+)
 */

const MS_PER_DAY = 86400_000;
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function parseUtcDate(value) {
  if (!value) return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
    const ms = Date.parse(`${trimmed}T00:00:00Z`);
    if (!Number.isFinite(ms)) return null;
    const d = new Date(ms);
    return d.toISOString().slice(0, 10) === trimmed ? d : null;
  }
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
  }
  return null;
}

function formatIsoUtc(date) {
  return date.toISOString().slice(0, 10);
}

function formatLongUtc(date) {
  return `${MONTH_NAMES[date.getUTCMonth()]} ${date.getUTCDate()}, ${date.getUTCFullYear()}`;
}

function addUtcDays(date, days) {
  return new Date(date.getTime() + (days * MS_PER_DAY));
}

function calculateEDD(lmpDate) {
  const lmp = parseUtcDate(lmpDate);
  if (!lmp) return null;

  const edd = addUtcDays(lmp, 280);
  return {
    edd: formatIsoUtc(edd),
    eddFormatted: formatLongUtc(edd),
  };
}

function calculateGestationalAge(lmpDate, referenceDate = null) {
  const lmp = parseUtcDate(lmpDate);
  if (!lmp) return null;

  const ref = referenceDate ? parseUtcDate(referenceDate) : parseUtcDate(new Date());
  if (!ref) return null;

  const totalDays = Math.round((ref.getTime() - lmp.getTime()) / MS_PER_DAY);
  if (totalDays < 0 || totalDays > 420) return null;

  const weeks = Math.floor(totalDays / 7);
  const days = totalDays % 7;

  return {
    weeks,
    days,
    totalDays,
    formatted: `${weeks} week${weeks !== 1 ? 's' : ''} + ${days} day${days !== 1 ? 's' : ''}`,
    shortFormatted: `${weeks}w${days}d`,
  };
}

function calculateEDDFromUltrasound(ultrasoundDate, gestAgeWeeks, gestAgeDays = 0) {
  const usDate = parseUtcDate(ultrasoundDate);
  if (!usDate) return null;

  const weeks = Number(gestAgeWeeks);
  const days = Number(gestAgeDays);
  if (!Number.isInteger(weeks) || weeks < 0 || weeks > 45) return null;
  if (!Number.isInteger(days) || days < 0 || days > 6) return null;

  const totalGestDays = (weeks * 7) + days;
  const conceptualLmp = addUtcDays(usDate, -totalGestDays);
  const edd = addUtcDays(conceptualLmp, 280);

  return {
    edd: formatIsoUtc(edd),
    eddFormatted: formatLongUtc(edd),
    conceptualLmp: formatIsoUtc(conceptualLmp),
  };
}

function getTrimester(gestWeeks) {
  if (typeof gestWeeks !== 'number' || !Number.isFinite(gestWeeks) || gestWeeks < 0 || gestWeeks > 45) {
    return 'unknown';
  }
  if (gestWeeks <= 13) return 'first';
  if (gestWeeks <= 27) return 'second';
  return 'third';
}

function formatGestationalAge(gestAge, format = 'full') {
  if (!gestAge) return 'N/A';
  const { weeks, days } = gestAge;
  if (format === 'short') return `${weeks}w${days}d`;
  return `${weeks} week${weeks !== 1 ? 's' : ''} + ${days} day${days !== 1 ? 's' : ''}`;
}

module.exports = {
  calculateEDD,
  calculateGestationalAge,
  calculateEDDFromUltrasound,
  getTrimester,
  formatGestationalAge,
};
