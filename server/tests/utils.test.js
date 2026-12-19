'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Database = require('better-sqlite3');

const pregnancy = require('../src/utils/pregnancy');
const { calculateAgeOnDate } = require('../src/utils/patientAge');
const money = require('../src/utils/money');
const { normalizeFeatures, parseFeatures } = require('../src/utils/clinicFeatures');
const { canonicalAssistantLabName, normalizeAssistantLabMap } = require('../src/utils/assistantLabTests');
const { resolveUploadPaths, resolveSafePath } = require('../src/utils/uploadPaths');
const { verifySnapshotIntegrity, deriveBackupKey, pruneOldBackups } = require('../src/utils/backup');
const { attachPrescriptionItems } = require('../src/utils/prescriptionItems');

test('pregnancy: strict calendar validation, UTC DST safety, and ACOG trimesters', () => {
  assert.equal(pregnancy.calculateEDD('2026-02-30'), null);
  assert.equal(pregnancy.calculateEDD('invalid'), null);
  assert.deepEqual(pregnancy.calculateEDD('2026-01-15'), {
    edd: '2026-10-22',
    eddFormatted: 'October 22, 2026',
  });

  // Across Egypt spring-forward DST window (April -> July)
  const ga = pregnancy.calculateGestationalAge('2026-01-01', '2026-07-02');
  assert.equal(ga.totalDays, 182);
  assert.equal(ga.weeks, 26);
  assert.equal(ga.days, 0);

  // Reject future and unreasonably old LMP dates
  assert.equal(pregnancy.calculateGestationalAge('2027-01-01', '2026-07-02'), null);
  assert.equal(pregnancy.calculateGestationalAge('2020-01-01', '2026-07-02'), null);

  // Singular/plural formatting
  assert.equal(pregnancy.calculateGestationalAge('2026-01-01', '2026-01-09').formatted, '1 week + 1 day');

  // Ultrasound EDD bounds
  assert.equal(pregnancy.calculateEDDFromUltrasound('2026-03-10', -1, 0), null);
  assert.equal(pregnancy.calculateEDDFromUltrasound('2026-03-10', 12, 7), null);
  assert.equal(pregnancy.calculateEDDFromUltrasound('2026-03-10', 12, 3).conceptualLmp, '2025-12-13');

  // Trimester boundaries
  assert.equal(pregnancy.getTrimester(null), 'unknown');
  assert.equal(pregnancy.getTrimester(undefined), 'unknown');
  assert.equal(pregnancy.getTrimester(NaN), 'unknown');
  assert.equal(pregnancy.getTrimester(-1), 'unknown');
  assert.equal(pregnancy.getTrimester(46), 'unknown');
  assert.equal(pregnancy.getTrimester(13), 'first');
  assert.equal(pregnancy.getTrimester(14), 'second');
  assert.equal(pregnancy.getTrimester(27), 'second');
  assert.equal(pregnancy.getTrimester(28), 'third');
});

test('patientAge: valid and invalid dates', () => {
  assert.equal(calculateAgeOnDate('2000-06-15', '2026-06-14'), 25);
  assert.equal(calculateAgeOnDate('2000-06-15', '2026-06-15'), 26);
  assert.equal(calculateAgeOnDate('2026-02-30', '2026-06-15'), null);
  assert.equal(calculateAgeOnDate('2027-01-01', '2026-06-15'), null);
  assert.equal(calculateAgeOnDate('1890-01-01', '2026-06-15'), null);
});

test('money: exact minor-unit arithmetic avoids float drift', () => {
  assert.equal(money.toMinorUnits(0.1) + money.toMinorUnits(0.2), 30);
  assert.equal(money.subtractMoney(0.3, 0.1), 0.2);
  assert.equal(money.subtractMoney(350, 100.05), 249.95);
  assert.equal(money.roundMoney(19.999), 20);
  assert.equal(money.toMinorUnits('not-a-number'), 0);
});

test('clinicFeatures: normalize and parse with dependency enforcement', () => {
  const core = ['patients', 'appointments', 'triage', 'consultations'];
  assert.deepEqual(normalizeFeatures(core), core);
  assert.equal(normalizeFeatures(['unknown_feature']), null);
  const missingCore = normalizeFeatures(['patients', 'appointments']);
  assert.equal(typeof missingCore?.error, 'string');
  const depError = normalizeFeatures([...core, 'structured_obgyn_prescription']);
  assert.equal(typeof depError?.error, 'string');
  assert.deepEqual(parseFeatures(JSON.stringify(core)), core);
  assert.deepEqual(parseFeatures('["patients","invalid"]'), []);
  assert.deepEqual(parseFeatures('not-json'), []);
});

test('assistantLabTests: canonicalization and map normalization', () => {
  assert.equal(canonicalAssistantLabName('hb'), 'Hb');
  assert.equal(canonicalAssistantLabName('hp'), 'Hb');
  assert.equal(canonicalAssistantLabName('rbs'), 'RBG');
  assert.deepEqual(normalizeAssistantLabMap({ hb: '11.2', rbs: '105' }), { Hb: '11.2', RBG: '105' });
});

test('uploadPaths: consistent resolution and path traversal defense', () => {
  const prev = process.env.UPLOAD_PATH;
  try {
    delete process.env.UPLOAD_PATH;
    const defaults = resolveUploadPaths();
    assert.equal(path.basename(defaults.ultrasoundDir), 'ultrasounds');
    assert.equal(path.basename(defaults.templatesDir), 'clinic-templates');

    process.env.UPLOAD_PATH = path.join(os.tmpdir(), 'clinic-up', 'ultrasounds');
    const legacy = resolveUploadPaths();
    assert.equal(legacy.ultrasoundDir, path.resolve(process.env.UPLOAD_PATH));
    assert.equal(legacy.templatesDir, path.join(path.dirname(path.resolve(process.env.UPLOAD_PATH)), 'clinic-templates'));

    process.env.UPLOAD_PATH = path.join(os.tmpdir(), 'clinic-up');
    const base = resolveUploadPaths();
    assert.equal(base.ultrasoundDir, path.join(path.resolve(process.env.UPLOAD_PATH), 'ultrasounds'));
    assert.equal(base.templatesDir, path.join(path.resolve(process.env.UPLOAD_PATH), 'clinic-templates'));

    const root = path.join(os.tmpdir(), 'safe-root');
    assert.equal(resolveSafePath(root, '../escape.txt'), null);
    assert.equal(resolveSafePath(root, 'clinic_1/scan.jpg'), path.join(root, 'clinic_1', 'scan.jpg'));
  } finally {
    if (prev === undefined) delete process.env.UPLOAD_PATH;
    else process.env.UPLOAD_PATH = prev;
  }
});

test('backup: integrity check, key derivation, and optional retention pruning', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clinic-unit-backup-'));
  const prevBackupPath = process.env.BACKUP_PATH;
  const prevRetention = process.env.BACKUP_RETENTION_COUNT;
  try {
    const dbPath = path.join(tmpDir, 'ok.db');
    const db = new Database(dbPath);
    db.exec("CREATE TABLE items (id INTEGER PRIMARY KEY, label TEXT); INSERT INTO items (label) VALUES ('ok');");
    db.close();
    verifySnapshotIntegrity(dbPath);

    assert.equal(deriveBackupKey('strong-passphrase').length, 32);

    const bDir = path.join(tmpDir, 'backups');
    fs.mkdirSync(bDir);
    for (let i = 1; i <= 4; i += 1) {
      const f = path.join(bDir, `clinic_backup_2026-01-0${i}.zip`);
      fs.writeFileSync(f, 'zip');
      const mtime = new Date(Date.now() - (10 - i) * 60_000);
      fs.utimesSync(f, mtime, mtime);
    }
    process.env.BACKUP_PATH = bDir;
    process.env.BACKUP_RETENTION_COUNT = '0';
    assert.equal(pruneOldBackups(), 0);
    process.env.BACKUP_RETENTION_COUNT = '2';
    assert.equal(pruneOldBackups(), 2);
    assert.deepEqual(fs.readdirSync(bDir).sort(), ['clinic_backup_2026-01-03.zip', 'clinic_backup_2026-01-04.zip']);
  } finally {
    if (prevBackupPath === undefined) delete process.env.BACKUP_PATH;
    else process.env.BACKUP_PATH = prevBackupPath;
    if (prevRetention === undefined) delete process.env.BACKUP_RETENTION_COUNT;
    else process.env.BACKUP_RETENTION_COUNT = prevRetention;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('attachPrescriptionItems: batches items accurately across prescriptions', () => {
  const db = new Database(':memory:');
  try {
    db.exec(`
      CREATE TABLE prescription_items (
        id INTEGER PRIMARY KEY,
        prescription_id INTEGER NOT NULL,
        drug_name TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0
      );
      INSERT INTO prescription_items (id, prescription_id, drug_name, sort_order) VALUES
        (1, 10, 'Second', 1),
        (2, 10, 'First', 0),
        (3, 20, 'Only', 0);
    `);
    const result = attachPrescriptionItems(db, [{ id: 10 }, { id: 20 }, { id: 30 }]);
    assert.deepEqual(result[0].items.map((i) => i.drug_name), ['First', 'Second']);
    assert.deepEqual(result[1].items.map((i) => i.drug_name), ['Only']);
    assert.deepEqual(result[2].items, []);
    assert.deepEqual(attachPrescriptionItems(db, []), []);
  } finally {
    db.close();
  }
});
