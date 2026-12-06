'use strict';

const CLINIC_FEATURES = Object.freeze([
  'patients',
  'appointments',
  'triage',
  'consultations',
  'prescriptions',
  'uploads',
  'financial',
  'drugs',
  'templates',
  'team_management',
  'billing',
]);

const FEATURE_DEPENDENCIES = Object.freeze({
  appointments: ['patients'],
  triage: ['patients', 'appointments'],
  consultations: ['patients', 'triage'],
  prescriptions: ['consultations'],
  uploads: ['consultations'],
});

function normalizeFeatures(features) {
  if (!Array.isArray(features)) return null;
  const unique = [...new Set(features)];
  if (unique.some(feature => !CLINIC_FEATURES.includes(feature))) return null;
  const enabled = new Set(unique);
  for (const [feature, dependencies] of Object.entries(FEATURE_DEPENDENCIES)) {
    if (enabled.has(feature) && dependencies.some(dependency => !enabled.has(dependency))) {
      return { error: `${feature} requires ${dependencies.filter(dependency => !enabled.has(dependency)).join(', ')} to remain enabled.` };
    }
  }
  return unique;
}

function parseFeatures(value) {
  try {
    const parsed = JSON.parse(value || 'null');
    const normalized = normalizeFeatures(parsed);
    return Array.isArray(normalized) ? normalized : [];
  } catch {
    return [];
  }
}

module.exports = { CLINIC_FEATURES, normalizeFeatures, parseFeatures };
