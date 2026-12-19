export const CLINIC_FEATURES = [
  { id: 'patients', label: 'Patient records', description: 'Patient registry, files, and history' },
  { id: 'appointments', label: 'Appointments', description: 'Booking, check-in, and reception queue' },
  { id: 'triage', label: 'Initial Examination', description: 'Vitals and assistant doctor workflow' },
  { id: 'consultations', label: 'Consultations', description: 'Doctor notes and visit completion' },
  { id: 'prescriptions', label: 'Prescriptions', description: 'Prescription creation and printing' },
  { id: 'uploads', label: 'Ultrasound files', description: 'Secure upload and access to visit files' },
  { id: 'financial', label: 'Financial', description: 'Payments, refunds, and shift reports' },
  { id: 'drugs', label: 'Drug catalogue', description: 'Medication catalogue and clinic favorites' },
  { id: 'templates', label: 'Clinical templates', description: 'Reusable consultation and report templates' },
  { id: 'team_management', label: 'Team accounts', description: 'Add, edit, disable accounts, and reset passwords' },
  { id: 'billing', label: 'Plan and usage', description: 'Subscription, plan, and clinic usage' },
  { id: 'clinic_printing', label: 'Custom clinic printing', description: 'Clinic prescription and report designs' },
  { id: 'assistant_lab_customization', label: 'Assistant lab customization', description: 'Customize tests shown on assistant forms' },
  { id: 'structured_obgyn_prescription', label: 'Structured OB/GYN prescription', description: 'Structured ultrasound and OB/GYN prescription fields' },
  { id: 'daily_summary', label: 'Daily summary', description: 'Main-doctor daily clinic summary' },
];

export const CLINIC_FEATURE_DEPENDENCIES = {
  appointments: ['patients'],
  triage: ['patients', 'appointments'],
  consultations: ['patients', 'triage'],
  prescriptions: ['consultations'],
  uploads: ['consultations'],
  assistant_lab_customization: ['triage'],
  structured_obgyn_prescription: ['consultations', 'prescriptions'],
  daily_summary: ['appointments', 'consultations'],
};

const PLAN_ONLY_FEATURES = new Set(['clinic_printing', 'assistant_lab_customization', 'structured_obgyn_prescription', 'daily_summary']);
export const CLINIC_CORE_FEATURES = CLINIC_FEATURES.filter((feature) => !PLAN_ONLY_FEATURES.has(feature.id));
