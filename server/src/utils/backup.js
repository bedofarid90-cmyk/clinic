'use strict';

/** Create a consistent SQLite snapshot and ZIP it with uploaded files. */
const path = require('path');
const fs = require('fs');
const os = require('os');
const archiver = require('archiver');
const dayjs = require('dayjs');
const { getDb, getDbPath } = require('../database/db');

const resolvePaths = () => ({
  backupDir: process.env.BACKUP_PATH ? path.resolve(process.env.BACKUP_PATH) : path.join(__dirname, '..', '..', 'backups'),
  uploadDir: process.env.UPLOAD_PATH ? path.resolve(process.env.UPLOAD_PATH) : path.join(__dirname, '..', '..', 'uploads'),
});

async function createBackup() {
  const { backupDir, uploadDir } = resolvePaths();
  await fs.promises.mkdir(backupDir, { recursive: true });
  const timestamp = `${dayjs().format('YYYY-MM-DD_HH-mm-ss')}-${String(Date.now() % 1000).padStart(3, '0')}`;
  const backupFilename = `clinic_backup_${timestamp}.zip`;
  const backupPath = path.join(backupDir, backupFilename);
  const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'clinic-db-backup-'));
  const snapshotPath = path.join(tempDir, 'clinic.db');
  let completed = false;

  try {
    // better-sqlite3 online backup includes committed WAL content consistently.
    if (!fs.existsSync(getDbPath())) throw new Error(`Database file not found: ${getDbPath()}`);
    await getDb().backup(snapshotPath);
    await new Promise((resolve, reject) => {
      const output = fs.createWriteStream(backupPath, { flags: 'wx' });
      const archive = archiver('zip', { zlib: { level: 6 } });
      let settled = false;
      const fail = err => {
        if (settled) return;
        settled = true;
        archive.destroy();
        output.destroy();
        reject(err);
      };
      output.on('close', () => { if (!settled) { settled = true; resolve(); } });
      output.on('error', fail);
      archive.on('error', fail);
      archive.on('warning', err => { if (err.code === 'ENOENT') console.warn('[Backup] Skipped missing file:', err.path); else fail(err); });
      archive.pipe(output);
      archive.file(snapshotPath, { name: 'clinic.db' });
      if (fs.existsSync(uploadDir)) archive.directory(uploadDir, 'uploads');
      archive.finalize();
    });
    completed = true;
    console.log(`[Backup] Completed: ${backupFilename}`);
    return backupPath;
  } finally {
    await fs.promises.rm(tempDir, { recursive: true, force: true });
    if (!completed) await fs.promises.rm(backupPath, { force: true });
  }
}

function pruneOldBackups() {
  // Retention is intentionally unlimited: clinic records and recovery points are never
  // removed automatically. Operators may add storage, but must not age-prune backups.
  return 0;
}

async function runBackup() {
  return createBackup();
}

if (require.main === module) {
  require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });
  runBackup().then(() => {
    console.log('[Backup] Manual backup complete.');
    process.exit(0);
  }).catch(err => {
    console.error('[Backup] Failed:', err);
    process.exit(1);
  });
}

module.exports = { createBackup, runBackup, pruneOldBackups };
