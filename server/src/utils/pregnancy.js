/**
 * @file pregnancy.js
 * @description Obstetric calculation utilities for the Ob/Gyn Clinic Management System.
 * Provides functions to calculate Estimated Date of Delivery (EDD) and
 * Gestational Age based on Last Menstrual Period (LMP) or early ultrasound dating.
 * 
 * Standard References:
 * - EDD by LMP: Naegele's Rule (LMP + 280 days = 40 weeks)
 * - Gestational Age: Counted from first day of LMP
 */

const dayjs = require('dayjs');

/**
 * Calculates the Estimated Date of Delivery (EDD) using Naegele's Rule.
 * EDD = LMP + 280 days (40 weeks)
 * 
 * @param {string|Date} lmpDate - The first day of the Last Menstrual Period (LMP)
 * @returns {{ edd: string, eddFormatted: string } | null} EDD as ISO string and human-readable format, or null if invalid
 * 
 * @example
 * calculateEDD('2026-01-15')
 * // Returns { edd: '2026-10-22', eddFormatted: 'October 22, 2026' }
 */
function calculateEDD(lmpDate) {
  if (!lmpDate) return null;

  const lmp = dayjs(lmpDate);
  if (!lmp.isValid()) return null;

  const edd = lmp.add(280, 'day');

  return {
    edd: edd.format('YYYY-MM-DD'),
    eddFormatted: edd.format('MMMM D, YYYY'),
  };
}

/**
 * Calculates the current gestational age from LMP.
 * Gestational age is measured from the first day of the LMP.
 * 
 * @param {string|Date} lmpDate - The first day of the Last Menstrual Period
 * @param {string|Date} [referenceDate] - The date to calculate GA against (defaults to today)
 * @returns {{ weeks: number, days: number, totalDays: number, formatted: string } | null} Gestational age breakdown or null if invalid
 * 
 * @example
 * calculateGestationalAge('2026-07-01')
 * // Returns { weeks: 14, days: 3, totalDays: 101, formatted: '14 weeks + 3 days' }
 */
function calculateGestationalAge(lmpDate, referenceDate = null) {
  if (!lmpDate) return null;

  const lmp = dayjs(lmpDate);
  if (!lmp.isValid()) return null;

  const ref = referenceDate ? dayjs(referenceDate) : dayjs();
  if (!ref.isValid()) return null;

  // Total days since LMP
  const totalDays = ref.diff(lmp, 'day');

  if (totalDays < 0) return null; // LMP is in the future

  const weeks = Math.floor(totalDays / 7);
  const days = totalDays % 7;

  return {
    weeks,
    days,
    totalDays,
    formatted: `${weeks} weeks + ${days} days`,
    shortFormatted: `${weeks}w${days}d`,
  };
}

/**
 * Calculates EDD back-calculated from an ultrasound dating.
 * If an ultrasound performed on a specific date assigns a gestational age,
 * we can back-calculate to find the conceptual LMP and then the EDD.
 * 
 * @param {string|Date} ultrasoundDate - The date the ultrasound was performed
 * @param {number} gestAgeWeeks - Gestational age in weeks as determined by ultrasound
 * @param {number} [gestAgeDays=0] - Additional gestational age days beyond weeks
 * @returns {{ edd: string, eddFormatted: string, conceptualLmp: string } | null} Calculated EDD or null if invalid
 * 
 * @example
 * calculateEDDFromUltrasound('2026-03-10', 12, 3)
 * // Returns EDD based on US dating
 */
function calculateEDDFromUltrasound(ultrasoundDate, gestAgeWeeks, gestAgeDays = 0) {
  if (!ultrasoundDate || gestAgeWeeks === undefined || gestAgeWeeks === null) return null;

  const usDate = dayjs(ultrasoundDate);
  if (!usDate.isValid()) return null;

  const totalGestDays = (gestAgeWeeks * 7) + gestAgeDays;

  // Back-calculate the conceptual LMP
  const conceptualLmp = usDate.subtract(totalGestDays, 'day');

  // Calculate EDD from conceptual LMP
  const edd = conceptualLmp.add(280, 'day');

  return {
    edd: edd.format('YYYY-MM-DD'),
    eddFormatted: edd.format('MMMM D, YYYY'),
    conceptualLmp: conceptualLmp.format('YYYY-MM-DD'),
  };
}

/**
 * Determines the trimester of pregnancy based on gestational age.
 * 
 * @param {number} gestWeeks - Gestational age in weeks
 * @returns {'first'|'second'|'third'|'unknown'} The trimester label
 */
function getTrimester(gestWeeks) {
  if (gestWeeks < 0) return 'unknown';
  if (gestWeeks <= 13) return 'first';
  if (gestWeeks <= 26) return 'second';
  return 'third';
}

/**
 * Formats a gestational age object into a readable string.
 * 
 * @param {{ weeks: number, days: number }} gestAge - Gestational age object
 * @param {'full'|'short'} [format='full'] - Output format
 * @returns {string} Formatted string like "14 weeks + 3 days" or "14w3d"
 */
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
