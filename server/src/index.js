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

app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    if (configuredOrigins.includes('*') || configuredOrigins.includes(origin)) {
      return callback(null, true);
    }
    if (origin.includes('localhost') || origin.includes('127.0.0.1')) {
      return callback(null, true);
    }
    const lanPatterns = [
      /^https?:\/\/192\.168\.\d{1,3}\.\d{1,3}/,
      /^https?:\/\/10\.\d{1,3}\.\d{1,3}\.\d{1,3}/,
      /^https?:\/\/172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}/,
    ];
    if (lanPatterns.some(pattern => pattern.test(origin))) {
      return callback(null, true);
    }
    // In SaaS dev/default mode without explicit CORS_ORIGINS, allow if NODE_ENV !== 'production'
    if (process.env.NODE_ENV !== 'production') {
      return callback(null, true);
    }
    return callback(new Error('Not allowed by CORS'));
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
      await runBackup();
    });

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
