'use strict';

const DEFAULT_ASSISTANT_LAB_TESTS = [
  'Hb', 'PLT', 'WBC', 'Ferritin', 'Blood Group', 'Urine Analysis',
  'HbA1c', 'RBG', 'FBS', 'H1', 'H2', 'TSH', 'PRL', 'D-Dimer',
  'AMH', 'FSH', 'LH', 'HIV', 'HBsAg', 'HCV', 'Semen',
];
const LEGACY_DEFAULT_ASSISTANT_LAB_TESTS = [
  'HB', 'TSH', 'PRL', 'D-Dimer', 'HbA1c', 'RBS', 'PLT', 'FBS',
  'Urine Analysis', 'Ferritin', 'Blood Group', 'HIV', 'HBsAg',
];

const STANDARD_LAB_NAME_LOOKUP = new Map(
  DEFAULT_ASSISTANT_LAB_TESTS.map((test) => [test.toLocaleLowerCase('en'), test])
);

function canonicalAssistantLabName(value) {
  const name = String(value || '').normalize('NFKC').trim().replace(/\s+/g, ' ');
  const key = name.toLocaleLowerCase('en');
  if (key === 'hp' || key === 'hb') return 'Hb';
  if (key === 'rbs' || key === 'rbg') return 'RBG';
  if (key === 'blood_group' || key === 'bloodgroup') return 'Blood Group';
  return STANDARD_LAB_NAME_LOOKUP.get(key) || name;
}

function normalizeAssistantLabMap(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const entries = Object.entries(value).sort(([left], [right]) => {
    const leftCanonical = canonicalAssistantLabName(left).toLocaleLowerCase('en') === left.normalize('NFKC').trim().toLocaleLowerCase('en');
    const rightCanonical = canonicalAssistantLabName(right).toLocaleLowerCase('en') === right.normalize('NFKC').trim().toLocaleLowerCase('en');
    return Number(rightCanonical) - Number(leftCanonical);
  });
  const normalized = {};
  for (const [name, content] of entries) {
    const canonicalName = canonicalAssistantLabName(name);
    if (!Object.hasOwn(normalized, canonicalName) || (!normalized[canonicalName] && content)) {
      normalized[canonicalName] = content;
    }
  }
  return normalized;
}

function parseAssistantLabTests(value) {
  try {
    const tests = JSON.parse(value || 'null');
    if (Array.isArray(tests) && tests.every((test) => typeof test === 'string' && test.trim() && test.trim().length <= 60 && !/[\u0000-\u001f<>]/.test(test))) {
      const rawNormalized = [...new Set(tests.map((test) => test.trim()))];
      const rawNormalizedSet = rawNormalized.map((test) => test.toLocaleLowerCase()).sort();
      const legacyDefaultSet = [...LEGACY_DEFAULT_ASSISTANT_LAB_TESTS].map((test) => test.toLocaleLowerCase()).sort();
      if (rawNormalizedSet.length === legacyDefaultSet.length && rawNormalizedSet.every((test, index) => test === legacyDefaultSet[index])) {
        return [...DEFAULT_ASSISTANT_LAB_TESTS];
      }
      return [...new Set(rawNormalized.map(canonicalAssistantLabName))];
    }
  } catch { /* use safe clinic defaults for legacy or malformed settings */ }
  return [...DEFAULT_ASSISTANT_LAB_TESTS];
}

module.exports = { DEFAULT_ASSISTANT_LAB_TESTS, canonicalAssistantLabName, normalizeAssistantLabMap, parseAssistantLabTests };
