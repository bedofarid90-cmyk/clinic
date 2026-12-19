const GYN_FINDING_LABELS = {
  PCO: 'PCO',
  left_ovary: 'Left Ovary (L.O.)',
  right_ovary: 'Right Ovary (R.O.)',
  myoma: 'Myoma',
  other: 'Other',
};

const OVARIAN_FINDINGS = new Set(['left_ovary', 'right_ovary']);

export function formatGynFindings(data, t = (value) => value) {
  return (data?.gyn_findings || []).map((finding) => {
    const label = t(GYN_FINDING_LABELS[finding] || finding);
    const value = OVARIAN_FINDINGS.has(finding) ? String(data?.gyn_values?.[finding] ?? '').trim() : '';
    return value ? `${label}: ${value}` : label;
  }).join(' · ');
}
