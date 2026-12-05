/**
 * @file hooks/usePregnancy.js
 * @description React hook exposing pregnancy calculation utilities.
 * Wraps dayjs-based calculations for use in React components.
 */

import dayjs from 'dayjs';
import { useCallback } from 'react';

/**
 * Custom hook providing obstetric calculation functions.
 * All functions are memoized with useCallback for performance.
 *
 * @returns {{ calculateEDD, calculateGestationalAge, formatGestAge }}
 */
export function usePregnancy() {

  /**
   * Calculate Estimated Date of Delivery from LMP (Naegele's Rule: LMP + 280 days).
   * @param {string|Date} lmpDate
   * @returns {{ edd: string, eddFormatted: string } | null}
   */
  const calculateEDD = useCallback((lmpDate) => {
    if (!lmpDate) return null;
    const lmp = dayjs(lmpDate);
    if (!lmp.isValid()) return null;
    const edd = lmp.add(280, 'day');
    return {
      edd: edd.format('YYYY-MM-DD'),
      eddFormatted: edd.format('DD MMM YYYY'),
    };
  }, []);

  /**
   * Calculate gestational age from LMP to a reference date (default today).
   * @param {string|Date} lmpDate
   * @param {string|Date} [referenceDate] - Defaults to today
   * @returns {{ weeks: number, days: number, totalDays: number, formatted: string } | null}
   */
  const calculateGestationalAge = useCallback((lmpDate, referenceDate = null) => {
    if (!lmpDate) return null;
    const lmp = dayjs(lmpDate);
    if (!lmp.isValid()) return null;
    const ref = referenceDate ? dayjs(referenceDate) : dayjs();
    const totalDays = ref.diff(lmp, 'day');
    if (totalDays < 0) return null;
    const weeks = Math.floor(totalDays / 7);
    const days = totalDays % 7;
    return {
      weeks,
      days,
      totalDays,
      formatted: `${weeks}w + ${days}d`,
      shortFormatted: `${weeks}w${days}d`,
    };
  }, []);

  /**
   * Calculate EDD from ultrasound dating.
   * @param {string} ultrasoundDate - Date US was performed
   * @param {number} gestWeeks - GA in weeks by US
   * @param {number} [gestDays=0] - Additional days
   * @returns {{ edd: string, eddFormatted: string, conceptualLmp: string } | null}
   */
  const calculateEDDFromUltrasound = useCallback((ultrasoundDate, gestWeeks, gestDays = 0) => {
    if (!ultrasoundDate || gestWeeks === undefined) return null;
    const usDate = dayjs(ultrasoundDate);
    const totalGestDays = (gestWeeks * 7) + gestDays;
    const conceptualLmp = usDate.subtract(totalGestDays, 'day');
    const edd = conceptualLmp.add(280, 'day');
    return {
      edd: edd.format('YYYY-MM-DD'),
      eddFormatted: edd.format('DD MMM YYYY'),
      conceptualLmp: conceptualLmp.format('YYYY-MM-DD'),
    };
  }, []);

  /**
   * Format gestational age object to readable string.
   * @param {{ weeks: number, days: number } | null} gestAge
   * @param {'full'|'short'} [format='full']
   * @returns {string}
   */
  const formatGestAge = useCallback((gestAge, format = 'full') => {
    if (!gestAge) return '—';
    const { weeks, days } = gestAge;
    return format === 'short' ? `${weeks}w${days}d` : `${weeks} wks + ${days} days`;
  }, []);

  return { calculateEDD, calculateGestationalAge, calculateEDDFromUltrasound, formatGestAge };
}
