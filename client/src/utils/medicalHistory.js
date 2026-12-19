const MEDICAL_HISTORY_FIELDS = [
  ['past_surgeries', 'Past Surgeries'],
  ['chronic_conditions', 'Chronic Conditions'],
  ['allergies', 'Allergies'],
  ['current_medications', 'Current Medications'],
];

export function getMedicalHistoryEntries(visit, t = (value) => value) {
  return MEDICAL_HISTORY_FIELDS
    .map(([field, label]) => ({ field, label: t(label), value: String(visit?.[field] ?? '').trim() }))
    .filter(({ value }) => value.length > 0);
}

export function formatMedicalHistory(visit, t = (value) => value) {
  return getMedicalHistoryEntries(visit, t)
    .map(({ label, value }) => `${label}: ${value}`)
    .join('\n');
}
