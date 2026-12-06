'use strict';

/**
 * @file index.js
 * @description Main Express application entry point for the Ob/Gyn Clinic SaaS Platform API.
 * Configures security, multi-tenant CORS, mounts all API modules, initializes SQLite migrations,
 * and schedules automated backups.
 */

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const cron = require('node-cron');
const http = require('http');

const { runMigrations } = require('./database/schema');
const { closeDb } = require('./database/db');
const { errorHandler } = require('./middleware/errorHandler');

// ── Route Modules ─────────────────────────────────────────────
const authRoutes         = require('./routes/auth');
const saasRoutes         = require('./routes/saas');
const clinicRoutes       = require('./routes/clinic');
const superAdminRoutes   = require('./routes/superAdmin');
const platformUpdatesRoutes = require('./routes/platformUpdates');
const patientRoutes      = require('./routes/patients');
const appointmentRoutes  = require('./routes/appointments');
const visitRoutes        = require('./routes/visits');
const consultationRoutes = require('./routes/consultations');
const prescriptionRoutes = require('./routes/prescriptions');
const drugRoutes         = require('./routes/drugs');
const financialRoutes    = require('./routes/financial');
const templateRoutes     = require('./routes/templates');
const uploadRoutes       = require('./routes/uploads');

const { runBackup } = require('./utils/backup');

const app = express();
const PORT = process.env.PORT || 3001;

// ─────────────────────────────────────────────────────────────
// SaaS + LAN CORS Configuration
// Supports CORS_ORIGINS env (comma-separated URLs or '*'), localhost, and LAN IPs
// ─────────────────────────────────────────────────────────────
const configuredOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);

if (configuredOrigins.includes('*')) {
  throw new Error('CORS_ORIGINS cannot contain * while credentialed requests are enabled. Configure exact origins instead.');
}

function isAllowedLocalOrigin(origin) {
  let parsed;
  try { parsed = new URL(origin); } catch { return false; }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.origin !== origin) return false;
  const host = parsed.hostname.toLowerCase();
  if (['localhost', '127.0.0.1', '[::1]'].includes(host)) return true;
  const octets = host.split('.').map(Number);
  if (octets.length !== 4 || octets.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  return octets[0] === 10 || (octets[0] === 192 && octets[1] === 168) ||
    (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31);
}

app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    if (configuredOrigins.includes(origin)) {
      return callback(null, true);
    }
    if (isAllowedLocalOrigin(origin)) return callback(null, true);
    return callback(null, false);
  },
  credentials: true,
}));

app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));
app.use(morgan('dev'));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// ─────────────────────────────────────────────────────────────
// API Routes — all prefixed with /api/v1
// ─────────────────────────────────────────────────────────────
app.use('/api/v1/auth',          authRoutes);
app.use('/api/v1/saas',          saasRoutes);
app.use('/api/v1/clinic',        clinicRoutes);
app.use('/api/v1/super-admin',   superAdminRoutes);
app.use('/api/v1/platform-updates', platformUpdatesRoutes);
app.use('/api/v1/patients',      patientRoutes);
app.use('/api/v1/appointments',  appointmentRoutes);
app.use('/api/v1/visits',        visitRoutes);
app.use('/api/v1/consultations', consultationRoutes);
app.use('/api/v1/prescriptions', prescriptionRoutes);
app.use('/api/v1/drugs',         drugRoutes);
app.use('/api/v1/financial',     financialRoutes);
app.use('/api/v1/templates',     templateRoutes);
app.use('/api/v1/uploads',       uploadRoutes);

// ─────────────────────────────────────────────────────────────
// Health Check Endpoint
// ─────────────────────────────────────────────────────────────
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'Ob/Gyn Clinic SaaS Platform API',
    version: '2.0.0',
    mode: 'multi-tenant',
    timestamp: new Date().toISOString(),
  });
});

// 404 Handler
app.use((req, res) => {
  res.status(404).json({ success: false, message: `Route not found: ${req.method} ${req.path}` });
});

// Global Error Handler
app.use(errorHandler);

async function startServer() {
  try {
    if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32 || /replace_with|change_me|set_a_unique|clinic_super_secret/i.test(process.env.JWT_SECRET)) {
      throw new Error('Set JWT_SECRET to a unique random value of at least 32 characters before starting the server.');
    }

    runMigrations();

    const server = http.createServer(app);
    server.listen(PORT, '0.0.0.0', () => {
      console.log('');
      console.log('╔══════════════════════════════════════════════════╗');
      console.log('║   Ob/Gyn Clinic SaaS Platform - API Server v2.0  ║');
      console.log('╠══════════════════════════════════════════════════╣');
      console.log(`║  Status  : Running (Multi-Tenant Mode)           ║`);
      console.log(`║  Port    : ${String(PORT).padEnd(38)}║`);
      console.log(`║  Network : http://0.0.0.0:${String(PORT).padEnd(23)}║`);
      console.log('║  Health  : GET /health                           ║');
      console.log('╚══════════════════════════════════════════════════╝');
      console.log('');
    });

    cron.schedule('0 0 * * *', async () => {
      console.log('[Cron] Running scheduled daily backup...');
      try { await runBackup(); } catch (err) { console.error('[Cron] Backup failed:', err); }
    }, { timezone: process.env.CLINIC_TIMEZONE || 'Africa/Cairo' });

    const gracefulShutdown = (signal) => {
      console.log(`\n[Server] Received ${signal}. Shutting down gracefully...`);
      server.close(() => {
        closeDb();
        process.exit(0);
      });
    };

    process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
    process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  } catch (err) {
    console.error('[Server] Failed to start:', err);
    process.exit(1);
  }
}

startServer();
