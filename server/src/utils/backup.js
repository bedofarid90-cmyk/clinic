'use strict';

/**
 * Create a consistent, integrity-checked SQLite snapshot and ZIP it with uploaded files.
 * Optional environment variables:
 *   - BACKUP_PATH: destination directory (defaults to server/backups)
 *   - UPLOAD_PATH: base uploads directory (resolved consistently via uploadPaths.js)
 *   - BACKUP_ENCRYPTION_KEY: optional passphrase/hex key to encrypt the output archive (.zip.enc, AES-256-GCM)
 *   - BACKUP_RETENTION_COUNT: optional positive integer; defaults to 0 (unlimited retention)
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const archiver = require('archiver');
const dayjs = require('dayjs');
const Database = require('better-sqlite3');
const { getDb, getDbPath } = require('../database/db');
const { resolveUploadPaths } = require('./uploadPaths');

const resolvePaths = () => ({
  backupDir: process.env.BACKUP_PATH ? path.resolve(process.env.BACKUP_PATH) : path.join(__dirname, '..', '..', 'backups'),
  uploadDir: resolveUploadPaths().uploadsBaseDir,
});

function deriveBackupKey(secret, salt = null) {
  if (salt) {
    return crypto.scryptSync(String(secret), salt, 32, { N: 16384, r: 8, p: 1 });
  }
  // Legacy CBK1 compatibility (used only for decrypting pre-v2 archives and existing unit checks).
  return crypto.createHash('sha256').update(String(secret), 'utf8').digest();
}

function verifySnapshotIntegrity(snapshotPath) {
  const checkDb = new Database(snapshotPath, { readonly: true });
  try {
    const result = checkDb.pragma('integrity_check', { simple: true });
    if (result !== 'ok') {
      throw new Error(`Backup SQLite integrity_check failed: ${result}`);
    }
  } finally {
    checkDb.close();
  }
}

async function encryptFileAesGcm(sourcePath, targetPath, secret) {
  const salt = crypto.randomBytes(16);
  const key = deriveBackupKey(secret, salt);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  await new Promise((resolve, reject) => {
    const input = fs.createReadStream(sourcePath);
    const output = fs.createWriteStream(targetPath, { flags: 'wx' });
    let failed = false;
    const onError = (err) => {
      if (failed) return;
      failed = true;
      input.destroy();
      output.destroy();
      reject(err);
    };
    output.write(Buffer.from('CBK2', 'ascii')); // Versioned header with scrypt random salt
    output.write(salt);
    output.write(iv);
    input.on('error', onError);
    cipher.on('error', onError);
    output.on('error', onError);
    cipher.on('end', () => {
      if (failed) return;
      output.end(cipher.getAuthTag(), resolve);
    });
    input.pipe(cipher).pipe(output, { end: false });
  });
}

function acquireBackupLock(backupDir) {
  const lockPath = path.join(backupDir, '.backup.lock');
  try {
    const fd = fs.openSync(lockPath, 'wx');
    fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
    fs.closeSync(fd);
    return lockPath;
  } catch (err) {
    if (err.code === 'EEXIST') {
      try {
        const stat = fs.statSync(lockPath);
        // Stale lock older than 2 hours can be reclaimed.
        if (Date.now() - stat.mtimeMs > 2 * 60 * 60 * 1000) {
          fs.unlinkSync(lockPath);
          return acquireBackupLock(backupDir);
        }
      } catch { /* fall through */ }
      throw new Error('Another backup operation is already running.');
    }
    throw err;
  }
}

async function createBackup() {
  const { backupDir, uploadDir } = resolvePaths();
  await fs.promises.mkdir(backupDir, { recursive: true });
  const lockPath = acquireBackupLock(backupDir);
  const timestamp = `${dayjs().format('YYYY-MM-DD_HH-mm-ss')}-${String(Date.now() % 1000).padStart(3, '0')}`;
  const encryptionKey = (process.env.BACKUP_ENCRYPTION_KEY || '').trim();
  const baseFilename = `clinic_backup_${timestamp}.zip`;
  const finalFilename = encryptionKey ? `${baseFilename}.enc` : baseFilename;
  const finalBackupPath = path.join(backupDir, finalFilename);
  const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'clinic-db-backup-'));
  const snapshotPath = path.join(tempDir, 'clinic.db');
  const tempZipPath = encryptionKey ? path.join(tempDir, baseFilename) : finalBackupPath;
  let completed = false;

  try {
    if (!fs.existsSync(getDbPath())) throw new Error(`Database file not found: ${getDbPath()}`);
    // better-sqlite3 online backup includes committed WAL content consistently.
    await getDb().backup(snapshotPath);
    verifySnapshotIntegrity(snapshotPath);

    await new Promise((resolve, reject) => {
      const output = fs.createWriteStream(tempZipPath, { flags: 'wx' });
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
      if (fs.existsSync(uploadDir)) archive.glob('**/*', { cwd: uploadDir, ignore: ['**/*.tmp', '*.tmp'] }, { prefix: 'uploads' });
      archive.finalize();
    });

    if (encryptionKey) {
      await encryptFileAesGcm(tempZipPath, finalBackupPath, encryptionKey);
    }

    completed = true;
    console.log(`[Backup] Completed${encryptionKey ? ' (encrypted)' : ''}: ${finalFilename}`);
    const pruned = pruneOldBackups();
    if (pruned > 0) console.log(`[Backup] Pruned ${pruned} old backup archive(s).`);
    return finalBackupPath;
  } finally {
    await fs.promises.rm(tempDir, { recursive: true, force: true });
    if (!completed) await fs.promises.rm(finalBackupPath, { force: true });
    await fs.promises.rm(lockPath, { force: true });
  }
}

function pruneOldBackups() {
  const keepCount = Number.parseInt(process.env.BACKUP_RETENTION_COUNT || '0', 10);
  // Defaults to 0 (unlimited retention) unless explicitly configured by the operator.
  if (!Number.isInteger(keepCount) || keepCount <= 0) return 0;

  const { backupDir } = resolvePaths();
  if (!fs.existsSync(backupDir)) return 0;

  const files = fs.readdirSync(backupDir)
    .filter((name) => /^clinic_backup_.*\.zip(\.enc)?$/.test(name))
    .map((name) => ({ name, fullPath: path.join(backupDir, name), mtimeMs: fs.statSync(path.join(backupDir, name)).mtimeMs }))
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  let removed = 0;
  for (const entry of files.slice(keepCount)) {
    fs.unlinkSync(entry.fullPath);
    removed += 1;
  }
  return removed;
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

module.exports = { createBackup, runBackup, pruneOldBackups, verifySnapshotIntegrity, deriveBackupKey };
