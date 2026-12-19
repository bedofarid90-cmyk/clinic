# Ob/Gyn Clinic Management System — Installation Guide (v2.0)

**Version:** 2.0.0 (Multi-Tenant SaaS & Offline LAN)  
**Operating System:** Windows 10/11 Pro (or Linux/Node.js 18+ host for cloud)  

---

## 1. Prerequisites

- **Node.js** `18.x LTS` or newer (includes `npm`)
- **NSSM** (optional, Windows only — to run the API server as a Windows Service)
- On Windows PowerShell, if `npm` is blocked by ExecutionPolicy, use `npm.cmd`.
- **Network (LAN mode):** All workstations connected to the same LAN switch/router with DHCP IP reservations (e.g., server `192.168.1.10`). No internet is required after installation.

---

## 2. Quick Automated Install (Windows LAN)

Run `install.bat` from the project root:
- Choose **1 (SERVER)** on the main server PC.
- Choose **2 (CLIENT)** on receptionist / assistant workstations (enter the server IP when prompted).

Then use:
- `start-server.bat` on the server PC (API port `3001`)
- `start-client.bat` on each workstation (offline SPA served by `client/serve-dist.mjs` on port `3000`)
- `manual-backup.bat` anytime to trigger an immediate backup

---

## 3. Manual Server Setup (`server/`)

### Step 3.1 — Install Dependencies

```powershell
cd server
npm install
```

### Step 3.2 — Configure `server/.env`

Copy `server/.env.example` to `server/.env` and edit the values:

```ini
PORT=3001
NODE_ENV=production

# Set to true ONLY on a disposable development database (ignored in production)
SEED_DEMO_ACCOUNTS=false

# First-start platform super-admin bootstrap (password must be 16+ characters)
# Remove SUPER_ADMIN_PASSWORD after the first successful startup.
SUPER_ADMIN_USERNAME=platform_admin
SUPER_ADMIN_EMAIL=admin@your-clinic.local
SUPER_ADMIN_PASSWORD=REPLACE_WITH_16_PLUS_CHAR_RANDOM_PASSWORD

# Unique random secret (32+ characters required)
JWT_SECRET=REPLACE_WITH_UNIQUE_32_PLUS_CHAR_RANDOM_SECRET
JWT_EXPIRY=24h

# Cookie & CORS settings
COOKIE_SAME_SITE=lax
# Set COOKIE_SECURE=false ONLY on an isolated plain-HTTP local LAN
COOKIE_SECURE=false
# Set ALLOW_LAN_ORIGINS=true to accept localhost/RFC1918 LAN origins in production
ALLOW_LAN_ORIGINS=true
# Set TRUST_PROXY=1 when deployed behind a reverse proxy (HTTPS cloud)
TRUST_PROXY=
CORS_ORIGINS=http://localhost:3000,http://127.0.0.1:3000

# Storage paths
DB_PATH=./data/clinic.db
# Base uploads folder (contains ultrasounds/ and clinic-templates/ subfolders)
UPLOAD_PATH=./uploads
BACKUP_PATH=./backups

# Optional backup encryption & retention
BACKUP_ENCRYPTION_KEY=
BACKUP_RETENTION_COUNT=0
```

> **Public / Cloud HTTPS:** Leave `COOKIE_SECURE` unset (defaults to `true`), set `ALLOW_LAN_ORIGINS` empty, set `TRUST_PROXY=1` (if behind Nginx/Caddy/proxy), and set exact `CORS_ORIGINS=https://your-domain.com`.

### Step 3.3 — Start the Server (Automatic Migrations & Seeding)

```powershell
cd server
npm start
```

On first startup, `server/src/index.js` automatically:
1. Creates `./data/clinic.db` in WAL mode with all SaaS tables, indexes, and multi-tenant triggers.
2. Seeds **49 curated starter drugs** and imports **22,757+ global Egyptian medicine records** (indexed in `drugs_fts` via SQLite `FTS5` in <2 seconds).
3. Seeds starter clinical templates and default subscription plans (`starter`, `pro`, `enterprise`).
4. Bootstraps the `super_admin` account from `SUPER_ADMIN_*` environment variables.

Verify health:

```powershell
Invoke-WebRequest -Uri "http://127.0.0.1:3001/health" -Method GET
```

Expected: `200 OK` with `"status":"ok","version":"2.0.0","mode":"multi-tenant"`.

> **Security:** Remove `SUPER_ADMIN_PASSWORD` from `server/.env` after the first startup.

### Step 3.4 — Windows Firewall (LAN Only)

Allow port `3001` from your local subnet only (run PowerShell as Administrator):

```powershell
New-NetFirewallRule `
  -DisplayName "Clinic API - Allow LAN Inbound" `
  -Direction Inbound `
  -Protocol TCP `
  -LocalPort 3001 `
  -RemoteAddress "192.168.1.0/24" `
  -Action Allow `
  -Profile Private
```

### Step 3.5 — Optional Windows Service (NSSM)

Run `nssm install ClinicAPI` as Administrator:
- **Path:** `C:\Program Files\nodejs\node.exe`
- **Startup directory:** `<path-to>\clinic-system\server`
- **Arguments:** `src/index.js`

Then run `nssm start ClinicAPI` and `Set-Service -Name ClinicAPI -StartupType Automatic`.

---

## 4. Client Setup (`client/`)

### Step 4.1 — Configure `client/.env`

```ini
VITE_API_URL=http://192.168.1.10:3001
```

(Use `http://127.0.0.1:3001` on the server PC itself, or `https://api.your-domain.com` in cloud deployments.)

### Step 4.2 — Install & Build

```powershell
cd client
npm install
npm run build
```

Production output is written to `client/dist/` (with `sourcemap: false` and `favicon.svg`).

### Step 4.3 — Serve Offline Without Internet

```powershell
node client/serve-dist.mjs
# or run start-client.bat
```

Open `http://localhost:3000` in Chrome or Edge.

---

## 5. First-Time Workspace Provisioning

Public clinic self-registration is disabled:
1. Open `http://localhost:3000/admin` and sign in with your bootstrapped `super_admin` credentials.
2. Create the clinic workspace, choose its subscription plan, and set the lead doctor's username and password (12+ chars).
3. Sign in as the clinic's `main_doctor`, go to **Clinic Settings** (`/doctor/settings`), configure clinic fees, print templates (including custom prescription layout & `previous_ultrasound` placement), initial exam fields, lab tests, and staff accounts (`assistant_doctor`, `receptionist`).

---

## 6. Backup & Restore

- **Automated daily backup:** Runs at midnight in `CLINIC_TIMEZONE` (default `Africa/Cairo`). Stores `.zip` archives (or `.zip.enc` when `BACKUP_ENCRYPTION_KEY` is set) in `server/backups/`.
- **Manual backup:**
  ```powershell
  cd server
  npm run backup
  ```
- **Safe restore verification (extracts to `server/restore_staging/`):**
  ```powershell
  cd server
  npm run restore -- backups/<archive>.zip
  # Encrypted archive (requires BACKUP_ENCRYPTION_KEY in env):
  npm run restore -- backups/<archive>.zip.enc
  ```
  After confirming the extracted files are intact, stop the server, replace `server/data/clinic.db` and `server/uploads/`, and restart the server.
- **Off-site copy:** Copy `server/backups/` to an encrypted USB drive or NAS weekly (and store `BACKUP_ENCRYPTION_KEY` separately if encryption is enabled).

---

## 7. Verification Commands

```powershell
cd server
npm run check   # Syntax check all 38 server JS files
npm test        # Unit, SQLite isolation, and full API E2E tests (10/10)

cd ..\client
npm run build   # Production Vite build verification
```

---

## 8. Common Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Login succeeds then redirects back to `/login` on LAN HTTP | `COOKIE_SECURE` defaults to `true` in production | Set `COOKIE_SECURE=false` in `server/.env` for isolated local LAN HTTP only |
| Browser CORS / `403` CSRF error from another PC | Origin not allowed | Add the client URL to `CORS_ORIGINS` or set `ALLOW_LAN_ORIGINS=true` for LAN |
| `JWT_SECRET` error on startup | Secret missing or < 32 chars | Set a unique random 32+ char secret in `server/.env` |
| `SUPER_ADMIN_PASSWORD` error on fresh DB | Missing or < 16 chars | Set `SUPER_ADMIN_USERNAME`, `SUPER_ADMIN_EMAIL`, and 16+ char `SUPER_ADMIN_PASSWORD` once, then remove the password |
| `EADDRINUSE` on port `3001` | Existing server process running | Find and stop the process using port `3001` (`netstat -ano \| findstr 3001`) |
| `npm.ps1 cannot be loaded` in PowerShell | ExecutionPolicy restriction | Run `npm.cmd` instead of `npm` |
