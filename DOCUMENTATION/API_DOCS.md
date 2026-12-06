# Ob/Gyn Clinic Management System — API Documentation

**Version:** 1.0.0  
**Current API base URL:** `http://<server>:3001/api/v1`
**Health endpoint:** `http://<server>:3001/health`
**Content-Type:** `application/json`  

> **Current implementation note:** This document contains legacy examples below. The server source is authoritative where they differ: role values are `main_doctor`, `assistant_doctor`, `receptionist`, and `super_admin`; appointment and visit states use lower-case values (`booked`, `checked_in`, `in_triage`, `ready_for_doctor`, `in_consultation`, `completed`, `cancelled`). Financial writes use `service_type`, `payment_method`, `patient_id`, and `amount`. Refunds require `is_refund: true`, `refund_of_id`, and a positive `refund_amount`; `GET /financial/refundable/:patientId` lists balances. All clinic dates and financial reporting dates use the clinic timezone. Uploads are limited to 20 MB and accepted content is verified from its file signature.

---

## Table of Contents

1. [Authentication Overview](#1-authentication-overview)
2. [Common Response Formats](#2-common-response-formats)
3. [Error Codes Reference](#3-error-codes-reference)
4. [Auth Endpoints](#4-auth-endpoints)
5. [Patient Endpoints](#5-patient-endpoints)
6. [Appointment Endpoints](#6-appointment-endpoints)
7. [Visit Endpoints](#7-visit-endpoints)
8. [Consultation Endpoints](#8-consultation-endpoints)
9. [Prescription Endpoints](#9-prescription-endpoints)
10. [Drug Endpoints](#10-drug-endpoints)
11. [Financial Endpoints](#11-financial-endpoints)
12. [Template Endpoints](#12-template-endpoints)
13. [Upload Endpoints](#13-upload-endpoints)

---

## 1. Authentication Overview

### Bearer Token Authentication

All API endpoints (except `/api/auth/login`) require a valid JWT token in the request header:

```http
Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
```

### Token Lifecycle

| Step | Action | Detail |
|------|--------|--------|
| **Obtain** | `POST /api/auth/login` | Returns token on valid credentials |
| **Use** | Include in all requests | `Authorization: Bearer <token>` header |
| **Expiry** | 8 hours (configurable) | After expiry, re-login required |
| **Invalidate** | `POST /api/auth/logout` | Token blacklisted server-side |

### Role Definitions

| Role | Identifier | Description |
|------|-----------|-------------|
| Doctor | `DOCTOR` | Full access; can consult, prescribe, view all records |
| Triage | `TRIAGE` | Can perform triage and view patient queue |
| Reception | `RECEPTION` | Can register patients, book appointments, record payments |

### Role Notation in Docs

Each endpoint lists required roles as: `🔑 DOCTOR` / `🔑 TRIAGE` / `🔑 RECEPTION` / `🔑 ANY` (any authenticated user).

---

## 2. Common Response Formats

### Success Response

```json
{
  "success": true,
  "data": { ... },
  "message": "Operation completed successfully"
}
```

### Paginated List Response

```json
{
  "success": true,
  "data": [ ... ],
  "pagination": {
    "page": 1,
    "pageSize": 20,
    "total": 143,
    "totalPages": 8
  }
}
```

### Error Response

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Human-readable error description",
    "details": [ ... ]
  }
}
```

---

## 3. Error Codes Reference

| HTTP Status | Error Code | Description |
|-------------|-----------|-------------|
| `400` | `VALIDATION_ERROR` | Request body failed schema validation |
| `400` | `INVALID_STATUS_TRANSITION` | Attempted invalid visit status change |
| `401` | `UNAUTHORIZED` | Missing or malformed Authorization header |
| `401` | `TOKEN_EXPIRED` | JWT token has expired; re-login required |
| `401` | `INVALID_CREDENTIALS` | Wrong email or password |
| `403` | `FORBIDDEN` | Authenticated but insufficient role |
| `404` | `NOT_FOUND` | Requested resource does not exist |
| `409` | `CONFLICT` | Duplicate resource (e.g., patient already registered) |
| `413` | `FILE_TOO_LARGE` | Uploaded file exceeds size limit |
| `415` | `UNSUPPORTED_MEDIA_TYPE` | File type not accepted |
| `500` | `INTERNAL_ERROR` | Server-side error (check server logs) |

---

## 4. Auth Endpoints

### POST /api/auth/login

**Description:** Authenticate a user and receive a JWT token.

**Auth required:** ❌ None

**Request Body:**

```json
{
  "email": "doctor@clinic.local",
  "password": "SecureP@ssw0rd"
}
```

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `email` | string | ✅ | User's registered email address |
| `password` | string | ✅ | User's password (min 8 characters) |

**Success Response — `200 OK`:**

```json
{
  "success": true,
  "data": {
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOjEsInJvbGUiOiJET0NUT1IiLCJuYW1lIjoiRHIuIEFsbW9zdGFmYSIsImlhdCI6MTcyODM4NDAwMCwiZXhwIjoxNzI4NDEyODAwfQ.abc123",
    "user": {
      "id": 1,
      "name": "Dr. Almostafa",
      "email": "doctor@clinic.local",
      "role": "DOCTOR"
    },
    "expiresAt": "2026-10-08T18:00:00Z"
  }
}
```

**Error Responses:**

| Status | Code | Trigger |
|--------|------|---------|
| `401` | `INVALID_CREDENTIALS` | Wrong email or password |
| `403` | `ACCOUNT_DISABLED` | User account is deactivated |
| `400` | `VALIDATION_ERROR` | Missing email or password |

---

### POST /api/auth/logout

**Description:** Invalidate the current session token.

**Auth required:** 🔑 ANY

**Request Body:** *(empty)*

**Success Response — `200 OK`:**

```json
{
  "success": true,
  "message": "Logged out successfully"
}
```

---

### GET /api/auth/me

**Description:** Get the profile of the currently authenticated user.

**Auth required:** 🔑 ANY

**Request Body:** *(none)*

**Success Response — `200 OK`:**

```json
{
  "success": true,
  "data": {
    "id": 1,
    "name": "Dr. Almostafa",
    "email": "doctor@clinic.local",
    "role": "DOCTOR",
    "createdAt": "2026-01-15T08:00:00Z"
  }
}
```

---

## 5. Patient Endpoints

### GET /api/patients

**Description:** Search and list patients. Supports pagination and full-text search.

**Auth required:** 🔑 ANY

**Query Parameters:**

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `search` | string | ❌ | Search by name or phone number |
| `page` | integer | ❌ | Page number (default: 1) |
| `pageSize` | integer | ❌ | Results per page (default: 20, max: 100) |

**Example Request:**

```http
GET /api/patients?search=Sara&page=1&pageSize=20
Authorization: Bearer <token>
```

**Success Response — `200 OK`:**

```json
{
  "success": true,
  "data": [
    {
      "id": 42,
      "patientCode": "PT-00042",
      "fullName": "Sara Ahmed Khalid",
      "phone": "0501234567",
      "dob": "1990-05-15",
      "bloodType": "O+",
      "createdAt": "2026-03-10T09:15:00Z"
    }
  ],
  "pagination": {
    "page": 1,
    "pageSize": 20,
    "total": 1,
    "totalPages": 1
  }
}
```

---

### GET /api/patients/:id

**Description:** Get complete patient profile including demographic data.

**Auth required:** 🔑 ANY

**URL Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `id` | integer | Patient ID |

**Success Response — `200 OK`:**

```json
{
  "success": true,
  "data": {
    "id": 42,
    "patientCode": "PT-00042",
    "fullName": "Sara Ahmed Khalid",
    "phone": "0501234567",
    "dob": "1990-05-15",
    "age": 36,
    "bloodType": "O+",
    "address": "123 Al Nakheel Street, Riyadh",
    "emergencyContact": "Ahmed Khalid (Husband)",
    "emergencyPhone": "0509876543",
    "createdAt": "2026-03-10T09:15:00Z",
    "updatedAt": "2026-09-01T11:00:00Z"
  }
}
```

**Error Responses:**

| Status | Code | Trigger |
|--------|------|---------|
| `404` | `NOT_FOUND` | No patient with given ID |

---

### POST /api/patients

**Description:** Register a new patient.

**Auth required:** 🔑 RECEPTION, DOCTOR

**Request Body:**

```json
{
  "fullName": "Sara Ahmed Khalid",
  "phone": "0501234567",
  "dob": "1990-05-15",
  "bloodType": "O+",
  "address": "123 Al Nakheel Street, Riyadh",
  "emergencyContact": "Ahmed Khalid",
  "emergencyPhone": "0509876543"
}
```

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `fullName` | string | ✅ | Patient full name (2–100 chars) |
| `phone` | string | ✅ | Primary phone (used for search) |
| `dob` | date | ✅ | Date of birth (ISO 8601: YYYY-MM-DD) |
| `bloodType` | string | ❌ | One of: A+, A-, B+, B-, O+, O-, AB+, AB- |
| `address` | string | ❌ | Home address |
| `emergencyContact` | string | ❌ | Emergency contact name and relation |
| `emergencyPhone` | string | ❌ | Emergency contact phone |

**Success Response — `201 Created`:**

```json
{
  "success": true,
  "data": {
    "id": 42,
    "patientCode": "PT-00042",
    "fullName": "Sara Ahmed Khalid",
    "phone": "0501234567",
    "dob": "1990-05-15",
    "createdAt": "2026-10-08T10:30:00Z"
  },
  "message": "Patient registered successfully"
}
```

**Error Responses:**

| Status | Code | Trigger |
|--------|------|---------|
| `400` | `VALIDATION_ERROR` | Missing required fields or invalid format |
| `409` | `CONFLICT` | Phone number already registered to another patient |

---

### PUT /api/patients/:id

**Description:** Update patient demographic information.

**Auth required:** 🔑 RECEPTION, DOCTOR

**URL Parameters:** `id` — Patient ID

**Request Body:** *(Any updatable patient fields — all optional)*

```json
{
  "phone": "0507654321",
  "address": "456 Al Olaya District, Riyadh",
  "bloodType": "A+"
}
```

**Success Response — `200 OK`:**

```json
{
  "success": true,
  "data": {
    "id": 42,
    "fullName": "Sara Ahmed Khalid",
    "phone": "0507654321",
    "updatedAt": "2026-10-08T11:00:00Z"
  },
  "message": "Patient updated successfully"
}
```

---

### GET /api/patients/:id/visits

**Description:** Get the complete EMR visit history for a patient, including consultations and prescriptions.

**Auth required:** 🔑 ANY

**URL Parameters:** `id` — Patient ID

**Query Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `page` | integer | Page number (default: 1) |
| `pageSize` | integer | Results per page (default: 10) |

**Success Response — `200 OK`:**

```json
{
  "success": true,
  "data": [
    {
      "id": 101,
      "visitDate": "2026-10-08",
      "status": "COMPLETED",
      "vitals": {
        "bpSystolic": 120,
        "bpDiastolic": 80,
        "weightKg": 72.5,
        "pulseBpm": 78
      },
      "chiefComplaint": "Routine prenatal visit",
      "lmp": "2026-04-01",
      "gravida": 2,
      "para": 1,
      "abortions": 0,
      "consultation": {
        "id": 55,
        "diagnosis": "G2P1A0 at 26 weeks gestation — normal",
        "clinicalNotes": "No complaints. Fetal movements felt.",
        "edd": "2027-01-05",
        "gestationalWeeks": 26,
        "gestationalDays": 3,
        "plan": "Continue folic acid, iron. Next visit in 4 weeks.",
        "followUpDate": "2026-11-05",
        "completedAt": "2026-10-08T11:45:00Z"
      },
      "prescription": {
        "id": 33,
        "items": [
          {
            "drugName": "Ferrous Sulfate 200mg",
            "dose": "200mg",
            "route": "Oral",
            "frequency": "Once daily",
            "duration": "30 days"
          }
        ]
      }
    }
  ],
  "pagination": {
    "page": 1,
    "pageSize": 10,
    "total": 8,
    "totalPages": 1
  }
}
```

---

## 6. Appointment Endpoints

### GET /api/appointments

**Description:** List appointments with optional date filtering.

**Auth required:** 🔑 ANY

**Query Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `date` | date | Filter by date (YYYY-MM-DD). Default: today |
| `status` | string | Filter by status: BOOKED, WAITING, TRIAGED, IN_CONSULTATION, COMPLETED, CANCELLED, NO_SHOW |
| `page` | integer | Page number |
| `pageSize` | integer | Results per page |

**Success Response — `200 OK`:**

```json
{
  "success": true,
  "data": [
    {
      "id": 88,
      "patientId": 42,
      "patientName": "Sara Ahmed Khalid",
      "patientPhone": "0501234567",
      "appointmentDate": "2026-10-08",
      "appointmentTime": "09:30",
      "visitType": "PRENATAL",
      "status": "WAITING",
      "notes": "26-week checkup"
    }
  ]
}
```

---

### GET /api/appointments/today

**Description:** Get all appointments for the current calendar day.

**Auth required:** 🔑 ANY

**Success Response — `200 OK`:** *(same structure as GET /api/appointments, filtered to today)*

---

### GET /api/appointments/queue

**Description:** Get the real-time queue for today — all non-cancelled, non-completed appointments with their current visit status.

**Auth required:** 🔑 ANY

**Success Response — `200 OK`:**

```json
{
  "success": true,
  "data": {
    "waiting": [
      { "id": 88, "patientName": "Sara Ahmed Khalid", "checkedInAt": "2026-10-08T09:25:00Z", "visitType": "PRENATAL" }
    ],
    "triaged": [
      { "id": 87, "patientName": "Fatima Hassan", "triagedAt": "2026-10-08T09:10:00Z", "visitType": "GYNECOLOGY" }
    ],
    "inConsultation": [
      { "id": 86, "patientName": "Nadia Yusuf", "consultationStartedAt": "2026-10-08T09:00:00Z" }
    ]
  }
}
```

---

### POST /api/appointments

**Description:** Book a new appointment for a patient.

**Auth required:** 🔑 RECEPTION, DOCTOR

**Request Body:**

```json
{
  "patientId": 42,
  "appointmentDate": "2026-10-15",
  "appointmentTime": "10:00",
  "visitType": "PRENATAL",
  "notes": "28-week routine check"
}
```

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `patientId` | integer | ✅ | ID of the registered patient |
| `appointmentDate` | date | ✅ | Date of appointment (YYYY-MM-DD) |
| `appointmentTime` | time | ✅ | Time of appointment (HH:MM, 24h) |
| `visitType` | string | ✅ | One of: PRENATAL, GYNECOLOGY, POSTNATAL, ULTRASOUND, FOLLOWUP, OTHER |
| `notes` | string | ❌ | Optional notes for reception/doctor |

**Success Response — `201 Created`:**

```json
{
  "success": true,
  "data": {
    "id": 91,
    "patientId": 42,
    "patientName": "Sara Ahmed Khalid",
    "appointmentDate": "2026-10-15",
    "appointmentTime": "10:00",
    "visitType": "PRENATAL",
    "status": "BOOKED",
    "createdAt": "2026-10-08T10:45:00Z"
  }
}
```

---

### PUT /api/appointments/:id/status

**Description:** Update the status of an appointment (check-in, cancel, no-show).

**Auth required:** 🔑 RECEPTION, DOCTOR

**URL Parameters:** `id` — Appointment ID

**Request Body:**

```json
{
  "status": "WAITING"
}
```

| Status Value | Meaning | Creates Visit Record |
|-------------|---------|---------------------|
| `WAITING` | Patient checked in and waiting | ✅ Yes |
| `CANCELLED` | Appointment cancelled | ❌ No |
| `NO_SHOW` | Patient did not arrive | ❌ No |

**Success Response — `200 OK`:**

```json
{
  "success": true,
  "data": {
    "appointmentId": 88,
    "status": "WAITING",
    "visitId": 101,
    "message": "Patient checked in. Visit ID 101 created."
  }
}
```

**Error Responses:**

| Status | Code | Trigger |
|--------|------|---------|
| `400` | `INVALID_STATUS_TRANSITION` | E.g., trying to set COMPLETED directly |
| `404` | `NOT_FOUND` | Appointment ID not found |
| `409` | `CONFLICT` | Visit already created for this appointment |

---

### DELETE /api/appointments/:id

**Description:** Delete a BOOKED appointment (only BOOKED appointments can be deleted — no data loss).

**Auth required:** 🔑 RECEPTION, DOCTOR

**URL Parameters:** `id` — Appointment ID

**Success Response — `200 OK`:**

```json
{
  "success": true,
  "message": "Appointment deleted successfully"
}
```

**Error Responses:**

| Status | Code | Trigger |
|--------|------|---------|
| `400` | `CANNOT_DELETE` | Appointment is not in BOOKED status |
| `404` | `NOT_FOUND` | Appointment not found |

---

## 7. Visit Endpoints

### POST /api/visits

**Description:** Create a walk-in visit (without prior appointment).

**Auth required:** 🔑 RECEPTION, DOCTOR

**Request Body:**

```json
{
  "patientId": 42,
  "visitType": "GYNECOLOGY",
  "notes": "Walk-in, no appointment"
}
```

**Success Response — `201 Created`:**

```json
{
  "success": true,
  "data": {
    "id": 102,
    "patientId": 42,
    "visitDate": "2026-10-08",
    "status": "WAITING",
    "visitType": "GYNECOLOGY",
    "createdAt": "2026-10-08T11:00:00Z"
  }
}
```

---

### GET /api/visits/:id

**Description:** Get complete details for a single visit including triage data.

**Auth required:** 🔑 ANY

**URL Parameters:** `id` — Visit ID

**Success Response — `200 OK`:**

```json
{
  "success": true,
  "data": {
    "id": 101,
    "patientId": 42,
    "patientName": "Sara Ahmed Khalid",
    "appointmentId": 88,
    "visitDate": "2026-10-08",
    "status": "TRIAGED",
    "vitals": {
      "bpSystolic": 120,
      "bpDiastolic": 80,
      "weightKg": 72.5,
      "pulseBpm": 78
    },
    "chiefComplaint": "Routine prenatal visit, 26 weeks",
    "lmp": "2026-04-01",
    "gravida": 2,
    "para": 1,
    "abortions": 0,
    "triagedBy": "Nurse Aisha",
    "triagedAt": "2026-10-08T09:30:00Z"
  }
}
```

---

### PUT /api/visits/:id/triage

**Description:** Record triage data (vitals, obstetric history, chief complaint) and transition visit status to TRIAGED.

**Auth required:** 🔑 TRIAGE, DOCTOR

**URL Parameters:** `id` — Visit ID

**Request Body:**

```json
{
  "bpSystolic": 120,
  "bpDiastolic": 80,
  "weightKg": 72.5,
  "pulseBpm": 78,
  "chiefComplaint": "Routine prenatal visit, feeling fetal movements",
  "lmp": "2026-04-01",
  "gravida": 2,
  "para": 1,
  "abortions": 0
}
```

| Field | Type | Required | Normal Range |
|-------|------|----------|-------------|
| `bpSystolic` | integer | ✅ | 90–140 mmHg |
| `bpDiastolic` | integer | ✅ | 60–90 mmHg |
| `weightKg` | decimal | ✅ | Varies |
| `pulseBpm` | integer | ✅ | 60–100 bpm |
| `chiefComplaint` | string | ✅ | Free text |
| `lmp` | date | ❌ | Last menstrual period (YYYY-MM-DD) |
| `gravida` | integer | ❌ | Total pregnancies |
| `para` | integer | ❌ | Deliveries at ≥20 weeks |
| `abortions` | integer | ❌ | Pregnancy losses |

**Success Response — `200 OK`:**

```json
{
  "success": true,
  "data": {
    "visitId": 101,
    "status": "TRIAGED",
    "triagedAt": "2026-10-08T09:30:00Z"
  },
  "message": "Triage completed. Patient ready for doctor."
}
```

---

### GET /api/visits/queue/triage

**Description:** Get all visits currently in WAITING status (queue for triage).

**Auth required:** 🔑 TRIAGE, DOCTOR

**Success Response — `200 OK`:**

```json
{
  "success": true,
  "data": [
    {
      "visitId": 101,
      "patientId": 42,
      "patientName": "Sara Ahmed Khalid",
      "visitType": "PRENATAL",
      "checkedInAt": "2026-10-08T09:00:00Z",
      "waitMinutes": 30
    }
  ]
}
```

---

### GET /api/visits/queue/doctor

**Description:** Get all visits in TRIAGED status (queue for doctor consultation).

**Auth required:** 🔑 DOCTOR

**Success Response — `200 OK`:**

```json
{
  "success": true,
  "data": [
    {
      "visitId": 101,
      "patientId": 42,
      "patientName": "Sara Ahmed Khalid",
      "visitType": "PRENATAL",
      "vitals": {
        "bpSystolic": 120,
        "bpDiastolic": 80,
        "weightKg": 72.5,
        "pulseBpm": 78
      },
      "chiefComplaint": "Routine prenatal",
      "triagedAt": "2026-10-08T09:30:00Z",
      "waitMinutes": 15
    }
  ]
}
```

---

## 8. Consultation Endpoints

### POST /api/consultations

**Description:** Start a new consultation for a triaged visit. Transitions visit status to IN_CONSULTATION.

**Auth required:** 🔑 DOCTOR

**Request Body:**

```json
{
  "visitId": 101,
  "clinicalNotes": "Patient presents for routine prenatal care at 26 weeks. No complaints. Fundal height 26cm. FHR 148 bpm.",
  "diagnosis": "G2P1A0 at 26 weeks gestation — uncomplicated",
  "edd": "2027-01-05",
  "gestationalWeeks": 26,
  "gestationalDays": 3,
  "plan": "Continue iron and folic acid supplementation. Repeat CBC at 28 weeks. GDM screening at 24-28 weeks.",
  "followUpDate": "2026-11-05"
}
```

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `visitId` | integer | ✅ | ID of the triaged visit |
| `clinicalNotes` | string | ✅ | Doctor's clinical examination notes |
| `diagnosis` | string | ✅ | Primary diagnosis |
| `edd` | date | ❌ | Estimated due date (for prenatal visits) |
| `gestationalWeeks` | integer | ❌ | Gestational age in weeks |
| `gestationalDays` | integer | ❌ | Additional days beyond full weeks |
| `plan` | string | ❌ | Management plan |
| `followUpDate` | date | ❌ | Next appointment date |

**Success Response — `201 Created`:**

```json
{
  "success": true,
  "data": {
    "id": 55,
    "visitId": 101,
    "patientId": 42,
    "status": "IN_PROGRESS",
    "startedAt": "2026-10-08T10:00:00Z"
  }
}
```

---

### PUT /api/consultations/:id

**Description:** Update an in-progress consultation (add notes, change diagnosis, update plan).

**Auth required:** 🔑 DOCTOR

**URL Parameters:** `id` — Consultation ID

**Request Body:** *(any updatable fields)*

```json
{
  "clinicalNotes": "Updated notes after reviewing ultrasound...",
  "diagnosis": "G2P1A0 at 26 weeks — placenta anterior, FHR normal",
  "plan": "Added: Repeat ultrasound at 32 weeks"
}
```

**Success Response — `200 OK`:**

```json
{
  "success": true,
  "data": {
    "id": 55,
    "updatedAt": "2026-10-08T10:30:00Z"
  },
  "message": "Consultation updated"
}
```

---

### POST /api/consultations/:id/complete

**Description:** Mark a consultation as complete. Transitions visit status to COMPLETED.

**Auth required:** 🔑 DOCTOR

**URL Parameters:** `id` — Consultation ID

**Request Body:** *(empty or optional final notes)*

```json
{
  "finalNotes": "Patient counseled on warning signs. Folic acid and iron continued."
}
```

**Success Response — `200 OK`:**

```json
{
  "success": true,
  "data": {
    "consultationId": 55,
    "visitId": 101,
    "status": "COMPLETED",
    "completedAt": "2026-10-08T10:45:00Z"
  },
  "message": "Consultation completed successfully"
}
```

---

### GET /api/consultations/:id

**Description:** Get full details of a specific consultation.

**Auth required:** 🔑 DOCTOR, TRIAGE

**URL Parameters:** `id` — Consultation ID

**Success Response — `200 OK`:**

```json
{
  "success": true,
  "data": {
    "id": 55,
    "visitId": 101,
    "patientId": 42,
    "doctorId": 1,
    "doctorName": "Dr. Almostafa",
    "clinicalNotes": "Patient presents for routine prenatal care at 26 weeks...",
    "diagnosis": "G2P1A0 at 26 weeks gestation — uncomplicated",
    "edd": "2027-01-05",
    "gestationalWeeks": 26,
    "gestationalDays": 3,
    "plan": "Continue iron and folic acid...",
    "followUpDate": "2026-11-05",
    "status": "COMPLETED",
    "startedAt": "2026-10-08T10:00:00Z",
    "completedAt": "2026-10-08T10:45:00Z",
    "ultrasoundAttachments": [
      {
        "id": 12,
        "fileName": "usg_26weeks.jpg",
        "reportText": "Single live intrauterine fetus...",
        "uploadedAt": "2026-10-08T10:20:00Z"
      }
    ]
  }
}
```

---

## 9. Prescription Endpoints

### POST /api/prescriptions

**Description:** Create a new prescription for a consultation.

**Auth required:** 🔑 DOCTOR

**Request Body:**

```json
{
  "consultationId": 55,
  "notes": "Take all medications after meals. Return if any side effects.",
  "printFormat": "A5",
  "items": [
    {
      "drugId": 14,
      "drugName": "Ferrous Sulfate 200mg",
      "dose": "200mg",
      "route": "Oral",
      "frequency": "Once daily after dinner",
      "duration": "30 days",
      "instructions": "Take with orange juice to enhance absorption",
      "sortOrder": 1
    },
    {
      "drugId": 7,
      "drugName": "Folic Acid 5mg",
      "dose": "5mg",
      "route": "Oral",
      "frequency": "Once daily",
      "duration": "30 days",
      "instructions": "",
      "sortOrder": 2
    }
  ]
}
```

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `consultationId` | integer | ✅ | Associated consultation ID |
| `notes` | string | ❌ | General prescription notes / patient instructions |
| `printFormat` | string | ❌ | `A4` or `A5` (default: A4) |
| `items` | array | ✅ | Array of prescription items (min 1) |
| `items[].drugId` | integer | ❌ | Drug database ID (optional if custom drug name) |
| `items[].drugName` | string | ✅ | Drug name as it appears on prescription |
| `items[].dose` | string | ✅ | Dose amount and unit |
| `items[].route` | string | ✅ | Administration route |
| `items[].frequency` | string | ✅ | Dosing frequency |
| `items[].duration` | string | ✅ | Treatment duration |
| `items[].instructions` | string | ❌ | Special instructions |
| `items[].sortOrder` | integer | ❌ | Display order on prescription |

**Success Response — `201 Created`:**

```json
{
  "success": true,
  "data": {
    "id": 33,
    "consultationId": 55,
    "patientId": 42,
    "itemCount": 2,
    "printFormat": "A5",
    "createdAt": "2026-10-08T10:40:00Z"
  }
}
```

---

### GET /api/prescriptions/:id

**Description:** Get a complete prescription with all items.

**Auth required:** 🔑 DOCTOR

**URL Parameters:** `id` — Prescription ID

**Success Response — `200 OK`:**

```json
{
  "success": true,
  "data": {
    "id": 33,
    "consultationId": 55,
    "patientId": 42,
    "patientName": "Sara Ahmed Khalid",
    "doctorName": "Dr. Almostafa",
    "diagnosis": "G2P1A0 at 26 weeks gestation",
    "date": "2026-10-08",
    "notes": "Take all medications after meals.",
    "printFormat": "A5",
    "items": [
      {
        "id": 1,
        "drugName": "Ferrous Sulfate 200mg",
        "dose": "200mg",
        "route": "Oral",
        "frequency": "Once daily after dinner",
        "duration": "30 days",
        "instructions": "Take with orange juice"
      }
    ]
  }
}
```

---

### PUT /api/prescriptions/:id

**Description:** Update an existing prescription (replaces all items).

**Auth required:** 🔑 DOCTOR

**URL Parameters:** `id` — Prescription ID

**Request Body:** *(same structure as POST /api/prescriptions, minus consultationId)*

**Success Response — `200 OK`:**

```json
{
  "success": true,
  "data": {
    "id": 33,
    "updatedAt": "2026-10-08T11:00:00Z"
  },
  "message": "Prescription updated"
}
```

---

### GET /api/prescriptions/patient/:patientId

**Description:** Get all prescriptions for a patient across all visits.

**Auth required:** 🔑 DOCTOR

**URL Parameters:** `patientId` — Patient ID

**Query Parameters:** `page`, `pageSize`

**Success Response — `200 OK`:** *(paginated list of prescriptions with items)*

---

## 10. Drug Endpoints

### GET /api/drugs

**Description:** Search the drug database.

**Auth required:** 🔑 DOCTOR

**Query Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `search` | string | Search by generic or brand name |
| `category` | string | Filter by drug category |
| `favoritesOnly` | boolean | Return only favorite drugs |

**Success Response — `200 OK`:**

```json
{
  "success": true,
  "data": [
    {
      "id": 14,
      "genericName": "Ferrous Sulfate",
      "brandName": "Ferrograd",
      "category": "Iron Supplement",
      "defaultDose": "200mg",
      "defaultRoute": "Oral",
      "defaultFrequency": "Once daily",
      "isFavorite": true
    }
  ]
}
```

---

### GET /api/drugs/favorites

**Description:** Get the doctor's favorite/frequently used drugs. Used for the quick-access drug list in the prescription UI.

**Auth required:** 🔑 DOCTOR

**Success Response — `200 OK`:** *(list of drug objects with `isFavorite: true`)*

---

### POST /api/drugs

**Description:** Add a custom drug to the database.

**Auth required:** 🔑 DOCTOR

**Request Body:**

```json
{
  "genericName": "Progesterone",
  "brandName": "Utrogestan",
  "category": "Hormone",
  "defaultDose": "200mg",
  "defaultRoute": "Vaginal",
  "defaultFrequency": "Twice daily"
}
```

**Success Response — `201 Created`:**

```json
{
  "success": true,
  "data": {
    "id": 248,
    "genericName": "Progesterone",
    "brandName": "Utrogestan"
  }
}
```

---

### PUT /api/drugs/:id/favorite

**Description:** Toggle a drug as favorite or unfavorite.

**Auth required:** 🔑 DOCTOR

**URL Parameters:** `id` — Drug ID

**Request Body:**

```json
{
  "isFavorite": true
}
```

**Success Response — `200 OK`:**

```json
{
  "success": true,
  "data": {
    "drugId": 14,
    "isFavorite": true
  }
}
```

---

## 11. Financial Endpoints

### POST /api/financial/record

**Description:** Record a payment for a clinic visit.

**Auth required:** 🔑 RECEPTION

**Request Body:**

```json
{
  "visitId": 101,
  "amount": 250.00,
  "paymentType": "CONSULTATION",
  "paymentMethod": "CASH",
  "notes": "Prenatal visit #5"
}
```

| Field | Type | Required | Options |
|-------|------|----------|---------|
| `visitId` | integer | ✅ | ID of the visit |
| `amount` | decimal | ✅ | Amount in local currency |
| `paymentType` | string | ✅ | CONSULTATION, ULTRASOUND, PROCEDURE, LAB, OTHER |
| `paymentMethod` | string | ✅ | CASH, CARD, INSURANCE, BANK_TRANSFER |
| `notes` | string | ❌ | Optional notes |

**Success Response — `201 Created`:**

```json
{
  "success": true,
  "data": {
    "id": 201,
    "visitId": 101,
    "patientId": 42,
    "patientName": "Sara Ahmed Khalid",
    "amount": 250.00,
    "paymentType": "CONSULTATION",
    "paymentMethod": "CASH",
    "recordedBy": "Receptionist Maha",
    "recordedAt": "2026-10-08T11:00:00Z"
  }
}
```

---

### GET /api/financial/report/daily

**Description:** Get financial summary for a specific day.

**Auth required:** 🔑 RECEPTION, DOCTOR

**Query Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `date` | date | Date to report on (YYYY-MM-DD). Default: today |

**Success Response — `200 OK`:**

```json
{
  "success": true,
  "data": {
    "date": "2026-10-08",
    "summary": {
      "totalAmount": 3750.00,
      "totalVisits": 18,
      "byPaymentMethod": {
        "CASH": 2250.00,
        "CARD": 1250.00,
        "INSURANCE": 250.00
      },
      "byPaymentType": {
        "CONSULTATION": 2700.00,
        "ULTRASOUND": 900.00,
        "PROCEDURE": 150.00
      }
    },
    "records": [
      {
        "id": 201,
        "time": "11:00",
        "patientName": "Sara Ahmed Khalid",
        "amount": 250.00,
        "paymentType": "CONSULTATION",
        "paymentMethod": "CASH"
      }
    ]
  }
}
```

---

### GET /api/financial/report/weekly

**Description:** Financial summary for the current week (Saturday–Friday or Monday–Sunday based on configuration).

**Auth required:** 🔑 RECEPTION, DOCTOR

**Query Parameters:** `startDate` (YYYY-MM-DD, defaults to start of current week)

**Success Response:** *(same structure as daily, with per-day breakdown)*

---

### GET /api/financial/report/monthly

**Description:** Financial summary for a calendar month.

**Auth required:** 🔑 RECEPTION, DOCTOR

**Query Parameters:** `year` (integer), `month` (1–12). Default: current month.

**Success Response:** *(same structure as daily, with per-day breakdown for the full month)*

---

### GET /api/financial/report/shift-end

**Description:** End-of-shift reconciliation report for the current user's shift. Returns totals for all payments recorded by the requesting user since their last login.

**Auth required:** 🔑 RECEPTION

**Success Response — `200 OK`:**

```json
{
  "success": true,
  "data": {
    "shiftDate": "2026-10-08",
    "recordedBy": "Receptionist Maha",
    "shiftStart": "2026-10-08T08:00:00Z",
    "shiftEnd": "2026-10-08T14:00:00Z",
    "summary": {
      "totalAmount": 1850.00,
      "totalTransactions": 9,
      "cashTotal": 1350.00,
      "cardTotal": 500.00,
      "insuranceTotal": 0.00
    },
    "breakdown": [
      { "time": "08:30", "patient": "Fatima Hassan", "type": "CONSULTATION", "method": "CASH", "amount": 250.00 },
      { "time": "09:15", "patient": "Nadia Yusuf", "type": "ULTRASOUND", "method": "CARD", "amount": 350.00 }
    ]
  }
}
```

---

## 12. Template Endpoints

### GET /api/templates

**Description:** Get all templates for the current user.

**Auth required:** 🔑 DOCTOR

**Query Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `type` | string | Filter by type: ULTRASOUND_REPORT, OPERATIVE_NOTE, CLINICAL_NOTE |

**Success Response — `200 OK`:**

```json
{
  "success": true,
  "data": [
    {
      "id": 1,
      "templateType": "ULTRASOUND_REPORT",
      "title": "1st Trimester Obstetric Ultrasound",
      "content": "Single live intrauterine fetus.\nCRL: __cm\nGA by U/S: __ weeks __ days\nEDD by U/S: __/__/____\nFetal cardiac activity: present, __bpm\nNuchal translucency: __mm\nImpressions: Normal first trimester ultrasound.\nRecommendations: __",
      "createdAt": "2026-01-15T08:00:00Z"
    }
  ]
}
```

---

### POST /api/templates

**Description:** Create a new template.

**Auth required:** 🔑 DOCTOR

**Request Body:**

```json
{
  "templateType": "ULTRASOUND_REPORT",
  "title": "2nd Trimester Anatomy Scan",
  "content": "Single live intrauterine fetus.\nGA by dates: __ weeks\nBPD: __mm\nHC: __mm\nAC: __mm\nFL: __mm\nGA by U/S: __ weeks __ days\nEFW: __g\nPlacenta: position __, grade __\nAmniotic fluid: AFI __cm\nFetal cardiac activity: present, __bpm\nFetal movements: seen\nImpressions: __\nRecommendations: __"
}
```

**Success Response — `201 Created`:**

```json
{
  "success": true,
  "data": {
    "id": 5,
    "templateType": "ULTRASOUND_REPORT",
    "title": "2nd Trimester Anatomy Scan",
    "createdAt": "2026-10-08T12:00:00Z"
  }
}
```

---

### PUT /api/templates/:id

**Description:** Update an existing template.

**Auth required:** 🔑 DOCTOR

**URL Parameters:** `id` — Template ID

**Request Body:** `title` and/or `content`

**Success Response — `200 OK`:**

```json
{
  "success": true,
  "data": { "id": 5, "updatedAt": "2026-10-08T12:30:00Z" }
}
```

---

### DELETE /api/templates/:id

**Description:** Delete a template.

**Auth required:** 🔑 DOCTOR

**URL Parameters:** `id` — Template ID

**Success Response — `200 OK`:**

```json
{
  "success": true,
  "message": "Template deleted"
}
```

---

## 13. Upload Endpoints

### POST /api/uploads/ultrasound

**Description:** Upload an ultrasound image and attach it to a consultation.

**Auth required:** 🔑 DOCTOR

**Content-Type:** `multipart/form-data`

**Form Fields:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `file` | file | ✅ | Image file (JPEG or PNG, max 10MB) |
| `consultationId` | integer | ✅ | Associated consultation ID |
| `reportText` | string | ❌ | Ultrasound report narrative text |

**Example Request (using curl):**

```bash
curl -X POST http://192.168.1.10:3001/api/uploads/ultrasound \
  -H "Authorization: Bearer <token>" \
  -F "file=@usg_26weeks.jpg" \
  -F "consultationId=55" \
  -F "reportText=Single live intrauterine fetus at 26 weeks..."
```

**Success Response — `201 Created`:**

```json
{
  "success": true,
  "data": {
    "id": 12,
    "consultationId": 55,
    "patientId": 42,
    "fileName": "usg_26weeks.jpg",
    "fileSizeBytes": 1234567,
    "reportText": "Single live intrauterine fetus at 26 weeks...",
    "accessUrl": "/api/uploads/12",
    "uploadedAt": "2026-10-08T10:20:00Z"
  }
}
```

**Error Responses:**

| Status | Code | Trigger |
|--------|------|---------|
| `413` | `FILE_TOO_LARGE` | File exceeds the 20 MB upload limit |
| `415` | `UNSUPPORTED_MEDIA_TYPE` | File is not JPEG or PNG |
| `404` | `NOT_FOUND` | Consultation ID does not exist |

---

### GET /api/uploads/:id

**Description:** Retrieve an uploaded file by its database ID. The file is served as binary content.

**Auth required:** 🔑 DOCTOR, TRIAGE

**URL Parameters:** `id` — Upload record ID

**Response:** Binary file stream with appropriate `Content-Type` header (`image/jpeg` or `image/png`)

**Error Responses:**

| Status | Code | Trigger |
|--------|------|---------|
| `404` | `NOT_FOUND` | Upload record or file not found |
| `403` | `FORBIDDEN` | Insufficient role |

---

### DELETE /api/uploads/:id

**Description:** Soft-delete an uploaded file. The database record is marked deleted; the file is moved to trash.

**Auth required:** 🔑 DOCTOR

**URL Parameters:** `id` — Upload record ID

**Success Response — `200 OK`:**

```json
{
  "success": true,
  "message": "File deleted. It will be permanently removed from trash after 7 days."
}
```

---

*API Documentation v1.0.0 — Ob/Gyn Clinic Management System*  
*All endpoints are relative to the base URL: `http://[SERVER_IP]:3001/api`*
