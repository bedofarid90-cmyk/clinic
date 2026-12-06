'use strict';

// Creates a clearly labeled synthetic tenant for product demonstrations.
// Run from server/: node scripts/seed-showcase-clinic.js
require('dotenv').config();
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { getDb } = require('../src/database/db');

const SLUG = 'demo-showcase';
const CLINIC_NAME = 'عيادة العرض التجريبية — بيانات غير حقيقية';
const DEMO_NOTE = 'بيانات تجريبية للعرض فقط — لا تستخدم في رعاية أو قرارات طبية فعلية.';
const firstNames = ['مريم','سارة','نورهان','آية','منة','ملك','ندى','ياسمين','أسماء','إسراء','بسمة','دعاء','رحمة','سلمى','دينا','هبة','شيرين','أميرة','مي','رانيا'];
const familyNames = ['محمد','أحمد','محمود','علي','حسن'];
const districts = ['مدينة نصر','المعادي','مصر الجديدة','الدقي','الهرم','شبرا','العبور','الزقازيق','طنطا','المنصورة'];
const bloodTypes = ['A+','A-','B+','B-','AB+','AB-','O+','O-'];
const visitTypes = ['new_consultation','follow_up','pregnancy_check','ultrasound_only'];
const allowedStates = new Set(['checked_in','in_triage','ready_for_doctor','in_consultation','completed','booked','cancelled']);

function cairoToday() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const part = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${part.year}-${part.month}-${part.day}`;
}
function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function randomPassword() { return `Show-${crypto.randomBytes(12).toString('base64url')}!`; }
function timeFor(index) {
  const minutes = 9 * 60 + ((index * 7) % 25) * 15;
  return `${String(Math.floor(minutes / 60)).padStart(2,'0')}:${String(minutes % 60).padStart(2,'0')}`;
}
function statusFor(index) {
  if (index < 16) return { date: addDays(cairoToday(), -(index + 1) * 2), status: 'completed' };
  if (index < 22) return { date: cairoToday(), status: 'checked_in' };
  if (index < 28) return { date: cairoToday(), status: 'in_triage' };
  if (index < 34) return { date: cairoToday(), status: 'ready_for_doctor' };
  if (index < 36) return { date: cairoToday(), status: 'in_consultation' };
  if (index < 40) return { date: cairoToday(), status: 'completed' };
  if (index < 95) return { date: addDays(cairoToday(), 1 + ((index - 40) * 3) % 90), status: 'booked' };
  return { date: addDays(cairoToday(), 2 + ((index - 95) * 9)), status: 'cancelled' };
}

function main() {
  const db = getDb();
  if (db.prepare('SELECT id FROM clinics WHERE slug = ?').get(SLUG)) {
    throw new Error(`A clinic with slug "${SLUG}" already exists. Refusing to duplicate demo patients.`);
  }
  const plan = db.prepare('SELECT * FROM subscription_plans WHERE id = ? AND is_active = 1').get('pro');
  if (!plan) throw new Error('The Professional plan is unavailable; run the application migrations first.');
  const clinicEmail = 'demo.showcase.owner@example.invalid';
  if (db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(clinicEmail)) throw new Error('Demo owner email is already in use.');

  const accounts = [
    { username: 'showcase_owner', email: clinicEmail, role: 'main_doctor', name: 'د. مريم أحمد — مديرة العيادة', owner: 1 },
    { username: 'showcase_reception', email: 'demo.showcase.reception@example.invalid', role: 'receptionist', name: 'نورهان — الاستقبال', owner: 0 },
    { username: 'showcase_assistant1', email: 'demo.showcase.assistant1@example.invalid', role: 'assistant_doctor', name: 'د. سارة محمود — طبيبة مساعدة', owner: 0 },
    { username: 'showcase_assistant2', email: 'demo.showcase.assistant2@example.invalid', role: 'assistant_doctor', name: 'د. آية حسن — طبيبة مساعدة', owner: 0 },
  ].map((account) => ({ ...account, password: randomPassword() }));
  const today = cairoToday();
  const periodEnd = addDays(today, 365) + 'T23:59:59.000Z';
  const nowIso = new Date().toISOString();
  const ids = { clinicId: null, users: {}, patients: [], appointments: [], visits: [], consultations: [] };
  const insertUser = db.prepare(`INSERT INTO users (clinic_id,username,email,password_hash,role,full_name,is_owner,is_active)
    VALUES (?,?,?,?,?,?,?,1)`);
  const insertPatient = db.prepare(`INSERT INTO patients (clinic_id,patient_code,full_name,date_of_birth,age,phone,secondary_phone,address,
    emergency_contact_name,emergency_contact_phone,blood_type) VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
  const insertAppointment = db.prepare(`INSERT INTO appointments (clinic_id,patient_id,visit_type,appointment_date,appointment_time,service_fee,status,notes,booked_by)
    VALUES (?,?,?,?,?,?,?,?,?)`);
  const insertVisit = db.prepare(`INSERT INTO visits (clinic_id,appointment_id,patient_id,visit_date,status,checked_in_at,chief_complaint,
    bp_systolic,bp_diastolic,weight_kg,pulse_bpm,temperature_celsius,lmp_date,edd_date,gestational_age_weeks,gestational_age_days,
    gravida,para,abortions,living_children,past_surgeries,chronic_conditions,allergies,current_medications,triage_notes,last_delivery_date,
    lab_results_json,other_lab_results,triage_completed_at,triage_by)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const insertConsultation = db.prepare(`INSERT INTO consultations (clinic_id,visit_id,patient_id,diagnosis,clinical_notes,ultrasound_report,
    obgyn_data_json,follow_up_instructions,is_completed,completed_at,updated_at,doctor_id)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
  const insertPayment = db.prepare(`INSERT INTO financial_records (clinic_id,visit_id,appointment_id,patient_id,service_type,amount,payment_method,
    is_refund,refund_amount,refund_reason,refund_of_id,notes,recorded_by,recorded_at,recorded_local_date)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);

  const seed = db.transaction(() => {
    const clinicResult = db.prepare(`INSERT INTO clinics (name,slug,owner_name,email,phone,address,specialty,prescription_header,
      prescription_footer,report_header,report_footer,plan_id,subscription_status,trial_ends_at,current_period_end,max_users,max_patients,
      max_storage_mb,enabled_features_json,default_consultation_fee,default_followup_fee,default_ultrasound_fee,currency,timezone,is_active)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,'pro','active',NULL,?,?,?,?,?,450,250,350,'EGP','Africa/Cairo',1)`)
      .run(CLINIC_NAME, SLUG, accounts[0].name, clinicEmail, '01000000000', 'القاهرة — بيانات تجريبية',
        'Obstetrics & Gynecology', `${CLINIC_NAME} — نموذج عرض`, 'روشتة تجريبية غير صالحة للاستخدام الطبي',
        'تقرير طبي تجريبي — بيانات غير حقيقية', DEMO_NOTE, periodEnd, plan.max_users, plan.max_patients,
        plan.max_storage_mb, JSON.stringify(['patients','appointments','triage','consultations','prescriptions','uploads','financial','drugs','templates','team_management','billing']));
    ids.clinicId = Number(clinicResult.lastInsertRowid);

    for (const account of accounts) {
      const result = insertUser.run(ids.clinicId, account.username, account.email, bcrypt.hashSync(account.password, 12), account.role, account.name, account.owner);
      ids.users[account.username] = Number(result.lastInsertRowid);
    }
    const receptionistId = ids.users.showcase_reception;
    const assistants = [ids.users.showcase_assistant1, ids.users.showcase_assistant2];
    const mainDoctorId = ids.users.showcase_owner;

    for (let i = 0; i < 100; i += 1) {
      const age = 19 + (i % 39);
      const firstName = firstNames[i % firstNames.length];
      const family = familyNames[Math.floor(i / firstNames.length)];
      const name = `${firstName} ${family}`;
      const phone = `010${String(1000 + i).padStart(8,'0')}`;
      const patientResult = insertPatient.run(ids.clinicId, `DS-${String(i + 1).padStart(4,'0')}`, name,
        `${new Date(`${today}T00:00:00Z`).getUTCFullYear() - age}-01-01`, age, phone,
        `011${String(2000 + i).padStart(8,'0')}`, `${districts[i % districts.length]} — بيانات عرض`,
        `جهة اتصال تجريبية ${i + 1}`, `012${String(3000 + i).padStart(8,'0')}`, bloodTypes[i % bloodTypes.length]);
      const patientId = Number(patientResult.lastInsertRowid);
      ids.patients.push(patientId);
      const { date, status } = statusFor(i);
      if (!allowedStates.has(status)) throw new Error(`Unexpected status: ${status}`);
      const visitType = visitTypes[i % visitTypes.length];
      const fee = visitType === 'follow_up' ? 250 : visitType === 'ultrasound_only' ? 350 : 450;
      const time = timeFor(i);
      const apptResult = insertAppointment.run(ids.clinicId, patientId, visitType, date, time, fee, status,
        `DEMO: ${DEMO_NOTE}`, receptionistId);
      const appointmentId = Number(apptResult.lastInsertRowid);
      ids.appointments.push(appointmentId);

      if (status === 'booked' || status === 'cancelled') continue;
      const hasTriage = !['checked_in'].includes(status);
      const hasCompleteTriage = ['ready_for_doctor','in_consultation','completed'].includes(status);
      const visitTime = new Date(`${date}T${time}:00+02:00`).toISOString();
      const lmpDate = hasTriage ? addDays(date, -95 - (i % 45)) : null;
      const edd = lmpDate ? addDays(lmpDate, 280) : null;
      const labResults = hasCompleteTriage && i % 2 === 0
        ? { HB: `${11 + (i % 4) / 10} g/dL — demo`, TSH: `${1 + (i % 5) / 2} mIU/L — demo`, RBS: `${85 + i % 35} mg/dL — demo`, RH: i % 3 ? 'Positive — demo' : 'Negative — demo' }
        : {};
      const otherResults = hasCompleteTriage && i % 5 === 0 ? 'تحليل تجريبي: النتيجة للعرض فقط' : null;
      const visitResult = insertVisit.run(ids.clinicId, appointmentId, patientId, date, status, visitTime,
        hasTriage ? `شكوى تجريبية رقم ${i + 1} — لا تعتمد طبياً` : null,
        hasTriage ? 105 + (i % 16) : null, hasTriage ? 65 + (i % 11) : null,
        hasTriage ? 54 + (i % 22) / 2 : null, hasTriage ? 70 + (i % 20) : null,
        hasTriage ? 36.5 + (i % 5) / 10 : null, lmpDate, edd,
        lmpDate ? 13 + (i % 20) : null, lmpDate ? i % 7 : null,
        hasTriage ? 1 + (i % 4) : null, hasTriage ? i % 3 : null, hasTriage ? i % 2 : null, hasTriage ? i % 3 : null,
        hasTriage ? 'لا توجد — سجل تجريبي' : null, hasTriage ? 'لا توجد — سجل تجريبي' : null,
        hasTriage ? 'لا توجد — سجل تجريبي' : null, hasTriage ? 'لا يوجد — سجل تجريبي' : null,
        hasTriage ? DEMO_NOTE : null, lmpDate ? addDays(date, -500) : null,
        JSON.stringify(labResults), otherResults, hasCompleteTriage ? visitTime : null,
        hasTriage ? assistants[i % assistants.length] : null);
      const visitId = Number(visitResult.lastInsertRowid);
      ids.visits.push(visitId);

      if (['in_consultation','completed'].includes(status)) {
        const isCompleted = status === 'completed' ? 1 : 0;
        const followDate = addDays(date, 28);
        const obgyn = i % 3 === 0
          ? { type: 'gyn', report_date: date, gyn_findings: ['PCO','left_ovary'], gyn_notes: 'نتيجة سونار نسائي تجريبية — للعرض فقط', ultrasound_notes: DEMO_NOTE, measurements: {} }
          : { type: 'obs', report_date: date, male_fetuses: String(i % 2), female_fetuses: String((i + 1) % 2), measurements: { bpd: '3.2', bpd_week: '16', ac: '10.5', ac_week: '16', fl: '2.0', fl_week: '16', weight: '145' }, gyn_findings: [], ultrasound_notes: DEMO_NOTE };
        const consultResult = insertConsultation.run(ids.clinicId, visitId, patientId,
          isCompleted ? 'تشخيص تجريبي — لا يعتمد طبياً' : null,
          isCompleted ? DEMO_NOTE : null, isCompleted ? 'تقرير سونار تجريبي — لا يستخدم طبياً' : null,
          JSON.stringify(obgyn), isCompleted ? 'متابعة تجريبية بعد 4 أسابيع' : null,
          isCompleted, isCompleted ? visitTime : null, visitTime, mainDoctorId);
        const consultationId = Number(consultResult.lastInsertRowid);
        ids.consultations.push(consultationId);

        if (isCompleted && i % 5 === 0) {
          const rxResult = db.prepare('INSERT INTO prescriptions (clinic_id,consultation_id,patient_id,doctor_id) VALUES (?,?,?,?)')
            .run(ids.clinicId, consultationId, patientId, mainDoctorId);
          db.prepare(`INSERT INTO prescription_items (prescription_id,drug_name,generic_name,dosage,frequency,duration,instructions,sort_order,is_custom)
            VALUES (?,?,?,?,?,?,?,?,1)`).run(Number(rxResult.lastInsertRowid), 'دواء تجريبي — ليس دواءً حقيقياً', 'DEMO ONLY',
            'لا يُستخدم', 'عرض تجريبي', 'عرض تجريبي', 'لا تستخدم هذه البيانات كتعليمات طبية أو للصرف.', 0);
        }
      }

      // Reception-only payment ledger examples: full/partial payment, partial/full refunds, and unpaid balances.
      let paidAmount = 0;
      const isSeen = status === 'completed';
      if (isSeen && i % 9 === 0) paidAmount = fee; // refund example
      else if (isSeen && i % 9 === 1) paidAmount = fee; // partial refund example
      else if (isSeen) paidAmount = fee;
      else if (status === 'in_consultation') paidAmount = fee;
      else if (status === 'ready_for_doctor' && i % 2 === 0) paidAmount = 150;
      else if (status === 'in_triage' && i === 24) paidAmount = 100;
      else if (status === 'booked' && i === 40) paidAmount = 100;
      if (paidAmount > 0) {
        const method = ['cash','card','insurance'][i % 3];
        const paymentResult = insertPayment.run(ids.clinicId, visitId, appointmentId, patientId, visitType, paidAmount, method,
          0, 0, null, null, `DEMO: تسجيل دفع من الاستقبال — ${DEMO_NOTE}`, receptionistId, visitTime, date);
        const paymentId = Number(paymentResult.lastInsertRowid);
        const refundAmount = isSeen && i % 9 === 0 ? paidAmount : isSeen && i % 9 === 1 ? Math.round(paidAmount / 2) : 0;
        if (refundAmount > 0) insertPayment.run(ids.clinicId, visitId, appointmentId, patientId, visitType, 0, method,
          1, refundAmount, 'استرداد تجريبي للعرض', paymentId, `DEMO: استرداد مسجل من الاستقبال — ${DEMO_NOTE}`, receptionistId, visitTime, date);
      }
    }

    // Mark the whole tenant loudly as a demonstration; do not create a paid platform invoice.
    db.prepare(`INSERT INTO audit_log (clinic_id,user_id,action,entity_type,entity_id,details)
      VALUES (?,?,?,?,?,?)`).run(ids.clinicId, ids.users.showcase_owner, 'DEMO_SHOWCASE_SEEDED', 'clinic', ids.clinicId,
      JSON.stringify({ patients: 100, warning: DEMO_NOTE, subscription_invoice_created: false }));
  });
  seed.immediate();

  const counts = db.prepare(`SELECT
      (SELECT COUNT(*) FROM patients WHERE clinic_id = ?) patients,
      (SELECT COUNT(*) FROM appointments WHERE clinic_id = ?) appointments,
      (SELECT COUNT(*) FROM visits WHERE clinic_id = ?) visits,
      (SELECT COUNT(*) FROM consultations WHERE clinic_id = ?) consultations,
      (SELECT COUNT(*) FROM financial_records WHERE clinic_id = ? AND is_refund = 0) payments,
      (SELECT COUNT(*) FROM financial_records WHERE clinic_id = ? AND is_refund = 1) refunds`).get(
    ids.clinicId, ids.clinicId, ids.clinicId, ids.clinicId, ids.clinicId, ids.clinicId);
  console.log(JSON.stringify({
    clinic: { id: ids.clinicId, name: CLINIC_NAME, slug: SLUG, plan: plan.name },
    loginAccounts: accounts.map(({ username, role, password }) => ({ username, role, password })),
    counts,
    statusCounts: db.prepare('SELECT status,COUNT(*) count FROM appointments WHERE clinic_id=? GROUP BY status ORDER BY status').all(ids.clinicId),
    note: DEMO_NOTE,
  }, null, 2));
}

try { main(); }
catch (error) { console.error(`[Showcase seed failed] ${error.message}`); process.exitCode = 1; }
