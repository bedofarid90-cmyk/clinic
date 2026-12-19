# Ob/Gyn Clinic Management System — Architecture Document (v2.0)

**Version:** 2.0.0 (Multi-Tenant SaaS & Offline LAN)  
**Classification:** Internal Technical Reference  

---

## 1. Executive Summary

The **Ob/Gyn Clinic Management System** is a **Multi-Tenant SaaS** Obstetrics & Gynecology EMR and practice management platform that can run either in the cloud (multi-clinic) or offline on a clinic's **Local Area Network (LAN)**.

### Core Capabilities

| Domain | Capability |
|---|---|
| **Multi-Tenancy & SaaS** | Strict `clinic_id` isolation in routes + SQLite triggers, subscription plans (`starter`, `pro`, `enterprise`), quota enforcement (`patients`, `users`, `storage`), `super_admin` portal (`/admin`) |
| **Patient Management** | Patient registration (national ID, phones, address), EMR timeline, role-based field visibility, permanent deletion allow-list |
| **Appointments & Queue** | Booking, walk-ins, check-in, real-time queue, atomic transactional status transitions |
| **Initial Examination (Triage)** | Exclusive lock leases, vitals, age/DOB recording, GPLA history, UTC DST-safe LMP/EDD/GA math, canonicalized lab results (Blood Group validated), attachments, always-visible `triage_notes` |
| **Consultation & OB/GYN Follow-up** | Diagnosis, notes, operative notes, structured Obs/Gyn ultrasound records, automatic previous-ultrasound comparison, medical report templates |
| **e-Prescription & Printing** | `FTS5` search across `22,757+` Egyptian drugs + `49` starter drugs + custom clinic drugs, clinic Arabic regimens, reusable Rx templates, system Rx, OB/GYN follow-up Rx, and custom clinic background printing (including **`previous_ultrasound`** layout positioning) with `IBM Plex Sans` + `Cairo` fonts and symbol-only fetus sex (`♂` / `♀`) |
| **Financial & Reconciliation** | Exact integer minor-unit arithmetic (`money.js`), refunds, overpayment/over-refund guards, cancelled-appointment guards, shift-end/daily/weekly/monthly reports in clinic timezone |
| **Security & Audit** | HttpOnly JWT cookie (`HS256`), Origin/Referer CSRF check, session revocation, magic-byte upload verification, `audit_log` trail, daily activity & doctor daily summary |
| **Backup & Restore** | Daily online SQLite snapshot + uploads ZIP archive, `integrity_check`, optional AES-256-GCM encryption (`.zip.enc`), optional retention pruning, verified restore script (`scripts/restore-backup.js`) |

---

## 2. Technology Stack (Actual)

### Frontend (`client/`)

| Component | Technology | Notes |
|---|---|---|
| Framework | React 18 | SPA with global `AppErrorBoundary` and RTL/LTR switching |
| Build Tool | Vite 5 | Production build with `sourcemap: false` and `public/favicon.svg` |
| Styling | Tailwind CSS 3 | Class-based dark mode, logical RTL properties (`start`/`end`, `ps`/`pe`), `IBM Plex Sans` + `Cairo` prescription typography |
| State & Data | Zustand + TanStack Query 5 | Auth/clinic state + cached server queries |
| Forms & Dates | React Hook Form + `dayjs` | Clinic-timezone-aware dates (`clinicTime.js`) |
| Charts & Printing | Recharts + `react-to-print` | Financial analytics & A4/A5 DOM printing |
| HTTP & Uploads | Axios + `react-dropzone` | Cookie credentials (`withCredentials: true`), centralized error handling |
| Offline Server | `client/serve-dist.mjs` | Zero-dependency Node static SPA server for LAN workstations |

### Backend (`server/`)

| Component | Technology | Notes |
|---|---|---|
| Runtime | Node.js 18+ | Entry point: `server/src/index.js` |
| Framework | Express.js 4 | Modular route files mounted under `/api/v1/*` |
| Database | SQLite (`better-sqlite3` 13) | WAL mode, foreign keys, `FTS5` virtual table (`drugs_fts`), multi-tenant triggers, idempotent `schema.js` migrations |
| Security | `jsonwebtoken` (`HS256`), `bcryptjs` (cost 12), `helmet`, `cors`, custom CSRF & rate limiter | HttpOnly cookie (`clinic_session`) + session revocation table |
| Validation | `express-validator` + domain helpers | Strict ISO calendar dates, blood group validation, file magic-byte checks |
| Files & Backups | `multer`, `archiver`, `node-cron`, Node `crypto` | 20 MB ultrasound / 12 MB template limits; optional AES-256-GCM encrypted archives |
| Logging | `morgan` (`combined` in prod, `dev` otherwise) | Paths logged without query strings in error handler |
| Testing | Built-in `node:test` + `scripts/check-syntax.js` | Unit, schema isolation, and full isolated API E2E tests |

---

## 3. System Architecture Diagram

```mermaid
flowchart TD
    subgraph Clients["Browser Clients (Cloud or LAN)"]
        WS1["Reception Workstation (:3000)"]
        WS2["Assistant Doctor Workstation (:3000)"]
        WS3["Main Doctor Workstation (:3000)"]
        SA["Platform Super Admin (/admin)"]
    end

    subgraph Server["API Server (Port 3001 - server/src/index.js)"]
        API["Express REST API /api/v1/*"]
        MW["Auth Cookie + CSRF + RBAC + Rate Limit + Subscription Guard"]
        subgraph Storage["Persistent Storage"]
            DB[("SQLite DB (WAL + FTS5)\nserver/data/clinic.db")]
            UPL["Uploads\nserver/uploads/ultrasounds/clinic_<id>/\nserver/uploads/clinic-templates/clinic_<id>/"]
            BKP["Backups\nserver/backups/*.zip(.enc)"]
        end
    end

    Clients <-->|"HTTP(S) + HttpOnly Cookie + CORS/CSRF"| MW
    MW --> API
    API <--> DB
    API <--> UPL
    API --> BKP
```

---

## 4. Network Topology (LAN Mode)

| Device | Role | Example IP | Port |
|---|---|---|---|
| Router / Switch | Gateway (DHCP reservations) | `192.168.1.1` | — |
| **Server PC** | API + SQLite + Uploads + Backups | `192.168.1.10` | `3001` (TCP inbound from LAN only) |
| Client PCs | Static React UI (`serve-dist.mjs`) | `192.168.1.11+` | `3000` (local browser) |

- When running plain HTTP on an isolated LAN with `NODE_ENV=production`, set `COOKIE_SECURE=false` and `ALLOW_LAN_ORIGINS=true` in `server/.env`.
- Behind a reverse proxy (cloud HTTPS deployment), keep `COOKIE_SECURE` unset/`true`, configure `TRUST_PROXY=1`, and set exact `CORS_ORIGINS=https://your-domain.com`.

---

## 5. Security Architecture

1. **Authentication:** HttpOnly JWT cookie (`clinic_session`, `HS256` pinned, `JWT_SECRET` ≥ 32 chars required at startup). Dummy bcrypt check prevents username timing enumeration. Logout revokes the token server-side and clears the cookie.
2. **CSRF:** Cookie-authenticated mutations require a trusted `Origin` (or `Referer` fallback).
3. **RBAC & Multi-Tenancy:** Every route checks role (`super_admin`, `main_doctor`, `assistant_doctor`, `receptionist`), feature flags, and `clinic_id`. SQLite triggers also guard cross-tenant inserts/updates.
4. **File Upload Hardening:**
   - Written to `.tmp`, validated via 12-byte magic signature, then renamed to canonical MIME extension (`evil.php` with PNG bytes → `.png`; spoofed bytes → `415`).
   - Served through authenticated routes only with `X-Content-Type-Options: nosniff`, `dotfiles: 'deny'`, and RFC 5987 `filename*`. PDFs always use `Content-Disposition: attachment`.
   - Clinic templates served with `Cache-Control: no-store`.
5. **Financial Safety:** All calculations run in integer minor units (`server/src/utils/money.js`); overpayment, over-refund, cancelled-appointment payments, and mismatched visit/appointment links are rejected with `422`.
6. **Encryption & Keys:** Passwords use bcrypt cost 12. Backups optionally use AES-256-GCM when `BACKUP_ENCRYPTION_KEY` is set.

---

## 6. Database Design Highlights

- Single SQLite file (`DB_PATH`, default `./data/clinic.db`) running in **WAL mode** with `foreign_keys = ON`.
- Core tables: `clinics`, `subscription_plans`, `subscription_invoices`, `users`, `revoked_tokens`, `platform_updates`, `patients`, `appointments`, `visits`, `consultations`, `prescriptions`, `prescription_items`, `drugs`, `clinic_drug_favorites`, `drugs_fts` (FTS5 + `ai`/`ad`/`au` sync triggers), `templates`, `hidden_global_templates`, `financial_records`, `ultrasound_attachments`, `audit_log`, `global_catalog_imports`.
- Idempotent startup migrations run inside `runMigrations()` in `server/src/database/schema.js`, including `foreign_key_check` after table rebuilds and a unique index for `super_admin` usernames.
- Fast catalog seeding: imports `22,757+` Egyptian medicine records using an in-memory lookup `Map` and immediately clears the JSON module from Node's require cache.

---

## 7. File Storage Structure

Set `UPLOAD_PATH=./uploads` (base folder):

```
server/uploads/
├── ultrasounds/
│   └── clinic_<clinicId>/
│       └── <timestamp>_<uuid>.<canonical_ext>
└── clinic-templates/
    └── clinic_<clinicId>/
        └── <kind>_<timestamp>_<uuid>.<canonical_ext>
```

- Ultrasound attachments: max **20 MB** (`jpg`, `png`, `webp`, `bmp`, `tif`/`tiff`, `pdf`).
- Clinic print designs (`logo`, `prescription`, `report`): max **12 MB** (`jpg`, `png`, `webp`).

---

## 8. Backup & Restore Strategy

- **Automated daily backup:** Runs via `node-cron` at midnight in `CLINIC_TIMEZONE` (default `Africa/Cairo`).
- **Consistency & safety:** Uses better-sqlite3 online backup API, runs `PRAGMA integrity_check`, guards concurrent runs with `.backup.lock`, and archives `clinic.db` + `uploads/` into `server/backups/clinic_backup_YYYY-MM-DD_HH-mm-ss-SSS.zip`.
- **Optional encryption:** Setting `BACKUP_ENCRYPTION_KEY` encrypts archives with AES-256-GCM (`.zip.enc`). Keep a safe offline copy of the key.
- **Retention:** Unlimited by default; set `BACKUP_RETENTION_COUNT` to a positive integer to automatically prune older archives.
- **Safe restore verification:**
  ```bash
  cd server
  npm run restore -- backups/<archive>.zip[.enc]
  ```
  Extracts into `server/restore_staging/` (or `--out <dir>`) and verifies SQLite integrity before replacing live data.

---

## 9. Related Documents

- [SAAS_ARCHITECTURE.md](SAAS_ARCHITECTURE.md) — Multi-tenant design, plans, and production checklist
- [API_DOCS.md](API_DOCS.md) — Authoritative `/api/v1` endpoint reference
- [INSTALLATION_GUIDE.md](INSTALLATION_GUIDE.md) — Server & LAN workstation setup guide
