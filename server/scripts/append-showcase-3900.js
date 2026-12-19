'use strict';

// Add exactly 3,900 clearly synthetic patient journeys to the existing demo tenant.
// Run once from server/: node scripts/append-showcase-3900.js
require('dotenv').config();
const { getDb } = require('../src/database/db');

const SLUG = 'demo-showcase';
const SEED_ACTION = 'DEMO_SHOWCASE_3900_APPENDED';
const NOTE = 'بيانات اصطناعية للعرض واختبار النظام فقط — ليست بيانات مرضى حقيقيين ولا تستخدم في الرعاية الطبية.';
const firstNames = ['مريم','سارة','نورهان','آية','منة','ملك','ندى','ياسمين','أسماء','إسراء','بسمة','دعاء','رحمة','سلمى','دينا','هبة','شيرين','أميرة','مي','رانيا','جنى','فرح','لينا','شهد','هند','ريم','جهاد','صفاء','نهى','أمل','داليا','عبير','إيمان','نجلاء','سما'];
const middleNames = ['محمد','أحمد','محمود','علي','حسن','حسين','إبراهيم','عبدالله','السيد','مصطفى','عبدالرحمن','إسماعيل','عمر','خالد','جمال','فتحي','سعيد','عبدالعزيز','عبدالحميد','مجدي','صالح','فؤاد','مراد','لطفي','رمضان','كمال','حمدي','منصور','عادل','رفعت'];
const familyNames = ['حسن','أحمد','محمود','السيد','علي','إبراهيم','مصطفى','عبدالله','عبدالرحمن','سليمان','عبدالعزيز','حسين','منصور','سعيد','صالح','عمر','فتحي','مراد','جمال','إسماعيل','رمضان','الشاذلي','النجار','عبدالحميد','زكي','عادل','لطفي','كمال','بدوي','فؤاد'];
const districts = ['مدينة نصر','المعادي','مصر الجديدة','الدقي','الهرم','شبرا','العبور','الزقازيق','طنطا','المنصورة','فيصل','المقطم','حلوان','عين شمس','الشيخ زايد'];
const bloodTypes = ['A+','A-','B+','B-','AB+','AB-','O+','O-'];
const visitTypes = ['new_consultation','follow_up','pregnancy_check','ultrasound_only'];
const methods = ['cash','card','insurance'];

function cairoToday() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const p = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${p.year}-${p.month}-${p.day}`;
}
function addDays(iso, days) {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
function cairoStamp(date, time = '10:00') { return new Date(`${date}T${time}:00+02:00`).toISOString(); }
function appointmentCase(index, today) {
  if (index < 1700) return { date: addDays(today, -1 - (index % 240)), status: 'completed', stage: 'completed' };
  if (index < 1950) return { date: today, status: 'checked_in', stage: 'checked_in' };
  if (index < 2200) return { date: today, status: 'in_triage', stage: 'in_triage' };
  if (index < 2450) return { date: today, status: 'ready_for_doctor', stage: 'ready_for_doctor' };
  if (index < 2600) return { date: today, status: 'in_consultation', stage: 'in_consultation' };
  if (index < 2750) return { date: today, status: 'completed', stage: 'completed' };
  if (index < 3750) return { date: addDays(today, 1 + (index % 180)), status: 'booked', stage: null };

  const offset = 1 + ((index - 3750) % 45);
  const date = (index - 3750) % 2 === 0 ? addDays(today, offset) : addDays(today, -offset);
  const cancelType = (index - 3750) % 4;
  return { date, status: 'cancelled', stage: cancelType === 0 ? null : cancelType === 1 ? 'checked_in' : cancelType === 2 ? 'in_triage' : 'ready_for_doctor' };
}
function nameFor(index) {
  const given = firstNames[index % firstNames.length];
  const middle = middleNames[Math.floor(index / firstNames.length) % middleNames.length];
  const family = familyNames[Math.floor(index / (firstNames.length * middleNames.length)) % familyNames.length];
  return `${given} ${middle} ${family}`;
}
function feeFor(type) { return type === 'follow_up' ? 250 : type === 'ultrasound_only' ? 350 : type === 'pregnancy_check' ? 400 : 450; }

function main() {
  const db = getDb();
  const clinic = db.prepare(`SELECT c.*, sp.max_patients AS plan_max_patients
    FROM clinics c LEFT JOIN subscription_plans sp ON sp.id=c.plan_id WHERE c.slug=?`).get(SLUG);
  if (!clinic) throw new Error(`Demo tenant "${SLUG}" was not found; no records were written.`);
  if (clinic.subscription_status === 'suspended' || !clinic.is_active) throw new Error('Demo clinic is inactive; refusing to seed it.');
  if (db.prepare('SELECT 1 FROM audit_log WHERE clinic_id=? AND action=? LIMIT 1').get(clinic.id, SEED_ACTION)) {
    throw new Error('The 3,900-record showcase set was already added; refusing to duplicate it.');
  }
  const existingPatients = db.prepare('SELECT COUNT(*) AS n FROM patients WHERE clinic_id=?').get(clinic.id).n;
  if (existingPatients !== 100) throw new Error(`Expected the original 100 showcase patients, found ${existingPatients}; refusing to guess.`);
  if (Number(clinic.max_patients) < 4000 || Number(clinic.plan_max_patients) < 4000) {
    throw new Error(`Clinic/plan patient quota is below 4,000 (${clinic.max_patients}/${clinic.plan_max_patients}).`);
  }
  const staff = db.prepare('SELECT id,username FROM users WHERE clinic_id=? AND username IN (?,?,?,?)').all(
    clinic.id, 'showcase_owner', 'showcase_reception', 'showcase_assistant1', 'showcase_assistant2');
  if (staff.length !== 4) throw new Error('Expected the four showcase staff accounts.');
  const staffByName = Object.fromEntries(staff.map((user) => [user.username, user.id]));
  const receptionId = staffByName.showcase_reception;
  const mainDoctorId = staffByName.showcase_owner;
  const assistants = [staffByName.showcase_assistant1, staffByName.showcase_assistant2];
  const today = cairoToday();

  const insertPatient = db.prepare(`INSERT INTO patients
    (clinic_id,patient_code,full_name,date_of_birth,age,phone,secondary_phone,address,emergency_contact_name,emergency_contact_phone,blood_type,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const insertAppointment = db.prepare(`INSERT INTO appointments
    (clinic_id,patient_id,visit_type,appointment_date,appointment_time,service_fee,status,notes,booked_by,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`);
  const insertVisit = db.prepare(`INSERT INTO visits
    (clinic_id,appointment_id,patient_id,visit_date,status,checked_in_at,chief_complaint,bp_systolic,bp_diastolic,weight_kg,pulse_bpm,
     temperature_celsius,lmp_date,edd_date,gestational_age_weeks,gestational_age_days,gravida,para,para_first,para_second,abortions,
     ectopic_pregnancies,living_children,living_children_male,living_children_female,past_surgeries,chronic_conditions,allergies,
     current_medications,triage_notes,last_delivery_date,last_delivery_interval,last_delivery_unit,lab_results_json,other_lab_results,
     triage_completed_at,triage_by)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const insertConsultation = db.prepare(`INSERT INTO consultations
    (clinic_id,visit_id,patient_id,diagnosis,clinical_notes,ultrasound_report,obgyn_data_json,operative_notes,follow_up_date,
     follow_up_instructions,is_completed,completed_at,updated_at,doctor_id)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const insertPrescription = db.prepare(`INSERT INTO prescriptions (clinic_id,consultation_id,patient_id,is_printed,doctor_id,prescribed_at)
    VALUES (?,?,?,?,?,?)`);
  const insertItem = db.prepare(`INSERT INTO prescription_items
    (prescription_id,drug_name,generic_name,dosage,frequency,duration,instructions,sort_order,is_custom)
    VALUES (?,?,?,?,?,?,?,?,?)`);
  const insertFinancial = db.prepare(`INSERT INTO financial_records
    (clinic_id,visit_id,appointment_id,patient_id,service_type,amount,payment_method,is_refund,refund_amount,refund_reason,refund_of_id,
     notes,recorded_by,recorded_local_date,recorded_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);

  const counts = { patients: 0, appointments: 0, visits: 0, triageRecords: 0, consultations: 0, prescriptions: 0, prescriptionItems: 0, payments: 0, refunds: 0 };
  const seed = db.transaction(() => {
    for (let i = 0; i < 3900; i += 1) {
      const number = i + 101;
      const nominalAge = 18 + ((i * 7) % 43);
      const first = firstNames[i % firstNames.length];
      const { date, status, stage } = appointmentCase(i, today);
      const type = visitTypes[(i * 7) % visitTypes.length];
      const fee = feeFor(type);
      const time = i % 17 === 0 ? null : `${String(8 + ((i * 13) % 12)).padStart(2,'0')}:${String((i * 7) % 6 * 10).padStart(2,'0')}`;
      const transactionAt = cairoStamp(date, time || '10:00');
      const phone = `010${String(60000000 + i).padStart(8, '0')}`;
      const secondary = `011${String(60000000 + i).padStart(8, '0')}`;
      const birthDate = `${Number(today.slice(0,4)) - nominalAge}-${String(1 + (i % 12)).padStart(2,'0')}-${String(1 + (i % 27)).padStart(2,'0')}`;
      const age = Number(today.slice(0,4)) - Number(birthDate.slice(0,4)) - (today.slice(5) < birthDate.slice(5) ? 1 : 0);
      const patientCreatedDate = date > today ? addDays(today, -(i % 30)) : addDays(date, -1 - (i % 30));
      const patientCreatedAt = cairoStamp(patientCreatedDate, '09:00');
      const appointmentCreatedDate = date > today ? today : addDays(date, -1);
      const appointmentCreatedAt = cairoStamp(appointmentCreatedDate, '12:00');
      const patient = insertPatient.run(clinic.id, `DS-${String(number).padStart(4,'0')}`, nameFor(i + 100),
        birthDate,
        age, phone, secondary, `${districts[i % districts.length]} — ${NOTE}`, `جهة اتصال عرض ${number}`, `012${String(60000000 + i).padStart(8,'0')}`,
        bloodTypes[i % bloodTypes.length], patientCreatedAt, patientCreatedAt);
      const patientId = Number(patient.lastInsertRowid);
      counts.patients += 1;
      const appointment = insertAppointment.run(clinic.id, patientId, type, date, time, fee, status,
        `SHOWCASE ${NOTE}`, receptionId, appointmentCreatedAt);
      const appointmentId = Number(appointment.lastInsertRowid);
      counts.appointments += 1;

      let visitId = null;
      let isSeen = status === 'completed';
      if (stage) {
        const triageStarted = stage !== 'checked_in';
        const triageComplete = ['ready_for_doctor','in_consultation','completed'].includes(stage) || (status === 'cancelled' && stage === 'ready_for_doctor');
        const visitStatus = status === 'cancelled' ? 'cancelled' : stage;
        const stamp = transactionAt;
        const hasPregnancy = type === 'pregnancy_check' || (type !== 'ultrasound_only' && i % 4 === 0);
        const lmp = triageStarted && hasPregnancy ? addDays(date, -(35 + (i % 245))) : null;
        const edd = lmp ? addDays(lmp, 280) : null;
        const results = triageComplete && i % 3 !== 0
          ? JSON.stringify({ HB: `${10 + (i % 35) / 10} g/dL (عرض)`, PLT: `${180 + (i % 120)} x10^9/L (عرض)`, RH: i % 2 ? 'Positive (عرض)' : 'Negative (عرض)', BloodGroup: bloodTypes[i % bloodTypes.length] })
          : '{}';
        const visitValues = [clinic.id, appointmentId, patientId, date, visitStatus, stamp,
          triageStarted ? `شكوى اصطناعية رقم ${number} — ${NOTE}` : null,
          triageStarted ? 100 + (i % 35) : null, triageStarted ? 60 + (i % 25) : null,
          triageStarted ? 48 + (i % 42) / 2 : null, triageStarted ? 68 + (i % 38) : null,
          triageStarted ? 36.4 + (i % 9) / 10 : null, lmp, edd,
          lmp ? 5 + (i % 32) : null, lmp ? i % 7 : null,
          triageStarted ? 1 + (i % 5) : null, triageStarted ? i % 4 : null,
          triageStarted ? Math.floor((i % 5) / 2) : null, triageStarted ? (i % 3 === 0 ? 1 : 0) : null,
          triageStarted ? i % 3 : null, triageStarted ? i % 2 : null,
          triageStarted ? Math.ceil((i % 4) / 2) + Math.floor((i % 4) / 2) : null,
          triageStarted ? Math.ceil((i % 4) / 2) : null, triageStarted ? Math.floor((i % 4) / 2) : null,
          triageStarted ? (i % 2 ? 'عرض: قيصرية سابقة' : 'لا توجد — بيانات اصطناعية') : null,
          triageStarted ? (i % 11 === 0 ? 'عرض: حالة مزمنة' : 'لا توجد — بيانات اصطناعية') : null,
          triageStarted ? (i % 13 === 0 ? 'عرض: حساسية مسجلة' : 'لا توجد — بيانات اصطناعية') : null,
          triageStarted ? 'لا يوجد — بيانات اصطناعية' : null, triageStarted ? NOTE : null,
          lmp ? addDays(date, -500) : null, lmp ? 18 + (i % 36) : null,
          lmp ? (i % 2 ? 'M' : 'Y') : null, results,
          triageComplete && i % 5 === 0 ? `نتيجة إضافية اصطناعية رقم ${number}` : null,
          triageComplete ? stamp : null,
          triageComplete ? (i % 5 === 0 ? mainDoctorId : assistants[i % assistants.length]) : (triageStarted ? assistants[i % assistants.length] : null)];
        const placeholderCount = (insertVisit.source.match(/\?/g) || []).length;
        if (visitValues.length !== placeholderCount) throw new Error(`Visit insert arity mismatch: ${visitValues.length} values for ${placeholderCount} placeholders.`);
        const result = insertVisit.run(...visitValues);
        visitId = Number(result.lastInsertRowid);
        counts.visits += 1;
        if (triageStarted) counts.triageRecords += 1;

        if (['in_consultation','completed'].includes(stage)) {
          const complete = stage === 'completed' ? 1 : 0;
          const obs = i % 4 !== 0;
          const obgyn = obs
            ? { type: 'obs', report_date: date, male_fetuses: String(i % 2), female_fetuses: String((i + 1) % 2),
              measurements: { bpd: `${2.5 + (i % 45) / 10}`, bpd_week: `${12 + (i % 24)}`, ac: `${8 + (i % 80) / 10}`, ac_week: `${12 + (i % 24)}`, fl: `${1.5 + (i % 28) / 10}`, fl_week: `${12 + (i % 24)}`, weight: `${90 + i % 2800}` }, gyn_findings: [], ultrasound_notes: NOTE }
            : { type: 'gyn', report_date: date, gyn_findings: [i % 2 ? 'pco' : 'left_ovary'], gyn_notes: `تقرير اصطناعي رقم ${number}`, ultrasound_notes: NOTE, measurements: {} };
          const consultation = insertConsultation.run(clinic.id, visitId, patientId,
            complete ? `تشخيص عرض اصطناعي رقم ${number}` : null,
            complete ? NOTE : null, complete ? `نتيجة سونار عرض رقم ${number} — غير صالحة للتشخيص` : null,
            JSON.stringify(obgyn), null, complete ? addDays(date, 30) : null,
            complete ? 'موعد متابعة اصطناعي بعد 30 يومًا' : null,
            complete, complete ? stamp : null, stamp, mainDoctorId);
          const consultationId = Number(consultation.lastInsertRowid);
          counts.consultations += 1;
          if (complete && i % 4 === 0) {
            const rx = insertPrescription.run(clinic.id, consultationId, patientId, i % 8 === 0 ? 1 : 0, mainDoctorId, stamp);
            const rxId = Number(rx.lastInsertRowid);
            counts.prescriptions += 1;
            insertItem.run(rxId, 'عنصر وصفة تجريبي — لا يُصرف', null, 'غير محدد', 'عرض فقط', 'عرض فقط',
              'بيانات اصطناعية لا تمثل جرعة أو تعليمات طبية.', 0, 1);
            insertItem.run(rxId, 'عنصر إضافي تجريبي — لا يُصرف', null, 'غير محدد', 'عرض فقط', 'عرض فقط',
              'بيانات اصطناعية لا تمثل جرعة أو تعليمات طبية.', 1, 1);
            counts.prescriptionItems += 2;
          }
        }
      }

      // Payment and refund states cover unpaid, partial, paid, mixed payment methods, full refund, and partial refund.
      let paid = 0;
      let refundRatio = 0;
      if (status === 'completed') {
        const kind = i % 12;
        if (kind === 0) paid = 0;
        else if (kind === 1 || kind === 2) paid = Math.round(fee / 2);
        else paid = fee;
        if (kind === 5) refundRatio = 1;
        else if (kind === 6) refundRatio = 0.4;
      } else if (status === 'in_consultation') {
        paid = i % 3 === 0 ? fee : i % 3 === 1 ? Math.round(fee / 2) : 0;
      } else if (status === 'ready_for_doctor') {
        paid = i % 3 === 0 ? Math.round(fee / 2) : 0;
      } else if (status === 'checked_in' || status === 'in_triage') {
        paid = i % 4 === 0 ? Math.min(150, fee) : 0;
      } else if (status === 'cancelled' && i % 3 !== 0) {
        paid = fee;
        refundRatio = i % 3 === 1 ? 1 : 0.5;
      }
      if (paid > 0) {
        const payment = insertFinancial.run(clinic.id, visitId, appointmentId, patientId, type, paid,
          methods[i % methods.length], 0, 0, null, null, `SHOWCASE: دفع اصطناعي من الاستقبال — ${NOTE}`,
          receptionId, date, transactionAt);
        counts.payments += 1;
        if (refundRatio > 0) {
          insertFinancial.run(clinic.id, visitId, appointmentId, patientId, type, 0, methods[i % methods.length],
            1, Math.round(paid * refundRatio * 100) / 100, 'استرداد اصطناعي لاختبار التدفق', Number(payment.lastInsertRowid),
            `SHOWCASE: استرداد اصطناعي — ${NOTE}`, receptionId, date, transactionAt);
          counts.refunds += 1;
        }
      }
    }

    db.prepare(`INSERT INTO audit_log (clinic_id,user_id,action,entity_type,entity_id,details)
      VALUES (?,?,?,?,?,?)`).run(clinic.id, mainDoctorId, SEED_ACTION, 'clinic', clinic.id,
      JSON.stringify({ appended_patients: 3900, counts, appointment_states: { past_completed: 1700, today_checked_in: 250, today_in_triage: 250, today_ready_for_doctor: 250, today_in_consultation: 150, today_completed: 150, future_booked: 1000, cancelled: 150 }, note: NOTE, platform_subscription_invoice_created: false }));
  });

  seed.immediate();
  const totals = {
    patients: db.prepare('SELECT COUNT(*) AS n FROM patients WHERE clinic_id=?').get(clinic.id).n,
    appointments: db.prepare('SELECT COUNT(*) AS n FROM appointments WHERE clinic_id=?').get(clinic.id).n,
    visits: db.prepare('SELECT COUNT(*) AS n FROM visits WHERE clinic_id=?').get(clinic.id).n,
    consultations: db.prepare('SELECT COUNT(*) AS n FROM consultations WHERE clinic_id=?').get(clinic.id).n,
    prescriptions: db.prepare('SELECT COUNT(*) AS n FROM prescriptions WHERE clinic_id=?').get(clinic.id).n,
    financialPayments: db.prepare('SELECT COUNT(*) AS n FROM financial_records WHERE clinic_id=? AND is_refund=0').get(clinic.id).n,
    refunds: db.prepare('SELECT COUNT(*) AS n FROM financial_records WHERE clinic_id=? AND is_refund=1').get(clinic.id).n,
    appointmentsByStatus: db.prepare('SELECT status,COUNT(*) AS n FROM appointments WHERE clinic_id=? GROUP BY status ORDER BY status').all(clinic.id),
    todayByStatus: db.prepare('SELECT status,COUNT(*) AS n FROM appointments WHERE clinic_id=? AND appointment_date=? GROUP BY status ORDER BY status').all(clinic.id, today),
  };
  console.log(JSON.stringify({ clinic: { name: clinic.name, slug: SLUG, plan: clinic.plan_id }, appended: counts, totals, note: NOTE }, null, 2));
}

try { main(); }
catch (error) { console.error(`[Showcase append failed] ${error.stack || error.message}`); process.exitCode = 1; }
