# Ob/Gyn Clinic Management System
## Local LAN Deployment — No Internet Required

A complete clinic management system for a single-doctor Obstetrics & Gynecology center, designed to run fully offline on a local area network.

---

## Quick Start

### Server Machine (Main Doctor's PC or Dedicated Server)

```batch
# 1. Install dependencies
install.bat   → choose option 1 (SERVER)

# 2. Edit the secret key
notepad server\.env   → change JWT_SECRET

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

---

## Default Login Credentials

| Role | Username | Password |
|------|----------|----------|
| Main Doctor | `doctor` | `doctor123` |
| Assistant Doctor | `assistant` | `assistant123` |
| Receptionist | `reception` | `reception123` |

> ⚠️ **Change all passwords immediately after first login!**

---

## System Architecture

```
[Receptionist PC]  ──┐
[Assistant PC]     ──┼── LAN (192.168.x.x) ──► [Server PC :3001] ──► [SQLite DB]
[Doctor PC]        ──┘                                            ──► [Uploads /]
                                                                   ──► [Backups /]
```

- **Backend**: Node.js + Express.js (port 3001)
- **Frontend**: React + Vite + Tailwind CSS (port 3000)
- **Database**: SQLite (better-sqlite3) — single file, zero configuration
- **Backups**: Automatic daily ZIP backups, 30-day retention

---

## Module Overview

| Module | Role | Key Features |
|--------|------|-------------|
| **Reception** | Receptionist | Patient registration, appointment booking, check-in, shift-end report |
| **Triage** | Assistant Doctor | Vitals, GPLA history, LMP/EDD calculation, Ready for Doctor |
| **Consultation** | Main Doctor | Full EMR, diagnosis, e-prescription, pregnancy calculator, ultrasound attachments |
| **Financial** | All | Payment recording, daily/weekly/monthly reports |

---

## Clinic Workflow (State Machine)

```
Booked → Checked In → In Triage → Ready for Doctor → In Consultation → Completed
```

---

## Documentation

All documentation is in the `DOCUMENTATION/` folder:

| File | Contents |
|------|---------|
| `ARCHITECTURE.md` | System design, network setup, database schema |
| `INSTALLATION_GUIDE.md` | Step-by-step setup for server and all 3 client machines |
| `API_DOCS.md` | Complete REST API reference |
| `RECEPTION_MANUAL.md` | User guide for reception staff |
| `ASSISTANT_DOCTOR_MANUAL.md` | User guide for assistant doctor (triage) |
| `MAIN_DOCTOR_MANUAL.md` | User guide for main doctor (EMR & consultation) |

---

## Manual Backup

```batch
manual-backup.bat
```

Backups are stored in `backups/` as timestamped ZIP files.
Automatic backup runs daily at midnight.
