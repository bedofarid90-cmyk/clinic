'use strict';

/**
 * Exact integer minor-unit (piasters/cents) helpers to avoid IEEE-754 float drift
 * without breaking the existing SQLite REAL storage or JSON API contract.
 */
const SCALE = 100;

function toMinorUnits(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * SCALE);
}

function fromMinorUnits(minor) {
  return Math.round(minor) / SCALE;
}

function roundMoney(value) {
  return fromMinorUnits(toMinorUnits(value));
}

function subtractMoney(a, b) {
  return fromMinorUnits(toMinorUnits(a) - toMinorUnits(b));
}

module.exports = { toMinorUnits, fromMinorUnits, roundMoney, subtractMoney };
