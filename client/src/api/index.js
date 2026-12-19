/**
 * @fileoverview Centralized API surface for the Ob/Gyn Clinic SaaS Platform.
 * Every endpoint and HTTP method matches the backend Express routes exactly.
 */

import client from './client';

export const auth = {
  login: (credentials) =>
    client.post('/auth/login', credentials).then((r) => r.data),
  logout: () =>
    client.post('/auth/logout').then((r) => r.data),
  getMe: () =>
    client.get('/auth/me').then((r) => r.data),
};

export const saas = {
  getPlans: () =>
    client.get('/saas/plans').then((r) => r.data),
  register: (payload) =>
    client.post('/saas/register', payload).then((r) => r.data),
};

export const clinic = {
  getProfile: () =>
    client.get('/clinic/profile').then((r) => r.data),
  updateProfile: (payload) =>
    client.put('/clinic/profile', payload).then((r) => r.data),
  updateAssistantLabs: (tests) =>
    client.put('/clinic/assistant-labs', { tests }).then((r) => r.data),
  updateTriageSettings: (settings) =>
    client.put('/clinic/triage-settings', settings).then((r) => r.data),
  updatePatientDeleteAccess: (allowed_user_ids) =>
    client.put('/clinic/patient-delete-access', { allowed_user_ids }).then((r) => r.data),
  getPrintTemplate: (kind) =>
    client.get(`/clinic/templates/${kind}`, { responseType: 'blob' }).then((r) => r.data),
  uploadPrintTemplate: (kind, formData) =>
    client.put(`/clinic/templates/${kind}`, formData, { headers: { 'Content-Type': undefined } }).then((r) => r.data),
  savePrintTemplateLayout: (kind, layout) =>
    client.put(`/clinic/templates/${kind}/layout`, { layout }).then((r) => r.data),
  deletePrintTemplate: (kind) =>
    client.delete(`/clinic/templates/${kind}`).then((r) => r.data),
  getUsage: () =>
    client.get('/clinic/usage').then((r) => r.data),
  upgradeSubscription: (planId) =>
    client.post('/clinic/subscription/upgrade', { plan_id: planId }).then((r) => r.data),
  getStaff: () =>
    client.get('/clinic/staff').then((r) => r.data),
  createStaff: (payload) =>
    client.post('/clinic/staff', payload).then((r) => r.data),
  updateStaff: (id, payload) =>
    client.put(`/clinic/staff/${id}`, payload).then((r) => r.data),
  removeStaff: (id) =>
    client.delete(`/clinic/staff/${id}`).then((r) => r.data),
};

export const superAdmin = {
  getOverview: () =>
    client.get('/super-admin/overview').then((r) => r.data),
  getClinics: () =>
    client.get('/super-admin/clinics').then((r) => r.data),
  updateClinic: (id, payload) =>
    client.patch(`/super-admin/clinics/${id}`, payload).then((r) => r.data),
  getPlans: () => client.get('/super-admin/plans').then((r) => r.data),
  createPlan: (payload) => client.post('/super-admin/plans', payload).then((r) => r.data),
  updatePlan: (id, payload) => client.put(`/super-admin/plans/${id}`, payload).then((r) => r.data),
  getUpdates: () => client.get('/super-admin/updates').then((r) => r.data),
  publishUpdate: (payload) => client.post('/super-admin/updates', payload).then((r) => r.data),
};

export const platformUpdates = {
  getLatest: () => client.get('/platform-updates/latest').then((r) => r.data),
};

export const activity = {
  getMine: (date) => client.get('/activity/mine', { params: { date } }).then((r) => r.data),
  getDailySummary: (date) => client.get('/activity/daily-summary', { params: { date } }).then((r) => r.data),
};

export const patients = {
  getAll: (params) =>
    client.get('/patients', { params }).then((r) => r.data),
  getById: (id) =>
    client.get(`/patients/${id}`).then((r) => r.data),
  create: (payload) =>
    client.post('/patients', payload).then((r) => r.data),
  update: (id, payload) =>
    client.put(`/patients/${id}`, payload).then((r) => r.data),
  delete: (id) =>
    client.delete(`/patients/${id}`).then((r) => r.data),
  getVisitHistory: (id, params) =>
    client.get(`/patients/${id}/visits`, { params }).then((r) => r.data),
};

export const appointments = {
  getAll: (params) =>
    client.get('/appointments', { params }).then((r) => r.data),
  getToday: () =>
    client.get('/appointments/today').then((r) => r.data),
  create: (payload) =>
    client.post('/appointments', payload).then((r) => r.data),
  ensureVisit: (id) =>
    client.post(`/appointments/${id}/ensure-visit`).then((r) => r.data),
  updateStatus: (id, status) =>
    client.put(`/appointments/${id}/status`, { status }).then((r) => r.data),
  updateVisitType: (id, visit_type) =>
    client.put(`/appointments/${id}/visit-type`, { visit_type }).then((r) => r.data),
  getQueue: () =>
    client.get('/appointments/queue').then((r) => r.data),
  cancel: (id) =>
    client.delete(`/appointments/${id}`).then((r) => r.data),
};

export const visits = {
  getById: (id) =>
    client.get(`/visits/${id}`).then((r) => r.data),
  acquireTriageLock: (visitId, lockToken) =>
    client.post(`/visits/${visitId}/triage-lock`, { lock_token: lockToken }).then((r) => r.data),
  releaseTriageLock: (visitId, lockToken) =>
    client.delete(`/visits/${visitId}/triage-lock`, { data: { lock_token: lockToken } }).then((r) => r.data),
  saveTriage: (visitId, triageData) =>
    client.put(`/visits/${visitId}/triage`, triageData).then((r) => r.data),
  getTriageQueue: () =>
    client.get('/visits/queue/triage').then((r) => r.data),
  getDoctorQueue: () =>
    client.get('/visits/queue/doctor').then((r) => r.data),
  getTodayQueue: () =>
    client.get('/visits/queue/today').then((r) => r.data),
};

export const consultations = {
  create: (payload) =>
    client.post('/consultations', payload).then((r) => r.data),
  update: (id, payload) =>
    client.put(`/consultations/${id}`, payload).then((r) => r.data),
  complete: (id) =>
    client.post(`/consultations/${id}/complete`).then((r) => r.data),
  getById: (id) =>
    client.get(`/consultations/${id}`).then((r) => r.data),
};

export const prescriptions = {
  create: (payload) =>
    client.post('/prescriptions', payload).then((r) => r.data),
  update: (id, payload) =>
    client.put(`/prescriptions/${id}`, payload).then((r) => r.data),
  getById: (id) =>
    client.get(`/prescriptions/${id}`).then((r) => r.data),
  getPatientHistory: (patientId, params) =>
    client.get(`/prescriptions/patient/${patientId}`, { params }).then((r) => r.data),
  markPrinted: (id) =>
    client.put(`/prescriptions/${id}/mark-printed`).then((r) => r.data),
  getTemplates: () => client.get('/prescriptions/templates').then((r) => r.data),
  createTemplate: (payload) => client.post('/prescriptions/templates', payload).then((r) => r.data),
  updateTemplate: (id, payload) => client.put(`/prescriptions/templates/${id}`, payload).then((r) => r.data),
  deleteTemplate: (id) => client.delete(`/prescriptions/templates/${id}`).then((r) => r.data),
};

export const drugs = {
  getAll: (params) =>
    client.get('/drugs', { params }).then((r) => r.data),
  search: (search, options = {}) =>
    client.get('/drugs', { params: { search, ...options } }).then((r) => r.data),
  getFavorites: () =>
    client.get('/drugs/favorites').then((r) => r.data),
  getCategories: () =>
    client.get('/drugs/categories').then((r) => r.data),
  toggleFavorite: (drugId) =>
    client.put(`/drugs/${drugId}/favorite`).then((r) => r.data),
  create: (payload) =>
    client.post('/drugs', payload).then((r) => r.data),
  update: (drugId, payload) =>
    client.put(`/drugs/${drugId}`, payload).then((r) => r.data),
  saveRegimen: (drugId, payload) => client.put(`/drugs/${drugId}/regimen`, payload).then((r) => r.data),
  getAlternatives: (drugId) => client.get(`/drugs/${drugId}/alternatives`).then((r) => r.data),
  importBulk: (drugs) => client.post('/drugs/bulk', { drugs }).then((r) => r.data),
};

export const financial = {
  record: (payload) =>
    client.post('/financial/record', payload).then((r) => r.data),
  getRefundablePayments: (patientId) =>
    client.get(`/financial/refundable/${patientId}`).then((r) => r.data),
  getDailyReport: (date) =>
    client.get('/financial/report/daily', { params: date ? { date } : {} }).then((r) => r.data),
  getWeeklyReport: (week) =>
    client.get('/financial/report/weekly', { params: week ? { week } : {} }).then((r) => r.data),
  getMonthlyReport: (month) =>
    client.get('/financial/report/monthly', { params: month ? { month } : {} }).then((r) => r.data),
  getShiftEndReport: (date) =>
    client.get('/financial/report/shift-end', { params: date ? { date } : {} }).then((r) => r.data),
};

export const templates = {
  getAll: (params) =>
    client.get('/templates', { params }).then((r) => r.data),
  getHidden: () =>
    client.get('/templates/hidden').then((r) => r.data),
  create: (payload) =>
    client.post('/templates', payload).then((r) => r.data),
  copy: (id) =>
    client.post(`/templates/${id}/copy`).then((r) => r.data),
  hide: (id) =>
    client.post(`/templates/${id}/hide`).then((r) => r.data),
  restore: (id) =>
    client.post(`/templates/${id}/restore`).then((r) => r.data),
  update: (id, payload) =>
    client.put(`/templates/${id}`, payload).then((r) => r.data),
  delete: (id) =>
    client.delete(`/templates/${id}`).then((r) => r.data),
};

export const uploads = {
  uploadUltrasound: (formData) =>
    client
      .post('/uploads/ultrasound', formData, {
        headers: { 'Content-Type': undefined },
      })
      .then((r) => r.data),
  getFile: (id) => client.get(`/uploads/${id}`, { responseType: 'blob' }).then((r) => r.data),
  delete: (id) =>
    client.delete(`/uploads/${id}`).then((r) => r.data),
};

const api = {
  auth,
  saas,
  clinic,
  superAdmin,
  platformUpdates,
  activity,
  patients,
  appointments,
  visits,
  consultations,
  prescriptions,
  drugs,
  financial,
  templates,
  uploads,
};

export default api;
export { api };
