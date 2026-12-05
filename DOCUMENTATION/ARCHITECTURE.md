# Ob/Gyn Clinic Management System — Architecture Document

**Version:** 1.0.0  
**Date:** October 2026  
**Classification:** Internal Technical Reference  

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [Technology Stack](#2-technology-stack)
3. [System Architecture Diagram](#3-system-architecture-diagram)
4. [Data Flow Diagrams](#4-data-flow-diagrams)
5. [Network Topology](#5-network-topology)
6. [Security Architecture](#6-security-architecture)
7. [Database Schema ERD](#7-database-schema-erd)
8. [Patient Status State Machine](#8-patient-status-state-machine)
9. [File Storage Structure](#9-file-storage-structure)
10. [Backup Strategy](#10-backup-strategy)
11. [Performance Considerations](#11-performance-considerations)
12. [Scalability Notes](#12-scalability-notes)

---

## 1. Executive Summary

The **Ob/Gyn Clinic Management System** is a locally-hosted, multi-user Electronic Medical Records (EMR) and Practice Management application purpose-built for small-to-medium Obstetrics and Gynecology clinics operating in a **Local Area Network (LAN)** environment.

### What This System Does

| Domain | Capability |
|--------|-----------|
| **Patient Management** | Full patient registration, EMR timeline, obstetric history, contact details |
| **Appointment & Queue** | Daily appointment scheduling, walk-in support, real-time queue management |
| **Triage** | Assistant-doctor vitals entry (BP, weight, pulse), chief complaint, LMP recording |
| **Clinical Consultation** | Doctor consultation notes, diagnosis, pregnancy calculator, gestational age |
| **Ultrasound Reporting** | Template-based ultrasound reports, image attachment storage |
| **Operative Notes** | Template-based operative documentation |
| **e-Prescription** | Drug database, prescription generation, A4/A5 print layout |
| **Financial Recording** | Per-visit payment recording, shift-end reconciliation, daily/weekly/monthly reports |
| **Audit Logging** | Immutable audit trail of all data changes, user actions |
| **Backup** | Automated daily backup with 30-day retention |

### Design Philosophy

- **Offline-first**: The entire system operates without an internet connection. All data stays on the clinic's local server.
- **Role-based access**: Three roles — Reception, Assistant Doctor (Triage), and Main Doctor — each see only what they need.
- **Lightweight**: Built to run on modest hardware (a repurposed PC or entry-level server) with no cloud costs.
- **Clinic-native workflow**: The system models the exact paper-based workflow of a traditional Ob/Gyn clinic, digitized.

---

## 2. Technology Stack

### Frontend

| Component | Technology | Version | Rationale |
|-----------|-----------|---------|-----------|
| UI Framework | React | 18.x | Industry standard, large ecosystem, excellent form handling |
| Build Tool | Vite | 5.x | Extremely fast HMR and build times vs. CRA or Webpack |
| UI Components | shadcn/ui + Tailwind CSS | Latest | Accessible, composable components; utility-first CSS for rapid UI |
| State Management | React Context + TanStack Query | 5.x | Server-state managed by TanStack Query; client-state via Context |
| Routing | React Router | 6.x | Declarative SPA routing with nested layouts |
| Form Handling | React Hook Form + Zod | Latest | Schema-based validation, minimal re-renders |
| HTTP Client | Axios | 1.x | Interceptors for JWT token injection and error handling |
| Print | react-to-print | Latest | DOM-based printing without PDF generation overhead |
| Date Utilities | date-fns | 3.x | Lightweight, tree-shakeable date manipulation |

### Backend

| Component | Technology | Version | Rationale |
|-----------|-----------|---------|-----------|
| Runtime | Node.js | 18 LTS | Long-term support, native ESM, stable crypto for JWT |
| Framework | Express.js | 4.x | Minimal, well-understood, large middleware ecosystem |
| Authentication | jsonwebtoken | 9.x | Industry-standard JWT implementation |
| Password Hashing | bcryptjs | 2.x | Secure password storage without native bindings |
| File Upload | Multer | 1.x | Multipart form parsing for ultrasound image uploads |
| Validation | Joi | 17.x | Request body schema validation on API layer |
| Scheduling | node-cron | 3.x | In-process cron for automated daily backup trigger |
| Logging | Winston | 3.x | Structured logging to file and console |

### Database

| Component | Technology | Version | Rationale |
|-----------|-----------|---------|-----------|
| Database Engine | SQLite | 3.x | Zero-config, serverless, single-file DB — ideal for LAN clinic with <50k patients |
| Node Driver | better-sqlite3 | 9.x | Synchronous API, best performance for SQLite in Node.js |
| Migrations | Custom schema.js | — | Hand-written DDL for full control over schema evolution |

### Infrastructure

| Component | Technology | Version | Rationale |
|-----------|-----------|---------|-----------|
| Process Manager | NSSM (Windows Service) | 2.24 | Keeps Node server running as a Windows Service across reboots |
| Static File Server | serve (npm) | 14.x | Serves Vite build output on client workstations |
| File Storage | Local filesystem | — | Ultrasound images stored in organized directory tree |
| Backup | Custom Node.js script + node-cron | — | SQLite hot backup API, ZIP compression |
| Network | LAN via Ethernet / Wi-Fi | — | No internet exposure; isolated private network |

---

## 3. System Architecture Diagram

```mermaid
flowchart TD
    subgraph Clients["Client Workstations (LAN)"]
        WS1["🖥️ Workstation 1\nReception\n192.168.1.11\nPort 3000"]
        WS2["🖥️ Workstation 2\nAssistant Doctor (Triage)\n192.168.1.12\nPort 3000"]
        WS3["🖥️ Workstation 3\nMain Doctor\n192.168.1.13\nPort 3000"]
    end

    subgraph LAN["Local Area Network (192.168.1.0/24)"]
        SW["🔀 LAN Switch / Router\n192.168.1.1"]
    end

    subgraph Server["Server PC (192.168.1.10)"]
        direction TB
        API["⚙️ Express API Server\nNode.js 18 LTS\nPort 3001"]
        
        subgraph Storage["Persistent Storage"]
            DB[("🗄️ SQLite Database\nclinic.db")]
            FS["📁 File Storage\n/uploads/ultrasound"]
            BK["🔒 Backup Service\n/backups/*.zip"]
        end
    end

    WS1 <-->|"HTTP/REST\nJWT Auth"| SW
    WS2 <-->|"HTTP/REST\nJWT Auth"| SW
    WS3 <-->|"HTTP/REST\nJWT Auth"| SW
    SW <-->|"Port 3001"| API
    API <--> DB
    API <--> FS
    API --> BK
```

### Component Responsibilities

| Component | Responsibility |
|-----------|---------------|
| **Client Workstations** | Serve the React SPA (Vite build) via `serve` on port 3000. All business logic executes against the API. |
| **LAN Switch** | Standard Layer-2 switch connecting all devices. No special configuration required beyond DHCP reservation for static IPs. |
| **Express API Server** | Handles all REST API calls, enforces authentication/authorization, performs all database queries, manages file uploads |
| **SQLite Database** | Single-file relational database storing all structured clinical and administrative data |
| **File Storage** | Organized directory tree storing uploaded ultrasound images (JPEG/PNG/DICOM-lite) |
| **Backup Service** | node-cron job that runs at 02:00 daily, creating a SQLite hot backup + ZIP of uploads |

---

## 4. Data Flow Diagrams

### 4.1 Patient Check-in Flow

```mermaid
sequenceDiagram
    actor R as Reception Staff
    participant UI as React Client (Port 3000)
    participant API as Express API (Port 3001)
    participant DB as SQLite DB

    R->>UI: Searches patient by name/phone
    UI->>API: GET /api/patients?search=...
    API->>DB: SELECT * FROM patients WHERE ...
    DB-->>API: Patient records
    API-->>UI: JSON patient list
    UI-->>R: Displays matching patients

    alt New Patient
        R->>UI: Clicks "New Patient", fills registration form
        UI->>API: POST /api/patients {name, phone, dob, ...}
        API->>DB: INSERT INTO patients (...)
        DB-->>API: New patient ID
        API->>DB: INSERT INTO audit_log (action='PATIENT_CREATED', ...)
        API-->>UI: 201 Created {patient}
        UI-->>R: Shows success, patient ID assigned
    end

    R->>UI: Books appointment / Checks patient in
    UI->>API: POST /api/appointments {patientId, type, date}
    API->>DB: INSERT INTO appointments (...)
    DB-->>API: Appointment ID
    API->>DB: INSERT INTO visits {appointmentId, status='WAITING'}
    DB-->>API: Visit ID
    API-->>UI: 201 Created {appointment, visit}
    UI-->>R: Patient appears in waiting queue
```

### 4.2 Doctor Consultation Flow

```mermaid
sequenceDiagram
    actor AD as Assistant Doctor
    actor MD as Main Doctor
    participant UI as React Client
    participant API as Express API
    participant DB as SQLite DB
    participant FS as File Storage

    AD->>UI: Opens Triage Queue
    UI->>API: GET /api/visits/queue/triage
    API->>DB: SELECT visits WHERE status='WAITING'
    DB-->>API: Waiting visits
    API-->>UI: Visit list
    UI-->>AD: Shows patients waiting for triage

    AD->>UI: Selects patient, enters vitals
    UI->>API: PUT /api/visits/:id/triage {bp, weight, pulse, complaint, lmp}
    API->>DB: UPDATE visits SET triage_data=..., status='TRIAGED'
    API->>DB: INSERT INTO audit_log (...)
    API-->>UI: 200 OK
    UI-->>AD: Patient moves to triaged

    MD->>UI: Opens Doctor Queue
    UI->>API: GET /api/visits/queue/doctor
    API->>DB: SELECT visits WHERE status='TRIAGED'
    DB-->>API: Triaged visits
    API-->>UI: Patient queue
    UI-->>MD: Shows patients ready for consultation

    MD->>UI: Selects patient, views EMR timeline
    UI->>API: GET /api/patients/:id/visits
    API->>DB: SELECT visits+consultations JOIN patients
    DB-->>API: Full visit history
    API-->>UI: EMR data
    UI-->>MD: Displays timeline

    MD->>UI: Starts consultation, writes notes/diagnosis
    UI->>API: POST /api/consultations {visitId, notes, diagnosis, ...}
    API->>DB: INSERT INTO consultations (...)
    DB-->>API: Consultation ID
    API-->>UI: 201 Created

    opt Ultrasound Attached
        MD->>UI: Uploads ultrasound image + fills report template
        UI->>API: POST /api/uploads/ultrasound (multipart)
        API->>FS: Saves file to /uploads/ultrasound/YYYY/MM/patientId/
        API->>DB: INSERT INTO ultrasound_attachments (...)
        API-->>UI: 201 Created {fileUrl}
    end

    MD->>UI: Creates prescription
    UI->>API: POST /api/prescriptions {consultationId, items:[...]}
    API->>DB: INSERT INTO prescriptions + prescription_items
    API-->>UI: 201 Created {prescription}
    UI-->>MD: Prescription ready to print

    MD->>UI: Completes consultation
    UI->>API: POST /api/consultations/:id/complete
    API->>DB: UPDATE visits SET status='COMPLETED'
    API->>DB: INSERT INTO audit_log (...)
    API-->>UI: 200 OK
    UI-->>MD: Patient removed from queue
```

### 4.3 Financial Recording Flow

```mermaid
sequenceDiagram
    actor R as Reception Staff
    participant UI as React Client
    participant API as Express API
    participant DB as SQLite DB

    R->>UI: Opens financial recording for visit
    UI->>API: POST /api/financial/record {visitId, amount, type, method, notes}
    API->>DB: INSERT INTO financial_records (...)
    DB-->>API: Record ID
    API->>DB: INSERT INTO audit_log (action='PAYMENT_RECORDED', ...)
    API-->>UI: 201 Created {record}
    UI-->>R: Payment recorded successfully

    R->>UI: End of shift — clicks Shift-End Report
    UI->>API: GET /api/financial/report/shift-end
    API->>DB: SELECT SUM(amount), COUNT(*), payment_type FROM financial_records WHERE date=TODAY AND shift=CURRENT
    DB-->>API: Aggregated financial data
    API-->>UI: Report JSON
    UI-->>R: Displays shift summary (cash, card, total, visit count)
    R->>UI: Prints or screenshots report
```

---

## 5. Network Topology

### 5.1 IP Addressing Scheme

| Device | Role | IP Address | DHCP Reservation |
|--------|------|-----------|-----------------|
| Router / Switch | Gateway | 192.168.1.1 | Static (router config) |
| **Server PC** | API + DB | **192.168.1.10** | Yes — MAC-to-IP reservation |
| Workstation 1 | Reception | 192.168.1.11 | Yes — MAC-to-IP reservation |
| Workstation 2 | Triage (Asst. Doctor) | 192.168.1.12 | Yes — MAC-to-IP reservation |
| Workstation 3 | Main Doctor | 192.168.1.13 | Yes — MAC-to-IP reservation |
| Subnet Mask | — | 255.255.255.0 | /24 |
| DNS | — | 192.168.1.1 | Router provides local DNS |

> **Why static IPs?** Client workstations must know the exact IP of the API server. DHCP reservations (based on MAC address) ensure IPs never change even after reboots.

### 5.2 Port Assignments

| Port | Protocol | Service | Direction |
|------|----------|---------|-----------|
| **3001** | TCP | Express REST API | Clients → Server (inbound on server) |
| **3000** | TCP | Vite/serve static React app | Loopback / LAN (each workstation serves its own UI) |
| 80/443 | TCP | Not used | Blocked — no internet exposure |
| 22 | TCP | SSH (optional) | Admin only, not required |

### 5.3 Firewall Rules

**On the Server PC (Windows Defender Firewall):**

```
Rule Name:  Allow Clinic API Inbound
Direction:  Inbound
Protocol:   TCP
Local Port: 3001
Remote IP:  192.168.1.0/24  (LAN only)
Action:     Allow
Profile:    Private
```

**Block all external access:**

```
Rule Name:  Block Port 3001 from Internet
Direction:  Inbound
Protocol:   TCP
Local Port: 3001
Remote IP:  Any (not 192.168.1.0/24)
Action:     Block
```

**On each Client Workstation (optional, for serve port 3000):**

```
Rule Name:  Allow Clinic UI Loopback
Direction:  Inbound
Protocol:   TCP
Local Port: 3000
Remote IP:  127.0.0.1
Action:     Allow
```

### 5.4 Network Diagram

```
Internet (WAN)
      │
      │ (No port forwarding to 3001 — fully isolated)
  [Router]──192.168.1.1
      │
   [Switch]
    ├── 192.168.1.10  [SERVER PC]   ← Port 3001 (API)
    ├── 192.168.1.11  [Reception]   ← Port 3000 (UI)
    ├── 192.168.1.12  [Triage]      ← Port 3000 (UI)
    └── 192.168.1.13  [Doctor]      ← Port 3000 (UI)
```

---

## 6. Security Architecture

### 6.1 Authentication — JWT (JSON Web Token)

- **Login**: `POST /api/auth/login` with email + password → server returns a signed JWT (HS256, 8-hour expiry)
- **Token Storage**: Stored in memory (React state + sessionStorage) — not localStorage to reduce XSS risk
- **Token Transmission**: Every API request includes `Authorization: Bearer <token>` header
- **Verification**: Express middleware verifies token signature and expiry on every protected route
- **Logout**: Token is discarded client-side; server maintains a short-lived token blacklist for active sessions

```
JWT Payload:
{
  "sub": "user_id",
  "role": "DOCTOR | RECEPTION | TRIAGE",
  "name": "Dr. Fatima Al-Zahrawi",
  "iat": 1728384000,
  "exp": 1728412800
}
```

### 6.2 Role-Based Access Control (RBAC)

| Resource / Action | RECEPTION | TRIAGE | DOCTOR |
|-------------------|:---------:|:------:|:------:|
| Register patients | ✅ | ❌ | ✅ |
| Book appointments | ✅ | ❌ | ✅ |
| Record payments | ✅ | ❌ | ❌ |
| View financial reports | ✅ | ❌ | ❌ |
| Perform triage | ❌ | ✅ | ✅ |
| Write consultations | ❌ | ❌ | ✅ |
| Create prescriptions | ❌ | ❌ | ✅ |
| Upload ultrasounds | ❌ | ❌ | ✅ |
| Manage users | ❌ | ❌ | ✅ (Admin) |
| View audit log | ❌ | ❌ | ✅ (Admin) |

### 6.3 Audit Logging

Every state-changing action writes to the `audit_log` table:

```sql
INSERT INTO audit_log (user_id, action, table_name, record_id, old_value, new_value, ip_address, timestamp)
```

**Logged Actions Include:**
- `PATIENT_CREATED`, `PATIENT_UPDATED`
- `VISIT_CREATED`, `VISIT_STATUS_CHANGED`
- `CONSULTATION_CREATED`, `CONSULTATION_COMPLETED`
- `PRESCRIPTION_CREATED`, `PRESCRIPTION_UPDATED`
- `PAYMENT_RECORDED`
- `USER_LOGIN`, `USER_LOGIN_FAILED`, `USER_LOGOUT`
- `BACKUP_STARTED`, `BACKUP_COMPLETED`, `BACKUP_FAILED`
- `FILE_UPLOADED`, `FILE_DELETED`

### 6.4 No Internet Exposure

- The API server binds only to the LAN interface (`0.0.0.0` but protected by firewall rules limiting to 192.168.1.0/24)
- No cloud sync, telemetry, or update checks
- No webhooks or outbound connections
- SQLite data file is not accessible via any network share

### 6.5 Data Encryption at Rest

- Passwords are hashed with **bcrypt** (cost factor 12) — never stored in plaintext
- SQLite `.db` file should be placed on a **BitLocker-encrypted volume** (Windows Pro/Enterprise) for physical security
- Backup ZIP archives can optionally be encrypted with a passphrase

---

## 7. Database Schema ERD

```mermaid
erDiagram
    users {
        integer id PK
        text email
        text password_hash
        text full_name
        text role
        integer is_active
        text created_at
    }

    patients {
        integer id PK
        text patient_code
        text full_name
        text phone
        text dob
        text blood_type
        text address
        text emergency_contact
        text emergency_phone
        text created_by FK
        text created_at
        text updated_at
    }

    appointments {
        integer id PK
        integer patient_id FK
        text appointment_date
        text appointment_time
        text visit_type
        text status
        text notes
        integer created_by FK
        text created_at
    }

    visits {
        integer id PK
        integer patient_id FK
        integer appointment_id FK
        text visit_date
        text status
        text bp_systolic
        text bp_diastolic
        text weight_kg
        text pulse_bpm
        text chief_complaint
        text lmp
        text gravida
        text para
        text abortions
        integer triaged_by FK
        text triaged_at
        text created_at
    }

    consultations {
        integer id PK
        integer visit_id FK
        integer patient_id FK
        integer doctor_id FK
        text clinical_notes
        text diagnosis
        text edd
        integer gestational_weeks
        integer gestational_days
        text plan
        text follow_up_date
        text status
        text started_at
        text completed_at
    }

    prescriptions {
        integer id PK
        integer consultation_id FK
        integer patient_id FK
        integer doctor_id FK
        text notes
        text print_format
        text created_at
        text updated_at
    }

    prescription_items {
        integer id PK
        integer prescription_id FK
        integer drug_id FK
        text drug_name
        text dose
        text route
        text frequency
        text duration
        text instructions
        integer sort_order
    }

    drugs {
        integer id PK
        text generic_name
        text brand_name
        text category
        text default_dose
        text default_route
        text default_frequency
        integer is_favorite
        integer is_active
        text created_at
    }

    templates {
        integer id PK
        text template_type
        text title
        text content
        integer created_by FK
        text created_at
        text updated_at
    }

    financial_records {
        integer id PK
        integer visit_id FK
        integer patient_id FK
        integer recorded_by FK
        real amount
        text payment_type
        text payment_method
        text notes
        text shift
        text recorded_at
    }

    audit_log {
        integer id PK
        integer user_id FK
        text action
        text table_name
        integer record_id
        text old_value
        text new_value
        text ip_address
        text timestamp
    }

    ultrasound_attachments {
        integer id PK
        integer consultation_id FK
        integer patient_id FK
        text file_name
        text file_path
        text file_type
        integer file_size_bytes
        text report_text
        integer uploaded_by FK
        text uploaded_at
    }

    users ||--o{ patients : "creates"
    users ||--o{ appointments : "creates"
    users ||--o{ visits : "triages"
    users ||--o{ consultations : "conducts"
    users ||--o{ prescriptions : "writes"
    users ||--o{ financial_records : "records"
    users ||--o{ templates : "creates"
    users ||--o{ ultrasound_attachments : "uploads"
    users ||--o{ audit_log : "generates"
    patients ||--o{ appointments : "has"
    patients ||--o{ visits : "has"
    patients ||--o{ consultations : "receives"
    patients ||--o{ prescriptions : "receives"
    patients ||--o{ financial_records : "has"
    patients ||--o{ ultrasound_attachments : "has"
    appointments ||--o| visits : "generates"
    visits ||--o| consultations : "has"
    consultations ||--o| prescriptions : "has"
    consultations ||--o{ ultrasound_attachments : "has"
    prescriptions ||--o{ prescription_items : "contains"
    prescription_items }o--|| drugs : "references"
```

---

## 8. Patient Status State Machine

```mermaid
stateDiagram-v2
    [*] --> BOOKED : Appointment created by Reception

    BOOKED --> WAITING : Patient arrives & checked in
    BOOKED --> CANCELLED : Appointment cancelled

    WAITING --> TRIAGED : Vitals recorded by Triage
    WAITING --> NO_SHOW : Patient did not arrive (end of day)

    TRIAGED --> IN_CONSULTATION : Doctor opens consultation
    TRIAGED --> WAITING : Triage data cleared (redo)

    IN_CONSULTATION --> COMPLETED : Doctor completes consultation
    IN_CONSULTATION --> TRIAGED : Doctor sends back to triage

    COMPLETED --> [*] : Visit archived in EMR timeline

    CANCELLED --> [*]
    NO_SHOW --> [*]

    note right of WAITING : Visible in Reception queue\nand Triage queue
    note right of TRIAGED : Visible in Doctor queue\nVitals recorded
    note right of IN_CONSULTATION : Doctor is actively\nconsulting patient
    note right of COMPLETED : Payment can be recorded\nEMR finalized
```

### Status Transition Rules

| From | To | Who Can Do It | API Endpoint |
|------|-----|--------------|-------------|
| BOOKED | WAITING | Reception | `PUT /api/appointments/:id/status` |
| WAITING | TRIAGED | Triage | `PUT /api/visits/:id/triage` |
| TRIAGED | IN_CONSULTATION | Doctor | `POST /api/consultations` |
| IN_CONSULTATION | COMPLETED | Doctor | `POST /api/consultations/:id/complete` |
| BOOKED | CANCELLED | Reception | `PUT /api/appointments/:id/status` |
| WAITING | NO_SHOW | Reception | `PUT /api/appointments/:id/status` |

---

## 9. File Storage Structure

Ultrasound images and attachments are stored in an organized directory tree on the server filesystem.

```
server/
└── uploads/
    └── ultrasound/
        └── {YYYY}/           ← Year
            └── {MM}/         ← Month (01-12)
                └── {patientId}/   ← Patient numeric ID
                    ├── {timestamp}_{originalFilename}.jpg
                    ├── {timestamp}_{originalFilename}.png
                    └── {timestamp}_{originalFilename}.jpeg
```

### Example Path

```
server/uploads/ultrasound/2026/10/patient_00423/1728384000_usg_28weeks_anterior.jpg
```

### Storage Rules

| Rule | Detail |
|------|--------|
| **Accepted types** | JPEG, PNG (DICOM conversion handled externally if needed) |
| **Max file size** | 10 MB per file (configurable in `server/.env`) |
| **File naming** | `{Unix timestamp}_{sanitized original name}` — prevents collisions and path traversal |
| **File access** | Served via authenticated API endpoint only (`GET /api/uploads/:id`) — never exposed as a static directory |
| **Deletion** | Soft-delete: record marked `deleted=1` in DB; file moved to `/uploads/trash/` for 7 days then purged |

### Storage Estimation

| Scenario | Estimate |
|----------|---------|
| Average images per visit | 2–4 images |
| Average image size (compressed) | 1–3 MB |
| Visits per day | 20–40 |
| Storage per month | ~2–10 GB |
| Recommended disk capacity | 500 GB (covers 4+ years) |

---

## 10. Backup Strategy

### 10.1 Automated Daily Backup

A `node-cron` job runs inside the API server process at **02:00 AM daily** and performs:

1. **SQLite Hot Backup**: Uses SQLite's built-in `VACUUM INTO` or `.backup` API to create a consistent snapshot without locking the live database
2. **Upload Archive**: ZIPs the `/uploads/` directory
3. **Combined Archive**: Creates `backup_YYYY-MM-DD.zip` containing both the DB snapshot and uploads ZIP
4. **Retention**: Deletes backups older than **30 days** automatically

```javascript
// Backup runs at 02:00 every day
cron.schedule('0 2 * * *', () => {
  runBackup();
});
```

### 10.2 Backup File Location

```
server/
└── backups/
    ├── backup_2026-10-01.zip
    ├── backup_2026-10-02.zip
    ├── ...
    └── backup_2026-10-08.zip  ← Latest
```

### 10.3 Backup Contents

```
backup_2026-10-08.zip
├── clinic_snapshot_2026-10-08.db    ← SQLite snapshot
└── uploads_2026-10-08.zip           ← All uploaded files
```

### 10.4 Manual Backup Command

```powershell
# From the server directory
node src/scripts/backup.js --manual

# Creates: backups/backup_MANUAL_2026-10-08T14-30-00.zip
```

### 10.5 Restore Procedure

```powershell
# 1. Stop the API server (if running as service)
nssm stop ClinicAPI

# 2. Restore database
Expand-Archive -Path "backups\backup_2026-10-08.zip" -DestinationPath "restore_temp\"
Copy-Item "restore_temp\clinic_snapshot_2026-10-08.db" -Destination "data\clinic.db" -Force

# 3. Restore uploads
Expand-Archive -Path "restore_temp\uploads_2026-10-08.zip" -DestinationPath "uploads\" -Force

# 4. Restart server
nssm start ClinicAPI

# 5. Verify by checking logs and testing login
```

### 10.6 Off-site Backup Recommendation

While the system does not automatically copy backups off-site (to preserve the no-internet-required design), the clinic should:

- Copy `/backups/` to a **USB drive weekly** and store off-site
- Or map a **NAS device** and configure `BACKUP_PATH` in `.env` to point there

---

## 11. Performance Considerations

### 11.1 SQLite Performance on LAN

SQLite operates as an embedded database (in-process with the API server). Key performance characteristics:

| Factor | Detail |
|--------|--------|
| **Concurrent readers** | Multiple concurrent reads supported via WAL mode (`PRAGMA journal_mode=WAL`) |
| **Write serialization** | Writes are serialized; for a clinic with 3 workstations, this is never a bottleneck |
| **Query latency** | Typical queries complete in <1ms on local disk |
| **Full-text search** | FTS5 extension enabled for fast patient name search |
| **Index coverage** | All foreign keys and frequently-queried columns (date, status, patient_id) are indexed |

### 11.2 Network Latency Budget

```
Client request → LAN switch → Server API → SQLite → Response
     ~0ms              ~0.1ms         ~0.5ms    ~0.5ms    → <5ms total
```

Typical API response time on a gigabit LAN: **2–10ms**. The UI is perceived as instantaneous.

### 11.3 File Upload Performance

| File Size | Upload Time (100 Mbps LAN) |
|-----------|---------------------------|
| 1 MB | ~0.1 seconds |
| 5 MB | ~0.4 seconds |
| 10 MB | ~0.8 seconds |

### 11.4 Recommended Server Hardware

| Component | Minimum | Recommended |
|-----------|---------|-------------|
| CPU | Intel Core i3 / AMD Ryzen 3 | Core i5 / Ryzen 5 |
| RAM | 4 GB | 8 GB |
| Storage | 256 GB SSD | 500 GB SSD |
| OS | Windows 10 Pro | Windows 11 Pro |
| Network | 100 Mbps Ethernet | Gigabit Ethernet |

### 11.5 SQLite Pragmas Applied at Startup

```sql
PRAGMA journal_mode = WAL;      -- Write-Ahead Logging for concurrency
PRAGMA synchronous = NORMAL;    -- Balance between safety and speed
PRAGMA cache_size = -64000;     -- 64MB page cache in memory
PRAGMA temp_store = MEMORY;     -- Temp tables in RAM
PRAGMA foreign_keys = ON;       -- Enforce referential integrity
PRAGMA busy_timeout = 5000;     -- 5s timeout on lock contention
```

---

## 12. Scalability Notes

### 12.1 Current Design Limits

| Limit | Approximate Value |
|-------|-----------------|
| Concurrent active users | 3–10 (LAN design) |
| Total patients | Up to ~100,000 (SQLite performs well) |
| Daily visits | Up to ~200 per day |
| Database file size | Practical limit ~10 GB |
| Ultrasound storage | Limited by disk size only |

### 12.2 Growth Path

If the clinic grows beyond these limits, the following migration paths are available:

1. **More workstations (same LAN)**: Simply install the client on additional PCs — the server requires no changes. Works up to ~20 simultaneous users on LAN.

2. **Multiple clinics / branches**: Each clinic runs an independent installation. No multi-tenant support in v1.0.

3. **Database migration**: The schema is intentionally compatible with PostgreSQL. A migration script can export SQLite data to PostgreSQL when concurrent write volume requires it (typically >50 simultaneous users writing data).

4. **Cloud deployment**: The Express API can be containerized (Docker) and deployed to a VPS with Nginx reverse proxy and HTTPS if remote access is ever required. The React client's `VITE_API_BASE_URL` would simply point to the cloud URL.

5. **Audit log archival**: After 2 years of operation, the `audit_log` table can be archived to a separate SQLite file to keep the main DB lean.

---

*Document prepared by: System Architecture Team*  
*Last updated: October 2026*  
*Version: 1.0.0*
