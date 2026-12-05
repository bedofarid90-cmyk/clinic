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

// ---------------------------------------------------------------------------
// DDL Statements (Fresh Install)
// ---------------------------------------------------------------------------

/** @type {string[]} Ordered array of CREATE TABLE IF NOT EXISTS statements */
const CREATE_TABLES = [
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
    default_consultation_fee REAL    NOT NULL DEFAULT 350,
    default_followup_fee     REAL    NOT NULL DEFAULT 150,
    default_ultrasound_fee   REAL    NOT NULL DEFAULT 250,
    currency                 TEXT    NOT NULL DEFAULT 'EGP',
    timezone                 TEXT    NOT NULL DEFAULT 'Africa/Cairo',
    plan_id                  TEXT    NOT NULL DEFAULT 'pro' REFERENCES subscription_plans(id),
    subscription_status      TEXT    NOT NULL DEFAULT 'trialing'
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
    phone                   TEXT    NOT NULL,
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
                                    CHECK(status IN ('checked_in','in_triage','ready_for_doctor','in_consultation','completed')),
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
    abortions             INTEGER,
    living_children       INTEGER,
    past_surgeries        TEXT,
    chronic_conditions    TEXT,
    allergies             TEXT,
    current_medications   TEXT,
    triage_notes          TEXT,
    triage_completed_at   TEXT,
    triage_by             INTEGER REFERENCES users(id)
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

  // ------------------------------------------------------------------
  // PRESCRIPTION_ITEMS
  // ------------------------------------------------------------------
  `CREATE TABLE IF NOT EXISTS prescription_items (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    prescription_id INTEGER NOT NULL REFERENCES prescriptions(id) ON DELETE CASCADE,
    drug_name       TEXT    NOT NULL,
    generic_name    TEXT,
    dosage          TEXT,
    frequency       TEXT,
    duration        TEXT,
    instructions    TEXT,
    sort_order      INTEGER NOT NULL DEFAULT 0,
    is_custom       INTEGER NOT NULL DEFAULT 0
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
    created_at        TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`,

  // ------------------------------------------------------------------
  // PER-CLINIC DRUG FAVORITES (multi-tenant safe favorites)
  // ------------------------------------------------------------------
  `CREATE TABLE IF NOT EXISTS clinic_drug_favorites (
    clinic_id  INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    drug_id    INTEGER NOT NULL REFERENCES drugs(id) ON DELETE CASCADE,
    created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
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
    notes          TEXT,
    recorded_by    INTEGER REFERENCES users(id),
    recorded_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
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
 * Upgrades legacy single-tenant tables so existing data is preserved
 * under clinic_id = 1 and all missing columns are added safely.
 * @param {import('better-sqlite3').Database} db
 */
function upgradeLegacySchema(db) {
  // Ensure default clinic exists before backfilling clinic_id = 1
  const clinicCount = db.prepare('SELECT COUNT(*) as cnt FROM clinics').get().cnt;
  if (clinicCount === 0) {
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
          is_active     INTEGER NOT NULL DEFAULT 1,
          created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          UNIQUE(clinic_id, username)
        )
      `).run();
      db.prepare(`
        INSERT INTO users_new (id, clinic_id, username, password_hash, role, full_name, is_active, created_at)
        SELECT id, 1, username, password_hash, role, full_name, is_active, created_at FROM users
      `).run();
      db.prepare('DROP TABLE users').run();
      db.prepare('ALTER TABLE users_new RENAME TO users').run();
    })();
    db.pragma('foreign_keys = ON');
  }

  // Upgrade patients table (add clinic_id, national_id, scoped patient_code unique)
  if (!hasColumn(db, 'patients', 'clinic_id')) {
    db.pragma('foreign_keys = OFF');
    db.transaction(() => {
      db.prepare(`
        CREATE TABLE patients_new (
          id                      INTEGER PRIMARY KEY AUTOINCREMENT,
          clinic_id               INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
          patient_code            TEXT    NOT NULL,
          full_name               TEXT    NOT NULL,
          date_of_birth           TEXT,
          age                     INTEGER,
          phone                   TEXT    NOT NULL,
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
    db.pragma('foreign_keys = ON');
  } else {
    ensureColumn(db, 'patients', 'national_id', 'TEXT');
  }

  // Upgrade appointments
  ensureColumn(db, 'appointments', 'clinic_id', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn(db, 'appointments', 'service_fee', 'REAL NOT NULL DEFAULT 0');

  // Upgrade visits
  ensureColumn(db, 'visits', 'clinic_id', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn(db, 'visits', 'checked_in_at', 'TEXT');
  ensureColumn(db, 'visits', 'temperature_celsius', 'REAL');
  ensureColumn(db, 'visits', 'living_children', 'INTEGER');
  ensureColumn(db, 'visits', 'allergies', 'TEXT');
  ensureColumn(db, 'visits', 'current_medications', 'TEXT');

  // Upgrade consultations
  ensureColumn(db, 'consultations', 'clinic_id', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn(db, 'consultations', 'follow_up_date', 'TEXT');
  ensureColumn(db, 'consultations', 'is_completed', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'consultations', 'updated_at', 'TEXT');

  // Upgrade prescriptions & prescription_items
  ensureColumn(db, 'prescriptions', 'clinic_id', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn(db, 'prescriptions', 'is_printed', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'prescription_items', 'generic_name', 'TEXT');
  ensureColumn(db, 'prescription_items', 'sort_order', 'INTEGER NOT NULL DEFAULT 0');

  // Upgrade drugs & templates
  ensureColumn(db, 'drugs', 'clinic_id', 'INTEGER');
  ensureColumn(db, 'drugs', 'is_custom', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'templates', 'clinic_id', 'INTEGER');
  ensureColumn(db, 'templates', 'updated_at', 'TEXT');

  // Upgrade financial_records (allow nullable patient_id + 'card' payment_method + extra cols)
  const finSqlRow = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='financial_records'").get();
  if (finSqlRow && (!hasColumn(db, 'financial_records', 'clinic_id') || !finSqlRow.sql.includes("'card'"))) {
    db.pragma('foreign_keys = OFF');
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
          notes          TEXT,
          recorded_by    INTEGER REFERENCES users(id),
          recorded_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
        )
      `).run();
      db.prepare(`
        INSERT INTO financial_records_new (
          id, clinic_id, visit_id, patient_id, service_type, amount,
          payment_method, is_refund, refund_amount, recorded_by, recorded_at
        )
        SELECT id, 1, visit_id, patient_id, service_type, amount,
               payment_method, is_refund, refund_amount, recorded_by, recorded_at
        FROM financial_records
      `).run();
      db.prepare('DROP TABLE financial_records').run();
      db.prepare('ALTER TABLE financial_records_new RENAME TO financial_records').run();
    })();
    db.pragma('foreign_keys = ON');
  }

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
  `CREATE INDEX IF NOT EXISTS idx_users_clinic           ON users(clinic_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_uniq ON users(email) WHERE email IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS idx_invoices_clinic        ON subscription_invoices(clinic_id)`,

  // Patients
  `CREATE INDEX IF NOT EXISTS idx_patients_clinic        ON patients(clinic_id)`,
  `CREATE INDEX IF NOT EXISTS idx_patients_phone         ON patients(clinic_id, phone)`,
  `CREATE INDEX IF NOT EXISTS idx_patients_code          ON patients(clinic_id, patient_code)`,
  `CREATE INDEX IF NOT EXISTS idx_patients_full_name     ON patients(clinic_id, full_name)`,

  // Appointments
  `CREATE INDEX IF NOT EXISTS idx_appointments_clinic    ON appointments(clinic_id)`,
  `CREATE INDEX IF NOT EXISTS idx_appointments_date      ON appointments(clinic_id, appointment_date)`,
  `CREATE INDEX IF NOT EXISTS idx_appointments_patient   ON appointments(patient_id)`,
  `CREATE INDEX IF NOT EXISTS idx_appointments_status    ON appointments(clinic_id, status)`,

  // Visits
  `CREATE INDEX IF NOT EXISTS idx_visits_clinic          ON visits(clinic_id)`,
  `CREATE INDEX IF NOT EXISTS idx_visits_patient         ON visits(patient_id)`,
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

  // Drugs
  `CREATE INDEX IF NOT EXISTS idx_drugs_clinic           ON drugs(clinic_id)`,
  `CREATE INDEX IF NOT EXISTS idx_drugs_trade_name       ON drugs(trade_name)`,
  `CREATE INDEX IF NOT EXISTS idx_drugs_generic_name     ON drugs(generic_name)`,
  `CREATE INDEX IF NOT EXISTS idx_drugs_category         ON drugs(category)`,

  // Templates
  `CREATE INDEX IF NOT EXISTS idx_templates_clinic       ON templates(clinic_id)`,
  `CREATE INDEX IF NOT EXISTS idx_templates_category     ON templates(category)`,

  // Financial
  `CREATE INDEX IF NOT EXISTS idx_financial_clinic       ON financial_records(clinic_id)`,
  `CREATE INDEX IF NOT EXISTS idx_financial_patient      ON financial_records(patient_id)`,
  `CREATE INDEX IF NOT EXISTS idx_financial_recorded_at  ON financial_records(clinic_id, recorded_at)`,
  `CREATE INDEX IF NOT EXISTS idx_financial_visit        ON financial_records(visit_id)`,

  // Audit log
  `CREATE INDEX IF NOT EXISTS idx_audit_clinic           ON audit_log(clinic_id)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_user             ON audit_log(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_entity           ON audit_log(entity_type, entity_id)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_created          ON audit_log(created_at)`,

  // Ultrasound attachments
  `CREATE INDEX IF NOT EXISTS idx_ultrasound_clinic      ON ultrasound_attachments(clinic_id)`,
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
      'Custom Prescription Header & Branding',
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

// ---------------------------------------------------------------------------
// Triggers
// ---------------------------------------------------------------------------
const CREATE_TRIGGERS = [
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
];

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Generates a clinic-scoped patient code in the format PT-YYYYMMDD-XXXX.
 *
 * @param {import('better-sqlite3').Database} db - Database instance.
 * @param {number} clinicId - Tenant clinic ID.
 * @returns {string} Generated patient code.
 */
function generatePatientCode(db, clinicId = 1) {
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const prefix = `PT-${today}-`;
  const row = db.prepare(
    `SELECT COUNT(*) as cnt FROM patients WHERE clinic_id = ? AND patient_code LIKE ?`
  ).get(clinicId, `${prefix}%`);
  const seq = String((row.cnt || 0) + 1).padStart(4, '0');
  return `${prefix}${seq}`;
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
}

/**
 * Seeds the global Egyptian Ob/Gyn drug catalog if empty.
 */
function seedDrugs(db) {
  const existing = db.prepare('SELECT COUNT(*) as cnt FROM drugs').get();
  if (existing.cnt > 0) return;

  const insert = db.prepare(`
    INSERT INTO drugs (clinic_id, trade_name, generic_name, category, strength, form, manufacturer,
                       default_dosage, default_frequency, default_duration)
    VALUES (NULL, @trade_name, @generic_name, @category, @strength, @form, @manufacturer,
            @default_dosage, @default_frequency, @default_duration)
  `);

  const insertMany = db.transaction((drugs) => {
    for (const drug of drugs) insert.run(drug);
  });

  insertMany(DRUG_SEEDS);
  console.log(`[Schema] Seeded ${DRUG_SEEDS.length} drugs into the global catalog.`);
}

/**
 * Seeds starter clinical templates (global, clinic_id = NULL) if none exist.
 */
function seedStarterTemplates(db) {
  const existing = db.prepare('SELECT COUNT(*) as cnt FROM templates WHERE clinic_id IS NULL').get();
  if (existing.cnt > 0) return;

  const insert = db.prepare(`
    INSERT INTO templates (clinic_id, title, category, content)
    VALUES (NULL, @title, @category, @content)
  `);
  const insertMany = db.transaction((items) => {
    for (const item of items) insert.run(item);
  });
  insertMany(TEMPLATE_SEEDS);
}

/**
 * Seeds default demo clinic, staff users, and platform super_admin if needed.
 */
function seedDefaultAccounts(db) {
  const bcrypt = require('bcryptjs');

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
  seedStarterTemplates(db);
  seedDefaultAccounts(db);

  console.log('[Schema] SaaS migrations complete.');
}

module.exports = { runMigrations, generatePatientCode, PLAN_SEEDS };
