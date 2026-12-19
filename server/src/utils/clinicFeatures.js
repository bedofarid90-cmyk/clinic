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
  'clinic_printing',
  'assistant_lab_customization',
  'structured_obgyn_prescription',
  'daily_summary',
]);

const PLAN_ONLY_FEATURES = new Set(['clinic_printing', 'assistant_lab_customization', 'structured_obgyn_prescription', 'daily_summary']);
const CLINIC_CORE_FEATURES = Object.freeze(CLINIC_FEATURES.filter((feature) => !PLAN_ONLY_FEATURES.has(feature)));
const REQUIRED_WORKFLOW_FEATURES = Object.freeze(['patients', 'appointments', 'triage', 'consultations']);

const FEATURE_DEPENDENCIES = Object.freeze({
  appointments: ['patients'],
  triage: ['patients', 'appointments'],
  consultations: ['patients', 'triage'],
  prescriptions: ['consultations'],
  uploads: ['consultations'],
  assistant_lab_customization: ['triage'],
  structured_obgyn_prescription: ['consultations', 'prescriptions'],
  daily_summary: ['appointments', 'consultations'],
});

function normalizeFeatures(features) {
  if (!Array.isArray(features)) return null;
  const unique = [...new Set(features)];
  if (unique.some(feature => !CLINIC_FEATURES.includes(feature))) return null;
  const enabled = new Set(unique);
  const missingWorkflow = REQUIRED_WORKFLOW_FEATURES.filter((feature) => !enabled.has(feature));
  if (missingWorkflow.length) {
    return { error: `All clinic plans must include the core visit workflow: ${REQUIRED_WORKFLOW_FEATURES.join(', ')}.` };
  }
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

module.exports = { CLINIC_FEATURES, CLINIC_CORE_FEATURES, REQUIRED_WORKFLOW_FEATURES, normalizeFeatures, parseFeatures };
