'use strict';

/**
 * @fileoverview Singleton better-sqlite3 database connection module.
 * Configures WAL journal mode, foreign key enforcement, and busy timeout.
 * Supports configurable DB_PATH for SaaS cloud volumes.
 * @module database/db
 */

const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

/** @type {Database.Database|null} Singleton database instance */
let _db = null;

/**
 * Resolves the absolute SQLite database file path.
 * @returns {string}
 */
function getDbPath() {
  if (process.env.DB_PATH) {
    return path.resolve(process.env.DB_PATH);
  }
  return path.resolve(__dirname, '..', '..', 'data', 'clinic.db');
}

/**
 * Returns the singleton SQLite database connection.
 * Creates the database file and connection on first call.
 *
 * @returns {Database.Database} The better-sqlite3 database instance.
 */
function getDb() {
  if (_db) return _db;

  const dbPath = getDbPath();
  const dbDir = path.dirname(dbPath);
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }

  _db = new Database(dbPath, {
    verbose: process.env.DB_VERBOSE === 'true' ? console.log : null,
  });

  // Enable Write-Ahead Logging for concurrent read performance
  _db.pragma('journal_mode = WAL');
  // Enforce foreign key constraints
  _db.pragma('foreign_keys = ON');
  // Wait up to 10 seconds when busy
  _db.pragma('busy_timeout = 10000');
  // 16 MB page cache
  _db.pragma('cache_size = -16000');
  _db.pragma('synchronous = NORMAL');

  console.log(`[DB] Connected to SQLite database at ${dbPath}`);
  return _db;
}

/**
 * Closes the database connection gracefully.
 * @returns {void}
 */
function closeDb() {
  if (_db) {
    _db.close();
    _db = null;
    console.log('[DB] Database connection closed.');
  }
}

process.on('exit', closeDb);

module.exports = { getDb, closeDb, getDbPath };
