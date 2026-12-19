'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('schema migrations, multi-tenant triggers, unique super_admin, and FTS5 drug search', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clinic-integration-'));
  const dbPath = path.join(tmpDir, 'test-clinic.db');
  const prevDbPath = process.env.DB_PATH;
  const prevNodeEnv = process.env.NODE_ENV;
  const prevSeedDemo = process.env.SEED_DEMO_ACCOUNTS;

  process.env.DB_PATH = dbPath;
  process.env.NODE_ENV = 'test';
  process.env.SEED_DEMO_ACCOUNTS = 'false';

  const dbMod = require('../src/database/db');
  const { runMigrations } = require('../src/database/schema');

  try {
    const db = dbMod.getDb();
    // Pre-mark the 8 MB Egyptian catalog snapshot as imported so this test stays fast.
    db.exec(`
      CREATE TABLE IF NOT EXISTS global_catalog_imports (
        source_key TEXT PRIMARY KEY,
        imported_count INTEGER NOT NULL DEFAULT 0,
        matched_count INTEGER NOT NULL DEFAULT 0,
        imported_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );
      INSERT OR IGNORE INTO global_catalog_imports (source_key, imported_count, matched_count)
      VALUES ('karem505/egyptian-drug-database@2026-06', 0, 0);
    `);

    // Run twice to prove full idempotency
    runMigrations();
    runMigrations();

    assert.deepEqual(db.pragma('foreign_key_check'), []);

    // Verify new indexes exist
    const indexes = new Set(
      db.prepare("SELECT name FROM sqlite_master WHERE type='index'").all().map((r) => r.name)
    );
    for (const expected of [
      'idx_users_superadmin_username_uniq',
      'idx_clinics_plan',
      'idx_patients_clinic_created',
      'idx_appointments_date_status',
      'idx_visits_clinic_patient_date',
      'idx_financial_appointment',
      'idx_financial_refund_of',
      'idx_ultrasound_patient',
      'idx_ultrasound_consult',
    ]) {
      assert.ok(indexes.has(expected), `Missing index: ${expected}`);
    }

    // Create two isolated clinics
    const c1 = db.prepare(`INSERT INTO clinics (name, slug, owner_name, email, plan_id) VALUES ('Clinic One', 'clinic-one', 'Dr A', 'a@one.test', 'pro')`).run().lastInsertRowid;
    const c2 = db.prepare(`INSERT INTO clinics (name, slug, owner_name, email, plan_id) VALUES ('Clinic Two', 'clinic-two', 'Dr B', 'b@two.test', 'pro')`).run().lastInsertRowid;

    // Prevent clinic hard delete
    assert.throws(() => {
      db.prepare('DELETE FROM clinics WHERE id = ?').run(c1);
    });

    // Enforce unique super_admin username despite NULL clinic_id
    db.prepare(`INSERT INTO users (clinic_id, username, email, password_hash, role, full_name) VALUES (NULL, 'rootadmin', 'root1@test.local', 'hash', 'super_admin', 'Admin 1')`).run();
    assert.throws(() => {
      db.prepare(`INSERT INTO users (clinic_id, username, email, password_hash, role, full_name) VALUES (NULL, 'RootAdmin', 'root2@test.local', 'hash', 'super_admin', 'Admin 2')`).run();
    });

    // Prevent cross-clinic appointment -> patient linkage via trigger
    const p1 = db.prepare(`INSERT INTO patients (clinic_id, patient_code, full_name) VALUES (?, '00001', 'Patient One')`).run(c1).lastInsertRowid;
    assert.throws(() => {
      db.prepare(`INSERT INTO appointments (clinic_id, patient_id, visit_type, appointment_date) VALUES (?, ?, 'new_consultation', '2026-12-19')`).run(c2, p1);
    });

    // Verify FTS5 drug index stays synced for English and Arabic prefix queries
    const drugId = db.prepare(`
      INSERT INTO drugs (clinic_id, trade_name, generic_name, category, trade_name_ar, search_alias_ar, is_custom)
      VALUES (?, 'Clexane', 'Enoxaparin', 'obstetric', 'كليكسان', 'كليكسان حقن', 1)
    `).run(c1).lastInsertRowid;
    assert.equal(db.prepare("SELECT COUNT(*) AS cnt FROM drugs_fts WHERE drugs_fts MATCH '\"clex\"*'").get().cnt, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS cnt FROM drugs_fts WHERE drugs_fts MATCH '\"كليك\"*'").get().cnt, 1);
    db.prepare('DELETE FROM drugs WHERE id = ?').run(drugId);
    assert.equal(db.prepare("SELECT COUNT(*) AS cnt FROM drugs_fts WHERE drugs_fts MATCH '\"clex\"*'").get().cnt, 0);
  } finally {
    dbMod.closeDb();
    if (prevDbPath === undefined) delete process.env.DB_PATH;
    else process.env.DB_PATH = prevDbPath;
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevSeedDemo === undefined) delete process.env.SEED_DEMO_ACCOUNTS;
    else process.env.SEED_DEMO_ACCOUNTS = prevSeedDemo;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
