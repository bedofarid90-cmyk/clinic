export const STANDARD_ASSISTANT_LAB_TESTS = [
  'HB', 'TSH', 'PRL', 'D-Dimer', 'HbA1c', 'RBS', 'PLT', 'FBS',
  'Urine Analysis', 'Ferritin', 'Blood Group', 'HIV', 'HBsAg',
];

export const DEFAULT_ASSISTANT_LAB_TESTS = [...STANDARD_ASSISTANT_LAB_TESTS];
export const BLOOD_GROUP_OPTIONS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
export const QUALITATIVE_ASSISTANT_LAB_TESTS = new Set(['HIV', 'HBsAg']);

const POSITIVE_VALUES = new Set(['positive', 'pos', 'موجب', 'ايجابي', 'إيجابي']);
const NEGATIVE_VALUES = new Set(['negative', 'neg', 'سالب', 'سلبي']);

export function formatLabResult(value) {
  const result = String(value ?? '').trim();
  const normalized = result.toLocaleLowerCase('ar');
  if (POSITIVE_VALUES.has(normalized)) return 'Positive';
  if (NEGATIVE_VALUES.has(normalized)) return 'Negative';
  return result;
}
