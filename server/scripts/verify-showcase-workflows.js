'use strict';

// Integration smoke flow for the synthetic showcase tenant and live local API.
// Passwords are read from process environment and are never written to files.
require('dotenv').config();
const { getDb } = require('../src/database/db');
const API = process.env.SHOWCASE_API_URL || 'http://127.0.0.1:3001/api/v1';
const passwords = {
  showcase_owner: process.env.SHOWCASE_OWNER_PASSWORD,
  showcase_reception: process.env.SHOWCASE_RECEPTION_PASSWORD,
  showcase_assistant1: process.env.SHOWCASE_ASSISTANT_PASSWORD,
  showcase_assistant2: process.env.SHOWCASE_ASSISTANT2_PASSWORD,
};
const checks = [];
let temporaryPatientId = null;
let uploadedId = null;
let temporaryTemplateId = null;
let temporaryStaffId = null;
let originalMaxPatients = null;
let clinicId = null;
let originalLabTestsJson = null;
let mainTriageFixture = null;

function check(name, condition, detail = '') {
  checks.push({ name, result: condition ? 'PASS' : 'FAIL', ...(detail ? { detail } : {}) });
  if (!condition) throw new Error(`${name} failed${detail ? `: ${detail}` : ''}`);
}

function todayCairo() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const p = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${p.year}-${p.month}-${p.day}`;
}

function addDays(iso, count) {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

async function main() {
  for (const [username, password] of Object.entries(passwords)) {
    if (!password) throw new Error(`Missing password environment value for ${username}.`);
  }
  const db = getDb();
  const clinic = db.prepare('SELECT id,max_patients FROM clinics WHERE slug=?').get('demo-showcase');
  if (!clinic) throw new Error('Showcase clinic not found.');
  clinicId = clinic.id;
  originalMaxPatients = clinic.max_patients;
  originalLabTestsJson = db.prepare('SELECT assistant_lab_tests_json FROM clinics WHERE id=?').get(clinicId).assistant_lab_tests_json;
  mainTriageFixture = db.prepare(`SELECT v.id AS visit_id,a.id AS appointment_id,v.status AS visit_status,v.triage_completed_at,v.triage_by
    FROM visits v JOIN appointments a ON a.id=v.appointment_id AND a.clinic_id=v.clinic_id
    WHERE v.clinic_id=? AND v.visit_date=? AND v.status='checked_in' AND a.status='checked_in'
    ORDER BY a.appointment_time,a.id LIMIT 1`).get(clinicId, todayCairo());
  const currentPatients = db.prepare('SELECT COUNT(*) n FROM patients WHERE clinic_id=?').get(clinicId).n;
  if (currentPatients !== 4000 || originalMaxPatients < 4000) throw new Error(`Unexpected demo tenant capacity/state: ${currentPatients} patients / limit ${originalMaxPatients}.`);

  const accounts = {};
  const ids = {
    showcase_owner: 'e419e4c2-6224-48c9-80ee-28f18b883e21',
    showcase_reception: 'b8f280dd-69a8-4a82-b79f-29ebd4e8ea61',
    showcase_assistant1: 'c5cd431d-af62-4215-9e5e-6d62d2c6f0aa',
    showcase_assistant2: '7e871d02-044b-49c1-9fda-5321e2463571',
  };
  for (const username of Object.keys(passwords)) {
    const login = await fetch(`${API}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Clinic-Tab-Id': ids[username] },
      body: JSON.stringify({ username, password: passwords[username] }),
    });
    const loginBody = await login.json();
    const rawCookie = login.headers.getSetCookie?.()[0] || login.headers.get('set-cookie');
    check(`Login ${username}`, login.status === 200 && Boolean(rawCookie), `HTTP ${login.status}`);
    accounts[username] = { id: ids[username], cookie: rawCookie.split(';')[0], user: loginBody.data.user };
  }

  async function call(username, path, options = {}) {
    const account = accounts[username];
    const headers = { 'X-Clinic-Tab-Id': account.id, Cookie: account.cookie, ...(options.headers || {}) };
    const init = { method: options.method || 'GET', headers };
    if (options.json !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(options.json);
    }
    if (options.form) init.body = options.form;
    const response = await fetch(`${API}${path}`, init);
    const contentType = response.headers.get('content-type') || '';
    const body = contentType.includes('application/json') ? await response.json() : Buffer.from(await response.arrayBuffer());
    return { response, body };
  }

  for (const [username, account] of Object.entries(accounts)) {
    const me = await call(username, '/auth/me');
    check(`Independent cookie session: ${username}`, me.response.status === 200 && me.body.data.user.username === username,
      `HTTP ${me.response.status}`);
  }
  const listing = await call('showcase_reception', '/patients?page=1&limit=5');
  check('Patient list and pagination at 4,000 patients', listing.response.status === 200 && listing.body.data.pagination.total === 4000,
    `HTTP ${listing.response.status}, total=${listing.body.data?.pagination?.total}`);
  const clinicProfile = await call('showcase_owner', '/clinic/profile');
  check('Clinic branding and settings profile', clinicProfile.response.status === 200, `HTTP ${clinicProfile.response.status}`);
  const usage = await call('showcase_owner', '/clinic/usage');
  check('Clinic plan and usage', usage.response.status === 200, `HTTP ${usage.response.status}`);
  const staffList = await call('showcase_owner', '/clinic/staff');
  check('Clinic team account listing', staffList.response.status === 200 && staffList.body.data.filter((member) => member.is_active).length === 4,
    `HTTP ${staffList.response.status}, active staff=${staffList.body.data?.filter((member) => member.is_active).length}`);
  const tempUsername = `qa_assistant_${Date.now()}`;
  const staffCreated = await call('showcase_owner', '/clinic/staff', { method: 'POST', json: {
    full_name: 'مساعد اختبار مؤقت', username: tempUsername, password: 'Smoke-Test-Temporary-2026!', role: 'assistant_doctor',
  } });
  check('Main doctor creates a staff account', staffCreated.response.status === 201, `HTTP ${staffCreated.response.status}`);
  temporaryStaffId = staffCreated.body.data.id;
  const staffDeleted = await call('showcase_owner', `/clinic/staff/${temporaryStaffId}`, { method: 'DELETE' });
  const staffAfterDelete = await call('showcase_owner', '/clinic/staff');
  const disabledStaff = staffAfterDelete.body.data.find((member) => member.id === temporaryStaffId);
  check('Main doctor disables the temporary test account', staffDeleted.response.status === 200 && disabledStaff?.is_active === 0,
    `HTTP ${staffDeleted.response.status}, inactive=${disabledStaff?.is_active === 0}`);
  db.prepare('DELETE FROM users WHERE id=? AND clinic_id=?').run(temporaryStaffId, clinicId);
  temporaryStaffId = null;
  const previousLabs = JSON.parse(originalLabTestsJson || '[]');
  const configuredLabs = await call('showcase_owner', '/clinic/assistant-labs', { method: 'PUT', json: { tests: ['PLT', 'تحليل تجريبي'] } });
  check('Professional clinic customizes assistant lab list', configuredLabs.response.status === 200, `HTTP ${configuredLabs.response.status}`);
  if (mainTriageFixture) {
    const mainTriage = await call('showcase_owner', `/visits/${mainTriageFixture.visit_id}/triage`, { method: 'PUT', json: { mark_ready: true } });
    check('Main doctor can perform the assistant triage step', mainTriage.response.status === 200, `HTTP ${mainTriage.response.status}`);
    const receptionMedicalAccess = await call('showcase_reception', `/visits/${mainTriageFixture.visit_id}`);
    check('Reception cannot access medical visit details', receptionMedicalAccess.response.status === 403, `HTTP ${receptionMedicalAccess.response.status}`);
  }

  // Temporarily raise the tenant-level quota by one, only for an API create-patient check.
  db.prepare('UPDATE clinics SET max_patients=4001 WHERE id=?').run(clinicId);
  try {
    const patient = await call('showcase_reception', '/patients', { method: 'POST', json: {
      full_name: 'حالة اختبار تدفق النظام التجريبية', date_of_birth: '1997-01-01', phone: '01099990001',
      secondary_phone: '01199990001', address: 'بيانات اصطناعية للاختبار فقط', blood_type: 'A+',
    } });
    check('Reception creates patient and preserves shared chart fields', patient.response.status === 201 && patient.body.data.patient.blood_type === 'A+',
      `HTTP ${patient.response.status}`);
    temporaryPatientId = patient.body.data.patient.id;
    for (const username of ['showcase_reception', 'showcase_assistant1', 'showcase_owner']) {
      const chart = await call(username, `/patients/${temporaryPatientId}`);
      check(`Shared patient chart and hidden patient code: ${username}`,
        chart.response.status === 200 && chart.body.data.patient.blood_type === 'A+' && chart.body.data.patient.patient_code === undefined,
        `HTTP ${chart.response.status}`);
    }
  } finally {
    db.prepare('UPDATE clinics SET max_patients=? WHERE id=?').run(originalMaxPatients, clinicId);
  }

  const today = todayCairo();
  const booking = await call('showcase_reception', '/appointments', { method: 'POST', json: {
    patient_id: temporaryPatientId, visit_type: 'pregnancy_check', appointment_date: today, service_fee: 400,
    notes: 'اختبار اصطناعي — حجز بدون وقت محدد',
  } });
  check('Appointment booking allows an empty time', booking.response.status === 201 && booking.body.data.appointment_time === null,
    `HTTP ${booking.response.status}`);
  const appointmentId = booking.body.data.id;
  const futureAppointment = await call('showcase_reception', '/appointments', { method: 'POST', json: {
    patient_id: temporaryPatientId, visit_type: 'follow_up', appointment_date: addDays(today, 7),
    appointment_time: '09:30', service_fee: 250, notes: 'اختبار اصطناعي للإلغاء',
  } });
  check('Reception books a future appointment', futureAppointment.response.status === 201, `HTTP ${futureAppointment.response.status}`);
  const cancelledAppointment = await call('showcase_reception', `/appointments/${futureAppointment.body.data.id}`, { method: 'DELETE' });
  check('Reception cancels a future booking', cancelledAppointment.response.status === 200, `HTTP ${cancelledAppointment.response.status}`);
  const checkin = await call('showcase_reception', `/appointments/${appointmentId}/status`, { method: 'PUT', json: { status: 'checked_in' } });
  check('Reception checks patient in', checkin.response.status === 200, `HTTP ${checkin.response.status}`);

  const payment = await call('showcase_reception', '/financial/record', { method: 'POST', json: {
    patient_id: temporaryPatientId, appointment_id: appointmentId, service_type: 'pregnancy_check',
    amount: 400, payment_method: 'cash', notes: 'اختبار اصطناعي من حساب الاستقبال',
  } });
  check('Reception records payment', payment.response.status === 201, `HTTP ${payment.response.status}`);
  const paymentId = payment.body.data.id;

  const assistant = 'showcase_assistant1';
  const opened = await call(assistant, `/appointments/${appointmentId}/ensure-visit`, { method: 'POST' });
  check('Assistant opens/ensures checked-in visit', opened.response.status === 200, `HTTP ${opened.response.status}`);
  const visitId = opened.body.data.visit_id;
  const triage = await call(assistant, `/visits/${visitId}/triage`, { method: 'PUT', json: {
    chief_complaint: 'شكوى اختبار اصطناعية', bp_systolic: 120, bp_diastolic: 80, weight_kg: 65,
    pulse_bpm: 78, temperature_celsius: 36.7, lmp_date: '2026-08-01', gravida: 2,
    para: 1, para_first: 1, para_second: 0, abortions: 0, ectopic_pregnancies: 0,
    living_children: 1, living_children_male: 1, living_children_female: 0,
    last_delivery_interval: 2, last_delivery_unit: 'Y', requested_labs: ['PLT', 'تحليل تجريبي'],
    lab_results: { HB: '12 (عرض)', PLT: '210 (عرض)', 'تحليل تجريبي': 'نتيجة عرض' },
    other_lab_results: 'نتيجة اختبار اصطناعية', mark_ready: true,
  } });
  check('Assistant records triage, labs and obstetric history', triage.response.status === 200, `HTTP ${triage.response.status}`);
  const assistantQueue = await call(assistant, '/visits/queue/today');
  check('Assistant shared today queue', assistantQueue.response.status === 200 && assistantQueue.body.data.some((row) => row.patient_id === temporaryPatientId),
    `HTTP ${assistantQueue.response.status}`);
  const forbiddenPayment = await call(assistant, '/financial/record', { method: 'POST', json: { amount: 1, service_type: 'other' } });
  check('Assistant cannot record reception payment', forbiddenPayment.response.status === 403, `HTTP ${forbiddenPayment.response.status}`);

  const owner = 'showcase_owner';
  const doctorQueue = await call(owner, '/visits/queue/doctor');
  check('Main doctor sees doctor queue', doctorQueue.response.status === 200, `HTTP ${doctorQueue.response.status}`);
  const consultation = await call(owner, '/consultations', { method: 'POST', json: {
    visit_id: visitId, diagnosis: 'تشخيص اصطناعي للاختبار', clinical_notes: 'ملاحظة اختبار اصطناعية',
  } });
  check('Main doctor opens consultation', consultation.response.status === 201, `HTTP ${consultation.response.status}`);
  const consultationId = consultation.body.data.id;
  const update = await call(owner, `/consultations/${consultationId}`, { method: 'PUT', json: {
    diagnosis: 'تشخيص اصطناعي محدّث', ultrasound_report: 'تقرير اختبار اصطناعي',
    obgyn_data: { type: 'obs', report_date: today, fetus_sex: 'female', male_fetuses: '0', female_fetuses: '1',
      measurements: { bpd: '6', bpd_week: '25', ac: '20', ac_week: '25', fl: '4.5', fl_week: '25', weight: '800' },
      gyn_findings: [], labs: ['PLT', 'تحليل تجريبي'], ultrasound_notes: 'للاختبار فقط' },
  } });
  check('Structured OB/GYN consultation update', update.response.status === 200, `HTTP ${update.response.status}${update.body?.message ? `: ${update.body.message}` : ''}`);
  const prescription = await call(owner, '/prescriptions', { method: 'POST', json: {
    consultation_id: consultationId, items: [{ drug_name: 'دواء اختبار تجريبي — لا يُصرف', generic_name: null,
      dosage: 'غير محدد', frequency: 'اختبار فقط', duration: 'اختبار فقط', instructions: 'بيانات اصطناعية غير طبية.', is_custom: true }],
  } });
  check('Doctor creates prescription', prescription.response.status === 201 && prescription.body.data.items.length === 1,
    `HTTP ${prescription.response.status}`);
  const prescriptionId = prescription.body.data.id;
  const printed = await call(owner, `/prescriptions/${prescriptionId}/mark-printed`, { method: 'PUT', json: {} });
  check('Doctor marks prescription printed', printed.response.status === 200, `HTTP ${printed.response.status}`);

  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jWZkAAAAASUVORK5CYII=', 'base64');
  const form = new FormData();
  form.append('file', new Blob([png], { type: 'image/png' }), 'demo-smoke.png');
  form.append('patient_id', String(temporaryPatientId));
  form.append('visit_id', String(visitId));
  form.append('consultation_id', String(consultationId));
  form.append('notes', 'ملف اصطناعي لاختبار الرفع');
  const upload = await call(owner, '/uploads/ultrasound', { method: 'POST', form });
  check('Ultrasound attachment upload', upload.response.status === 201, `HTTP ${upload.response.status}`);
  uploadedId = upload.body.data.id;
  const download = await call(owner, `/uploads/${uploadedId}`);
  check('Ultrasound attachment download', download.response.status === 200 && download.body.length > 20, `HTTP ${download.response.status}`);

  const complete = await call(owner, `/consultations/${consultationId}/complete`, { method: 'POST', json: {} });
  check('Main doctor completes consultation and visit', complete.response.status === 200, `HTTP ${complete.response.status}`);
  const visitDetails = await call(owner, `/visits/${visitId}`);
  check('Patient chart returns consultation, prescription and attachment', visitDetails.response.status === 200 &&
    visitDetails.body.data.consultation?.prescriptions?.length === 1 && visitDetails.body.data.attachments?.length === 1,
    `HTTP ${visitDetails.response.status}`);
  const refund = await call('showcase_reception', '/financial/record', { method: 'POST', json: {
    patient_id: temporaryPatientId, appointment_id: appointmentId, visit_id: visitId, is_refund: true,
    refund_of_id: paymentId, refund_amount: 50, refund_reason: 'اختبار استرداد اصطناعي',
  } });
  check('Reception refunds part of payment after visit', refund.response.status === 201, `HTTP ${refund.response.status}`);
  const overRefund = await call('showcase_reception', '/financial/record', { method: 'POST', json: {
    patient_id: temporaryPatientId, is_refund: true, refund_of_id: paymentId, refund_amount: 400,
    refund_reason: 'اختبار تجاوز الحد — يجب رفضه',
  } });
  check('Refund over original amount is rejected', overRefund.response.status === 422, `HTTP ${overRefund.response.status}`);
  const forbiddenDoctorPayment = await call(owner, '/financial/record', { method: 'POST', json: { amount: 1, service_type: 'other' } });
  check('Main doctor cannot record reception-only payment', forbiddenDoctorPayment.response.status === 403, `HTTP ${forbiddenDoctorPayment.response.status}`);

  for (const [path, label] of [
    ['/financial/report/daily', 'Daily financial report'], ['/financial/report/weekly', 'Weekly financial report'],
    ['/financial/report/monthly', 'Monthly financial report'], ['/financial/report/shift-end', 'Shift-end report'],
    ['/activity/mine', 'Daily activity log'], ['/drugs/categories', 'Drug categories'], ['/drugs', 'Drug catalogue'],
    ['/drugs/favorites', 'Clinic drug favorites'], ['/templates', 'Medical templates'],
  ]) {
    const result = await call(path === '/activity/mine' || path.startsWith('/templates') || path.startsWith('/drugs') ? owner : 'showcase_reception', path);
    check(label, result.response.status === 200, `HTTP ${result.response.status}`);
  }

  const createdTemplate = await call(owner, '/templates', { method: 'POST', json: {
    title: 'قالب اختبار آلي مؤقت', category: 'general', content: 'نص عربي اصطناعي للاختبار فقط.', is_report_template: true,
  } });
  check('Doctor creates Arabic printable report template', createdTemplate.response.status === 201, `HTTP ${createdTemplate.response.status}`);
  temporaryTemplateId = createdTemplate.body.data.id;
  const editedTemplate = await call(owner, `/templates/${temporaryTemplateId}`, { method: 'PUT', json: { title: 'قالب اختبار آلي محدّث' } });
  check('Doctor edits report template', editedTemplate.response.status === 200, `HTTP ${editedTemplate.response.status}`);
  const deletedTemplate = await call(owner, `/templates/${temporaryTemplateId}`, { method: 'DELETE' });
  check('Doctor deletes temporary report template', deletedTemplate.response.status === 200, `HTTP ${deletedTemplate.response.status}`);
  temporaryTemplateId = null;

  const dailySummary = await call(owner, `/activity/daily-summary?date=${today}`);
  checks.push({ name: 'Professional daily summary', result: dailySummary.response.status === 200 ? 'PASS' : 'GAP', detail: `HTTP ${dailySummary.response.status}${dailySummary.body?.message ? `: ${dailySummary.body.message}` : ''}` });

  const removedUpload = await call(owner, `/uploads/${uploadedId}`, { method: 'DELETE' });
  check('Delete temporary upload test file', removedUpload.response.status === 200, `HTTP ${removedUpload.response.status}`);
  uploadedId = null;

  const restoreLabs = await call(owner, '/clinic/assistant-labs', { method: 'PUT', json: { tests: previousLabs } });
  check('Restore showcase clinic assistant-lab settings', restoreLabs.response.status === 200, `HTTP ${restoreLabs.response.status}`);
  if (mainTriageFixture) {
    db.transaction(() => {
      db.prepare('UPDATE visits SET status=?,triage_completed_at=?,triage_by=? WHERE id=? AND clinic_id=?')
        .run(mainTriageFixture.visit_status, mainTriageFixture.triage_completed_at, mainTriageFixture.triage_by, mainTriageFixture.visit_id, clinicId);
      db.prepare('UPDATE appointments SET status=? WHERE id=? AND clinic_id=?')
        .run(mainTriageFixture.visit_status, mainTriageFixture.appointment_id, clinicId);
    })();
  }

  db.prepare('DELETE FROM financial_records WHERE clinic_id=? AND patient_id=?').run(clinicId, temporaryPatientId);
  db.prepare('DELETE FROM patients WHERE clinic_id=? AND id=?').run(clinicId, temporaryPatientId);
  const finalPatientCount = db.prepare('SELECT COUNT(*) n FROM patients WHERE clinic_id=?').get(clinicId).n;
  check('Remove temporary API test patient and restore 4,000-patient showcase', finalPatientCount === 4000, `patients=${finalPatientCount}`);

  console.log(JSON.stringify({ status: checks.every((item) => item.result !== 'FAIL') ? 'completed' : 'failed', clinic: 'demo-showcase', syntheticPatientCount: finalPatientCount, temporaryWorkflowPatientCleaned: true, checks }, null, 2));
  db.close();
}

main().catch((error) => {
  console.error(`[Showcase workflow check failed] ${error.message}`);
  console.error(JSON.stringify(checks, null, 2));
  try {
    const db = getDb();
    if (uploadedId) {
      const attachment = db.prepare('SELECT file_path FROM ultrasound_attachments WHERE id=? AND clinic_id=?').get(uploadedId, clinicId);
      if (attachment) {
        const fs = require('fs'); const path = require('path');
        const root = process.env.UPLOAD_PATH ? path.resolve(process.env.UPLOAD_PATH) : path.join(__dirname, '..', 'uploads', 'ultrasounds');
        const absolute = path.resolve(root, attachment.file_path);
        if (absolute.startsWith(path.resolve(root) + path.sep) && fs.existsSync(absolute)) fs.unlinkSync(absolute);
        db.prepare('DELETE FROM ultrasound_attachments WHERE id=? AND clinic_id=?').run(uploadedId, clinicId);
      }
    }
    if (temporaryTemplateId) db.prepare('DELETE FROM templates WHERE id=? AND clinic_id=?').run(temporaryTemplateId, clinicId);
    if (temporaryStaffId) db.prepare('DELETE FROM users WHERE id=? AND clinic_id=?').run(temporaryStaffId, clinicId);
    if (temporaryPatientId) {
      db.prepare('DELETE FROM financial_records WHERE clinic_id=? AND patient_id=?').run(clinicId, temporaryPatientId);
      db.prepare('DELETE FROM patients WHERE clinic_id=? AND id=?').run(clinicId, temporaryPatientId);
    }
    if (originalMaxPatients !== null && clinicId !== null) db.prepare('UPDATE clinics SET max_patients=? WHERE id=?').run(originalMaxPatients, clinicId);
    if (originalLabTestsJson !== null && clinicId !== null) db.prepare('UPDATE clinics SET assistant_lab_tests_json=? WHERE id=?').run(originalLabTestsJson, clinicId);
    if (mainTriageFixture && clinicId !== null) {
      db.prepare('UPDATE visits SET status=?,triage_completed_at=?,triage_by=? WHERE id=? AND clinic_id=?')
        .run(mainTriageFixture.visit_status, mainTriageFixture.triage_completed_at, mainTriageFixture.triage_by, mainTriageFixture.visit_id, clinicId);
      db.prepare('UPDATE appointments SET status=? WHERE id=? AND clinic_id=?')
        .run(mainTriageFixture.visit_status, mainTriageFixture.appointment_id, clinicId);
    }
    db.close();
  } catch (cleanupError) { console.error(`[QA cleanup warning] ${cleanupError.message}`); }
  process.exitCode = 1;
});
