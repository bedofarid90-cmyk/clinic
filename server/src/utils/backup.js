/**
 * @file utils/backup.js
 * @description Automated database and file backup utility.
 * Creates compressed ZIP archives of the SQLite database and uploads folder.
 * Scheduled to run daily at midnight, keeps last 30 backups.
 * Can also be run manually: node src/utils/backup.js
 */

const path = require('path');
const fs = require('fs');
const archiver = require('archiver');
const dayjs = require('dayjs');

// Resolve DB path the same way db.js does
const DB_PATH = process.env.DB_PATH
  ? require('path').resolve(process.env.DB_PATH)
  : path.join(__dirname, '..', '..', 'data', 'clinic.db');

const BACKUP_DIR = process.env.BACKUP_PATH
  ? path.resolve(process.env.BACKUP_PATH)
  : path.join(__dirname, '..', '..', 'backups');

const UPLOAD_DIR = process.env.UPLOAD_PATH
  ? path.resolve(process.env.UPLOAD_PATH)
  : path.join(__dirname, '..', '..', 'uploads');

const MAX_BACKUPS = 30; // Keep last 30 backups

/**
 * Creates a timestamped ZIP backup of the database and uploads directory.
 * 
 * @returns {Promise<string>} Path to the created backup file
 */
async function createBackup() {
  // Ensure backup directory exists
  if (!fs.existsSync(BACKUP_DIR)) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
  }

  const timestamp = dayjs().format('YYYY-MM-DD_HH-mm-ss');
  const backupFilename = `clinic_backup_${timestamp}.zip`;
  const backupPath = path.join(BACKUP_DIR, backupFilename);

  console.log(`[Backup] Starting backup: ${backupFilename}`);

  return new Promise((resolve, reject) => {
    const output = fs.createWriteStream(backupPath);
    const archive = archiver('zip', { zlib: { level: 6 } });

    output.on('close', () => {
      const sizeMB = (archive.pointer() / 1024 / 1024).toFixed(2);
      console.log(`[Backup] Completed: ${backupFilename} (${sizeMB} MB)`);
      resolve(backupPath);
    });

    archive.on('error', (err) => {
      console.error('[Backup] Archive error:', err.message);
      reject(err);
    });

    archive.pipe(output);

    // Add the SQLite database file
    if (fs.existsSync(DB_PATH)) {
      archive.file(DB_PATH, { name: 'clinic.db' });
    }

    // Add the entire uploads directory
    if (fs.existsSync(UPLOAD_DIR)) {
      archive.directory(UPLOAD_DIR, 'uploads');
    }

    archive.finalize();
  });
}

/**
 * Removes old backups, keeping only the most recent MAX_BACKUPS.
 * 
 * @returns {void}
 */
function pruneOldBackups() {
  if (!fs.existsSync(BACKUP_DIR)) return;

  const files = fs.readdirSync(BACKUP_DIR)
    .filter(f => f.startsWith('clinic_backup_') && f.endsWith('.zip'))
    .map(f => ({
      name: f,
      path: path.join(BACKUP_DIR, f),
      mtime: fs.statSync(path.join(BACKUP_DIR, f)).mtime,
    }))
    .sort((a, b) => b.mtime - a.mtime); // Newest first

  const toDelete = files.slice(MAX_BACKUPS);
  for (const file of toDelete) {
    fs.unlinkSync(file.path);
    console.log(`[Backup] Pruned old backup: ${file.name}`);
  }
}

/**
 * Runs a complete backup cycle: create backup, then prune old ones.
 * 
 * @returns {Promise<void>}
 */
async function runBackup() {
  try {
    await createBackup();
    pruneOldBackups();
  } catch (err) {
    console.error('[Backup] Backup failed:', err.message);
  }
}

// ── If run directly as a script (manual backup) ───────────────
if (require.main === module) {
  // Load env variables if .env file exists
  try { require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') }); } catch {}
  
  runBackup().then(() => {
    console.log('[Backup] Manual backup complete.');
    process.exit(0);
  }).catch(err => {
    console.error('[Backup] Failed:', err);
    process.exit(1);
  });
}

module.exports = { createBackup, runBackup, pruneOldBackups };
