'use strict';

/**
 * @fileoverview Multi-Tenant SaaS SQLite schema definition and idempotent migration runner
 * for the Ob/Gyn Clinic Management SaaS Platform.
 *
 * Supports:
 * - Full multi-tenancy via `clinic_id` isolation across all clinical & financial tables.
 * - SaaS subscription plans, clinic accounts, usage quotas, and billing invoices.
 * - Backward-compatible automatic column & constraint migrations for existing single-clinic DBs.
 * - Pre-seeded Egyptian market Ob/Gyn drug catalog, starter clinical templates, and demo tenant.
 *
 * @module database/schema
 */

const { getDb } = require('./db');
const { CLINIC_FEATURES } = require('../utils/clinicFeatures');

const DEFAULT_TRIAGE_VISIBLE_FIELDS = [
  'chief_complaint', 'lab_results', 'vital_signs', 'lmp_date',
  'gravida', 'para', 'abortions', 'ectopic_pregnancies',
  'living_children_male', 'living_children_female', 'delivery_interval', 'medical_history', 'attachments',
];
const DEFAULT_TRIAGE_SETTINGS_JSON = JSON.stringify({ visible_fields: DEFAULT_TRIAGE_VISIBLE_FIELDS, allowed_user_ids: null, reception_can_perform: false });

// ---------------------------------------------------------------------------
// DDL Statements (Fresh Install)
// ---------------------------------------------------------------------------

/** @type {string[]} Ordered array of CREATE TABLE IF NOT EXISTS statements */
const CREATE_TABLES = [
  `CREATE TABLE IF NOT EXISTS auth_sessions (
    jti        TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    clinic_id  INTEGER REFERENCES clinics(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL,
    revoked_at TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`,
  // ------------------------------------------------------------------
  // SUBSCRIPTION PLANS (SaaS Tiers)
  // ------------------------------------------------------------------
  `CREATE TABLE IF NOT EXISTS subscription_plans (
    id              TEXT    PRIMARY KEY,
    name            TEXT    NOT NULL,
    price_monthly   REAL    NOT NULL DEFAULT 0,
    currency        TEXT    NOT NULL DEFAULT 'EGP',
    max_users       INTEGER NOT NULL DEFAULT 3,
    max_patients    INTEGER NOT NULL DEFAULT 500,
    max_storage_mb  INTEGER NOT NULL DEFAULT 500,
    features_json   TEXT    NOT NULL DEFAULT '[]',
    feature_flags_json TEXT NOT NULL DEFAULT '["patients","appointments","triage","consultations","prescriptions","uploads","financial","drugs","templates","team_management","billing","clinic_printing","assistant_lab_customization","structured_obgyn_prescription","daily_summary"]',
    is_active       INTEGER NOT NULL DEFAULT 1,
    created_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`,

  // ------------------------------------------------------------------
  // CLINICS (SaaS Tenants)
  // ------------------------------------------------------------------
  `CREATE TABLE IF NOT EXISTS clinics (
    id                       INTEGER PRIMARY KEY AUTOINCREMENT,
    name                     TEXT    NOT NULL,
    slug                     TEXT    NOT NULL UNIQUE,
    owner_name               TEXT    NOT NULL,
    email                    TEXT    NOT NULL UNIQUE,
    phone                    TEXT,
    address                  TEXT,
    specialty                TEXT    NOT NULL DEFAULT 'Obstetrics & Gynecology',
    prescription_header      TEXT,
    prescription_footer      TEXT,
    report_header            TEXT,
    report_footer            TEXT,
    prescription_template_path TEXT,
    report_template_path      TEXT,
    clinic_logo_path          TEXT,
    prescription_template_layout_json TEXT,
    report_template_layout_json TEXT,
    assistant_lab_tests_json TEXT NOT NULL DEFAULT '["Hb","PLT","WBC","Ferritin","Blood Group","Urine Analysis","HbA1c","RBG","FBS","H1","H2","TSH","PRL","D-Dimer","AMH","FSH","LH","HIV","HBsAg","HCV","Semen"]',
    triage_settings_json TEXT NOT NULL DEFAULT '{"visible_fields":["chief_complaint","lab_results","vital_signs","lmp_date","gravida","para","abortions","ectopic_pregnancies","living_children_male","living_children_female","delivery_interval","medical_history","attachments"],"allowed_user_ids":null,"reception_can_perform":false}',
    patient_delete_user_ids_json TEXT NOT NULL DEFAULT '[]',
    prescription_paper_size TEXT NOT NULL DEFAULT 'A5',
    report_paper_size TEXT NOT NULL DEFAULT 'A4',
    prescription_print_mode TEXT NOT NULL DEFAULT 'clinic',
    default_consultation_fee REAL    NOT NULL DEFAULT 350,
    default_followup_fee     REAL    NOT NULL DEFAULT 150,
    default_ultrasound_fee   REAL    NOT NULL DEFAULT 250,
    currency                 TEXT    NOT NULL DEFAULT 'EGP',
    timezone                 TEXT    NOT NULL DEFAULT 'Africa/Cairo',
    enabled_features_json   TEXT    NOT NULL DEFAULT '["patients","appointments","triage","consultations","prescriptions","uploads","financial","drugs","templates","team_management","billing"]',
    plan_id                  TEXT    NOT NULL DEFAULT 'pro' REFERENCES subscription_plans(id),
    subscription_status      TEXT    NOT NULL DEFAULT 'active'
                                     CHECK(subscription_status IN ('trialing','active','past_due','suspended','cancelled')),
    trial_ends_at            TEXT,
    current_period_end       TEXT,
    max_users                INTEGER NOT NULL DEFAULT 10,
    max_patients             INTEGER NOT NULL DEFAULT 5000,
    max_storage_mb           INTEGER NOT NULL DEFAULT 5000,
    is_active                INTEGER NOT NULL DEFAULT 1,
    created_at               TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at               TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`,

  // ------------------------------------------------------------------
  // SUBSCRIPTION INVOICES (SaaS Billing History)
  // ------------------------------------------------------------------
  `CREATE TABLE IF NOT EXISTS subscription_invoices (
    id                   INTEGER PRIMARY KEY AUTOINCREMENT,
    clinic_id            INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    plan_id              TEXT    NOT NULL REFERENCES subscription_plans(id),
    amount               REAL    NOT NULL DEFAULT 0,
    currency             TEXT    NOT NULL DEFAULT 'EGP',
    status               TEXT    NOT NULL DEFAULT 'paid' CHECK(status IN ('paid','pending','failed','trial')),
    billing_period_start TEXT    NOT NULL,
    billing_period_end   TEXT    NOT NULL,
    paid_at              TEXT,
    notes                TEXT,
    created_at           TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`,

  // ------------------------------------------------------------------
  // USERS (Scoped to clinic_id; NULL only for super_admin)
  // ------------------------------------------------------------------
  `CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    clinic_id     INTEGER REFERENCES clinics(id) ON DELETE CASCADE,
    username      TEXT    NOT NULL,
    email         TEXT,
    password_hash TEXT    NOT NULL,
    role          TEXT    NOT NULL CHECK(role IN ('super_admin','receptionist','assistant_doctor','main_doctor')),
    full_name     TEXT    NOT NULL,
    is_owner      INTEGER NOT NULL DEFAULT 0,
    is_active     INTEGER NOT NULL DEFAULT 1,
    created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    UNIQUE(clinic_id, username)
  )`,

  // ------------------------------------------------------------------
  // PATIENTS
  // ------------------------------------------------------------------
  `CREATE TABLE IF NOT EXISTS patients (
    id                      INTEGER PRIMARY KEY AUTOINCREMENT,
    clinic_id               INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    patient_code            TEXT    NOT NULL,
    full_name               TEXT    NOT NULL,
    date_of_birth           TEXT,
    age                     INTEGER,
    phone                   TEXT    NOT NULL DEFAULT '',
    secondary_phone         TEXT,
    address                 TEXT,
    national_id             TEXT,
    emergency_contact_name  TEXT,
    emergency_contact_phone TEXT,
    blood_type              TEXT    CHECK(blood_type IN ('A+','A-','B+','B-','AB+','AB-','O+','O-',NULL)),
    created_at              TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at              TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    UNIQUE(clinic_id, patient_code)
  )`,

  // ------------------------------------------------------------------
  // APPOINTMENTS
  // ------------------------------------------------------------------
  `CREATE TABLE IF NOT EXISTS appointments (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    clinic_id        INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    patient_id       INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    visit_type       TEXT    NOT NULL CHECK(visit_type IN ('new_consultation','follow_up','pregnancy_check','ultrasound_only')),
    appointment_date TEXT    NOT NULL,
    appointment_time TEXT,
    service_fee      REAL    NOT NULL DEFAULT 0,
    status           TEXT    NOT NULL DEFAULT 'booked'
                               CHECK(status IN ('booked','checked_in','in_triage','ready_for_doctor','in_consultation','completed','cancelled')),
    notes            TEXT,
    booked_by        INTEGER REFERENCES users(id),
    created_at       TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`,

  // ------------------------------------------------------------------
  // VISITS
  // ------------------------------------------------------------------
  `CREATE TABLE IF NOT EXISTS visits (
    id                    INTEGER PRIMARY KEY AUTOINCREMENT,
    clinic_id             INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    appointment_id        INTEGER REFERENCES appointments(id) ON DELETE SET NULL,
    patient_id            INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    visit_date            TEXT    NOT NULL DEFAULT (date('now')),
    status                TEXT    NOT NULL DEFAULT 'checked_in'
                                    CHECK(status IN ('checked_in','in_triage','ready_for_doctor','in_consultation','completed','cancelled')),
    checked_in_at         TEXT    DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    chief_complaint       TEXT,
    bp_systolic           INTEGER,
    bp_diastolic          INTEGER,
    weight_kg             REAL,
    pulse_bpm             INTEGER,
    temperature_celsius   REAL,
    lmp_date              TEXT,
    edd_date              TEXT,
    gestational_age_weeks INTEGER,
    gestational_age_days  INTEGER,
    gravida               INTEGER,
    para                  INTEGER,
    para_first            INTEGER,
    para_second           INTEGER,
    abortions             INTEGER,
    ectopic_pregnancies   INTEGER,
    living_children       INTEGER,
    living_children_male  INTEGER,
    living_children_female INTEGER,
    past_surgeries        TEXT,
    chronic_conditions    TEXT,
    allergies             TEXT,
    current_medications   TEXT,
    triage_notes          TEXT,
    last_delivery_date    TEXT,
    last_delivery_interval REAL,
    last_delivery_unit    TEXT CHECK(last_delivery_unit IN ('M','Y',NULL)),
    last_delivery_type    TEXT CHECK(last_delivery_type IN ('N','CS','VBAC',NULL)),
    last_delivery_cs_count INTEGER CHECK(last_delivery_cs_count BETWEEN 1 AND 30 OR last_delivery_cs_count IS NULL),
    requested_labs_json   TEXT,
    other_lab_requested   TEXT,
    lab_results_json      TEXT,
    lab_result_dates_json TEXT,
    other_lab_results     TEXT,
    hsg_notes             TEXT,
    lap_notes             TEXT,
    triage_completed_at   TEXT,
    triage_by             INTEGER REFERENCES users(id),
    triage_lock_user_id   INTEGER,
    triage_lock_token     TEXT,
    triage_lock_expires_at TEXT
  )`,

  // ------------------------------------------------------------------
  // CONSULTATIONS
  // ------------------------------------------------------------------
  `CREATE TABLE IF NOT EXISTS consultations (
    id                     INTEGER PRIMARY KEY AUTOINCREMENT,
    clinic_id              INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    visit_id               INTEGER NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
    patient_id             INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    diagnosis              TEXT,
    clinical_notes         TEXT,
    ultrasound_report      TEXT,
    obgyn_data_json        TEXT,
    operative_notes        TEXT,
    follow_up_date         TEXT,
    follow_up_instructions TEXT,
    is_completed           INTEGER NOT NULL DEFAULT 0,
    completed_at           TEXT,
    updated_at             TEXT    DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    doctor_id              INTEGER REFERENCES users(id)
  )`,

  // ------------------------------------------------------------------
  // PRESCRIPTIONS
  // ------------------------------------------------------------------
  `CREATE TABLE IF NOT EXISTS prescriptions (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    clinic_id       INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    consultation_id INTEGER REFERENCES consultations(id) ON DELETE CASCADE,
    patient_id      INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    is_printed      INTEGER NOT NULL DEFAULT 0,
    prescribed_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    doctor_id       INTEGER REFERENCES users(id)
  )`,

  // Reusable clinic-owned prescription sets (independent of patient visits).
  `CREATE TABLE IF NOT EXISTS prescription_templates (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    clinic_id   INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    items_json  TEXT NOT NULL,
    created_by  INTEGER REFERENCES users(id),
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    UNIQUE (clinic_id, name)
  )`,

  // ------------------------------------------------------------------
  // PRESCRIPTION_ITEMS
  // ------------------------------------------------------------------
  `CREATE TABLE IF NOT EXISTS prescription_items (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    prescription_id INTEGER NOT NULL REFERENCES prescriptions(id) ON DELETE CASCADE,
    drug_name       TEXT    NOT NULL,
    generic_name    TEXT,
    dosage          TEXT    NOT NULL DEFAULT '',
    frequency       TEXT    NOT NULL DEFAULT '',
    duration        TEXT    NOT NULL DEFAULT '',
    instructions    TEXT,
    sort_order      INTEGER NOT NULL DEFAULT 0,
    is_custom       INTEGER NOT NULL DEFAULT 0,
    drug_id         INTEGER REFERENCES drugs(id) ON DELETE SET NULL
  )`,

  // ------------------------------------------------------------------
  // DRUGS (clinic_id NULL = global catalog; non-null = clinic custom drug)
  // ------------------------------------------------------------------
  `CREATE TABLE IF NOT EXISTS drugs (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    clinic_id         INTEGER REFERENCES clinics(id) ON DELETE CASCADE,
    trade_name        TEXT    NOT NULL,
    generic_name      TEXT,
    category          TEXT    NOT NULL CHECK(category IN ('obstetric','gynecologic','supplement','analgesic','antibiotic','other')),
    strength          TEXT,
    form              TEXT,
    manufacturer      TEXT,
    is_favorite       INTEGER NOT NULL DEFAULT 0,
    is_custom         INTEGER NOT NULL DEFAULT 0,
    default_dosage    TEXT,
    default_frequency TEXT,
    default_duration  TEXT,
    trade_name_ar     TEXT,
    search_alias_ar   TEXT,
    default_dosage_ar TEXT,
    default_frequency_ar TEXT,
    default_duration_ar TEXT,
    default_instructions_ar TEXT,
    created_at        TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`,

  // ------------------------------------------------------------------
  // PER-CLINIC DRUG FAVORITES (multi-tenant safe favorites)
  // ------------------------------------------------------------------
  `CREATE TABLE IF NOT EXISTS global_catalog_imports (
    source_key      TEXT PRIMARY KEY,
    imported_count  INTEGER NOT NULL DEFAULT 0,
    matched_count   INTEGER NOT NULL DEFAULT 0,
    imported_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`,

  `CREATE TABLE IF NOT EXISTS clinic_drug_favorites (
    clinic_id  INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    drug_id    INTEGER NOT NULL REFERENCES drugs(id) ON DELETE CASCADE,
    created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    PRIMARY KEY (clinic_id, drug_id)
  )`,

  // Arabic default regimen curated by each clinic for a shared or local drug.
  `CREATE TABLE IF NOT EXISTS clinic_drug_regimens (
    clinic_id              INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    drug_id                INTEGER NOT NULL REFERENCES drugs(id) ON DELETE CASCADE,
    default_dosage_ar      TEXT,
    default_frequency_ar   TEXT,
    default_duration_ar    TEXT,
    default_instructions_ar TEXT,
    updated_by             INTEGER REFERENCES users(id),
    updated_at             TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    PRIMARY KEY (clinic_id, drug_id)
  )`,

  // ------------------------------------------------------------------
  // TEMPLATES (clinic_id NULL = starter templates; non-null = clinic templates)
  // ------------------------------------------------------------------
  `CREATE TABLE IF NOT EXISTS templates (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    clinic_id  INTEGER REFERENCES clinics(id) ON DELETE CASCADE,
    title      TEXT    NOT NULL,
    category   TEXT    NOT NULL CHECK(category IN ('ultrasound_report','operative_notes','prescription','general')),
    content    TEXT    NOT NULL,
    is_report_template INTEGER NOT NULL DEFAULT 0,
    source_template_id INTEGER REFERENCES templates(id) ON DELETE SET NULL,
    is_hidden  INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER REFERENCES users(id),
    created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT    DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`,

  // ------------------------------------------------------------------
  // FINANCIAL_RECORDS
  // ------------------------------------------------------------------
  `CREATE TABLE IF NOT EXISTS financial_records (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    clinic_id      INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    visit_id       INTEGER REFERENCES visits(id) ON DELETE SET NULL,
    appointment_id INTEGER REFERENCES appointments(id) ON DELETE SET NULL,
    patient_id     INTEGER REFERENCES patients(id) ON DELETE SET NULL,
    service_type   TEXT    NOT NULL,
    amount         REAL    NOT NULL DEFAULT 0,
    payment_method TEXT    NOT NULL CHECK(payment_method IN ('cash','insurance','card')),
    is_refund      INTEGER NOT NULL DEFAULT 0,
    refund_amount  REAL    NOT NULL DEFAULT 0,
    refund_reason  TEXT,
    refund_of_id   INTEGER REFERENCES financial_records(id) ON DELETE SET NULL,
    notes          TEXT,
    recorded_by    INTEGER REFERENCES users(id),
    recorded_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    recorded_local_date TEXT
  )`,

  // ------------------------------------------------------------------
  // AUDIT_LOG
  // ------------------------------------------------------------------
  `CREATE TABLE IF NOT EXISTS audit_log (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    clinic_id   INTEGER REFERENCES clinics(id) ON DELETE CASCADE,
    user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
    action      TEXT    NOT NULL,
    entity_type TEXT    NOT NULL,
    entity_id   INTEGER,
    details     TEXT,
    ip_address  TEXT,
    created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`,

  `CREATE TABLE IF NOT EXISTS platform_updates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    version TEXT,
    body TEXT NOT NULL,
    is_published INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    published_at TEXT
  )`,

  // ------------------------------------------------------------------
  // ULTRASOUND_ATTACHMENTS
  // ------------------------------------------------------------------
  `CREATE TABLE IF NOT EXISTS ultrasound_attachments (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    clinic_id         INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    visit_id          INTEGER REFERENCES visits(id) ON DELETE CASCADE,
    consultation_id   INTEGER REFERENCES consultations(id) ON DELETE SET NULL,
    patient_id        INTEGER REFERENCES patients(id) ON DELETE CASCADE,
    file_path         TEXT    NOT NULL,
    original_filename TEXT    NOT NULL,
    file_size         INTEGER,
    mime_type         TEXT,
    notes             TEXT,
    uploaded_at       TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    uploaded_by       INTEGER REFERENCES users(id)
  )`,
];

// ---------------------------------------------------------------------------
// Backward-compatible column upgrades for pre-SaaS databases
// ---------------------------------------------------------------------------

/**
 * Helper: checks if a column exists on a table.
 * @param {import('better-sqlite3').Database} db
 * @param {string} table
 * @param {string} column
 * @returns {boolean}
 */
function hasColumn(db, table, column) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  return cols.some((c) => c.name === column);
}

/**
 * Adds a column if it does not already exist.
 */
function ensureColumn(db, table, column, ddlType) {
  if (!hasColumn(db, table, column)) {
    db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddlType}`).run();
  }
}

/**
 * SQLite cannot drop NOT NULL from a column with ALTER TABLE. Rebuild the
 * legacy appointments table transactionally, preserving every column and row.
 */
function makeAppointmentTimeNullable(db) {
  const timeColumn = db.prepare('PRAGMA table_info(appointments)')
    .all()
    .find((column) => column.name === 'appointment_time');
  if (!timeColumn?.notnull) return;

  const table = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'appointments'").get();
  if (!table?.sql) throw new Error('Cannot migrate appointments: table definition is missing.');

  const createSql = table.sql
    .replace(/^CREATE TABLE\s+(?:IF NOT EXISTS\s+)?(?:appointments|"appointments"|`appointments`|\[appointments\])\s*\(/i,
      'CREATE TABLE appointments_optional_time (')
    .replace(/(\bappointment_time\s+TEXT)\s+NOT\s+NULL\b/i, '$1');

  if (createSql === table.sql || !/CREATE TABLE appointments_optional_time/i.test(createSql)) {
    throw new Error('Cannot migrate appointments: could not safely update the appointment_time constraint.');
  }

  const columns = db.prepare('PRAGMA table_info(appointments)').all().map(({ name }) => `"${name.replace(/"/g, '""')}"`);
  if (!columns.length) throw new Error('Cannot migrate appointments: table has no columns.');
  const columnList = columns.join(', ');
  const foreignKeysEnabled = db.pragma('foreign_keys', { simple: true });

  if (foreignKeysEnabled) db.pragma('foreign_keys = OFF');
  try {
    db.transaction(() => {
      db.exec(createSql);
      db.exec(`INSERT INTO appointments_optional_time (${columnList}) SELECT ${columnList} FROM appointments`);
      db.exec('DROP TABLE appointments');
      db.exec('ALTER TABLE appointments_optional_time RENAME TO appointments');
    })();
  } finally {
    if (foreignKeysEnabled) db.pragma('foreign_keys = ON');
  }

  console.log('[Schema] Migrated appointments to allow bookings without a time.');
}

/**
 * Upgrades legacy single-tenant tables so existing data is preserved
 * under clinic_id = 1 and all missing columns are added safely.
 * @param {import('better-sqlite3').Database} db
 */
function upgradeLegacySchema(db) {
  // Ensure default clinic exists before backfilling clinic_id = 1
  const clinicCount = db.prepare('SELECT COUNT(*) as cnt FROM clinics').get().cnt;
  const legacyRows = ['users', 'patients', 'appointments', 'visits', 'consultations', 'prescriptions']
    .reduce((sum, table) => sum + (db.prepare(`SELECT COUNT(*) as cnt FROM ${table}`).get().cnt || 0), 0);
  if (clinicCount === 0 && legacyRows > 0) {
    const trialEnd = new Date(Date.now() + 14 * 86400_000).toISOString();
    const periodEnd = new Date(Date.now() + 365 * 86400_000).toISOString();
    db.prepare(`
      INSERT INTO clinics (
        id, name, slug, owner_name, email, phone, address, specialty,
        prescription_header, prescription_footer, plan_id, subscription_status,
        trial_ends_at, current_period_end, max_users, max_patients, max_storage_mb
      ) VALUES (
        1, 'Al-Mostafa Ob/Gyn Center', 'demo-clinic', 'Dr. Mostafa', 'demo@obgyn-saas.local',
        '01000000000', 'Cairo, Egypt', 'Obstetrics & Gynecology',
        'Al-Mostafa Ob/Gyn Center — Obstetrics, Gynecology & Fetal Ultrasound',
        'For emergencies, please contact the clinic reception.',
        'pro', 'active', ?, ?, 10, 5000, 5000
      )
    `).run(trialEnd, periodEnd);
  }

  // Upgrade users table if missing clinic_id or super_admin role
  const usersSqlRow = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").get();
  if (usersSqlRow && (!hasColumn(db, 'users', 'clinic_id') || !usersSqlRow.sql.includes('super_admin'))) {
    db.pragma('foreign_keys = OFF');
    try {
      db.transaction(() => {
        db.prepare(`
          CREATE TABLE users_new (
            id            INTEGER PRIMARY KEY AUTOINCREMENT,
            clinic_id     INTEGER REFERENCES clinics(id) ON DELETE CASCADE,
            username      TEXT    NOT NULL,
            email         TEXT,
            password_hash TEXT    NOT NULL,
            role          TEXT    NOT NULL CHECK(role IN ('super_admin','receptionist','assistant_doctor','main_doctor')),
            full_name     TEXT    NOT NULL,
            is_owner      INTEGER NOT NULL DEFAULT 0,
            is_active     INTEGER NOT NULL DEFAULT 1,
            created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
            UNIQUE(clinic_id, username)
          )
        `).run();
        db.prepare(`
          INSERT INTO users_new (id, clinic_id, username, email, password_hash, role, full_name, is_owner, is_active, created_at)
          SELECT id, 1, username, ${hasColumn(db, 'users', 'email') ? 'email' : 'NULL'}, password_hash, role, full_name, ${hasColumn(db, 'users', 'is_owner') ? 'is_owner' : '0'}, is_active, created_at FROM users
        `).run();
        db.prepare('DROP TABLE users').run();
        db.prepare('ALTER TABLE users_new RENAME TO users').run();
      })();
    } finally {
      db.pragma('foreign_keys = ON');
    }
    const fkIssues = db.pragma('foreign_key_check');
    if (fkIssues.length > 0) console.warn('[Schema] foreign_key_check after users rebuild:', fkIssues.length);
  }

  ensureColumn(db, 'subscription_plans', 'feature_flags_json', `TEXT NOT NULL DEFAULT '["patients","appointments","triage","consultations","prescriptions","uploads","financial","drugs","templates","team_management","billing","clinic_printing","assistant_lab_customization","structured_obgyn_prescription","daily_summary"]'`);
  ensureColumn(db, 'clinics', 'enabled_features_json', `TEXT NOT NULL DEFAULT '["patients","appointments","triage","consultations","prescriptions","uploads","financial","drugs","templates","team_management","billing"]'`);
  ensureColumn(db, 'clinics', 'report_header', 'TEXT');
  ensureColumn(db, 'clinics', 'report_footer', 'TEXT');
  ensureColumn(db, 'clinics', 'prescription_template_path', 'TEXT');
  ensureColumn(db, 'clinics', 'report_template_path', 'TEXT');
  ensureColumn(db, 'clinics', 'clinic_logo_path', 'TEXT');
  ensureColumn(db, 'clinics', 'prescription_template_layout_json', 'TEXT');
  ensureColumn(db, 'clinics', 'report_template_layout_json', 'TEXT');
  ensureColumn(db, 'clinics', 'prescription_paper_size', "TEXT NOT NULL DEFAULT 'A5'");
  ensureColumn(db, 'clinics', 'report_paper_size', "TEXT NOT NULL DEFAULT 'A4'");
  ensureColumn(db, 'clinics', 'prescription_print_mode', "TEXT NOT NULL DEFAULT 'clinic'");
  ensureColumn(db, 'clinics', 'assistant_lab_tests_json', `TEXT NOT NULL DEFAULT '["Hb","PLT","WBC","Ferritin","Blood Group","Urine Analysis","HbA1c","RBG","FBS","H1","H2","TSH","PRL","D-Dimer","AMH","FSH","LH","HIV","HBsAg","HCV","Semen"]'`);
  ensureColumn(db, 'clinics', 'triage_settings_json', `TEXT NOT NULL DEFAULT '${DEFAULT_TRIAGE_SETTINGS_JSON}'`);
  ensureColumn(db, 'clinics', 'patient_delete_user_ids_json', `TEXT NOT NULL DEFAULT '[]'`);
  ensureColumn(db, 'users', 'is_owner', 'INTEGER NOT NULL DEFAULT 0');
  db.prepare(`
    UPDATE users SET is_owner = 1
    WHERE role = 'main_doctor' AND clinic_id IS NOT NULL
      AND id = (SELECT MIN(owner.id) FROM users owner WHERE owner.clinic_id = users.clinic_id AND owner.role = 'main_doctor')
      AND NOT EXISTS (SELECT 1 FROM users owner WHERE owner.clinic_id = users.clinic_id AND owner.is_owner = 1)
  `).run();

  // Upgrade patients table (add clinic_id, national_id, scoped patient_code unique)
  if (!hasColumn(db, 'patients', 'clinic_id')) {
    db.pragma('foreign_keys = OFF');
    try {
      db.transaction(() => {
        db.prepare(`
          CREATE TABLE patients_new (
            id                      INTEGER PRIMARY KEY AUTOINCREMENT,
            clinic_id               INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
            patient_code            TEXT    NOT NULL,
            full_name               TEXT    NOT NULL,
            date_of_birth           TEXT,
            age                     INTEGER,
            phone                   TEXT    NOT NULL DEFAULT '',
            secondary_phone         TEXT,
            address                 TEXT,
            national_id             TEXT,
            emergency_contact_name  TEXT,
            emergency_contact_phone TEXT,
            blood_type              TEXT    CHECK(blood_type IN ('A+','A-','B+','B-','AB+','AB-','O+','O-',NULL)),
            created_at              TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
            updated_at              TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
            UNIQUE(clinic_id, patient_code)
          )
        `).run();
        db.prepare(`
          INSERT INTO patients_new (
            id, clinic_id, patient_code, full_name, date_of_birth, age, phone,
            secondary_phone, address, emergency_contact_name, emergency_contact_phone,
            blood_type, created_at, updated_at
          )
          SELECT id, 1, patient_code, full_name, date_of_birth, age, phone,
                 secondary_phone, address, emergency_contact_name, emergency_contact_phone,
                 blood_type, created_at, updated_at
          FROM patients
        `).run();
        db.prepare('DROP TABLE patients').run();
        db.prepare('ALTER TABLE patients_new RENAME TO patients').run();
      })();
    } finally {
      db.pragma('foreign_keys = ON');
    }
    const fkIssues = db.pragma('foreign_key_check');
    if (fkIssues.length > 0) console.warn('[Schema] foreign_key_check after patients rebuild:', fkIssues.length);
  } else {
    ensureColumn(db, 'patients', 'national_id', 'TEXT');
  }

  // Upgrade appointments
  ensureColumn(db, 'appointments', 'clinic_id', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn(db, 'appointments', 'service_fee', 'REAL NOT NULL DEFAULT 0');
  makeAppointmentTimeNullable(db);

  // Upgrade visits
  ensureColumn(db, 'visits', 'clinic_id', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn(db, 'visits', 'checked_in_at', 'TEXT');
  ensureColumn(db, 'visits', 'temperature_celsius', 'REAL');
  ensureColumn(db, 'visits', 'living_children', 'INTEGER');
  ensureColumn(db, 'visits', 'allergies', 'TEXT');
  ensureColumn(db, 'visits', 'current_medications', 'TEXT');
  ensureColumn(db, 'visits', 'last_delivery_date', 'TEXT');
  ensureColumn(db, 'visits', 'para_first', 'INTEGER');
  ensureColumn(db, 'visits', 'para_second', 'INTEGER');
  ensureColumn(db, 'visits', 'ectopic_pregnancies', 'INTEGER');
  ensureColumn(db, 'visits', 'living_children_male', 'INTEGER');
  ensureColumn(db, 'visits', 'living_children_female', 'INTEGER');
  ensureColumn(db, 'visits', 'last_delivery_interval', 'REAL');
  ensureColumn(db, 'visits', 'last_delivery_unit', 'TEXT');
  ensureColumn(db, 'visits', 'last_delivery_type', 'TEXT');
  ensureColumn(db, 'visits', 'last_delivery_cs_count', 'INTEGER');
  ensureColumn(db, 'visits', 'requested_labs_json', 'TEXT');
  ensureColumn(db, 'visits', 'other_lab_requested', 'TEXT');
  ensureColumn(db, 'visits', 'lab_results_json', 'TEXT');
  ensureColumn(db, 'visits', 'lab_result_dates_json', 'TEXT');
  ensureColumn(db, 'visits', 'other_lab_results', 'TEXT');
  ensureColumn(db, 'visits', 'hsg_notes', 'TEXT');
  ensureColumn(db, 'visits', 'lap_notes', 'TEXT');
  ensureColumn(db, 'visits', 'triage_lock_user_id', 'INTEGER');
  ensureColumn(db, 'visits', 'triage_lock_token', 'TEXT');
  ensureColumn(db, 'visits', 'triage_lock_expires_at', 'TEXT');

  // The visit state machine supports cancellation before consultation. Rebuild legacy
  // SQLite tables whose CHECK constraint predates that state, preserving every row and FK.
  const visitsDefinition = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'visits'").get()?.sql;
  const statusConstraint = visitsDefinition?.match(/CHECK\s*\(\s*status\s+IN\s*\(([^)]*)\)\s*\)/i);
  if (statusConstraint && !/['"]cancelled['"]/i.test(statusConstraint[1])) {
    const rebuiltDefinition = visitsDefinition
      .replace(/^CREATE TABLE\s+visits\b/i, 'CREATE TABLE visits_new')
      .replace(statusConstraint[0], statusConstraint[0].replace(statusConstraint[1], `${statusConstraint[1]},'cancelled'`));
    if (rebuiltDefinition === visitsDefinition) {
      throw new Error('Could not prepare visits table migration for cancellation status.');
    }

    db.pragma('foreign_keys = OFF');
    try {
      db.transaction(() => {
        db.exec(rebuiltDefinition);
        db.exec('INSERT INTO visits_new SELECT * FROM visits');
        db.exec('DROP TABLE visits');
        db.exec('ALTER TABLE visits_new RENAME TO visits');
      })();
    } finally {
      db.pragma('foreign_keys = ON');
    }
  }

  // Upgrade consultations
  ensureColumn(db, 'consultations', 'clinic_id', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn(db, 'consultations', 'follow_up_date', 'TEXT');
  ensureColumn(db, 'consultations', 'is_completed', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'consultations', 'updated_at', 'TEXT');
  ensureColumn(db, 'consultations', 'obgyn_data_json', 'TEXT');

  // Upgrade prescriptions & prescription_items
  ensureColumn(db, 'prescriptions', 'clinic_id', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn(db, 'prescriptions', 'is_printed', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'prescription_items', 'generic_name', 'TEXT');
  ensureColumn(db, 'prescription_items', 'sort_order', 'INTEGER NOT NULL DEFAULT 0');

  // Upgrade drugs & templates
  ensureColumn(db, 'drugs', 'clinic_id', 'INTEGER');
  ensureColumn(db, 'drugs', 'is_custom', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'drugs', 'trade_name_ar', 'TEXT');
  ensureColumn(db, 'drugs', 'search_alias_ar', 'TEXT');
  ensureColumn(db, 'drugs', 'default_dosage_ar', 'TEXT');
  ensureColumn(db, 'drugs', 'default_frequency_ar', 'TEXT');
  ensureColumn(db, 'drugs', 'default_duration_ar', 'TEXT');
  ensureColumn(db, 'drugs', 'default_instructions_ar', 'TEXT');
  ensureColumn(db, 'prescription_items', 'drug_id', 'INTEGER REFERENCES drugs(id) ON DELETE SET NULL');
  ensureColumn(db, 'templates', 'clinic_id', 'INTEGER');
  ensureColumn(db, 'templates', 'updated_at', 'TEXT');
  ensureColumn(db, 'templates', 'is_report_template', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'templates', 'source_template_id', 'INTEGER');
  ensureColumn(db, 'templates', 'is_hidden', 'INTEGER NOT NULL DEFAULT 0');

  // Upgrade financial_records (allow nullable patient_id + 'card' payment_method + extra cols)
  const finSqlRow = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='financial_records'").get();
  if (finSqlRow && (!hasColumn(db, 'financial_records', 'clinic_id') || !finSqlRow.sql.includes("'card'"))) {
    const legacyFinancialValue = (column, fallback = 'NULL') => hasColumn(db, 'financial_records', column) ? column : fallback;
    db.pragma('foreign_keys = OFF');
    try {
      db.transaction(() => {
        db.prepare(`
          CREATE TABLE financial_records_new (
            id             INTEGER PRIMARY KEY AUTOINCREMENT,
            clinic_id      INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
            visit_id       INTEGER REFERENCES visits(id) ON DELETE SET NULL,
            appointment_id INTEGER REFERENCES appointments(id) ON DELETE SET NULL,
            patient_id     INTEGER REFERENCES patients(id) ON DELETE SET NULL,
            service_type   TEXT    NOT NULL,
            amount         REAL    NOT NULL DEFAULT 0,
            payment_method TEXT    NOT NULL CHECK(payment_method IN ('cash','insurance','card')),
            is_refund      INTEGER NOT NULL DEFAULT 0,
            refund_amount  REAL    NOT NULL DEFAULT 0,
            refund_reason  TEXT,
            refund_of_id   INTEGER REFERENCES financial_records(id) ON DELETE SET NULL,
            notes          TEXT,
            recorded_by    INTEGER REFERENCES users(id),
            recorded_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
            recorded_local_date TEXT
          )
        `).run();
        db.prepare(`
          INSERT INTO financial_records_new (
            id, clinic_id, visit_id, appointment_id, patient_id, service_type, amount,
            payment_method, is_refund, refund_amount, refund_reason, refund_of_id,
            notes, recorded_by, recorded_at, recorded_local_date
          )
          SELECT id, ${legacyFinancialValue('clinic_id', '1')}, ${legacyFinancialValue('visit_id')},
                 ${legacyFinancialValue('appointment_id')}, ${legacyFinancialValue('patient_id')},
                 service_type, amount, payment_method, ${legacyFinancialValue('is_refund', '0')},
                 ${legacyFinancialValue('refund_amount', '0')}, ${legacyFinancialValue('refund_reason')},
                 ${legacyFinancialValue('refund_of_id')}, ${legacyFinancialValue('notes')},
                 ${legacyFinancialValue('recorded_by')}, ${legacyFinancialValue('recorded_at', "strftime('%Y-%m-%dT%H:%M:%fZ','now')")},
                 ${legacyFinancialValue('recorded_local_date')}
          FROM financial_records
        `).run();
        db.prepare('DROP TABLE financial_records').run();
        db.prepare('ALTER TABLE financial_records_new RENAME TO financial_records').run();
      })();
    } finally {
      db.pragma('foreign_keys = ON');
    }
    const fkIssues = db.pragma('foreign_key_check');
    if (fkIssues.length > 0) console.warn('[Schema] foreign_key_check after financial_records rebuild:', fkIssues.length);
  }
  ensureColumn(db, 'financial_records', 'refund_of_id', 'INTEGER');
  ensureColumn(db, 'financial_records', 'recorded_local_date', 'TEXT');
  const missingLocalDates = db.prepare(`
    SELECT fr.id, fr.recorded_at, c.timezone
    FROM financial_records fr LEFT JOIN clinics c ON c.id = fr.clinic_id
    WHERE fr.recorded_local_date IS NULL
  `).all();
  const updateLocalDate = db.prepare('UPDATE financial_records SET recorded_local_date = ? WHERE id = ?');
  const { localDate } = require('../utils/clinicTime');
  const backfillLocalDates = db.transaction(() => {
    for (const row of missingLocalDates) {
      const timestamp = new Date(row.recorded_at);
      if (!Number.isNaN(timestamp.getTime())) {
        let localDay;
        try { localDay = localDate(timestamp, row.timezone || 'Africa/Cairo'); }
        catch { localDay = localDate(timestamp, 'Africa/Cairo'); }
        updateLocalDate.run(localDay, row.id);
      }
    }
  });
  backfillLocalDates();

  // Upgrade audit_log & ultrasound_attachments
  ensureColumn(db, 'audit_log', 'clinic_id', 'INTEGER');
  ensureColumn(db, 'ultrasound_attachments', 'clinic_id', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn(db, 'ultrasound_attachments', 'patient_id', 'INTEGER');
  ensureColumn(db, 'ultrasound_attachments', 'mime_type', 'TEXT');
}

/** @type {string[]} CREATE INDEX IF NOT EXISTS statements (run AFTER column migrations) */
const CREATE_INDEXES = [
  // Clinics & Users
  `CREATE INDEX IF NOT EXISTS idx_clinics_slug           ON clinics(slug)`,
  `CREATE INDEX IF NOT EXISTS idx_clinics_plan           ON clinics(plan_id)`,
  `CREATE INDEX IF NOT EXISTS idx_users_clinic           ON users(clinic_id)`,
  `CREATE INDEX IF NOT EXISTS idx_auth_sessions_user     ON auth_sessions(user_id, expires_at)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_uniq ON users(email) WHERE email IS NOT NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_users_superadmin_username_uniq ON users(LOWER(username)) WHERE clinic_id IS NULL`,
  `CREATE INDEX IF NOT EXISTS idx_invoices_clinic        ON subscription_invoices(clinic_id)`,

  // Patients
  `CREATE INDEX IF NOT EXISTS idx_patients_clinic        ON patients(clinic_id)`,
  `CREATE INDEX IF NOT EXISTS idx_patients_clinic_created ON patients(clinic_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_patients_phone         ON patients(clinic_id, phone)`,
  `CREATE INDEX IF NOT EXISTS idx_patients_secondary_phone ON patients(clinic_id, secondary_phone)`,
  `CREATE INDEX IF NOT EXISTS idx_patients_code          ON patients(clinic_id, patient_code)`,
  `CREATE INDEX IF NOT EXISTS idx_patients_full_name     ON patients(clinic_id, full_name)`,

  // Appointments
  `CREATE INDEX IF NOT EXISTS idx_appointments_clinic    ON appointments(clinic_id)`,
  `CREATE INDEX IF NOT EXISTS idx_appointments_date      ON appointments(clinic_id, appointment_date)`,
  `CREATE INDEX IF NOT EXISTS idx_appointments_date_status ON appointments(clinic_id, appointment_date, status)`,
  `CREATE INDEX IF NOT EXISTS idx_appointments_patient   ON appointments(patient_id)`,
  `CREATE INDEX IF NOT EXISTS idx_appointments_status    ON appointments(clinic_id, status)`,

  // Visits
  `CREATE INDEX IF NOT EXISTS idx_visits_clinic          ON visits(clinic_id)`,
  `CREATE INDEX IF NOT EXISTS idx_visits_patient         ON visits(patient_id)`,
  `CREATE INDEX IF NOT EXISTS idx_visits_clinic_patient_date ON visits(clinic_id, patient_id, visit_date DESC, id DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_visits_date            ON visits(clinic_id, visit_date)`,
  `CREATE INDEX IF NOT EXISTS idx_visits_status          ON visits(clinic_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_visits_appointment     ON visits(appointment_id)`,

  // Consultations
  `CREATE INDEX IF NOT EXISTS idx_consultations_clinic   ON consultations(clinic_id)`,
  `CREATE INDEX IF NOT EXISTS idx_consultations_visit    ON consultations(visit_id)`,
  `CREATE INDEX IF NOT EXISTS idx_consultations_patient  ON consultations(patient_id)`,
  `CREATE INDEX IF NOT EXISTS idx_consultations_doctor   ON consultations(doctor_id)`,

  // Prescriptions
  `CREATE INDEX IF NOT EXISTS idx_prescriptions_clinic   ON prescriptions(clinic_id)`,
  `CREATE INDEX IF NOT EXISTS idx_prescriptions_consult  ON prescriptions(consultation_id)`,
  `CREATE INDEX IF NOT EXISTS idx_prescriptions_patient  ON prescriptions(patient_id)`,

  // Prescription items
  `CREATE INDEX IF NOT EXISTS idx_prescription_items_rx  ON prescription_items(prescription_id)`,
  `CREATE INDEX IF NOT EXISTS idx_prescription_items_drug ON prescription_items(drug_id)`,

  // Drugs
  `CREATE INDEX IF NOT EXISTS idx_drugs_clinic           ON drugs(clinic_id)`,
  `CREATE INDEX IF NOT EXISTS idx_drugs_trade_name       ON drugs(trade_name)`,
  `CREATE INDEX IF NOT EXISTS idx_drugs_generic_name     ON drugs(generic_name)`,
  `CREATE INDEX IF NOT EXISTS idx_drugs_global_generic   ON drugs(generic_name COLLATE NOCASE) WHERE clinic_id IS NULL`,
  `CREATE INDEX IF NOT EXISTS idx_drugs_category         ON drugs(category)`,
  `CREATE INDEX IF NOT EXISTS idx_prescription_templates_clinic ON prescription_templates(clinic_id, name)`,
  `CREATE INDEX IF NOT EXISTS idx_clinic_drug_regimens_clinic ON clinic_drug_regimens(clinic_id, drug_id)`,

  // Templates
  `CREATE INDEX IF NOT EXISTS idx_templates_clinic       ON templates(clinic_id)`,
  `CREATE INDEX IF NOT EXISTS idx_templates_category     ON templates(category)`,

  // Financial
  `CREATE INDEX IF NOT EXISTS idx_financial_clinic       ON financial_records(clinic_id)`,
  `CREATE INDEX IF NOT EXISTS idx_financial_patient      ON financial_records(patient_id)`,
  `CREATE INDEX IF NOT EXISTS idx_financial_appointment  ON financial_records(clinic_id, appointment_id)`,
  `CREATE INDEX IF NOT EXISTS idx_financial_refund_of    ON financial_records(clinic_id, refund_of_id)`,
  `CREATE INDEX IF NOT EXISTS idx_financial_recorded_at  ON financial_records(clinic_id, recorded_at)`,
  `CREATE INDEX IF NOT EXISTS idx_financial_local_date   ON financial_records(clinic_id, recorded_local_date)`,
  `CREATE INDEX IF NOT EXISTS idx_financial_visit        ON financial_records(visit_id)`,

  // Audit log
  `CREATE INDEX IF NOT EXISTS idx_audit_clinic           ON audit_log(clinic_id)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_user             ON audit_log(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_entity           ON audit_log(entity_type, entity_id)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_created          ON audit_log(created_at)`,

  // Ultrasound attachments
  `CREATE INDEX IF NOT EXISTS idx_ultrasound_clinic      ON ultrasound_attachments(clinic_id)`,
  `CREATE INDEX IF NOT EXISTS idx_ultrasound_patient     ON ultrasound_attachments(clinic_id, patient_id)`,
  `CREATE INDEX IF NOT EXISTS idx_ultrasound_consult     ON ultrasound_attachments(clinic_id, consultation_id)`,
  `CREATE INDEX IF NOT EXISTS idx_ultrasound_visit       ON ultrasound_attachments(visit_id)`,
];

// ---------------------------------------------------------------------------
// SaaS Plan Seed Data
// ---------------------------------------------------------------------------

const PLAN_SEEDS = [
  {
    id: 'starter',
    name: 'Starter Clinic',
    price_monthly: 499,
    currency: 'EGP',
    max_users: 3,
    max_patients: 500,
    max_storage_mb: 500,
    features_json: JSON.stringify([
      'Up to 3 Staff Accounts (Doctor, Assistant, Reception)',
      'Up to 500 Patient Records',
      '500 MB Ultrasound Storage',
      'Full EMR, Queue & e-Prescription',
      'Shift-End Financial Reconciliation',
    ]),
  },
  {
    id: 'pro',
    name: 'Pro Ob/Gyn Center',
    price_monthly: 1299,
    currency: 'EGP',
    max_users: 10,
    max_patients: 5000,
    max_storage_mb: 5000,
    features_json: JSON.stringify([
      'Up to 10 Staff Accounts',
      'Up to 5,000 Patient Records',
      '5 GB Ultrasound Storage',
      'Clinic Logo & Structured OB/GYN Prescription Sheet',
      'Daily, Weekly & Monthly Analytics',
      'Reusable Ultrasound & Operative Templates',
    ]),
  },
  {
    id: 'enterprise',
    name: 'Medical Center Enterprise',
    price_monthly: 2999,
    currency: 'EGP',
    max_users: 100,
    max_patients: 100000,
    max_storage_mb: 50000,
    features_json: JSON.stringify([
      'Up to 100 Staff Accounts',
      '100,000+ Patient Records',
      '50 GB Ultrasound Storage',
      'Priority Cloud Support & Dedicated Backups',
      'Multi-Doctor & Multi-Workstation Access',
    ]),
  },
];

// ---------------------------------------------------------------------------
// Drug Seed Data – Egyptian Market Ob/Gyn Drugs (Global Catalog)
// ---------------------------------------------------------------------------

const DRUG_SEEDS = [
  // Obstetric
  { trade_name:'Utrogestan',     generic_name:'Progesterone',                 category:'obstetric',   strength:'200 mg',   form:'Vaginal capsule', manufacturer:'Besins Healthcare',   default_dosage:'200 mg', default_frequency:'Twice daily', default_duration:'12 weeks' },
  { trade_name:'Duphaston',      generic_name:'Dydrogesterone',               category:'obstetric',   strength:'10 mg',    form:'Tablet',          manufacturer:'Abbott',              default_dosage:'10 mg',  default_frequency:'Twice daily', default_duration:'3 months' },
  { trade_name:'Cyclogest',      generic_name:'Progesterone',                 category:'obstetric',   strength:'400 mg',   form:'Pessary',         manufacturer:'Actavis',             default_dosage:'400 mg', default_frequency:'Once daily',  default_duration:'10 weeks' },
  { trade_name:'Clomid',         generic_name:'Clomiphene Citrate',           category:'obstetric',   strength:'50 mg',    form:'Tablet',          manufacturer:'Sanofi',              default_dosage:'50 mg',  default_frequency:'Once daily',  default_duration:'5 days'   },
  { trade_name:'Pregnyl',        generic_name:'Human Chorionic Gonadotropin', category:'obstetric',   strength:'5000 IU',  form:'Injection',       manufacturer:'Organon',             default_dosage:'5000 IU', default_frequency:'Single dose', default_duration:'1 day' },
  { trade_name:'Gonal-F',        generic_name:'Follitropin Alfa',             category:'obstetric',   strength:'75 IU',    form:'Injection pen',   manufacturer:'Merck Serono',        default_dosage:'75 IU',  default_frequency:'Once daily',  default_duration:'10 days'  },
  { trade_name:'Puregon',        generic_name:'Follitropin Beta',             category:'obstetric',   strength:'100 IU',   form:'Injection pen',   manufacturer:'Organon',             default_dosage:'100 IU', default_frequency:'Once daily',  default_duration:'10 days'  },
  { trade_name:'Syntocinon',     generic_name:'Oxytocin',                     category:'obstetric',   strength:'10 IU/mL', form:'Injection',       manufacturer:'Novartis',            default_dosage:'10 IU',  default_frequency:'As directed', default_duration:'Labour'   },
  { trade_name:'Cytotec',        generic_name:'Misoprostol',                  category:'obstetric',   strength:'200 mcg',  form:'Tablet',          manufacturer:'Pfizer',              default_dosage:'200 mcg', default_frequency:'As directed', default_duration:'1 day'  },
  { trade_name:'Nifedipin',      generic_name:'Nifedipine',                   category:'obstetric',   strength:'20 mg',    form:'Tablet SR',       manufacturer:'MASH',                default_dosage:'20 mg',  default_frequency:'Twice daily', default_duration:'As needed'},
  { trade_name:'Isoxsuprine',    generic_name:'Isoxsuprine HCl',              category:'obstetric',   strength:'10 mg',    form:'Tablet',          manufacturer:'Pharco',              default_dosage:'10 mg',  default_frequency:'Three times daily', default_duration:'2 weeks'},
  { trade_name:'Adalat Retard',  generic_name:'Nifedipine',                   category:'obstetric',   strength:'20 mg',    form:'Tablet',          manufacturer:'Bayer',               default_dosage:'20 mg',  default_frequency:'Twice daily', default_duration:'As needed'},
  { trade_name:'Methergine',     generic_name:'Methylergometrine',            category:'obstetric',   strength:'0.2 mg',   form:'Tablet',          manufacturer:'Novartis',            default_dosage:'0.2 mg', default_frequency:'Three times daily', default_duration:'3 days'},

  // Gynecologic
  { trade_name:'Diane-35',       generic_name:'Cyproterone/Ethinyl Estradiol',category:'gynecologic', strength:'2/0.035 mg',form:'Tablet',         manufacturer:'Bayer',               default_dosage:'1 tab',  default_frequency:'Once daily',  default_duration:'21 days'  },
  { trade_name:'Yasmin',         generic_name:'Drospirenone/Ethinyl Estradiol',category:'gynecologic',strength:'3/0.03 mg', form:'Tablet',         manufacturer:'Bayer',               default_dosage:'1 tab',  default_frequency:'Once daily',  default_duration:'21 days'  },
  { trade_name:'Gynera',         generic_name:'Gestodene/Ethinyl Estradiol',  category:'gynecologic', strength:'75/20 mcg', form:'Tablet',         manufacturer:'Bayer',               default_dosage:'1 tab',  default_frequency:'Once daily',  default_duration:'21 days'  },
  { trade_name:'Provera',        generic_name:'Medroxyprogesterone',          category:'gynecologic', strength:'10 mg',     form:'Tablet',         manufacturer:'Pfizer',              default_dosage:'10 mg',  default_frequency:'Once daily',  default_duration:'10 days'  },
  { trade_name:'Primolut N',     generic_name:'Norethisterone',               category:'gynecologic', strength:'5 mg',      form:'Tablet',         manufacturer:'Bayer',               default_dosage:'5 mg',   default_frequency:'Three times daily', default_duration:'10 days'},
  { trade_name:'Premarin',       generic_name:'Conjugated Estrogens',         category:'gynecologic', strength:'0.625 mg',  form:'Tablet',         manufacturer:'Pfizer',              default_dosage:'0.625 mg', default_frequency:'Once daily', default_duration:'Cyclic'  },
  { trade_name:'Femoston',       generic_name:'Estradiol/Dydrogesterone',     category:'gynecologic', strength:'2/10 mg',   form:'Tablet',         manufacturer:'Abbott',              default_dosage:'1 tab',  default_frequency:'Once daily',  default_duration:'28 days'  },
  { trade_name:'Gynazole',       generic_name:'Butoconazole nitrate',         category:'gynecologic', strength:'2%',        form:'Vaginal cream',  manufacturer:'Pharmos',             default_dosage:'5 g',    default_frequency:'Once daily',  default_duration:'3 days'   },
  { trade_name:'Nystatin Vaginal',generic_name:'Nystatin',                    category:'gynecologic', strength:'100,000 IU',form:'Vaginal tablet', manufacturer:'Squibb',              default_dosage:'1 tab',  default_frequency:'Once daily',  default_duration:'14 days'  },
  { trade_name:'Metronidazole Vaginal', generic_name:'Metronidazole',         category:'gynecologic', strength:'500 mg',    form:'Vaginal tablet', manufacturer:'Pharco',              default_dosage:'1 tab',  default_frequency:'Once nightly', default_duration:'7 days'  },
  { trade_name:'Diflucan',       generic_name:'Fluconazole',                  category:'gynecologic', strength:'150 mg',    form:'Capsule',        manufacturer:'Pfizer',              default_dosage:'150 mg', default_frequency:'Single dose', default_duration:'1 day'    },

  // Supplements
  { trade_name:'Elevit',         generic_name:'Multivitamin + Folic Acid',    category:'supplement',  strength:'800 mcg FA',form:'Tablet',         manufacturer:'Bayer',               default_dosage:'1 tab',  default_frequency:'Once daily',  default_duration:'Throughout pregnancy'},
  { trade_name:'Pregnacare',     generic_name:'Pregnancy Multivitamin',       category:'supplement',  strength:'400 mcg FA',form:'Tablet',         manufacturer:'Vitabiotics',         default_dosage:'1 tab',  default_frequency:'Once daily',  default_duration:'Throughout pregnancy'},
  { trade_name:'Iberet Folic',   generic_name:'Iron + Folic Acid',            category:'supplement',  strength:'105 mg Fe', form:'Tablet',         manufacturer:'Abbott',              default_dosage:'1 tab',  default_frequency:'Once daily',  default_duration:'4 months' },
  { trade_name:'Ferroglobin',    generic_name:'Ferrous Bisglycinate + Vit C', category:'supplement',  strength:'30 mg Fe',  form:'Syrup',          manufacturer:'Vitabiotics',         default_dosage:'15 mL',  default_frequency:'Twice daily', default_duration:'3 months' },
  { trade_name:'Calcium Sandoz', generic_name:'Calcium + Vit D3',            category:'supplement',  strength:'500/200 IU',form:'Tablet',         manufacturer:'Novartis',            default_dosage:'1 tab',  default_frequency:'Twice daily', default_duration:'Throughout pregnancy'},
  { trade_name:'Neurobion',      generic_name:'Vitamin B complex',            category:'supplement',  strength:'B1/B6/B12', form:'Tablet',         manufacturer:'Merck',               default_dosage:'1 tab',  default_frequency:'Once daily',  default_duration:'1 month'  },
  { trade_name:'Folicap',        generic_name:'Folic Acid',                   category:'supplement',  strength:'5 mg',      form:'Tablet',         manufacturer:'Eipico',              default_dosage:'5 mg',   default_frequency:'Once daily',  default_duration:'First trimester'},
  { trade_name:'D-Care 1000',    generic_name:'Vitamin D3',                   category:'supplement',  strength:'1000 IU',   form:'Tablet',         manufacturer:'Pharco',              default_dosage:'1 tab',  default_frequency:'Once daily',  default_duration:'3 months' },
  { trade_name:'Omega-3 Forte',  generic_name:'Omega-3 Fatty Acids',          category:'supplement',  strength:'1000 mg',   form:'Soft capsule',   manufacturer:'GlaxoSmithKline',     default_dosage:'1 cap',  default_frequency:'Once daily',  default_duration:'Throughout pregnancy'},

  // Analgesics
  { trade_name:'Panadol',        generic_name:'Paracetamol',                  category:'analgesic',   strength:'500 mg',    form:'Tablet',         manufacturer:'GlaxoSmithKline',     default_dosage:'1-2 tabs', default_frequency:'Every 6 hours PRN', default_duration:'3 days'},
  { trade_name:'Brufen',         generic_name:'Ibuprofen',                    category:'analgesic',   strength:'400 mg',    form:'Tablet',         manufacturer:'Abbott',              default_dosage:'400 mg', default_frequency:'Three times daily', default_duration:'5 days'},
  { trade_name:'Buscopan',       generic_name:'Hyoscine Butylbromide',        category:'analgesic',   strength:'10 mg',     form:'Tablet',         manufacturer:'Boehringer Ingelheim',default_dosage:'10 mg',  default_frequency:'Three times daily', default_duration:'3 days'},
  { trade_name:'Voltaren',       generic_name:'Diclofenac Sodium',            category:'analgesic',   strength:'50 mg',     form:'Tablet',         manufacturer:'Novartis',            default_dosage:'50 mg',  default_frequency:'Twice daily',  default_duration:'5 days'   },
  { trade_name:'Tramal',         generic_name:'Tramadol HCl',                 category:'analgesic',   strength:'50 mg',     form:'Capsule',        manufacturer:'Gruenenthal',         default_dosage:'50 mg',  default_frequency:'Every 6 hours PRN', default_duration:'3 days'},

  // Antibiotics
  { trade_name:'Augmentin',      generic_name:'Amoxicillin/Clavulanate',      category:'antibiotic',  strength:'625 mg',    form:'Tablet',         manufacturer:'GlaxoSmithKline',     default_dosage:'625 mg', default_frequency:'Twice daily',  default_duration:'7 days'   },
  { trade_name:'Flagyl',         generic_name:'Metronidazole',                category:'antibiotic',  strength:'500 mg',    form:'Tablet',         manufacturer:'Sanofi',              default_dosage:'500 mg', default_frequency:'Three times daily', default_duration:'7 days'},
  { trade_name:'Erythrocin',     generic_name:'Erythromycin',                 category:'antibiotic',  strength:'500 mg',    form:'Tablet',         manufacturer:'Abbott',              default_dosage:'500 mg', default_frequency:'Twice daily',  default_duration:'7 days'   },
  { trade_name:'Zinnat',         generic_name:'Cefuroxime',                   category:'antibiotic',  strength:'500 mg',    form:'Tablet',         manufacturer:'GlaxoSmithKline',     default_dosage:'500 mg', default_frequency:'Twice daily',  default_duration:'7 days'   },
  { trade_name:'Suprax',         generic_name:'Cefixime',                     category:'antibiotic',  strength:'200 mg',    form:'Tablet',         manufacturer:'Hikma',               default_dosage:'200 mg', default_frequency:'Twice daily',  default_duration:'7 days'   },
  { trade_name:'Doxycycline',    generic_name:'Doxycycline HCl',              category:'antibiotic',  strength:'100 mg',    form:'Capsule',        manufacturer:'MASH',                default_dosage:'100 mg', default_frequency:'Twice daily',  default_duration:'7 days'   },

  // Other
  { trade_name:'Ranitidine',     generic_name:'Ranitidine HCl',               category:'other',       strength:'150 mg',    form:'Tablet',         manufacturer:'Eipico',              default_dosage:'150 mg', default_frequency:'Twice daily',  default_duration:'4 weeks'  },
  { trade_name:'Gaviscon',       generic_name:'Sodium Alginate',              category:'other',       strength:'500 mg',    form:'Tablet',         manufacturer:'Reckitt',             default_dosage:'2 tabs', default_frequency:'After meals',  default_duration:'As needed'},
  { trade_name:'Zofran',         generic_name:'Ondansetron',                  category:'other',       strength:'4 mg',      form:'Tablet',         manufacturer:'GlaxoSmithKline',     default_dosage:'4 mg',   default_frequency:'Every 8 hours PRN', default_duration:'3 days'},
  { trade_name:'Maxolon',        generic_name:'Metoclopramide',               category:'other',       strength:'10 mg',     form:'Tablet',         manufacturer:'Sanofi',              default_dosage:'10 mg',  default_frequency:'Three times daily', default_duration:'5 days'},
  { trade_name:'Heparin Cream',  generic_name:'Heparinoid',                   category:'other',       strength:'0.3%',      form:'Cream',          manufacturer:'Fada',                default_dosage:'Apply thin layer', default_frequency:'Three times daily', default_duration:'2 weeks'},
];

const TEMPLATE_SEEDS = [
  {
    title: 'First Trimester Viability Scan',
    category: 'ultrasound_report',
    content:
`SINGLETON INTRAUTERINE GESTATION:
- Gestational Sac: Regular, well-defined, intrauterine.
- Crown-Rump Length (CRL): ___ mm corresponding to ___ weeks + ___ days.
- Fetal Cardiac Activity: Positive (FHR ___ bpm).
- Yolk Sac: Normal appearance, ___ mm.
- Adnexa: Both ovaries normal, no adnexal masses or free fluid in pouch of Douglas.
Impression: Single viable intrauterine pregnancy.`
  },
  {
    title: 'Second/Third Trimester Obstetric Ultrasound',
    category: 'ultrasound_report',
    content:
`OBSTETRIC ULTRASOUND REPORT:
- Presentation: Cephalic / Breech
- Fetal Cardiac Activity: Positive, FHR ___ bpm
- Biometry: BPD ___ mm | HC ___ mm | AC ___ mm | FL ___ mm
- Estimated Fetal Weight (EFW): ___ grams
- Placenta: Anterior / Posterior / Fundal, Grade ___ , well away from internal os
- Amniotic Fluid Index (AFI): ___ cm (Normal)
- Impression: Single live intrauterine fetus corresponding to ___ weeks.`
  },
  {
    title: 'Lower Segment Cesarean Section (LSCS) Operative Note',
    category: 'operative_notes',
    content:
`PROCEDURE: Elective / Emergency Lower Segment Cesarean Section (LSCS)
ANESTHESIA: Spinal Anesthesia
FINDINGS & STEPS:
- Pfannenstiel skin incision, layers opened in anatomical order.
- Transverse lower uterine segment incision made.
- Delivery of live ___ baby (Apgar ___ / ___).
- Placenta and membranes delivered complete.
- Uterine incision closed in two layers using Vicryl #1.
- Hemostasis secured, abdominal wall closed in layers.
- Estimated Blood Loss: ___ mL. Patient stable.`
  },
];

const MEDICAL_REPORT_SEEDS = [
  {
    title: 'تقرير طبي لطلب إجازة', category: 'general', is_report_template: 1,
    content: 'تقرير طبي لطلب إجازة\nتشهد عيادة {{clinic_name}} بأن المريضة/ {{patient_name}} قد راجعت العيادة بتاريخ {{date}}، ويوصي الطبيب بمنحها إجازة لمدة {{leave_duration|مدة الإجازة}} {{leave_unit|الوحدة}}.\nصدر هذا التقرير بناءً على طلب المريضة لتقديمه إلى الجهة المعنية، بعد مراجعة الطبيب وتوقيعه.'
  },
  {
    title: 'تقرير متابعة حمل', category: 'general', is_report_template: 1,
    content: 'تقرير متابعة حمل\nتفيد عيادة {{clinic_name}} بأن المريضة/ {{patient_name}} تتابع الحمل بالعيادة.\nعمر الحمل المسجل: {{gestational_age|عمر الحمل}}\nموعد الولادة المتوقع المسجل: {{edd|موعد الولادة المتوقع}}\nأُعد التقرير بناءً على البيانات المسجلة بملف المريضة، ويعتمد بعد مراجعة الطبيب وتوقيعه.'
  },
];

// ---------------------------------------------------------------------------
// Triggers
// ---------------------------------------------------------------------------
const CREATE_TRIGGERS = [
  `CREATE TRIGGER IF NOT EXISTS trg_prevent_clinic_hard_delete
   BEFORE DELETE ON clinics
   FOR EACH ROW
   BEGIN
     SELECT RAISE(ABORT, 'Clinic records are retained permanently; deactivate the clinic instead.');
   END`,
  `CREATE TRIGGER IF NOT EXISTS trg_patients_updated_at
   AFTER UPDATE ON patients
   FOR EACH ROW
   BEGIN
     UPDATE patients SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = OLD.id;
   END`,
  `CREATE TRIGGER IF NOT EXISTS trg_clinics_updated_at
   AFTER UPDATE ON clinics
   FOR EACH ROW
   BEGIN
     UPDATE clinics SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = OLD.id;
   END`,
  `CREATE TRIGGER IF NOT EXISTS trg_patients_clinic_immutable
   BEFORE UPDATE OF clinic_id ON patients FOR EACH ROW
   WHEN NEW.clinic_id <> OLD.clinic_id
   BEGIN SELECT RAISE(ABORT, 'Patient records cannot be moved between clinics.'); END`,
  `CREATE TRIGGER IF NOT EXISTS trg_appointments_patient_tenant_insert
   BEFORE INSERT ON appointments FOR EACH ROW
   WHEN NOT EXISTS (SELECT 1 FROM patients p WHERE p.id = NEW.patient_id AND p.clinic_id = NEW.clinic_id)
   BEGIN SELECT RAISE(ABORT, 'Cross-clinic patient link rejected.'); END`,
  `CREATE TRIGGER IF NOT EXISTS trg_appointments_patient_tenant_update
   BEFORE UPDATE OF clinic_id, patient_id ON appointments FOR EACH ROW
   WHEN NOT EXISTS (SELECT 1 FROM patients p WHERE p.id = NEW.patient_id AND p.clinic_id = NEW.clinic_id)
   BEGIN SELECT RAISE(ABORT, 'Cross-clinic patient link rejected.'); END`,
  `CREATE TRIGGER IF NOT EXISTS trg_visits_tenant_links_insert
   BEFORE INSERT ON visits FOR EACH ROW
   WHEN NOT EXISTS (SELECT 1 FROM patients p WHERE p.id = NEW.patient_id AND p.clinic_id = NEW.clinic_id)
     OR (NEW.appointment_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM appointments a WHERE a.id = NEW.appointment_id AND a.clinic_id = NEW.clinic_id AND a.patient_id = NEW.patient_id
     ))
   BEGIN SELECT RAISE(ABORT, 'Cross-clinic patient or appointment link rejected.'); END`,
  `CREATE TRIGGER IF NOT EXISTS trg_visits_tenant_links_update
   BEFORE UPDATE OF clinic_id, patient_id, appointment_id ON visits FOR EACH ROW
   WHEN NOT EXISTS (SELECT 1 FROM patients p WHERE p.id = NEW.patient_id AND p.clinic_id = NEW.clinic_id)
     OR (NEW.appointment_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM appointments a WHERE a.id = NEW.appointment_id AND a.clinic_id = NEW.clinic_id AND a.patient_id = NEW.patient_id
     ))
   BEGIN SELECT RAISE(ABORT, 'Cross-clinic patient or appointment link rejected.'); END`,
  `CREATE TRIGGER IF NOT EXISTS trg_consultations_tenant_links_insert
   BEFORE INSERT ON consultations FOR EACH ROW
   WHEN NOT EXISTS (SELECT 1 FROM patients p WHERE p.id = NEW.patient_id AND p.clinic_id = NEW.clinic_id)
     OR NOT EXISTS (SELECT 1 FROM visits v WHERE v.id = NEW.visit_id AND v.clinic_id = NEW.clinic_id AND v.patient_id = NEW.patient_id)
   BEGIN SELECT RAISE(ABORT, 'Cross-clinic patient or visit link rejected.'); END`,
  `CREATE TRIGGER IF NOT EXISTS trg_consultations_tenant_links_update
   BEFORE UPDATE OF clinic_id, patient_id, visit_id ON consultations FOR EACH ROW
   WHEN NOT EXISTS (SELECT 1 FROM patients p WHERE p.id = NEW.patient_id AND p.clinic_id = NEW.clinic_id)
     OR NOT EXISTS (SELECT 1 FROM visits v WHERE v.id = NEW.visit_id AND v.clinic_id = NEW.clinic_id AND v.patient_id = NEW.patient_id)
   BEGIN SELECT RAISE(ABORT, 'Cross-clinic patient or visit link rejected.'); END`,
  `CREATE TRIGGER IF NOT EXISTS trg_prescriptions_tenant_links_insert
   BEFORE INSERT ON prescriptions FOR EACH ROW
   WHEN NOT EXISTS (SELECT 1 FROM patients p WHERE p.id = NEW.patient_id AND p.clinic_id = NEW.clinic_id)
     OR (NEW.consultation_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM consultations c WHERE c.id = NEW.consultation_id AND c.clinic_id = NEW.clinic_id AND c.patient_id = NEW.patient_id
     ))
   BEGIN SELECT RAISE(ABORT, 'Cross-clinic patient or consultation link rejected.'); END`,
  `CREATE TRIGGER IF NOT EXISTS trg_prescriptions_tenant_links_update
   BEFORE UPDATE OF clinic_id, patient_id, consultation_id ON prescriptions FOR EACH ROW
   WHEN NOT EXISTS (SELECT 1 FROM patients p WHERE p.id = NEW.patient_id AND p.clinic_id = NEW.clinic_id)
     OR (NEW.consultation_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM consultations c WHERE c.id = NEW.consultation_id AND c.clinic_id = NEW.clinic_id AND c.patient_id = NEW.patient_id
     ))
   BEGIN SELECT RAISE(ABORT, 'Cross-clinic patient or consultation link rejected.'); END`,
  `CREATE TRIGGER IF NOT EXISTS trg_financial_tenant_links_insert
   BEFORE INSERT ON financial_records FOR EACH ROW
   WHEN (NEW.patient_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM patients p WHERE p.id = NEW.patient_id AND p.clinic_id = NEW.clinic_id))
     OR (NEW.visit_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM visits v WHERE v.id = NEW.visit_id AND v.clinic_id = NEW.clinic_id AND (NEW.patient_id IS NULL OR v.patient_id = NEW.patient_id)
     ))
     OR (NEW.appointment_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM appointments a WHERE a.id = NEW.appointment_id AND a.clinic_id = NEW.clinic_id AND (NEW.patient_id IS NULL OR a.patient_id = NEW.patient_id)
     ))
   BEGIN SELECT RAISE(ABORT, 'Cross-clinic financial patient link rejected.'); END`,
  `CREATE TRIGGER IF NOT EXISTS trg_financial_tenant_links_update
   BEFORE UPDATE OF clinic_id, patient_id, visit_id, appointment_id ON financial_records FOR EACH ROW
   WHEN (NEW.patient_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM patients p WHERE p.id = NEW.patient_id AND p.clinic_id = NEW.clinic_id))
     OR (NEW.visit_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM visits v WHERE v.id = NEW.visit_id AND v.clinic_id = NEW.clinic_id AND (NEW.patient_id IS NULL OR v.patient_id = NEW.patient_id)
     ))
     OR (NEW.appointment_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM appointments a WHERE a.id = NEW.appointment_id AND a.clinic_id = NEW.clinic_id AND (NEW.patient_id IS NULL OR a.patient_id = NEW.patient_id)
     ))
   BEGIN SELECT RAISE(ABORT, 'Cross-clinic financial patient link rejected.'); END`,
  `CREATE TRIGGER IF NOT EXISTS trg_financial_refund_tenant_insert
   BEFORE INSERT ON financial_records FOR EACH ROW
   WHEN NEW.refund_of_id IS NOT NULL AND NOT EXISTS (
     SELECT 1 FROM financial_records parent WHERE parent.id = NEW.refund_of_id AND parent.clinic_id = NEW.clinic_id
   )
   BEGIN SELECT RAISE(ABORT, 'Cross-clinic refund link rejected.'); END`,
  `CREATE TRIGGER IF NOT EXISTS trg_financial_refund_tenant_update
   BEFORE UPDATE OF clinic_id, refund_of_id ON financial_records FOR EACH ROW
   WHEN NEW.refund_of_id IS NOT NULL AND NOT EXISTS (
     SELECT 1 FROM financial_records parent WHERE parent.id = NEW.refund_of_id AND parent.clinic_id = NEW.clinic_id
   )
   BEGIN SELECT RAISE(ABORT, 'Cross-clinic refund link rejected.'); END`,
  `CREATE TRIGGER IF NOT EXISTS trg_attachments_tenant_links_insert
   BEFORE INSERT ON ultrasound_attachments FOR EACH ROW
   WHEN (NEW.patient_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM patients p WHERE p.id = NEW.patient_id AND p.clinic_id = NEW.clinic_id))
     OR (NEW.visit_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM visits v WHERE v.id = NEW.visit_id AND v.clinic_id = NEW.clinic_id AND (NEW.patient_id IS NULL OR v.patient_id = NEW.patient_id)
     ))
     OR (NEW.consultation_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM consultations c WHERE c.id = NEW.consultation_id AND c.clinic_id = NEW.clinic_id AND (NEW.patient_id IS NULL OR c.patient_id = NEW.patient_id)
     ))
   BEGIN SELECT RAISE(ABORT, 'Cross-clinic attachment patient link rejected.'); END`,
  `CREATE TRIGGER IF NOT EXISTS trg_attachments_tenant_links_update
   BEFORE UPDATE OF clinic_id, patient_id, visit_id, consultation_id ON ultrasound_attachments FOR EACH ROW
   WHEN (NEW.patient_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM patients p WHERE p.id = NEW.patient_id AND p.clinic_id = NEW.clinic_id))
     OR (NEW.visit_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM visits v WHERE v.id = NEW.visit_id AND v.clinic_id = NEW.clinic_id AND (NEW.patient_id IS NULL OR v.patient_id = NEW.patient_id)
     ))
     OR (NEW.consultation_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM consultations c WHERE c.id = NEW.consultation_id AND c.clinic_id = NEW.clinic_id AND (NEW.patient_id IS NULL OR c.patient_id = NEW.patient_id)
     ))
   BEGIN SELECT RAISE(ABORT, 'Cross-clinic attachment patient link rejected.'); END`,
];

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Migrates legacy patient codes to five-digit, clinic-scoped codes and stores
 * only the last issued number per clinic so a deleted code is never reused.
 * @param {import('better-sqlite3').Database} db
 */
function migratePatientCodes(db) {
  db.prepare(`
    CREATE TABLE IF NOT EXISTS patient_code_sequences (
      clinic_id INTEGER PRIMARY KEY REFERENCES clinics(id) ON DELETE CASCADE,
      last_issued INTEGER NOT NULL DEFAULT 0 CHECK(last_issued BETWEEN 0 AND 99999)
    )
  `).run();

  const clinics = db.prepare('SELECT id FROM clinics ORDER BY id').all();
  const patientsForClinic = db.prepare('SELECT id, patient_code FROM patients WHERE clinic_id = ? ORDER BY id');
  const updateCode = db.prepare('UPDATE patients SET patient_code = ? WHERE id = ? AND clinic_id = ?');
  const upsertSequence = db.prepare(`
    INSERT INTO patient_code_sequences (clinic_id, last_issued) VALUES (?, ?)
    ON CONFLICT(clinic_id) DO UPDATE SET last_issued = MAX(patient_code_sequences.last_issued, excluded.last_issued)
  `);

  db.transaction(() => {
    for (const clinic of clinics) {
      const patients = patientsForClinic.all(clinic.id);
      const used = new Set(patients
        .map((patient) => String(patient.patient_code || ''))
        .filter((code) => /^\d{5}$/.test(code) && Number(code) > 0));
      let nextCandidate = 1;

      for (const patient of patients) {
        const oldCode = String(patient.patient_code || '');
        if (/^\d{5}$/.test(oldCode) && Number(oldCode) > 0) continue;
        while (nextCandidate <= 99999 && used.has(String(nextCandidate).padStart(5, '0'))) nextCandidate += 1;
        if (nextCandidate > 99999) {
          if (used.has('00000')) throw new Error(`Clinic ${clinic.id} has reached the five-digit patient-code capacity.`);
          updateCode.run('00000', patient.id, clinic.id);
          used.add('00000');
          continue;
        }
        const code = String(nextCandidate).padStart(5, '0');
        updateCode.run(code, patient.id, clinic.id);
        used.add(code);
        nextCandidate += 1;
      }

      const lastIssued = used.size ? Array.from(used, Number).reduce((highest, value) => Math.max(highest, value), 0) : 0;
      upsertSequence.run(clinic.id, lastIssued);
    }
  }).immediate();
}

/**
 * Generates a clinic-scoped, five-digit patient code. Must be called inside
 * the same SQLite transaction as the patient insert.
 * @param {import('better-sqlite3').Database} db
 * @param {number} clinicId
 * @returns {string}
 */
function generatePatientCode(db, clinicId = 1) {
  db.prepare(`
    INSERT OR IGNORE INTO patient_code_sequences (clinic_id, last_issued)
    SELECT ?, COALESCE(MAX(CAST(patient_code AS INTEGER)), 0)
    FROM patients
    WHERE clinic_id = ? AND length(patient_code) = 5 AND patient_code NOT GLOB '*[^0-9]*'
  `).run(clinicId, clinicId);
  const row = db.prepare('SELECT last_issued FROM patient_code_sequences WHERE clinic_id = ?').get(clinicId);
  if (!row) throw new Error('Patient-code sequence could not be initialized for this clinic.');
  const next = Number(row.last_issued) + 1;
  if (!Number.isInteger(next) || next > 99999) {
    const error = new Error('This clinic has reached the maximum number of five-digit patient codes.');
    error.statusCode = 409;
    throw error;
  }
  db.prepare('UPDATE patient_code_sequences SET last_issued = ? WHERE clinic_id = ?').run(next, clinicId);
  return String(next).padStart(5, '0');
}

/**
 * Seeds SaaS subscription plans idempotently.
 */
function seedSubscriptionPlans(db) {
  const upsert = db.prepare(`
    INSERT OR IGNORE INTO subscription_plans
      (id, name, price_monthly, currency, max_users, max_patients, max_storage_mb, features_json)
    VALUES
      (@id, @name, @price_monthly, @currency, @max_users, @max_patients, @max_storage_mb, @features_json)
  `);
  const run = db.transaction((plans) => {
    for (const plan of plans) upsert.run(plan);
  });
  run(PLAN_SEEDS);

  // Upgrade the legacy Pro feature label without overwriting platform-admin edits.
  const proPlan = db.prepare("SELECT features_json FROM subscription_plans WHERE id = 'pro'").get();
  if (proPlan?.features_json) {
    try {
      const features = JSON.parse(proPlan.features_json);
      const oldLabel = 'Custom Prescription Header & Branding';
      if (Array.isArray(features) && features.includes(oldLabel)) {
        db.prepare("UPDATE subscription_plans SET features_json = ? WHERE id = 'pro'")
          .run(JSON.stringify(features.map((feature) => feature === oldLabel ? 'Clinic Logo & Structured OB/GYN Prescription Sheet' : feature)));
      }
    } catch { /* Leave a malformed admin-configured plan alone. */ }
  }
}

function migratePlanFeatureEntitlements(db) {
  const { CLINIC_FEATURES } = require('../utils/clinicFeatures');
  db.prepare(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`).run();
  const version = 'plan_feature_entitlements_v1';
  if (db.prepare('SELECT 1 FROM schema_migrations WHERE version = ?').get(version)) return;

  const premium = new Set(['clinic_printing', 'assistant_lab_customization', 'structured_obgyn_prescription', 'daily_summary']);
  const starterFeatures = JSON.stringify(CLINIC_FEATURES.filter((feature) => !premium.has(feature)));
  const professionalFeatures = JSON.stringify(CLINIC_FEATURES);
  db.transaction(() => {
    db.prepare("UPDATE subscription_plans SET feature_flags_json = ? WHERE id = 'starter'").run(starterFeatures);
    db.prepare("UPDATE subscription_plans SET feature_flags_json = ? WHERE id IN ('pro', 'enterprise')").run(professionalFeatures);
    db.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(version);
  })();
}

function migrateProfessionalDailySummaryEntitlement(db) {
  const version = 'professional_daily_summary_entitlement_v1';
  if (db.prepare('SELECT 1 FROM schema_migrations WHERE version = ?').get(version)) return;

  const update = db.prepare('UPDATE subscription_plans SET feature_flags_json = ? WHERE id = ?');
  db.transaction(() => {
    for (const plan of db.prepare("SELECT id, feature_flags_json FROM subscription_plans WHERE id IN ('pro', 'enterprise')").all()) {
      let features;
      try { features = JSON.parse(plan.feature_flags_json || '[]'); } catch { features = []; }
      if (!Array.isArray(features)) features = [];
      if (!features.includes('daily_summary')) update.run(JSON.stringify([...features, 'daily_summary']), plan.id);
    }
    db.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(version);
  })();
}

function migrateStarterDrugCatalogueEntitlement(db) {
  const { CLINIC_FEATURES } = require('../utils/clinicFeatures');
  const version = 'starter_drug_catalogue_entitlement_v1';
  if (db.prepare('SELECT 1 FROM schema_migrations WHERE version = ?').get(version)) return;

  const plan = db.prepare("SELECT feature_flags_json FROM subscription_plans WHERE id = 'starter'").get();
  const unavailable = new Set(['drugs', 'clinic_printing', 'assistant_lab_customization', 'structured_obgyn_prescription', 'daily_summary']);
  let starterFeatures = CLINIC_FEATURES.filter((feature) => !unavailable.has(feature));
  try {
    const saved = JSON.parse(plan?.feature_flags_json || 'null');
    if (Array.isArray(saved)) starterFeatures = saved.filter((feature) => feature !== 'drugs');
  } catch { /* Repair malformed starter entitlements using the safe default. */ }

  db.transaction(() => {
    db.prepare("UPDATE subscription_plans SET feature_flags_json = ? WHERE id = 'starter'").run(JSON.stringify(starterFeatures));
    const higherPlans = db.prepare("SELECT id, feature_flags_json FROM subscription_plans WHERE id IN ('pro', 'enterprise')").all();
    const updateHigherPlan = db.prepare('UPDATE subscription_plans SET feature_flags_json = ? WHERE id = ?');
    for (const higherPlan of higherPlans) {
      try {
        const features = JSON.parse(higherPlan.feature_flags_json || '[]');
        if (Array.isArray(features) && !features.includes('drugs')) {
          updateHigherPlan.run(JSON.stringify([...features, 'drugs']), higherPlan.id);
        }
      } catch { /* Preserve malformed plan settings for explicit repair. */ }
    }
    const clinics = db.prepare("SELECT id, enabled_features_json FROM clinics WHERE plan_id = 'starter'").all();
    const updateClinic = db.prepare('UPDATE clinics SET enabled_features_json = ? WHERE id = ?');
    for (const clinic of clinics) {
      try {
        const enabled = JSON.parse(clinic.enabled_features_json || '[]');
        if (Array.isArray(enabled) && enabled.includes('drugs')) {
          updateClinic.run(JSON.stringify(enabled.filter((feature) => feature !== 'drugs')), clinic.id);
        }
      } catch { /* Preserve malformed clinic settings for explicit repair. */ }
    }
    db.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(version);
  })();
}

function migrateRequiredClinicWorkflowFeatures(db) {
  const version = 'required_clinic_workflow_features_v1';
  if (db.prepare('SELECT 1 FROM schema_migrations WHERE version = ?').get(version)) return;

  const required = ['patients', 'appointments', 'triage', 'consultations'];
  const knownFeatures = new Set(CLINIC_FEATURES);
  const readFeatures = (value) => {
    try {
      const parsed = JSON.parse(value || '[]');
      return Array.isArray(parsed) ? [...new Set(parsed.filter((feature) => knownFeatures.has(feature)))] : [];
    } catch { return []; }
  };
  const updatePlan = db.prepare('UPDATE subscription_plans SET feature_flags_json = ? WHERE id = ?');
  const update = db.prepare('UPDATE clinics SET enabled_features_json = ? WHERE id = ?');
  db.transaction(() => {
    for (const plan of db.prepare('SELECT id, feature_flags_json FROM subscription_plans').all()) {
      const features = readFeatures(plan.feature_flags_json);
      const normalized = [...new Set([...features, ...required])];
      if (normalized.length !== features.length || normalized.some((feature, index) => feature !== features[index])) {
        updatePlan.run(JSON.stringify(normalized), plan.id);
      }
    }

    const clinics = db.prepare(`
      SELECT c.id, c.enabled_features_json, sp.feature_flags_json
      FROM clinics c JOIN subscription_plans sp ON sp.id = c.plan_id
    `).all();
    for (const clinic of clinics) {
      const enabled = readFeatures(clinic.enabled_features_json);
      const planFeatures = readFeatures(clinic.feature_flags_json);
      const normalized = [...new Set([...enabled, ...required.filter((feature) => planFeatures.includes(feature))])];
      if (normalized.length !== enabled.length || normalized.some((feature, index) => feature !== enabled[index])) {
        update.run(JSON.stringify(normalized), clinic.id);
      }
    }
    db.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(version);
  })();
}

const EGYPTIAN_DRUG_SOURCE_KEY = 'karem505/egyptian-drug-database@2026-06';

function mapDrugCategory(drugClass) {
  const value = String(drugClass || '').toUpperCase();
  if (/ANTIBIOTIC|ANTIBACTERIAL/.test(value)) return 'antibiotic';
  if (/ANALGES|NSAID|PAIN RELIEF|ANTIPYRETIC|MIGRAINE/.test(value)) return 'analgesic';
  if (/VITAMIN|MULTIVITAMIN|SUPPLEMENT|MINERAL|IRON SUPPLEMENT|CALCIUM SUPPLEMENT/.test(value)) return 'supplement';
  if (/OBSTETRIC|PREGNANCY|FERTILITY|TOCOLYTIC|OVULATION|LABOUR/.test(value)) return 'obstetric';
  if (/GYNECO|GYNAECO|VAGINAL|CONTRACEPT|ESTROGEN|OESTROGEN|PROGEST/.test(value)) return 'gynecologic';
  return 'other';
}

function mapDrugForm(route) {
  const forms = {
    'ORAL.SOLID': 'Oral solid', 'ORAL.LIQUID': 'Oral liquid', INJECTION: 'Injection',
    TOPICAL: 'Topical', EFF: 'Effervescent', SPRAY: 'Spray', EYE: 'Eye preparation',
    VAGINAL: 'Vaginal', MOUTH: 'Mouth/oral', RECTAL: 'Rectal', SOAP: 'Soap', EAR: 'Ear preparation',
  };
  return forms[String(route || '').trim().toUpperCase()] || null;
}

/**
 * Seeds the curated starter list, then imports the attributed, broad Egyptian
 * market catalog once. The imported Arabic spellings are search aliases only;
 * no dosing defaults or clinic-level records are created from this source.
 */
function seedDrugs(db) {
  const existing = db.prepare('SELECT COUNT(*) as cnt FROM drugs').get();
  if (existing.cnt === 0) {
    const insert = db.prepare(`
      INSERT INTO drugs (clinic_id, trade_name, generic_name, category, strength, form, manufacturer,
                         default_dosage, default_frequency, default_duration)
      VALUES (NULL, @trade_name, @generic_name, @category, @strength, @form, @manufacturer,
              @default_dosage, @default_frequency, @default_duration)
    `);
    db.transaction((drugs) => { for (const drug of drugs) insert.run(drug); })(DRUG_SEEDS);
    console.log(`[Schema] Seeded ${DRUG_SEEDS.length} curated starter drugs.`);
  }

  if (db.prepare('SELECT 1 FROM global_catalog_imports WHERE source_key = ?').get(EGYPTIAN_DRUG_SOURCE_KEY)) return;

  const drugDataPath = require.resolve('./seed-data/egyptian-drugs.json');
  const egyptianDrugData = require(drugDataPath);

  const existingGlobalMap = new Map();
  for (const existing of db.prepare('SELECT id, trade_name, generic_name FROM drugs WHERE clinic_id IS NULL').all()) {
    const key = `${String(existing.trade_name || '').trim().toLowerCase()}\0${String(existing.generic_name || '').trim().toLowerCase()}`;
    if (!existingGlobalMap.has(key)) existingGlobalMap.set(key, existing.id);
  }
  const enrichExisting = db.prepare(`
    UPDATE drugs SET
      search_alias_ar = COALESCE(NULLIF(search_alias_ar, ''), ?),
      form = COALESCE(NULLIF(form, ''), ?),
      manufacturer = COALESCE(NULLIF(manufacturer, ''), ?)
    WHERE id = ?
  `);
  const insert = db.prepare(`
    INSERT INTO drugs (clinic_id, trade_name, generic_name, category, strength, form, manufacturer,
      is_custom, trade_name_ar, search_alias_ar, default_dosage, default_frequency, default_duration)
    VALUES (NULL, ?, ?, ?, NULL, ?, ?, 0, NULL, ?, NULL, NULL, NULL)
  `);

  let imported = 0;
  let matched = 0;
  db.transaction((rows) => {
    for (const row of rows) {
      const tradeName = String(row?.commercial_name_en || '').trim().slice(0, 120);
      if (!tradeName) continue;
      const genericName = String(row.scientific_name || '').trim() || null;
      if (!genericName) continue;
      const arabicAlias = String(row.commercial_name_ar || '').trim().slice(0, 120) || null;
      const form = mapDrugForm(row.route);
      const manufacturer = String(row.manufacturer || '').trim() || null;
      const key = `${tradeName.toLowerCase()}\0${genericName.toLowerCase()}`;
      const priorId = existingGlobalMap.get(key);
      if (priorId) {
        enrichExisting.run(arabicAlias, form, manufacturer, priorId);
        matched += 1;
        continue;
      }
      const info = insert.run(tradeName, genericName, mapDrugCategory(row.drug_class), form, manufacturer, arabicAlias);
      existingGlobalMap.set(key, info.lastInsertRowid);
      imported += 1;
    }
    db.prepare('INSERT INTO global_catalog_imports (source_key, imported_count, matched_count) VALUES (?, ?, ?)')
      .run(EGYPTIAN_DRUG_SOURCE_KEY, imported, matched);
  })(egyptianDrugData);
  delete require.cache[drugDataPath];
  console.log(`[Schema] Imported ${imported} global Egyptian medicine records; matched ${matched} existing records.`);
}

/**
 * Seeds starter clinical templates (global, clinic_id = NULL) if none exist.
 */
function seedStarterTemplates(db) {
  const existing = db.prepare('SELECT COUNT(*) as cnt FROM templates WHERE clinic_id IS NULL').get();
  if (existing.cnt === 0) {
    const insert = db.prepare(`
      INSERT INTO templates (clinic_id, title, category, content, is_report_template)
      VALUES (NULL, @title, @category, @content, 0)
    `);
    const insertMany = db.transaction((items) => {
      for (const item of items) insert.run(item);
    });
    insertMany(TEMPLATE_SEEDS);
  }

  const hasReport = db.prepare('SELECT id FROM templates WHERE clinic_id IS NULL AND title = ? AND is_report_template = 1');
  const insertReport = db.prepare(`
    INSERT INTO templates (clinic_id, title, category, content, is_report_template)
    VALUES (NULL, @title, @category, @content, @is_report_template)
  `);
  const addReportSeeds = db.transaction((items) => {
    for (const item of items) if (!hasReport.get(item.title)) insertReport.run(item);
  });
  addReportSeeds(MEDICAL_REPORT_SEEDS);
}

/**
 * Seeds default demo clinic, staff users, and platform super_admin if needed.
 */
function seedDefaultAccounts(db) {
  const bcrypt = require('bcryptjs');

  if (process.env.NODE_ENV === 'production') {
    const demoAccounts = [
      ['superadmin', 'SuperAdmin@123'],
      ['doctor', 'doctor123'],
      ['assistant', 'assistant123'],
      ['reception', 'reception123'],
    ];
    const disableUnchangedDemoAccounts = db.prepare('UPDATE users SET is_active = 0 WHERE id = ?');
    for (const [username, password] of demoAccounts) {
      const matchingUsers = db.prepare('SELECT id, password_hash FROM users WHERE LOWER(username) = ?').all(username);
      for (const user of matchingUsers) {
        if (bcrypt.compareSync(password, user.password_hash)) disableUnchangedDemoAccounts.run(user.id);
      }
    }

    const activeSuperAdmin = db.prepare("SELECT id FROM users WHERE role = 'super_admin' AND is_active = 1").get();
    const username = String(process.env.SUPER_ADMIN_USERNAME || '').trim().toLowerCase();
    const email = String(process.env.SUPER_ADMIN_EMAIL || '').trim().toLowerCase();
    const password = process.env.SUPER_ADMIN_PASSWORD || '';
    if (password) {
      if (!username || !email || password.length < 16 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new Error('Production bootstrap requires SUPER_ADMIN_USERNAME, a valid SUPER_ADMIN_EMAIL, and a SUPER_ADMIN_PASSWORD of at least 16 characters.');
      }
      const hash = bcrypt.hashSync(password, 12);
      const existingSuperAdmin = db.prepare("SELECT id FROM users WHERE role = 'super_admin' ORDER BY id LIMIT 1").get();
      if (existingSuperAdmin) {
        db.prepare(`UPDATE users SET username = ?, email = ?, password_hash = ?, is_active = 1 WHERE id = ?`)
          .run(username, email, hash, existingSuperAdmin.id);
      } else {
        db.prepare(`
          INSERT INTO users (clinic_id, username, email, password_hash, role, full_name)
          VALUES (NULL, ?, ?, ?, 'super_admin', 'Platform Super Admin')
        `).run(username, email, hash);
      }
      console.log('[Schema] Bootstrapped the production super-admin from environment settings. Remove SUPER_ADMIN_PASSWORD after startup.');
    } else if (!activeSuperAdmin) {
      throw new Error('Production bootstrap requires SUPER_ADMIN_USERNAME, SUPER_ADMIN_EMAIL, and a SUPER_ADMIN_PASSWORD of at least 16 characters when no active super-admin exists.');
    }
    return;
  }

  const bootstrapUsername = String(process.env.SUPER_ADMIN_USERNAME || '').trim().toLowerCase();
  const bootstrapEmail = String(process.env.SUPER_ADMIN_EMAIL || '').trim().toLowerCase();
  const bootstrapPassword = process.env.SUPER_ADMIN_PASSWORD || '';
  if (bootstrapPassword) {
    if (!bootstrapUsername || !bootstrapEmail || bootstrapPassword.length < 16 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(bootstrapEmail)) {
      throw new Error('Super-admin bootstrap requires SUPER_ADMIN_USERNAME, a valid SUPER_ADMIN_EMAIL, and a SUPER_ADMIN_PASSWORD of at least 16 characters.');
    }
    const hash = bcrypt.hashSync(bootstrapPassword, 12);
    const existingAdmin = db.prepare("SELECT id FROM users WHERE role = 'super_admin' ORDER BY id LIMIT 1").get();
    if (existingAdmin) {
      db.prepare('UPDATE users SET clinic_id = NULL, username = ?, email = ?, password_hash = ?, is_active = 1 WHERE id = ?')
        .run(bootstrapUsername, bootstrapEmail, hash, existingAdmin.id);
    } else {
      db.prepare(`INSERT INTO users (clinic_id, username, email, password_hash, role, full_name, is_active)
        VALUES (NULL, ?, ?, ?, 'super_admin', 'Platform Super Admin', 1)`)
        .run(bootstrapUsername, bootstrapEmail, hash);
    }
    console.log('[Schema] Bootstrapped the platform super-admin from environment settings. Remove SUPER_ADMIN_PASSWORD after startup.');
  }

  if (process.env.SEED_DEMO_ACCOUNTS !== 'true') {
    const demoAccounts = [
      ['superadmin', 'SuperAdmin@123'],
      ['doctor', 'doctor123'],
      ['assistant', 'assistant123'],
      ['reception', 'reception123'],
    ];
    const disableUnchangedDemoAccounts = db.prepare('UPDATE users SET is_active = 0 WHERE id = ?');
    for (const [username, password] of demoAccounts) {
      const matchingUsers = db.prepare('SELECT id, password_hash FROM users WHERE LOWER(username) = ?').all(username);
      for (const user of matchingUsers) {
        if (bcrypt.compareSync(password, user.password_hash)) disableUnchangedDemoAccounts.run(user.id);
      }
    }
    return;
  }

  const demoAccountsToEnable = [
    ['superadmin', 'SuperAdmin@123'],
    ['doctor', 'doctor123'],
    ['assistant', 'assistant123'],
    ['reception', 'reception123'],
  ];
  const enableDemoAccount = db.prepare('UPDATE users SET is_active = 1 WHERE id = ?');
  for (const [username, password] of demoAccountsToEnable) {
    const matchingUsers = db.prepare('SELECT id, password_hash FROM users WHERE LOWER(username) = ?').all(username);
    for (const user of matchingUsers) {
      if (bcrypt.compareSync(password, user.password_hash)) enableDemoAccount.run(user.id);
    }
  }

  // Ensure default clinic exists
  const clinic = db.prepare('SELECT id FROM clinics WHERE id = 1').get();
  if (!clinic) {
    const trialEnd = new Date(Date.now() + 14 * 86400_000).toISOString();
    const periodEnd = new Date(Date.now() + 365 * 86400_000).toISOString();
    db.prepare(`
      INSERT INTO clinics (
        id, name, slug, owner_name, email, phone, address, specialty,
        prescription_header, prescription_footer, plan_id, subscription_status,
        trial_ends_at, current_period_end, max_users, max_patients, max_storage_mb
      ) VALUES (
        1, 'Al-Mostafa Ob/Gyn Center', 'demo-clinic', 'Dr. Mostafa', 'demo@obgyn-saas.local',
        '01000000000', 'Cairo, Egypt', 'Obstetrics & Gynecology',
        'Al-Mostafa Ob/Gyn Center — Obstetrics, Gynecology & Fetal Ultrasound',
        'For emergencies, please contact the clinic reception.',
        'pro', 'active', ?, ?, 10, 5000, 5000
      )
    `).run(trialEnd, periodEnd);
  }

  // Ensure super_admin exists
  const superAdmin = db.prepare("SELECT id FROM users WHERE role = 'super_admin'").get();
  if (!superAdmin) {
    const hash = bcrypt.hashSync('SuperAdmin@123', 10);
    db.prepare(`
      INSERT INTO users (clinic_id, username, email, password_hash, role, full_name)
      VALUES (NULL, 'superadmin', 'admin@obgyn-saas.local', ?, 'super_admin', 'Platform Super Admin')
    `).run(hash);
    console.log('[Schema] Seeded SaaS superadmin (superadmin / SuperAdmin@123).');
  }

  // Ensure demo clinic users exist if clinic 1 has no users
  const clinicUsers = db.prepare('SELECT COUNT(*) as cnt FROM users WHERE clinic_id = 1').get().cnt;
  if (clinicUsers === 0) {
    const demoUsers = [
      { username: 'doctor',    email: 'doctor@demo-clinic.local',    pass: 'doctor123',    role: 'main_doctor',      name: 'Dr. Mostafa (Main Doctor)' },
      { username: 'assistant', email: 'assistant@demo-clinic.local', pass: 'assistant123', role: 'assistant_doctor', name: 'Dr. Sara (Assistant)' },
      { username: 'reception', email: 'reception@demo-clinic.local', pass: 'reception123', role: 'receptionist',     name: 'Nourhan (Reception)' },
    ];
    const insertUser = db.prepare(`
      INSERT INTO users (clinic_id, username, email, password_hash, role, full_name)
      VALUES (1, ?, ?, ?, ?, ?)
    `);
    for (const u of demoUsers) {
      insertUser.run(u.username, u.email, bcrypt.hashSync(u.pass, 10), u.role, u.name);
    }
    console.log('[Schema] Seeded demo clinic accounts (doctor/doctor123, assistant/assistant123, reception/reception123).');
  }
}

function ensureDrugsFts(db) {
  try {
    const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'drugs_fts'").get();
    db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS drugs_fts USING fts5(
        trade_name, generic_name, trade_name_ar, search_alias_ar,
        content='drugs', content_rowid='id',
        tokenize='unicode61 remove_diacritics 2'
      );
      CREATE TRIGGER IF NOT EXISTS trg_drugs_fts_ai AFTER INSERT ON drugs BEGIN
        INSERT INTO drugs_fts(rowid, trade_name, generic_name, trade_name_ar, search_alias_ar)
        VALUES (new.id, new.trade_name, new.generic_name, new.trade_name_ar, new.search_alias_ar);
      END;
      CREATE TRIGGER IF NOT EXISTS trg_drugs_fts_ad AFTER DELETE ON drugs BEGIN
        INSERT INTO drugs_fts(drugs_fts, rowid, trade_name, generic_name, trade_name_ar, search_alias_ar)
        VALUES ('delete', old.id, old.trade_name, old.generic_name, old.trade_name_ar, old.search_alias_ar);
      END;
      CREATE TRIGGER IF NOT EXISTS trg_drugs_fts_au AFTER UPDATE ON drugs BEGIN
        INSERT INTO drugs_fts(drugs_fts, rowid, trade_name, generic_name, trade_name_ar, search_alias_ar)
        VALUES ('delete', old.id, old.trade_name, old.generic_name, old.trade_name_ar, old.search_alias_ar);
        INSERT INTO drugs_fts(rowid, trade_name, generic_name, trade_name_ar, search_alias_ar)
        VALUES (new.id, new.trade_name, new.generic_name, new.trade_name_ar, new.search_alias_ar);
      END;
    `);
    if (!exists) {
      db.exec("INSERT INTO drugs_fts(drugs_fts) VALUES('rebuild')");
    } else {
      const ftsCount = db.prepare('SELECT COUNT(*) AS cnt FROM drugs_fts').get().cnt;
      const drugCount = db.prepare('SELECT COUNT(*) AS cnt FROM drugs').get().cnt;
      if (ftsCount === 0 && drugCount > 0) {
        db.exec("INSERT INTO drugs_fts(drugs_fts) VALUES('rebuild')");
      }
    }
  } catch (err) {
    console.warn('[Schema] FTS5 drug index unavailable; falling back to LIKE search:', err.message);
  }
}

/**
 * Runs all database migrations idempotently.
 * Safe to call on every application startup.
 *
 * @returns {void}
 */
function runMigrations() {
  const db = getDb();

  console.log('[Schema] Running SaaS migrations...');

  // 1. Create any missing tables first
  db.transaction(() => {
    for (const sql of CREATE_TABLES) {
      db.prepare(sql).run();
    }
  })();

  // 2. Seed subscription plans before upgrading clinics/users
  seedSubscriptionPlans(db);

  // 3. Upgrade any legacy single-tenant tables safely
  upgradeLegacySchema(db);
  migratePatientCodes(db);

  // 3a. Make plan entitlements configurable while preserving existing tier access.
  migratePlanFeatureEntitlements(db);
  migrateProfessionalDailySummaryEntitlement(db);
  // Drug catalogue access is reserved for the Professional and Enterprise tiers.
  migrateStarterDrugCatalogueEntitlement(db);
  // Keep the essential appointment → triage → consultation workflow available on every tier.
  migrateRequiredClinicWorkflowFeatures(db);

  // 4. Create indexes and triggers
  db.transaction(() => {
    for (const sql of CREATE_INDEXES) {
      db.prepare(sql).run();
    }
    for (const sql of CREATE_TRIGGERS) {
      db.prepare(sql).run();
    }
  })();

  // 5. Seed reference data and default accounts
  seedDrugs(db);
  ensureDrugsFts(db);
  seedStarterTemplates(db);
  seedDefaultAccounts(db);
  db.prepare(`
    UPDATE users SET is_owner = 1
    WHERE role = 'main_doctor' AND clinic_id IS NOT NULL
      AND id = (SELECT MIN(owner.id) FROM users owner WHERE owner.clinic_id = users.clinic_id AND owner.role = 'main_doctor')
      AND NOT EXISTS (SELECT 1 FROM users owner WHERE owner.clinic_id = users.clinic_id AND owner.is_owner = 1)
  `).run();

  console.log('[Schema] SaaS migrations complete.');
}

module.exports = { runMigrations, generatePatientCode, PLAN_SEEDS };
