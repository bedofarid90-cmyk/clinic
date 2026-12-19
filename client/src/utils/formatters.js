/**
 * @file utils/formatters.js
 * @description Shared formatting utilities for dates, currency, status labels, and clinic records.
 */

import dayjs from 'dayjs';

/**
 * Format a date string into a human-readable date.
 * @param {string|Date} date
 * @param {string} [format='DD MMM YYYY'] - dayjs format string
 * @returns {string}
 */
export function formatDate(date, format = 'DD MMM YYYY') {
  if (!date) return '—';
  return dayjs(date).format(format);
}

/**
 * Format a date-time string.
 * @param {string|Date} date
 * @returns {string}
 */
export function formatDateTime(date) {
  if (!date) return '—';
  return dayjs(date).format('DD MMM YYYY · HH:mm');
}

/**
 * Format a number as Egyptian Pounds (EGP).
 * @param {number} amount
 * @returns {string} e.g. "EGP 350.00"
 */
export function formatCurrency(amount) {
  if (amount === null || amount === undefined) return 'EGP 0.00';
  return `EGP ${Number(amount).toLocaleString('en-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Returns Tailwind CSS classes for a patient status badge.
 * @param {string} status
 * @returns {string} Tailwind class string
 */
export function getStatusColor(status) {
  const colors = {
    booked:            'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
    checked_in:        'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
    in_triage:         'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/40 dark:text-yellow-300',
    ready_for_doctor:  'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300',
    in_consultation:   'bg-primary-100 text-primary-700 dark:bg-primary-900/40 dark:text-primary-300',
    completed:         'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300',
    cancelled:         'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
  };
  return colors[status] || 'bg-gray-100 text-gray-600';
}

/**
 * Returns a human-readable label for a visit status.
 * @param {string} status
 * @returns {string}
 */
export function getStatusLabel(status) {
  const labels = {
    booked:            'Booked',
    checked_in:        'Checked In',
    in_triage:         'Initial Examination',
    ready_for_doctor:  'Ready for Doctor',
    in_consultation:   'In Consultation',
    completed:         'Completed',
    cancelled:         'Cancelled',
  };
  return labels[status] || status;
}

/**
 * Returns human-readable label for visit type.
 * @param {string} type
 * @returns {string}
 */
export function getVisitTypeLabel(type) {
  const labels = {
    new_consultation: 'New Consultation',
    follow_up:        'Follow-up',
    pregnancy_check:  'Pregnancy Check',
    ultrasound_only:  'Ultrasound Only',
  };
  return labels[type] || type;
}

/**
 * Returns Tailwind color classes for a visit type badge.
 * @param {string} type
 * @returns {string}
 */
export function getVisitTypeColor(type) {
  const colors = {
    new_consultation: 'bg-primary-100 text-primary-700',
    follow_up:        'bg-blue-100 text-blue-700',
    pregnancy_check:  'bg-pink-100 text-pink-700',
    ultrasound_only:  'bg-purple-100 text-purple-700',
  };
  return colors[type] || 'bg-gray-100 text-gray-600';
}

/**
 * Calculate age from date of birth.
 * @param {string|Date} dob
 * @returns {number|null}
 */
export function calculateAge(dob) {
  if (!dob) return null;
  return dayjs().diff(dayjs(dob), 'year');
}

/**
 * Format gestational age from weeks and days.
 * @param {number} weeks
 * @param {number} days
 * @returns {string}
 */
export function formatGestAge(weeks, days) {
  if (weeks === null || weeks === undefined) return '—';
  return `${weeks}w + ${days || 0}d`;
}
