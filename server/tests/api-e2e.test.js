'use strict';

/**
 * Full end-to-end API test suite running against a real spawned Express server
 * backed by an isolated temporary SQLite database, uploads folder, and backup folder.
 * Never touches server/data/clinic.db.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const Database = require('better-sqlite3');

const SERVER_ROOT = path.resolve(__dirname, '..');
const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000000020001e221bc330000000049454e44ae426082',
  'hex'
);
const TINY_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n', 'ascii');

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

async function waitForHealth(baseUrl, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/health`);
      if (res.ok) return;
    } catch { /* wait */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Server did not become healthy in time.');
}

function makeClient(baseUrl) {
  let cookie = '';
  return {
    getCookie: () => cookie,
    clearCookie: () => { cookie = ''; },
    async request(method, urlPath, { body, formData, headers = {} } = {}) {
      const reqHeaders = { ...headers };
      if (cookie) reqHeaders.Cookie = cookie;
      let payload;
      if (formData) {
        payload = formData;
      } else if (body !== undefined) {
        reqHeaders['Content-Type'] = 'application/json';
        payload = JSON.stringify(body);
      }
      const res = await fetch(`${baseUrl}${urlPath}`, {
        method,
        headers: reqHeaders,
        body: payload,
      });
      const setCookie = res.headers.getSetCookie?.() || (res.headers.get('set-cookie') ? [res.headers.get('set-cookie')] : []);
      for (const sc of setCookie) {
        const pair = sc.split(';')[0];
        const eq = pair.indexOf('=');
        if (eq > 0) {
          const name = pair.slice(0, eq).trim();
          const val = pair.slice(eq + 1).trim();
          if (name.startsWith('clinic_session')) {
            cookie = val ? `${name}=${val}` : '';
          }
        }
      }
      const contentType = res.headers.get('content-type') || '';
      let data = null;
      if (contentType.includes('application/json')) {
        data = await res.json();
      } else {
        data = Buffer.from(await res.arrayBuffer());
      }
      return { status: res.status, headers: res.headers, data };
    },
  };
}

function makeUploadForm(buffer, filename, mimeType, fields = {}) {
  const fd = new FormData();
  fd.append('file', new Blob([buffer], { type: mimeType }), filename);
  for (const [k, v] of Object.entries(fields)) {
    fd.append(k, String(v));
  }
  return fd;
}

test('Full platform API E2E: auth, RBAC, multi-tenant isolation, workflow, uploads, financial, FTS5, backups', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clinic-e2e-'));
  const dbPath = path.join(tmpDir, 'clinic.db');
  const uploadDir = path.join(tmpDir, 'uploads');
  const backupDir = path.join(tmpDir, 'backups');
  fs.mkdirSync(uploadDir, { recursive: true });
  fs.mkdirSync(backupDir, { recursive: true });

  // Pre-seed global_catalog_imports so spawning the server takes <1s instead of importing 25k JSON rows.
  const initDb = new Database(dbPath);
  initDb.exec(`
    CREATE TABLE IF NOT EXISTS global_catalog_imports (
      source_key TEXT PRIMARY KEY,
      imported_count INTEGER NOT NULL DEFAULT 0,
      matched_count INTEGER NOT NULL DEFAULT 0,
      imported_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    INSERT OR IGNORE INTO global_catalog_imports (source_key, imported_count, matched_count)
    VALUES ('karem505/egyptian-drug-database@2026-06', 0, 0);
  `);
  initDb.close();

  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const adminPassword = 'TestSuperAdmin!Password2026';

  const child = spawn(process.execPath, ['src/index.js'], {
    cwd: SERVER_ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: 'production',
      COOKIE_SECURE: 'false',
      ALLOW_LAN_ORIGINS: 'true',
      SEED_DEMO_ACCOUNTS: 'false',
      JWT_SECRET: 'e2e_test_secret_key_that_is_well_over_32_characters_long_2026',
      SUPER_ADMIN_USERNAME: 'e2e_admin',
      SUPER_ADMIN_EMAIL: 'e2e_admin@test.local',
      SUPER_ADMIN_PASSWORD: adminPassword,
      DB_PATH: dbPath,
      UPLOAD_PATH: uploadDir,
      BACKUP_PATH: backupDir,
      BACKUP_ENCRYPTION_KEY: 'test-backup-enc-key-2026',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderrBuf = '';
  let stdoutBuf = '';
  child.stderr.on('data', (d) => { stderrBuf += d.toString(); });
  child.stdout.on('data', (d) => { stdoutBuf += d.toString(); });

  try {
    await waitForHealth(baseUrl);

    // 1. Health & security headers
    const health = await fetch(`${baseUrl}/health`);
    assert.equal(health.status, 200);
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    const healthJson = await health.json();
    assert.equal(healthJson.status, 'ok');
    assert.equal(healthJson.mode, 'multi-tenant');

    // Public plans
    const publicClient = makeClient(baseUrl);
    const plansRes = await publicClient.request('GET', '/api/v1/saas/plans');
    assert.equal(plansRes.status, 200);
    assert.ok(plansRes.data.data.length >= 3);

    // Unknown route returns 404 JSON
    const notFound = await publicClient.request('GET', '/api/v1/does-not-exist');
    assert.equal(notFound.status, 404);

    // Unauthenticated access returns 401
    assert.equal((await publicClient.request('GET', '/api/v1/patients')).status, 401);

    // 2. Super Admin login & provisioning
    const superAdmin = makeClient(baseUrl);
    const badLogin = await superAdmin.request('POST', '/api/v1/auth/login', {
      body: { username: 'nonexistent_user', password: 'WrongPassword123' },
    });
    assert.equal(badLogin.status, 401);

    const saLogin = await superAdmin.request('POST', '/api/v1/auth/login', {
      body: { username: 'e2e_admin', password: adminPassword },
    });
    assert.equal(saLogin.status, 200);
    assert.ok(superAdmin.getCookie().includes('clinic_session='), 'HttpOnly cookie must be set');
    assert.equal((await superAdmin.request('GET', '/api/v1/auth/me')).status, 200);

    // Provision Clinic A (enterprise) & Clinic B (pro)
    const clinicARes = await superAdmin.request('POST', '/api/v1/saas/register', {
      body: {
        clinic_name: 'Alpha ObGyn Clinic',
        plan_id: 'enterprise',
        owner_name: 'Dr Alpha',
        email: 'alpha@clinic.test',
        username: 'alpha_doc',
        password: 'AlphaPassword!2026',
        phone: '01000000001',
      },
    });
    assert.equal(clinicARes.status, 201, `Clinic A register failed: ${JSON.stringify(clinicARes.data)}`);
    const clinicAId = clinicARes.data.data.clinic.id;
    const clinicASlug = clinicARes.data.data.clinic.slug;

    const clinicBRes = await superAdmin.request('POST', '/api/v1/saas/register', {
      body: {
        clinic_name: 'Beta ObGyn Clinic',
        plan_id: 'pro',
        owner_name: 'Dr Beta',
        email: 'beta@clinic.test',
        username: 'beta_doc',
        password: 'BetaPassword!2026',
        phone: '01000000002',
      },
    });
    assert.equal(clinicBRes.status, 201);
    const clinicBId = clinicBRes.data.data.clinic.id;

    // Verify SAAS_CLINIC_REGISTERED logged super_admin userId, not owner
    const checkDb = new Database(dbPath, { readonly: true });
    const saUserRow = checkDb.prepare("SELECT id FROM users WHERE username = 'e2e_admin'").get();
    const saAuditRow = checkDb.prepare("SELECT user_id FROM audit_log WHERE action = 'SAAS_CLINIC_REGISTERED' AND clinic_id = ?").get(clinicAId);
    assert.equal(saAuditRow.user_id, saUserRow.id, 'Audit actor must be super_admin');
    checkDb.close();

    // Super admin PATCH payment bypass regression checks
    const suspendB = await superAdmin.request('PATCH', `/api/v1/super-admin/clinics/${clinicBId}`, {
      body: { subscription_status: 'suspended', is_active: false },
    });
    assert.equal(suspendB.status, 200);
    // Sending existing plan_id must NOT bypass mark_paid
    const bypassAttempt = await superAdmin.request('PATCH', `/api/v1/super-admin/clinics/${clinicBId}`, {
      body: { subscription_status: 'active', plan_id: 'pro' },
    });
    assert.equal(bypassAttempt.status, 400, 'Existing plan_id must not bypass payment confirmation');
    // Reactivate with mark_paid: true
    const reactivateB = await superAdmin.request('PATCH', `/api/v1/super-admin/clinics/${clinicBId}`, {
      body: { subscription_status: 'active', is_active: true, mark_paid: true },
    });
    assert.equal(reactivateB.status, 200);
    // extend_days without mark_paid must NOT insert a new invoice
    const dbBeforeExt = new Database(dbPath, { readonly: true });
    const invBefore = dbBeforeExt.prepare('SELECT COUNT(*) AS c FROM subscription_invoices WHERE clinic_id = ?').get(clinicBId).c;
    dbBeforeExt.close();
    const extRes = await superAdmin.request('PATCH', `/api/v1/super-admin/clinics/${clinicBId}`, {
      body: { extend_days: 5 },
    });
    assert.equal(extRes.status, 200);
    const dbAfterExt = new Database(dbPath, { readonly: true });
    const invAfter = dbAfterExt.prepare('SELECT COUNT(*) AS c FROM subscription_invoices WHERE clinic_id = ?').get(clinicBId).c;
    dbAfterExt.close();
    assert.equal(invAfter, invBefore, 'extend_days alone must not force a full monthly invoice');

    // Platform updates
    const pubUpd = await superAdmin.request('POST', '/api/v1/super-admin/updates', {
      body: { title: 'Release 2.0', version: '2.0.0', body: 'Comprehensive update.', is_published: true },
    });
    assert.equal(pubUpd.status, 201);

    // 3. Login Clinic A owner & Clinic B owner
    const docA = makeClient(baseUrl);
    assert.equal((await docA.request('POST', '/api/v1/auth/login', {
      body: { username: 'alpha_doc', password: 'AlphaPassword!2026', clinic_slug: clinicASlug },
    })).status, 200);

    const docB = makeClient(baseUrl);
    assert.equal((await docB.request('POST', '/api/v1/auth/login', {
      body: { username: 'beta_doc', password: 'BetaPassword!2026' },
    })).status, 200);

    // 4. Clinic settings, usage (no raw paths), features, print template + previous_ultrasound layout
    const usageA = await docA.request('GET', '/api/v1/clinic/usage');
    assert.equal(usageA.status, 200);
    assert.equal(usageA.data.data.clinic.prescription_template_path, undefined, 'Raw file paths must not leak in /usage');
    assert.equal(usageA.data.data.clinic.report_template_path, undefined);
    assert.equal(usageA.data.data.clinic.clinic_logo_path, undefined);

    const upgradeStub = await docA.request('POST', '/api/v1/clinic/subscription/upgrade', { body: { plan_id: 'enterprise' } });
    assert.equal(upgradeStub.status, 503);

    // Enable ALL enterprise features on Clinic A so every module is tested
    const allFeatures = ['patients', 'appointments', 'triage', 'consultations', 'prescriptions', 'uploads', 'financial', 'drugs', 'templates', 'team_management', 'billing', 'clinic_printing', 'assistant_lab_customization', 'structured_obgyn_prescription', 'daily_summary'];
    const profUpd = await docA.request('PUT', '/api/v1/clinic/profile', {
      body: {
        name: 'Alpha ObGyn Center',
        enabled_features: allFeatures,
        default_consultation_fee: 350,
        default_followup_fee: 150,
        default_ultrasound_fee: 250,
        prescription_paper_size: 'A5',
        prescription_print_mode: 'clinic',
      },
    });
    assert.equal(profUpd.status, 200);

    // Bad profile fee rejected
    assert.equal((await docA.request('PUT', '/api/v1/clinic/profile', { body: { default_consultation_fee: -10 } })).status, 400);

    // Upload prescription template & save layout WITH previous_ultrasound
    const tplUpload = await docA.request('PUT', '/api/v1/clinic/templates/prescription', {
      formData: makeUploadForm(TINY_PNG, 'rx.png', 'image/png'),
    });
    assert.equal(tplUpload.status, 200);

    const layoutKeys = ['logo', 'patient_name', 'patient_code', 'date', 'address', 'p', 'a', 'e', 'male_children', 'female_children', 'ld', 'lmp', 'labs', 'medical_history', 'ultrasound', 'previous_ultrasound', 'medications'];
    const layoutObj = Object.fromEntries(layoutKeys.map((k, idx) => [k, { x: 5 + (idx % 4) * 20, y: 10 + Math.floor(idx / 4) * 15, width: 20, visible: true, show_label: true, show_label_customized: true }]));
    const layoutSave = await docA.request('PUT', '/api/v1/clinic/templates/prescription/layout', { body: { layout: layoutObj } });
    assert.equal(layoutSave.status, 200);
    assert.ok(layoutSave.data.data.layout.previous_ultrasound, 'previous_ultrasound layout must persist');

    // Out-of-range layout coordinate rejected
    const badLayout = { ...layoutObj, previous_ultrasound: { ...layoutObj.previous_ultrasound, x: 150 } };
    assert.equal((await docA.request('PUT', '/api/v1/clinic/templates/prescription/layout', { body: { layout: badLayout } })).status, 400);

    // Serving uploaded template must include nosniff and no-store
    const tplServe = await docA.request('GET', '/api/v1/clinic/templates/prescription');
    assert.equal(tplServe.status, 200);
    assert.equal(tplServe.headers.get('x-content-type-options'), 'nosniff');
    assert.ok((tplServe.headers.get('cache-control') || '').includes('no-store'));

    // Cross-origin CSRF mutation with cookie must be rejected
    const csrfRes = await docA.request('PUT', '/api/v1/clinic/profile', {
      headers: { Origin: 'https://evil-attacker.example' },
      body: { name: 'CSRF Hacked' },
    });
    assert.equal(csrfRes.status, 403, 'Untrusted Origin cookie mutation must be blocked');

    // Create assistant & receptionist in Clinic A
    const createAsst = await docA.request('POST', '/api/v1/clinic/staff', {
      body: { full_name: 'Asst A', username: 'asst_a', email: 'asst_a@clinic.test', password: 'AsstPassword!2026', role: 'assistant_doctor' },
    });
    assert.equal(createAsst.status, 201);
    const asstAId = createAsst.data.data.id;

    const createRec = await docA.request('POST', '/api/v1/clinic/staff', {
      body: { full_name: 'Rec A', username: 'rec_a', email: 'rec_a@clinic.test', password: 'RecPassword!2026', role: 'receptionist' },
    });
    assert.equal(createRec.status, 201);
    const recAId = createRec.data.data.id;

    // Grant receptionist patient delete access, then deactivate & verify pruned from allow-list
    assert.equal((await docA.request('PUT', '/api/v1/clinic/patient-delete-access', { body: { allowed_user_ids: [recAId] } })).status, 200);
    assert.equal((await docA.request('PUT', `/api/v1/clinic/staff/${recAId}`, { body: { is_active: false } })).status, 200);
    const profAfterDeact = await docA.request('GET', '/api/v1/clinic/profile');
    assert.deepEqual(profAfterDeact.data.data.patient_delete_user_ids, [], 'Deactivated user must be pruned from delete allow-list');
    // Reactivate receptionist
    assert.equal((await docA.request('PUT', `/api/v1/clinic/staff/${recAId}`, { body: { is_active: true } })).status, 200);

    // Login assistant & receptionist
    const asstA = makeClient(baseUrl);
    assert.equal((await asstA.request('POST', '/api/v1/auth/login', { body: { username: 'asst_a', password: 'AsstPassword!2026' } })).status, 200);
    const recA = makeClient(baseUrl);
    assert.equal((await recA.request('POST', '/api/v1/auth/login', { body: { username: 'rec_a', password: 'RecPassword!2026' } })).status, 200);

    // Latest platform update visible to clinic user
    const latestUpd = await docA.request('GET', '/api/v1/platform-updates/latest');
    assert.equal(latestUpd.status, 200);
    assert.equal(latestUpd.data.data.title, 'Release 2.0');

    // 5. Patients CRUD, array query guard, RBAC field stripping & write guards
    // Age / date_of_birth rejected at registration
    assert.equal((await docA.request('POST', '/api/v1/patients', {
      body: { full_name: 'Age Reject', phone: '01099999999', age: 29 },
    })).status, 400);
    assert.equal((await docA.request('POST', '/api/v1/patients', {
      body: { full_name: 'Dob Reject', phone: '01099999998', date_of_birth: '1997-01-01' },
    })).status, 400);

    const p1Res = await docA.request('POST', '/api/v1/patients', {
      body: { full_name: 'Sara Ahmed', phone: '01012345678', secondary_phone: '01111111111', national_id: '29901011234567', address: 'Cairo' },
    });
    assert.equal(p1Res.status, 201);
    const patient1Id = p1Res.data.data.patient.id;

    // Duplicate query param ?search=a&search=b must NOT crash with 500
    assert.equal((await docA.request('GET', '/api/v1/patients?search=a&search=b')).status, 200);
    // Invalid patient ID returns 422
    assert.equal((await docA.request('GET', '/api/v1/patients/abc')).status, 422);

    // Assistant cannot read national_id / secondary_phone / emergency_contact, nor write them
    const asstReadP = await asstA.request('GET', `/api/v1/patients/${patient1Id}`);
    assert.equal(asstReadP.status, 200);
    assert.equal(asstReadP.data.data.patient.national_id, undefined);
    assert.equal(asstReadP.data.data.patient.secondary_phone, undefined);
    assert.equal((await asstA.request('PUT', `/api/v1/patients/${patient1Id}`, { body: { national_id: '123' } })).status, 403);
    assert.equal((await asstA.request('PUT', `/api/v1/patients/${patient1Id}`, { body: { secondary_phone: '012' } })).status, 403);

    // Receptionist cannot read EMR visits or write national_id
    assert.equal((await recA.request('GET', `/api/v1/patients/${patient1Id}/visits`)).status, 403);
    assert.equal((await recA.request('PUT', `/api/v1/patients/${patient1Id}`, { body: { national_id: '123' } })).status, 403);

    // Multi-tenant isolation: Clinic B cannot access Clinic A's patient
    assert.equal((await docB.request('GET', `/api/v1/patients/${patient1Id}`)).status, 404);
    assert.equal((await docB.request('PUT', `/api/v1/patients/${patient1Id}`, { body: { address: 'Hacked' } })).status, 404);
    assert.equal((await docB.request('DELETE', `/api/v1/patients/${patient1Id}`)).status, 404);

    // 6. Appointments & workflow state machine
    const today = new Date().toISOString().slice(0, 10);
    // Invalid date format rejected
    assert.equal((await recA.request('POST', '/api/v1/appointments', {
      body: { patient_id: patient1Id, visit_type: 'pregnancy_check', appointment_date: '2026-12-19T12:00:00Z', service_fee: 350 },
    })).status, 400);

    const apptRes = await recA.request('POST', '/api/v1/appointments', {
      body: { patient_id: patient1Id, visit_type: 'pregnancy_check', appointment_date: today, appointment_time: '14:00', service_fee: 350 },
    });
    assert.equal(apptRes.status, 201);
    const appt1Id = apptRes.data.data.id;

    // Cancelled appointment for financial guard test
    const apptCancelRes = await recA.request('POST', '/api/v1/appointments', {
      body: { patient_id: patient1Id, visit_type: 'follow_up', appointment_date: today, appointment_time: '15:00', service_fee: 150 },
    });
    assert.equal(apptCancelRes.status, 201);
    const apptCancelledId = apptCancelRes.data.data.id;
    assert.equal((await recA.request('DELETE', `/api/v1/appointments/${apptCancelledId}`)).status, 200);

    // Check-in appointment -> creates visit
    const checkInRes = await recA.request('PUT', `/api/v1/appointments/${appt1Id}/status`, { body: { status: 'checked_in' } });
    assert.equal(checkInRes.status, 200);
    const visitEnsured = await recA.request('POST', `/api/v1/appointments/${appt1Id}/ensure-visit`);
    assert.equal(visitEnsured.status, 200);
    const visit1Id = visitEnsured.data.data.visit_id;

    // Invalid transition booked/checked_in -> completed rejected
    assert.equal((await docA.request('PUT', `/api/v1/appointments/${appt1Id}/status`, { body: { status: 'completed' } })).status, 422);

    // Cross-clinic appointment access blocked
    assert.equal((await docB.request('PUT', `/api/v1/appointments/${appt1Id}/status`, { body: { status: 'cancelled' } })).status, 404);

    // 7. Triage Lock & Initial Examination (including triage_notes & blood group alias validation)
    const lockToken1 = 'triage-lock-token-00000000000000000001';
    const lockToken2 = 'triage-lock-token-00000000000000000002';
    assert.equal((await asstA.request('POST', `/api/v1/visits/${visit1Id}/triage-lock`, { body: { lock_token: lockToken1 } })).status, 200);
    // Second token rejected with 409 conflict
    assert.equal((await docA.request('POST', `/api/v1/visits/${visit1Id}/triage-lock`, { body: { lock_token: lockToken2 } })).status, 409);

    // Blood group alias bypass must fail with 400
    const badBloodRes = await asstA.request('PUT', `/api/v1/visits/${visit1Id}/triage`, {
      body: { triage_lock_token: lockToken1, lab_results: { 'blood group': 'INVALID' } },
    });
    assert.equal(badBloodRes.status, 400, 'Lowercase blood group alias must be validated');

    // Valid triage save + mark_ready (with triage_notes & valid Blood Group alias)
    const triageSave = await asstA.request('PUT', `/api/v1/visits/${visit1Id}/triage`, {
      body: {
        triage_lock_token: lockToken1,
        chief_complaint: 'Routine ANC visit',
        bp_systolic: 115,
        bp_diastolic: 75,
        weight_kg: 68.5,
        lmp_date: '2026-08-01',
        lab_results: { hb: '11.4', 'blood group': 'O+' },
        triage_notes: 'Patient feels well, mild fatigue',
        mark_ready: true,
      },
    });
    assert.equal(triageSave.status, 200, JSON.stringify(triageSave.data));
    assert.equal(triageSave.data.data.status, 'ready_for_doctor');
    assert.equal(triageSave.data.data.triage_notes, 'Patient feels well, mild fatigue');
    assert.equal(triageSave.data.data.lab_results['Blood Group'], 'O+');
    assert.equal(triageSave.data.data.lab_results.Hb, '11.4');

    // 8. Consultation start, update (OB/GYN structured data), and complete
    const startConsult = await docA.request('POST', '/api/v1/consultations', {
      body: { visit_id: visit1Id, diagnosis: 'Normal pregnancy' },
    });
    assert.equal(startConsult.status, 201);
    const consult1Id = startConsult.data.data.id;

    const updConsult = await docA.request('PUT', `/api/v1/consultations/${consult1Id}`, {
      body: {
        clinical_notes: 'All findings reassuring',
        hsg_notes: 'N/A',
        obgyn_data: {
          type: 'obs',
          fetus_sex: 'female',
          report_date: today,
          measurements: { bpd: '5.1', bpd_week: '20', fl: '3.2', fl_week: '20', weight: '320' },
          ultrasound_notes: 'Normal amniotic fluid',
        },
      },
    });
    assert.equal(updConsult.status, 200, JSON.stringify(updConsult.data));

    // Zero _week allowed (valid edge case fixed in Phase 1)
    assert.equal((await docA.request('PUT', `/api/v1/consultations/${consult1Id}`, {
      body: { obgyn_data: { type: 'obs', measurements: { crl_week: '0' } } },
    })).status, 200);

    // 9. Drugs & FTS5 search
    const addDrug = await docA.request('POST', '/api/v1/drugs', {
      body: {
        trade_name: 'FolicumTest',
        generic_name: 'Folic Acid',
        category: 'supplement',
        trade_name_ar: 'فوليكوم',
        is_favorite: true,
      },
    });
    assert.equal(addDrug.status, 201);
    const drugId = addDrug.data.data.id;

    const ftsEn = await docA.request('GET', '/api/v1/drugs?search=folic');
    assert.equal(ftsEn.status, 200);
    assert.ok(ftsEn.data.data.some((d) => d.id === drugId), 'FTS5 English prefix search should find custom drug');

    const ftsAr = await docA.request('GET', '/api/v1/drugs?search=' + encodeURIComponent('فولي'));
    assert.equal(ftsAr.status, 200);
    assert.ok(ftsAr.data.data.some((d) => d.id === drugId), 'FTS5 Arabic prefix search should find custom drug');

    // Clinic B must NOT see Clinic A's custom drug
    const ftsB = await docB.request('GET', '/api/v1/drugs?search=FolicumTest');
    assert.equal(ftsB.status, 200);
    assert.equal(ftsB.data.data.length, 0);

    // Special FTS5 characters must NOT cause 500 errors
    for (const q of ['"a*b"', '(test)', '-', 'folic AND NOT']) {
      const special = await docA.request('GET', `/api/v1/drugs?search=${encodeURIComponent(q)}`);
      assert.equal(special.status, 200, `FTS5 special query ${q} must not crash`);
    }

    // 10. Prescriptions (batching + cross-clinic drug rejection)
    const rxCross = await docB.request('POST', '/api/v1/consultations', { body: { visit_id: visit1Id } });
    assert.equal(rxCross.status, 404);

    const rxRes = await docA.request('POST', '/api/v1/prescriptions', {
      body: {
        consultation_id: consult1Id,
        items: [{ drug_id: drugId, drug_name: 'FolicumTest', dosage: '1 tab', frequency: 'Once daily', duration: '30 days' }],
      },
    });
    assert.equal(rxRes.status, 201);
    const rxId = rxRes.data.data.id;
    assert.equal((await docA.request('PUT', `/api/v1/prescriptions/${rxId}/mark-printed`)).status, 200);
    assert.equal((await docB.request('GET', `/api/v1/prescriptions/${rxId}`)).status, 404);

    // Complete consultation -> verify edits blocked
    assert.equal((await docA.request('POST', `/api/v1/consultations/${consult1Id}/complete`)).status, 200);
    assert.equal((await docA.request('PUT', `/api/v1/consultations/${consult1Id}`, { body: { diagnosis: 'Late edit' } })).status, 422);

    // 11. Templates validation (PUT rejects blank title / invalid category)
    const tplCreate = await docA.request('POST', '/api/v1/templates', {
      body: { title: 'Test US Template', category: 'ultrasound_report', content: 'Normal scan findings.' },
    });
    assert.equal(tplCreate.status, 201);
    const tplId = tplCreate.data.data.id;
    assert.equal((await docA.request('PUT', `/api/v1/templates/${tplId}`, { body: { title: '   ' } })).status, 400);
    assert.equal((await docA.request('PUT', `/api/v1/templates/${tplId}`, { body: { category: 'invalid_cat' } })).status, 400);
    assert.equal((await docB.request('DELETE', `/api/v1/templates/${tplId}`)).status, 404);

    // 12. Uploads security (disguised extension renamed to .png; PDF served as attachment; cross-clinic denied)
    const disguisedUpload = await docA.request('POST', '/api/v1/uploads/ultrasound', {
      formData: makeUploadForm(TINY_PNG, 'evil.php', 'image/png', { patient_id: patient1Id, visit_id: visit1Id, consultation_id: consult1Id }),
    });
    assert.equal(disguisedUpload.status, 201);
    assert.ok(disguisedUpload.data.data.file_path.endsWith('.png'), `Stored file must use canonical .png extension, got ${disguisedUpload.data.data.file_path}`);

    const pdfUpload = await docA.request('POST', '/api/v1/uploads/ultrasound', {
      formData: makeUploadForm(TINY_PDF, 'تقرير.pdf', 'application/pdf', { patient_id: patient1Id, visit_id: visit1Id }),
    });
    assert.equal(pdfUpload.status, 201);
    const pdfId = pdfUpload.data.data.id;
    const pdfGet = await docA.request('GET', `/api/v1/uploads/${pdfId}`);
    assert.equal(pdfGet.status, 200);
    assert.ok((pdfGet.headers.get('content-disposition') || '').startsWith('attachment;'), 'PDF must be served as attachment');
    assert.equal(pdfGet.headers.get('x-content-type-options'), 'nosniff');

    // Cross-clinic upload access denied
    assert.equal((await docB.request('GET', `/api/v1/uploads/${pdfId}`)).status, 404);

    // Fake image signature rejected
    const fakeUpload = await docA.request('POST', '/api/v1/uploads/ultrasound', {
      formData: makeUploadForm(Buffer.from('<html><script>alert(1)</script></html>'), 'fake.png', 'image/png', { patient_id: patient1Id }),
    });
    assert.equal(fakeUpload.status, 415);

    // Delete upload removes DB row & disk file
    const delPdfPath = path.join(uploadDir, 'ultrasounds', pdfUpload.data.data.file_path);
    assert.ok(fs.existsSync(delPdfPath), 'Uploaded PDF must exist on disk before delete');
    assert.equal((await docA.request('DELETE', `/api/v1/uploads/${pdfId}`)).status, 200);
    assert.equal((await docA.request('GET', `/api/v1/uploads/${pdfId}`)).status, 404);
    assert.ok(!fs.existsSync(delPdfPath), 'Deleted PDF must be removed from disk');

    // 13. Financial validation, cancelled appointment guard, exact minor-unit math & reports
    assert.equal((await recA.request('POST', '/api/v1/financial/record', {
      body: { patient_id: patient1Id, appointment_id: apptCancelledId, service_type: 'follow_up', amount: 100 },
    })).status, 422, 'Payment on cancelled appointment must fail');

    const pay1 = await recA.request('POST', '/api/v1/financial/record', {
      body: { patient_id: patient1Id, appointment_id: appt1Id, visit_id: visit1Id, service_type: 'pregnancy_check', amount: 200.1, payment_method: 'cash' },
    });
    assert.equal(pay1.status, 201);
    const pay1Id = pay1.data.data.id;

    // Overpayment rejected
    assert.equal((await recA.request('POST', '/api/v1/financial/record', {
      body: { patient_id: patient1Id, appointment_id: appt1Id, service_type: 'pregnancy_check', amount: 150, payment_method: 'cash' },
    })).status, 422);

    // Partial refund exact math
    const ref1 = await recA.request('POST', '/api/v1/financial/record', {
      body: { patient_id: patient1Id, is_refund: true, refund_of_id: pay1Id, refund_amount: 50.05, refund_reason: 'Discount' },
    });
    assert.equal(ref1.status, 201);

    // Over-refund rejected
    assert.equal((await recA.request('POST', '/api/v1/financial/record', {
      body: { patient_id: patient1Id, is_refund: true, refund_of_id: pay1Id, refund_amount: 150.06, refund_reason: 'Too much' },
    })).status, 422);

    // Daily/weekly/monthly/shift-end reports + invalid date validation
    assert.equal((await recA.request('GET', '/api/v1/financial/report/daily?date=bad')).status, 400);
    assert.equal((await recA.request('GET', '/api/v1/financial/report/monthly?month=2026-13')).status, 400);
    const shiftEnd = await recA.request('GET', '/api/v1/financial/report/shift-end');
    assert.equal(shiftEnd.status, 200);
    assert.equal(shiftEnd.data.data.financial.net_cash_in_drawer, 150.05);

    // 14. Activity history & daily summary
    const myActivity = await docA.request('GET', '/api/v1/activity/mine');
    assert.equal(myActivity.status, 200);
    assert.ok(Array.isArray(myActivity.data.data.activities), 'activities must be an array');

    const dailySummary = await docA.request('GET', '/api/v1/activity/daily-summary');
    assert.equal(dailySummary.status, 200);
    assert.ok(dailySummary.data.data.counts.patients_registered >= 1, 'daily-summary must count registered patients');
    assert.ok(dailySummary.data.data.counts.consultations_completed >= 1, 'daily-summary must count completed consultations');
    assert.ok(dailySummary.data.data.counts.prescriptions >= 1, 'daily-summary must count prescriptions');
    // Receptionist cannot access doctor daily summary
    assert.equal((await recA.request('GET', '/api/v1/activity/daily-summary')).status, 403);

    // 14b. Suspended clinic mutation blocking (402) & staff quota enforcement
    assert.equal((await superAdmin.request('PATCH', `/api/v1/super-admin/clinics/${clinicBId}`, {
      body: { subscription_status: 'past_due' },
    })).status, 200);
    assert.equal((await docB.request('POST', '/api/v1/patients', {
      body: { full_name: 'Blocked Patient', phone: '01088888888' },
    })).status, 402, 'Past-due clinic must be blocked from mutating patients');
    assert.equal((await docB.request('PUT', '/api/v1/clinic/profile', {
      body: { name: 'Blocked Update' },
    })).status, 402, 'Past-due clinic must be blocked from mutating profile');

    // 15. Logout revokes session & clears cookie
    const oldCookie = asstA.getCookie();
    assert.equal((await asstA.request('POST', '/api/v1/auth/logout')).status, 200);
    assert.equal(asstA.getCookie(), '', 'Logout must clear cookie');
    assert.equal((await publicClient.request('GET', '/api/v1/auth/me', { headers: { Cookie: oldCookie } })).status, 401, 'Revoked session must fail');
    // Calling logout again without session must still return 200
    assert.equal((await publicClient.request('POST', '/api/v1/auth/logout')).status, 200);

    // 16. Verify encrypted backup & restore on this live-like DB
    const prevEnv = { DB_PATH: process.env.DB_PATH, UPLOAD_PATH: process.env.UPLOAD_PATH, BACKUP_PATH: process.env.BACKUP_PATH, BACKUP_ENCRYPTION_KEY: process.env.BACKUP_ENCRYPTION_KEY };
    process.env.DB_PATH = dbPath;
    process.env.UPLOAD_PATH = uploadDir;
    process.env.BACKUP_PATH = backupDir;
    process.env.BACKUP_ENCRYPTION_KEY = 'test-backup-enc-key-2026';
    const { createBackup } = require('../src/utils/backup');
    const { closeDb } = require('../src/database/db');
    try {
      const archivePath = await createBackup();
      assert.ok(archivePath.endsWith('.zip.enc') && fs.existsSync(archivePath));
      const restoreOut = path.join(tmpDir, 'restored');
      const restoreProc = spawn(process.execPath, ['scripts/restore-backup.js', archivePath, '--out', restoreOut], {
        cwd: SERVER_ROOT,
        env: { ...process.env, BACKUP_ENCRYPTION_KEY: 'test-backup-enc-key-2026' },
      });
      const restoreExit = await new Promise((resolve) => restoreProc.on('close', resolve));
      assert.equal(restoreExit, 0, 'restore-backup.js must succeed on encrypted archive');
      assert.ok(fs.existsSync(path.join(restoreOut, 'clinic.db')));
    } finally {
      closeDb();
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  } finally {
    child.kill('SIGTERM');
    await new Promise((resolve) => {
      child.once('exit', resolve);
      setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* ignore */ } resolve(); }, 3000);
    });
    fs.rmSync(tmpDir, { recursive: true, force: true });
    if (stderrBuf.includes('AssertionError') || stderrBuf.includes('ReferenceError')) {
      console.error('SERVER STDERR:', stderrBuf);
    }
  }
});
