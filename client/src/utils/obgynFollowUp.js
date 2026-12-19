import dayjs from 'dayjs';

function hasValue(value) {
  return value !== undefined && value !== null && String(value).trim() !== '';
}

export function resolveFetusSexSymbol(data) {
  if (!data || typeof data !== 'object') return '';
  const maleCount = Number(data.male_fetuses) || 0;
  const femaleCount = Number(data.female_fetuses) || 0;
  if (maleCount > 0 && femaleCount > 0) return '♂ ♀';
  const raw = data.fetus_sex === '' ? null : (data.fetus_sex || (maleCount > 0 ? 'male' : femaleCount > 0 ? 'female' : null));
  if (raw === 'male') return '♂';
  if (raw === 'female') return '♀';
  return '';
}

export function hasObgynFollowUpData(data) {
  if (!data || typeof data !== 'object') return false;

  const measurements = data.measurements || {};
  const hasMeasurements = Object.entries(measurements).some(([key, value]) =>
    !key.endsWith('_week') && hasValue(value)
  );
  const hasFetusCount = Number(data.male_fetuses) > 0 || Number(data.female_fetuses) > 0;
  const hasUltrasoundOptions = Object.values(data.ultrasound_options || {}).some((option) => option?.selected);
  const hasGynFindings = Array.isArray(data.gyn_findings) && data.gyn_findings.length > 0;
  const hasGynValues = Object.values(data.gyn_values || {}).some(hasValue);

  return Boolean(
    hasMeasurements || hasFetusCount || hasValue(data.fetus_sex) || hasUltrasoundOptions ||
    hasGynFindings || hasGynValues || hasValue(data.gyn_notes) ||
    hasValue(data.ultrasound_notes) || hasValue(data.report_text)
  );
}

function isEarlierVisit(entry, currentVisit) {
  const entryDate = dayjs(entry?.visit_date);
  const currentDate = dayjs(currentVisit?.visit_date);
  if (!entryDate.isValid() || !currentDate.isValid()) return false;
  if (entryDate.isBefore(currentDate)) return true;
  return entryDate.isSame(currentDate) && Number(entry?.id) < Number(currentVisit?.id);
}

export function getLatestPreviousObgynData(history = [], currentVisit) {
  if (!Array.isArray(history) || !currentVisit) return null;

  const previousVisits = history
    .filter((entry) => isEarlierVisit(entry, currentVisit))
    .sort((a, b) => {
      const dateDifference = dayjs(b.visit_date).valueOf() - dayjs(a.visit_date).valueOf();
      return dateDifference || Number(b.id) - Number(a.id);
    });

  for (const entry of previousVisits) {
    const data = (entry.consultations || []).find((consultation) => hasObgynFollowUpData(consultation.obgyn_data))?.obgyn_data;
    if (data) return data;
  }
  return null;
}
