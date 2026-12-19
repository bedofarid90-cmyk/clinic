# Ob/Gyn Clinic Management System (v2.0 Multi-Tenant SaaS)
## Cloud SaaS or Local LAN Deployment

A complete multi-tenant Obstetrics & Gynecology clinic management platform, capable of running as a multi-clinic SaaS deployment or offline on a local area network.

---

## Quick Start

### Server Machine (Main Doctor's PC or Dedicated Server)

```batch
# 1. Install dependencies
install.bat   → choose option 1 (SERVER)

# 2. Edit configuration
notepad server\.env   → set JWT_SECRET (32+ random chars) and bootstrap SUPER_ADMIN_*

# 3. Start the server
start-server.bat

# 4. Start the local client
start-client.bat

# 5. Open browser at http://localhost:3000
```

### Client Machines (Receptionist / Assistant Workstation)

```batch
# 1. Install dependencies (enter server IP when prompted)
install.bat   → choose option 2 (CLIENT)

# 2. Start the UI
start-client.bat

# 3. Open browser at http://localhost:3000
#    (logs in to the server at the IP you entered)
```

> **LAN HTTP Note:** `server/.env` in production uses `NODE_ENV=production`. If accessing the server over plain HTTP on an isolated local LAN (`http://192.168.x.x`), set `COOKIE_SECURE=false` and `ALLOW_LAN_ORIGINS=true` in `server/.env`. Use HTTPS for any public or untrusted network.

---

## Development Demo Login Credentials

| Role | Username | Password |
|------|----------|----------|
| Main Doctor | `doctor` | `doctor123` |
| Assistant Doctor | `assistant` | `assistant123` |
| Receptionist | `reception` | `reception123` |

> Demo accounts are **not** created by default. To enable them for a disposable development database only, set `SEED_DEMO_ACCOUNTS=true`. Production always ignores this option, disables unchanged demo passwords, and requires a one-time super-admin bootstrap password from environment variables. Remove that bootstrap password after the first startup.

### Platform Administrator Access

Open `http://localhost:3000/admin` after signing in with the platform administrator account. On a new local database, set `SUPER_ADMIN_USERNAME`, `SUPER_ADMIN_EMAIL`, and a unique `SUPER_ADMIN_PASSWORD` (16+ characters) in `server/.env`, start the API once, then remove the password from the environment file. Clinic creation is limited to this administrator; public sign-up is disabled.

---

## System Architecture

```
[Receptionist PC]  ──┐
[Assistant PC]     ──┼── LAN (192.168.x.x) ──► [Server PC :3001] ──► [SQLite DB (WAL + FTS5)]
[Doctor PC]        ──┘                                            ──► [uploads/ultrasounds & clinic-templates]
                                                                  ──► [backups/*.zip | *.zip.enc]
```

- **Backend**: Node.js (18+) + Express.js 4 (port `3001`, entry: `server/src/index.js`)
- **Frontend**: React 18 + Vite 5 + Tailwind CSS 3 + TanStack Query 5 + Zustand (port `3000`)
- **Database**: SQLite (`better-sqlite3`) — WAL mode, `FTS5` Arabic/English drug search (`22,757+` imported Egyptian medicines + `49` curated starter drugs), multi-tenant `clinic_id` triggers, fast in-memory catalog seeding
- **Authentication**: HttpOnly JWT cookie (`clinic_session`, `HS256`) + Origin/Referer CSRF validation + session revocation + bcrypt (cost 12)
- **Backups**: Daily integrity-checked ZIP archives (optional AES-256-GCM encryption via `BACKUP_ENCRYPTION_KEY`, optional retention pruning via `BACKUP_RETENTION_COUNT`)
- **Offline Static Serving**: Built-in `client/serve-dist.mjs` (zero external dependencies)

---

## Key Platform Modules & Features

| Module | Role | Key Features |
|--------|------|-------------|
| **Reception** | `receptionist` | Patient registration (name, phone, national ID, address), appointment booking, check-in, daily queue, payments/refunds, shift-end & monthly financial reports |
| **Triage / Initial Exam** | `assistant_doctor` | Exclusive triage lock lease, vitals, age/DOB capture, GPLA history, LMP/EDD calculation, blood group & lab canonicalization/validation, attachments (up to 20 MB), always-visible initial exam notes (`triage_notes`), Ready for Doctor |
| **Consultation & EMR** | `main_doctor` | Full EMR timeline, structured OB/GYN & Gynecology ultrasound follow-up, previous ultrasound comparison, drug search (`FTS5` Arabic/English + alternatives + clinic favorites/regimens), reusable prescription & report templates, ultrasound attachments, clinic settings (`/doctor/settings`) |
| **Printing** | `main_doctor` | Standard system Rx, structured OB/GYN follow-up Rx, and custom clinic background templates (with drag/click positioning for all fields including **`previous_ultrasound`**), clear `IBM Plex Sans` + `Cairo` typography, and symbol-only fetus sex display (`♂` / `♀`) |
| **Financial** | `receptionist` / `main_doctor` | Exact minor-unit arithmetic (`money.js`), overpayment/over-refund guards, cancelled-appointment guards, shift-end drawer reconciliation, daily/weekly/monthly reports (clinic timezone) |
| **Platform Admin** | `super_admin` | Clinic provisioning, plan management, suspension/reactivation with payment verification, feature toggles, platform release notes (`/admin`) |

---

## Clinic Workflow (State Machine)

```
booked → checked_in → in_triage → ready_for_doctor → in_consultation → completed
   └─► cancelled
```

---

## Documentation

All documentation is in the `DOCUMENTATION/` folder:

| File | Contents |
|------|---------|
| [ARCHITECTURE.md](DOCUMENTATION/ARCHITECTURE.md) | v2.0 multi-tenant system design, network setup, security, database & backup architecture |
| [SAAS_ARCHITECTURE.md](DOCUMENTATION/SAAS_ARCHITECTURE.md) | Multi-tenant SaaS architecture, roles, endpoints, and production checklist |
| [INSTALLATION_GUIDE.md](DOCUMENTATION/INSTALLATION_GUIDE.md) | Step-by-step setup for server and LAN client workstations |
| [API_DOCS.md](DOCUMENTATION/API_DOCS.md) | Authoritative v2.0 `/api/v1` REST API reference |
| [RECEPTION_MANUAL.md](DOCUMENTATION/RECEPTION_MANUAL.md) | User guide for reception staff |
| [ASSISTANT_DOCTOR_MANUAL.md](DOCUMENTATION/ASSISTANT_DOCTOR_MANUAL.md) | User guide for assistant doctor (initial examination / triage) |
| [MAIN_DOCTOR_MANUAL.md](DOCUMENTATION/MAIN_DOCTOR_MANUAL.md) | User guide for main doctor (EMR, consultation, printing & clinic settings) |

---

## Manual Backup & Restore

```batch
manual-backup.bat
```

Backups are stored in `server/backups/` as timestamped `.zip` archives (or `.zip.enc` when `BACKUP_ENCRYPTION_KEY` is configured).
Automatic backup runs daily at midnight in `CLINIC_TIMEZONE` (defaults to `Africa/Cairo`). By default, retention is unlimited; set `BACKUP_RETENTION_COUNT` to a positive integer to prune older archives automatically.

To verify and extract a backup safely to `server/restore_staging`:

```bash
cd server
npm run restore -- backups/<archive>.zip
# or for encrypted archives (with BACKUP_ENCRYPTION_KEY set):
npm run restore -- backups/<archive>.zip.enc
```

---

## Testing & Verification

```bash
cd server
npm run check   # Syntax check all 38 server JS files (src, scripts, tests)
npm test        # Run all 10 unit, SQLite schema isolation, and full API E2E tests (node:test)

cd ../client
npm run build   # Production Vite build (no source maps, includes favicon.svg)
```
