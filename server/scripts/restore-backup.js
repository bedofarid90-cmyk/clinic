'use strict';

/**
 * Restore helper for backups created by server/src/utils/backup.js.
 * Usage:
 *   node scripts/restore-backup.js <path-to-backup.zip-or-.zip.enc> [--verify-only] [--out <target-dir>]
 *
 * Requires BACKUP_ENCRYPTION_KEY in env when restoring a .zip.enc encrypted archive.
 * Does NOT overwrite the live database automatically; extracts to a staging folder and
 * runs SQLite integrity_check so operators can swap safely while the server is stopped.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const Database = require('better-sqlite3');
const { deriveBackupKey } = require('../src/utils/backup');

function decryptBackupFile(sourcePath, targetZipPath, secret) {
  const data = fs.readFileSync(sourcePath);
  const magic = data.subarray(0, 4).toString('ascii');
  let key;
  let iv;
  let authTag;
  let ciphertext;
  if (magic === 'CBK2') {
    if (data.length < 48) throw new Error('Encrypted backup header is invalid or truncated.');
    const salt = data.subarray(4, 20);
    iv = data.subarray(20, 32);
    authTag = data.subarray(data.length - 16);
    ciphertext = data.subarray(32, data.length - 16);
    key = deriveBackupKey(secret, salt);
  } else if (magic === 'CBK1') {
    if (data.length < 32) throw new Error('Encrypted backup header is invalid or truncated.');
    iv = data.subarray(4, 16);
    authTag = data.subarray(data.length - 16);
    ciphertext = data.subarray(16, data.length - 16);
    key = deriveBackupKey(secret);
  } else {
    throw new Error('Encrypted backup header is invalid or unsupported.');
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  fs.writeFileSync(targetZipPath, plaintext, { flag: 'wx' });
}

function main() {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
  const args = process.argv.slice(2);
  const backupFile = args.find((arg) => !arg.startsWith('--'));
  const outIdx = args.indexOf('--out');
  const outDir = outIdx >= 0 && args[outIdx + 1]
    ? path.resolve(args[outIdx + 1])
    : path.join(__dirname, '..', 'restore_staging');

  if (!backupFile) {
    console.error('Usage: node scripts/restore-backup.js <backup.zip|.zip.enc> [--out <dir>]');
    process.exit(1);
  }
  const resolvedBackup = path.resolve(backupFile);
  if (!fs.existsSync(resolvedBackup)) {
    console.error(`Backup file not found: ${resolvedBackup}`);
    process.exit(1);
  }

  fs.mkdirSync(outDir, { recursive: true });
  let zipPath = resolvedBackup;
  let tempZip = null;

  try {
    if (resolvedBackup.endsWith('.enc')) {
      const key = (process.env.BACKUP_ENCRYPTION_KEY || '').trim();
      if (!key) throw new Error('BACKUP_ENCRYPTION_KEY must be set to decrypt .enc backups.');
      tempZip = path.join(outDir, `decrypted-${Date.now()}.zip`);
      decryptBackupFile(resolvedBackup, tempZip, key);
      zipPath = tempZip;
    }

    if (process.platform === 'win32') {
      execFileSync(
        'powershell',
        ['-NoProfile', '-Command', 'Expand-Archive -LiteralPath $env:CLINIC_ZIP_PATH -DestinationPath $env:CLINIC_OUT_DIR -Force'],
        {
          stdio: 'inherit',
          env: { ...process.env, CLINIC_ZIP_PATH: zipPath, CLINIC_OUT_DIR: outDir },
        },
      );
    } else {
      execFileSync('unzip', ['-o', '--', zipPath, '-d', outDir], { stdio: 'inherit' });
    }

    const dbPath = path.join(outDir, 'clinic.db');
    if (!fs.existsSync(dbPath)) {
      throw new Error('Archive does not contain clinic.db.');
    }

    const db = new Database(dbPath);
    try {
      const integrity = db.pragma('integrity_check', { simple: true });
      if (integrity !== 'ok') throw new Error(`integrity_check failed: ${integrity}`);
      const hasSessions = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='auth_sessions'").get();
      if (hasSessions) {
        db.prepare("UPDATE auth_sessions SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE revoked_at IS NULL").run();
      }
    } finally {
      db.close();
    }

    console.log(`[Restore] Verified and extracted to: ${outDir}`);
    console.log('[Restore] Active auth_sessions in the staged database have been revoked.');
    console.log('[Restore] Stop the server, back up the current data/clinic.db & uploads/, rotate JWT_SECRET if needed, reapply any post-snapshot account deactivations/password resets, then move the restored files into place.');
  } finally {
    if (tempZip && fs.existsSync(tempZip)) fs.unlinkSync(tempZip);
  }
}

try {
  main();
} catch (err) {
  console.error('[Restore] Failed:', err.message);
  process.exit(1);
}
