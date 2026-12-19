export const STANDARD_ASSISTANT_LAB_TESTS = [
  'Hb', 'PLT', 'WBC', 'Ferritin', 'Blood Group', 'Urine Analysis',
  'HbA1c', 'RBG', 'FBS', 'H1', 'H2', 'TSH', 'PRL', 'D-Dimer',
  'AMH', 'FSH', 'LH', 'HIV', 'HBsAg', 'HCV', 'Semen',
];

export const DEFAULT_ASSISTANT_LAB_TESTS = [...STANDARD_ASSISTANT_LAB_TESTS];
export const BLOOD_GROUP_OPTIONS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
export const QUALITATIVE_ASSISTANT_LAB_TESTS = new Set(['HIV', 'HBsAg', 'HCV', 'HBSAG']);

const STANDARD_LAB_NAME_LOOKUP = new Map(
  STANDARD_ASSISTANT_LAB_TESTS.map((test) => [test.toLocaleLowerCase('en'), test])
);

export function canonicalAssistantLabName(value) {
  const name = String(value || '').normalize('NFKC').trim().replace(/\s+/g, ' ');
  const key = name.toLocaleLowerCase('en');
  if (key === 'hp' || key === 'hb') return 'Hb';
  if (key === 'rbs' || key === 'rbg') return 'RBG';
  if (key === 'blood_group' || key === 'bloodgroup') return 'Blood Group';
  return STANDARD_LAB_NAME_LOOKUP.get(key) || name;
}

export function orderAssistantLabTests(tests) {
  const uniqueTests = [...new Set((Array.isArray(tests) ? tests : [])
    .filter((test) => typeof test === 'string' && test.trim())
    .map(canonicalAssistantLabName))];
  const order = new Map(STANDARD_ASSISTANT_LAB_TESTS.map((test, index) => [test.toLocaleLowerCase(), index]));
  return uniqueTests.sort((left, right) => {
    const leftOrder = order.get(left.toLocaleLowerCase());
    const rightOrder = order.get(right.toLocaleLowerCase());
    if (leftOrder !== undefined && rightOrder !== undefined) return leftOrder - rightOrder;
    if (leftOrder !== undefined) return -1;
    if (rightOrder !== undefined) return 1;
    return 0;
  });
}

const POSITIVE_VALUES = new Set(['positive', 'pos', 'موجب', 'ايجابي', 'إيجابي']);
const NEGATIVE_VALUES = new Set(['negative', 'neg', 'سالب', 'سلبي']);

export function formatLabResult(value) {
  const result = String(value ?? '').trim();
  const normalized = result.toLocaleLowerCase('ar');
  if (POSITIVE_VALUES.has(normalized)) return 'Positive';
  if (NEGATIVE_VALUES.has(normalized)) return 'Negative';
  return result;
}

export function getLabResultsWithDates(visit) {
  const results = visit?.lab_results && typeof visit.lab_results === 'object' && !Array.isArray(visit.lab_results)
    ? visit.lab_results : {};
  const dates = visit?.lab_result_dates && typeof visit.lab_result_dates === 'object' && !Array.isArray(visit.lab_result_dates)
    ? visit.lab_result_dates : {};
  const normalizeName = (name) => canonicalAssistantLabName(name).toLocaleLowerCase();
  const entries = new Map();

  const canonicalFirst = (entries) => entries.sort(([left], [right]) => {
    const leftCanonical = canonicalAssistantLabName(left).toLocaleLowerCase() === String(left).normalize('NFKC').trim().toLocaleLowerCase();
    const rightCanonical = canonicalAssistantLabName(right).toLocaleLowerCase() === String(right).normalize('NFKC').trim().toLocaleLowerCase();
    return Number(rightCanonical) - Number(leftCanonical);
  });

  for (const [name, value] of canonicalFirst(Object.entries(results))) {
    const key = normalizeName(name);
    if (!key) continue;
    const current = entries.get(key) || { name: canonicalAssistantLabName(name), result: '', date: '' };
    const result = String(value ?? '').trim();
    if (!current.result && result) current.result = result;
    entries.set(key, current);
  }

  for (const [name, value] of canonicalFirst(Object.entries(dates))) {
    const key = normalizeName(name);
    if (!key) continue;
    const current = entries.get(key) || { name: canonicalAssistantLabName(name), result: '', date: '' };
    const date = String(value ?? '').trim();
    if (!current.date && date) current.date = date;
    entries.set(key, current);
  }

  return [...entries.values()]
    .map(({ name, result, date }) => [name, result, date])
    .filter(([, result, date]) => result || date);
}

export function parseSemenResult(value) {
  const result = String(value ?? '').trim();
  const match = result.match(/^(.*?)\s*\(\s*(.*?)\s*\+\s*(.*?)\s*\)\s*$/);
  return match
    ? { main: match[1].trim(), first: match[2].trim(), second: match[3].trim() }
    : { main: result, first: '', second: '' };
}

export function formatSemenResult(main, first, second) {
  const primary = String(main ?? '').trim();
  const componentA = String(first ?? '').trim();
  const componentB = String(second ?? '').trim();
  const hasComponents = componentA || componentB;
  return [primary, hasComponents ? `(${componentA} + ${componentB})` : ''].filter(Boolean).join(' ');
}
