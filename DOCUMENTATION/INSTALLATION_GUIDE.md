# Ob/Gyn Clinic Management System — Installation Guide

**Version:** 1.0.0  
**Operating System:** Windows 10/11 Pro  
**Estimated Setup Time:** 60–90 minutes  

---

## Table of Contents

1. [Prerequisites](#1-prerequisites)
2. [Server Node Setup](#2-server-node-setup)
3. [Client Workstation Setup](#3-client-workstation-setup)
4. [Network Configuration](#4-network-configuration)
5. [First Run Setup](#5-first-run-setup)
6. [Backup Configuration](#6-backup-configuration)
7. [Troubleshooting](#7-troubleshooting)
8. [Updating the System](#8-updating-the-system)

---

## 1. Prerequisites

### 1.1 Software Requirements

| Software | Version | Download Link |
|----------|---------|--------------|
| **Node.js** | 18.x LTS (or higher) | https://nodejs.org/en/download/ |
| **npm** | 9.x+ (included with Node.js) | Included with Node.js installer |
| **NSSM** (Server only) | 2.24+ | https://nssm.cc/download |
| **Git** (optional) | Latest | https://git-scm.com/download/win |

### 1.2 Hardware Requirements

**Server PC (the dedicated server machine):**

| Component | Minimum | Recommended |
|-----------|---------|-------------|
| CPU | Intel Core i3 | Intel Core i5 or better |
| RAM | 4 GB | 8 GB |
| Storage | 256 GB SSD | 500 GB SSD |
| Network | 100 Mbps Ethernet port | Gigabit Ethernet |
| OS | Windows 10 Pro | Windows 11 Pro |

**Client Workstations (×3):**

| Component | Minimum |
|-----------|---------|
| CPU | Dual-core (any modern CPU) |
| RAM | 4 GB |
| Storage | 50 GB free |
| Browser / Display | Chrome/Edge, 1280×768 or higher |
| OS | Windows 10/11 |

### 1.3 Network Requirements

- All machines connected to the **same LAN switch or router**
- **Ethernet preferred** (Wi-Fi acceptable for clients but not recommended for server)
- Router capable of **DHCP reservations** (to assign fixed IPs by MAC address)
- No internet access required after initial installation

### 1.4 Verify Node.js Installation

After installing Node.js on any machine, open **PowerShell** and verify:

```powershell
node --version
# Expected output: v18.x.x or higher

npm --version
# Expected output: 9.x.x or higher
```

> **Note:** If `node` is not recognized after installation, restart PowerShell (or the machine) to refresh the PATH environment variable.

---

## 2. Server Node Setup

> **Perform these steps on the designated Server PC (192.168.1.10)**

### Step 2.1 — Install Node.js on Server

1. Download the **Node.js 18 LTS Windows Installer (.msi)** from https://nodejs.org/en/download/
2. Run the installer as **Administrator**
3. Accept all defaults, ensuring **"Add to PATH"** is checked
4. Restart the machine after installation

Verify:
```powershell
node --version   # v18.x.x
npm --version    # 9.x.x
```

### Step 2.2 — Copy Project Files

**Option A: Using Git (recommended)**

```powershell
# Navigate to installation directory
cd C:\

# Clone the repository
git clone https://github.com/your-org/clinic-system.git

# This creates: C:\clinic-system\
```

**Option B: Manual copy from USB / Network share**

1. Copy the `clinic-system` folder to `C:\clinic-system\`
2. Verify the directory structure:

```
C:\clinic-system\
├── server\
│   ├── src\
│   │   ├── routes\
│   │   ├── middleware\
│   │   ├── database\
│   │   └── scripts\
│   ├── package.json
│   └── .env.example
├── client\
│   ├── src\
│   ├── package.json
│   └── .env.example
└── DOCUMENTATION\
```

### Step 2.3 — Install Server Dependencies

Open **PowerShell as Administrator** and run:

```powershell
cd C:\clinic-system\server
npm install
```

Expected output ends with something like:
```
added 187 packages in 23s
```

> **If you see WARN messages**, these are typically safe to ignore. Only `npm ERR!` lines indicate a real problem.

### Step 2.4 — Configure Server Environment

Create the server environment configuration file:

```powershell
# Copy the example file
Copy-Item C:\clinic-system\server\.env.example C:\clinic-system\server\.env
```

Now open `C:\clinic-system\server\.env` in **Notepad** and configure each value:

```ini
# =============================================
# Ob/Gyn Clinic System — Server Configuration
# =============================================

# API Server Port
PORT=3001

# JWT Secret — CHANGE THIS to a long random string (minimum 32 characters)
# You can generate one at: https://www.uuidgenerator.net/
JWT_SECRET=CHANGE_ME_TO_A_LONG_RANDOM_SECRET_STRING_AT_LEAST_32_CHARS

# JWT expiry (jsonwebtoken duration, for example 8h or 24h)
JWT_EXPIRY=24h

# Database file path
DB_PATH=C:/clinic-system/server/data/clinic.db

# Uploaded files storage path
UPLOAD_PATH=C:/clinic-system/server/uploads

# Backup storage path
BACKUP_PATH=C:/clinic-system/server/backups

# Exact browser origins allowed to call the API (comma-separated)
CORS_ORIGINS=http://192.168.1.11:3000,http://192.168.1.12:3000

# Clinic timezone used for daily queues and financial reports
CLINIC_TIMEZONE=Africa/Cairo

# Clinic name (appears in printouts)
CLINIC_NAME=Dr. [Name] Ob/Gyn Clinic

# Log level: error | warn | info | debug
LOG_LEVEL=info
```

> **IMPORTANT:** Replace `JWT_SECRET` with a unique, random string of at least 32 characters. This is the cryptographic key for all authentication tokens. Keep it secret and never share it.

### Step 2.5 — Create Required Directories

```powershell
New-Item -ItemType Directory -Force -Path "C:\clinic-system\server\data"
New-Item -ItemType Directory -Force -Path "C:\clinic-system\server\uploads\ultrasound"
New-Item -ItemType Directory -Force -Path "C:\clinic-system\server\uploads\trash"
New-Item -ItemType Directory -Force -Path "C:\clinic-system\server\backups"
New-Item -ItemType Directory -Force -Path "C:\clinic-system\server\logs"
```

### Step 2.6 — Initialize the Database

Run the database schema initialization script:

```powershell
cd C:\clinic-system\server
node src/database/schema.js
```

Expected output:
```
[INFO] Initializing database at: C:/clinic-system/server/data/clinic.db
[INFO] Applying PRAGMA settings...
[INFO] Creating table: users
[INFO] Creating table: patients
[INFO] Creating table: appointments
[INFO] Creating table: visits
[INFO] Creating table: consultations
[INFO] Creating table: prescriptions
[INFO] Creating table: prescription_items
[INFO] Creating table: drugs
[INFO] Creating table: templates
[INFO] Creating table: financial_records
[INFO] Creating table: audit_log
[INFO] Creating table: ultrasound_attachments
[INFO] Creating indexes...
[INFO] Database initialized successfully.
```

### Step 2.7 — Test Server (Manual Start)

First, test that the server starts correctly:

```powershell
cd C:\clinic-system\server
npm start
```

Expected output:
```
[2026-10-08 10:00:00] INFO: Ob/Gyn Clinic API Server starting...
[2026-10-08 10:00:00] INFO: Database connected: C:/clinic-system/server/data/clinic.db
[2026-10-08 10:00:00] INFO: WAL mode enabled
[2026-10-08 10:00:00] INFO: Server listening on port 3001
[2026-10-08 10:00:00] INFO: Backup scheduler initialized (daily at midnight)
[2026-10-08 10:00:00] INFO: Server ready. Waiting for connections...
```

Test the API is responding:

```powershell
# In a new PowerShell window
Invoke-WebRequest -Uri "http://localhost:3001/health" -Method GET
# Expected: StatusCode 200, Content: {"status":"ok","version":"1.0.0"}
```

Press `Ctrl+C` to stop the server — we will now install it as a Windows Service.

### Step 2.8 — Install as Windows Service (NSSM)

Installing the server as a Windows Service ensures it **starts automatically** when the PC boots and **restarts automatically** if it crashes.

**A. Download and install NSSM:**

1. Download NSSM from https://nssm.cc/download
2. Extract the ZIP
3. Copy `nssm-2.24\win64\nssm.exe` to `C:\Windows\System32\` (or anywhere in your PATH)

Verify:
```powershell
nssm version
# NSSM version 2.24...
```

**B. Install the Clinic API as a service:**

```powershell
# Open PowerShell as Administrator
nssm install ClinicAPI
```

This opens the NSSM GUI. Fill in the following fields:

| Tab | Field | Value |
|-----|-------|-------|
| Application | Path | `C:\Program Files\nodejs\node.exe` |
| Application | Startup directory | `C:\clinic-system\server` |
| Application | Arguments | `src/server.js` |
| Details | Display name | `Clinic Management API` |
| Details | Description | `Ob/Gyn Clinic Management System API Server` |
| Log on | Log on as | `Local System` |
| I/O | Output (stdout) | `C:\clinic-system\server\logs\service-out.log` |
| I/O | Error (stderr) | `C:\clinic-system\server\logs\service-err.log` |

Click **"Install service"**.

**C. Start the service:**

```powershell
nssm start ClinicAPI
# Expected: ClinicAPI: START: The operation completed successfully.
```

**D. Verify the service is running:**

```powershell
Get-Service -Name ClinicAPI
# Status: Running

# Test API
Invoke-WebRequest -Uri "http://localhost:3001/health"
# StatusCode: 200
```

**E. Configure service to start automatically:**

```powershell
Set-Service -Name ClinicAPI -StartupType Automatic
```

### Step 2.9 — Find the Server's Local IP Address

```powershell
ipconfig
```

Look for the line under your **Ethernet adapter** (or Wi-Fi adapter):
```
Ethernet adapter Ethernet:
   IPv4 Address. . . . . . . : 192.168.1.10
   Subnet Mask . . . . . . . : 255.255.255.0
   Default Gateway . . . . . : 192.168.1.1
```

Note this IP address — you will need it when configuring client workstations.

> **Tip:** Configure your router to always assign `192.168.1.10` to this PC based on its MAC address (DHCP reservation). This prevents the IP from changing.

### Step 2.10 — Configure Windows Firewall

Allow client workstations to connect to port 3001:

```powershell
# Run as Administrator
New-NetFirewallRule `
  -DisplayName "Clinic API - Allow LAN Inbound" `
  -Direction Inbound `
  -Protocol TCP `
  -LocalPort 3001 `
  -RemoteAddress "192.168.1.0/24" `
  -Action Allow `
  -Profile Private `
  -Enabled True
```

Verify the rule was created:

```powershell
Get-NetFirewallRule -DisplayName "Clinic API - Allow LAN Inbound"
# Should show: Enabled=True, Action=Allow
```

---

## 3. Client Workstation Setup

> **Perform these steps on each of the 3 client workstations (192.168.1.11, 12, 13)**

### Step 3.1 — Install Node.js on Workstation

Same as Step 2.1 — download and install Node.js 18 LTS. Verify:

```powershell
node --version   # v18.x.x
npm --version    # 9.x.x
```

### Step 3.2 — Copy Client Folder

Copy only the `client\` folder from the project to the workstation:

```
C:\clinic-system\client\
├── src\
├── public\
├── package.json
├── vite.config.js
└── .env.example
```

### Step 3.3 — Configure Client Environment

```powershell
Copy-Item C:\clinic-system\client\.env.example C:\clinic-system\client\.env
```

Open `C:\clinic-system\client\.env` in Notepad and set the server IP:

```ini
# URL of the API server — use the server's LAN IP address
VITE_API_BASE_URL=http://192.168.1.10:3001

# Clinic name (shown in the browser title)
VITE_CLINIC_NAME=Dr. [Name] Ob/Gyn Clinic
```

> **Replace `192.168.1.10`** with the actual IP address of your server PC found in Step 2.9.

### Step 3.4 — Install Client Dependencies

```powershell
cd C:\clinic-system\client
npm install
```

### Step 3.5 — Build the React Application

```powershell
cd C:\clinic-system\client
npm run build
```

Expected output:
```
vite v5.x.x building for production...
✓ 1247 modules transformed.
dist/index.html                   1.23 kB
dist/assets/index-[hash].js     892.00 kB
dist/assets/index-[hash].css     94.32 kB
✓ built in 12.34s
```

This creates the `C:\clinic-system\client\dist\` folder containing the production build.

### Step 3.6 — Serve the Application

**Option A: Quick test (manual start)**

```powershell
cd C:\clinic-system\client
npx serve dist -l 3000
```

Open a browser and navigate to `http://localhost:3000` — you should see the login page.

**Option B: Set up as Windows Startup Task (Recommended)**

Create a batch file to launch the client:

```powershell
# Create the launch script
@"
@echo off
cd /d C:\clinic-system\client
npx serve dist -l 3000
"@ | Out-File -FilePath "C:\clinic-system\client\start-client.bat" -Encoding ASCII
```

Set this batch file to run at Windows startup:

1. Press `Win + R`, type `shell:startup`, press Enter
2. Right-click in the Startup folder → **New → Shortcut**
3. Browse to `C:\clinic-system\client\start-client.bat`
4. Name it: `Clinic Client`
5. Click Finish

Alternatively, use Task Scheduler for more reliable startup:

```powershell
# Open PowerShell as Administrator
$action = New-ScheduledTaskAction -Execute "C:\clinic-system\client\start-client.bat"
$trigger = New-ScheduledTaskTrigger -AtLogOn
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Hours 0) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)

Register-ScheduledTask `
  -TaskName "ClinicClientUI" `
  -Action $action `
  -Trigger $trigger `
  -Settings $settings `
  -RunLevel Highest `
  -Force
```

### Step 3.7 — Verify Client Connection

1. Open browser to `http://localhost:3000`
2. The login page should load
3. Test that it can reach the server: the login form should appear (not show a "Cannot connect to server" error)

---

## 4. Network Configuration

### 4.1 Recommended Static IP Assignments

Configure DHCP reservations in your router so each device always gets the same IP:

| Device | MAC Address | Reserved IP | Notes |
|--------|------------|-------------|-------|
| Server PC | (find with `getmac`) | 192.168.1.10 | Enter in router DHCP settings |
| Reception workstation | (find with `getmac`) | 192.168.1.11 | |
| Triage workstation | (find with `getmac`) | 192.168.1.12 | |
| Doctor workstation | (find with `getmac`) | 192.168.1.13 | |

**Find a machine's MAC address:**

```powershell
getmac /v
# Lists all network adapters with their MAC addresses
# Format: XX-XX-XX-XX-XX-XX
```

### 4.2 Router/Switch Setup

- Connect all devices with **Ethernet cables** where possible
- Configure DHCP reservations as above in your router admin panel (usually at `http://192.168.1.1`)
- Ensure the **subnet mask is `255.255.255.0`** (/24)
- Set **DNS to `192.168.1.1`** (the router itself)

### 4.3 Testing Connectivity Between Machines

**From any client workstation, test you can reach the server:**

```powershell
# Basic ping test
ping 192.168.1.10
# Should show: Reply from 192.168.1.10

# Test API port is accessible
Test-NetConnection -ComputerName 192.168.1.10 -Port 3001
# Should show: TcpTestSucceeded : True

# Full API health check
Invoke-WebRequest -Uri "http://192.168.1.10:3001/health"
# Should show: StatusCode : 200
```

**If `TcpTestSucceeded : False`:**

1. Verify the ClinicAPI service is running on the server (`Get-Service ClinicAPI`)
2. Verify the Windows Firewall rule was created on the server (Step 2.10)
3. Verify both machines are on the same network segment (ping the gateway `192.168.1.1`)

---

## 5. First Run Setup

> **Perform these steps once on the Server PC after everything is installed.**

### Step 5.1 — Create the Admin / Doctor Account

```powershell
cd C:\clinic-system\server
node src/scripts/create-admin.js
```

You will be prompted to enter:

```
Enter admin full name: Dr. Almostafa
Enter admin email: admin@clinic.local
Enter admin password: [strong password]
Confirm password: [same password]
Select role (DOCTOR/RECEPTION/TRIAGE): DOCTOR

✓ Admin account created successfully.
  ID: 1
  Name: Dr. Almostafa
  Role: DOCTOR
  Email: admin@clinic.local
```

> **Save the admin email and password** in a secure location. There is no password recovery mechanism without database access.

### Step 5.2 — Create Additional User Accounts

Log in to the system at `http://localhost:3000` (on the server) or `http://192.168.1.10:3001` is the API — use `http://192.168.1.11:3000` on the reception workstation.

1. Log in with the admin account
2. Navigate to **Settings → User Management**
3. Click **"Add User"**
4. Create accounts for:
   - Reception staff (Role: `RECEPTION`)
   - Assistant Doctor / Triage (Role: `TRIAGE`)
   - Additional doctors if needed (Role: `DOCTOR`)

### Step 5.3 — Seed the Drug Database

A starter drug database is included with common medications:

```powershell
cd C:\clinic-system\server
node src/scripts/seed-drugs.js
```

Expected output:
```
[INFO] Seeding drug database...
[INFO] Inserted: Amoxicillin 500mg
[INFO] Inserted: Progesterone 200mg
[INFO] Inserted: Folic Acid 5mg
[INFO] Inserted: Ferrous Sulfate 200mg
... (200+ drugs total)
[INFO] Drug seeding complete. 247 drugs inserted.
```

### Step 5.4 — Seed Consultation Templates

```powershell
cd C:\clinic-system\server
node src/scripts/seed-templates.js
```

This inserts default templates for:
- Obstetric ultrasound report (1st, 2nd, 3rd trimester)
- Gynecological ultrasound report
- Normal delivery operative note
- Cesarean section operative note

### Step 5.5 — Configure Clinic Settings

1. Log in as admin/doctor
2. Navigate to **Settings → Clinic Information**
3. Set:
   - Clinic name
   - Doctor name and credentials
   - Clinic address and phone
   - Prescription header/footer text
4. Click **Save**

### Step 5.6 — Test the Full Workflow

1. **Reception** (Workstation 1): Log in → Register a test patient → Book an appointment → Check patient in
2. **Triage** (Workstation 2): Log in → Open triage queue → Select test patient → Enter vitals → Mark ready
3. **Doctor** (Workstation 3): Log in → Open doctor queue → Select test patient → Create consultation → Write notes → Complete

If all three steps work, the system is correctly installed.

---

## 6. Backup Configuration

### 6.1 Automated Daily Backup

The backup runs daily at **midnight** in `CLINIC_TIMEZONE` (default `Africa/Cairo`) as part of the API server process. SQLite's online backup API captures committed WAL data consistently. Each ZIP contains `clinic.db` and the `uploads/` directory. The 30 newest ZIP archives are retained.

**Verify backup path in `.env`:**

```ini
BACKUP_PATH=C:/clinic-system/server/backups
```

**Check backup logs:**

```powershell
# View the last 20 lines of the server log
Get-Content "C:\clinic-system\server\logs\service-out.log" -Tail 20
# Should show backup success/failure entries
```

### 6.2 Manual Backup Command

To create an immediate backup at any time:

```powershell
cd C:\clinic-system\server
node src/utils/backup.js
```

Output:
```
[Backup] Completed: clinic_backup_YYYY-MM-DD_HH-mm-ss-SSS.zip
[Backup] Manual backup complete.
```

### 6.3 Restore Procedure

```powershell
# 1. Stop the service
nssm stop ClinicAPI

# 2. Choose a backup file
$BackupFile = "C:\clinic-system\server\backups\clinic_backup_YYYY-MM-DD_HH-mm-ss-SSS.zip"
$RestoreTemp = "C:\clinic-system\restore_temp"

# 3. Extract backup
Expand-Archive -Path $BackupFile -DestinationPath $RestoreTemp -Force

# 4. Restore database (this REPLACES current data)
Copy-Item "$RestoreTemp\clinic.db" -Destination "C:\clinic-system\server\data\clinic.db" -Force

# 5. Restore uploads
Copy-Item "$RestoreTemp\uploads\*" -Destination "C:\clinic-system\server\uploads" -Recurse -Force

# 6. Clean up
Remove-Item $RestoreTemp -Recurse -Force

# 7. Restart service
nssm start ClinicAPI

# 8. Verify
Invoke-WebRequest -Uri "http://localhost:3001/health"
```

> **WARNING:** Restoring from backup replaces ALL current data with the backup's data. Any records created after the backup date will be lost. Always create a manual backup before restoring.

### 6.4 Off-Site Backup (Recommended)

Copy backups to a USB drive weekly:

```powershell
# Connect USB drive — it appears as, e.g., E:\
$USB = "E:\ClinicBackups"
New-Item -ItemType Directory -Force -Path $USB

# Copy last 7 backups to USB
Get-ChildItem "C:\clinic-system\server\backups\" |
  Sort-Object LastWriteTime -Descending |
  Select-Object -First 7 |
  ForEach-Object { Copy-Item $_.FullName -Destination $USB }

Write-Host "Backup copied to USB drive at $USB"
```

---

## 7. Troubleshooting

### 7.1 Server Won't Start

**Problem:** `nssm start ClinicAPI` fails or service crashes immediately.

**Steps:**

```powershell
# Check service error log
Get-Content "C:\clinic-system\server\logs\service-err.log" -Tail 30

# Try starting manually to see full error output
cd C:\clinic-system\server
node src/server.js
```

**Common causes:**

| Error Message | Cause | Fix |
|--------------|-------|-----|
| `Cannot find module 'better-sqlite3'` | `npm install` not completed | Run `npm install` in `server\` directory |
| `EADDRINUSE ::: 3001` | Port 3001 already in use | `netstat -ano \| findstr 3001` → kill the process using it |
| `Error: DB_PATH is required` | Missing `.env` file or wrong path | Verify `server\.env` exists and `DB_PATH` is correct |
| `SQLITE_CANTOPEN` | Database directory doesn't exist | Run `New-Item -ItemType Directory -Force -Path "C:\clinic-system\server\data"` |
| `JWT_SECRET must be at least 32 characters` | Secret too short | Update `JWT_SECRET` in `.env` |

### 7.2 Clients Can't Connect to Server

**Problem:** Browser shows "Cannot connect to server" or "Network Error".

**Diagnostic steps:**

```powershell
# From the client workstation:
# 1. Ping the server
ping 192.168.1.10

# 2. Test the port
Test-NetConnection -ComputerName 192.168.1.10 -Port 3001

# 3. Curl the health endpoint
curl http://192.168.1.10:3001/health
```

**Common causes:**

| Symptom | Cause | Fix |
|---------|-------|-----|
| Ping fails | Not on same network | Check cable/Wi-Fi, check subnet |
| Port test fails | Firewall blocking | Re-run Step 2.10 on server |
| Port test fails | Service not running | `nssm start ClinicAPI` |
| API returns error | Wrong IP in client `.env` | Update `VITE_API_BASE_URL` and rebuild: `npm run build` |

### 7.3 Login Fails

**Problem:** "Invalid email or password" even with correct credentials.

```powershell
# Verify user exists in database
cd C:\clinic-system\server
node -e "
const db = require('./src/database/connection');
const users = db.prepare('SELECT id, email, role, is_active FROM users').all();
console.table(users);
"
```

If the user exists but login still fails:
- Ensure `is_active = 1` for the user
- Reset the password via: `node src/scripts/reset-password.js --email admin@clinic.local`

### 7.4 Client UI Won't Load (localhost:3000)

**Problem:** Browser shows "This site can't be reached" on port 3000.

```powershell
# Check if serve is running
netstat -ano | findstr 3000

# If not running, start it manually
cd C:\clinic-system\client
npx serve dist -l 3000
```

If `dist\` folder is missing:
```powershell
cd C:\clinic-system\client
npm run build
npx serve dist -l 3000
```

### 7.5 File Uploads Fail

**Problem:** Ultrasound image upload returns error.

```powershell
# Check upload directory exists and is writable
Test-Path "C:\clinic-system\server\uploads\ultrasound"

# Create if missing
New-Item -ItemType Directory -Force -Path "C:\clinic-system\server\uploads\ultrasound"

# Check file size limit in .env
# Upload size limit is 20 MB (enforced by the API)
```

### 7.6 Backup Not Running

**Problem:** No backup files in `C:\clinic-system\server\backups\`.

```powershell
# Run manual backup to test
cd C:\clinic-system\server
node src/utils/backup.js

# Check log for errors
Get-Content "C:\clinic-system\server\logs\service-out.log" | Select-String "backup"
```

If backup path doesn't exist:
```powershell
New-Item -ItemType Directory -Force -Path "C:\clinic-system\server\backups"
```

### 7.7 Database Corruption

**Problem:** Server fails with `SQLITE_CORRUPT` error.

```powershell
# Stop service
nssm stop ClinicAPI

# Try SQLite integrity check
cd C:\clinic-system\server
node -e "
const db = require('better-sqlite3')('data/clinic.db');
const result = db.prepare('PRAGMA integrity_check').all();
console.log(result);
"

# If corrupt, restore from last good backup
# Follow Step 6.3 - Restore Procedure
```

---

## 8. Updating the System

### 8.1 Before Updating

1. **Create a manual backup** (Step 6.2) — always do this before any update
2. Test the update on a non-production machine if possible
3. Schedule the update during a low-traffic time (e.g., early morning, between shifts)

### 8.2 Update Procedure

**A. Get the new version:**

```powershell
# If using Git
cd C:\clinic-system
git pull origin main

# If using manual copy: copy new files from USB/network to C:\clinic-system\
```

**B. Update server:**

```powershell
# Stop the service
nssm stop ClinicAPI

# Install any new dependencies
cd C:\clinic-system\server
npm install

# Run database migration (if applicable)
node src/database/migrate.js

# Restart service
nssm start ClinicAPI

# Verify
Invoke-WebRequest -Uri "http://localhost:3001/health"
```

**C. Update client (on each workstation):**

```powershell
# Install new dependencies
cd C:\clinic-system\client
npm install

# Rebuild the application
npm run build

# serve picks up the new build automatically on next start
# If serve is already running, restart it
```

**D. Verify the update:**

1. Log in with all three role types
2. Test patient registration
3. Test consultation creation
4. Check the version number in **Settings → About** matches the expected version

### 8.3 Rolling Back

If an update causes problems:

```powershell
# Stop service
nssm stop ClinicAPI

# Restore previous backup (includes DB + uploads)
# Follow Step 6.3

# Restore previous code (Git)
cd C:\clinic-system
git log --oneline -5     # Find previous commit hash
git checkout [commit-hash]

# OR restore previous code from backup USB

# Rebuild client
cd C:\clinic-system\client
npm install
npm run build

# Start service
nssm start ClinicAPI
```

---

*Installation Guide v1.0.0 — Ob/Gyn Clinic Management System*  
*For technical support, contact the system administrator.*
