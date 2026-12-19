# Ob/Gyn Clinic Management System — API Documentation (v2.0)

**API Base URL:** `http://<server>:3001/api/v1`  
**Health Check:** `GET http://<server>:3001/health`  
**Content-Type:** `application/json` (except `multipart/form-data` uploads)

> This document reflects the actual **v2.0 Multi-Tenant SaaS** Express implementation in `server/src/routes/*.js`.

---

## 1. Authentication, Cookies & Security

- **Session transport:** HttpOnly JWT cookie (`clinic_session`, `HS256` pinned, default expiry `24h` via `JWT_EXPIRY`).
- **CSRF protection:** Cookie-authenticated mutations (`POST`/`PUT`/`PATCH`/`DELETE`) validate `Origin` (or `Referer` fallback) against `CORS_ORIGINS` and, when enabled, local/LAN origins (`ALLOW_LAN_ORIGINS=true`). Untrusted origins receive `403`.
- **Cookie flags:** `Secure` is enabled automatically when `NODE_ENV=production` unless overridden with `COOKIE_SECURE=false` (intended only for isolated plain-HTTP LAN deployments). `SameSite` is configured via `COOKIE_SAME_SITE` (default `lax`).
- **Session revocation:** `POST /api/v1/auth/logout` revokes the token server-side and clears the cookie even if the session is already expired/revoked.
- **Tenant isolation:** Every clinic request is strictly scoped to `req.clinicId` derived from the verified JWT. Cross-tenant resource lookups return `404`.
- **Subscription guard:** Mutating endpoints enforce `requireActiveSubscription`, returning `402 Payment Required` when a clinic is `past_due`, expired, or suspended.

### Roles

| Role Identifier | Scope | Description |
|---|---|---|
| `super_admin` | Platform (`/admin`) | Provisions clinics, manages plans, publishes updates, suspends/reactivates clinics |
| `main_doctor` | Clinic | Full clinical EMR, prescriptions, drugs, templates, reports, staff, billing, clinic settings |
| `assistant_doctor` | Clinic | Initial examination (triage), vitals, lab results, attachments, patient basics (restricted from `national_id` / `secondary_phone` / emergency contacts) |
| `receptionist` | Clinic | Patient registration, appointments, check-in, queue, payments/refunds, shift-end & monthly financial reports (blocked from EMR/clinical notes) |

### Appointment & Visit Statuses (lowercase)

- **Appointments:** `booked`, `checked_in`, `in_triage`, `ready_for_doctor`, `in_consultation`, `completed`, `cancelled`
- **Visits:** `checked_in`, `in_triage`, `ready_for_doctor`, `in_consultation`, `completed`, `cancelled`

### Standard Response Shape

```json
// Success
{ "success": true, "data": { ... }, "message": "..." }

// Error
{ "success": false, "message": "Human-readable error description" }
```

### Common HTTP Status Codes

| Status | Meaning |
|---|---|
| `400` | Validation error (invalid dates, out-of-range coordinates, invalid blood group, bad `express-validator` payload) |
| `401` | Missing, invalid, expired, or revoked session |
| `402` | Clinic subscription inactive / past due / suspended |
| `403` | Insufficient role, missing plan feature, or untrusted CSRF origin |
| `404` | Resource not found (or belongs to another clinic) |
| `409` | Conflict (e.g., active triage lock held by another user, state conflict) |
| `413` | File upload too large (limit: 20 MB ultrasound, 12 MB clinic print template) |
| `415` | Unsupported file type or mismatched magic-byte signature |
| `422` | Business rule violation (invalid status transition, overpayment/over-refund, edit after consultation completion, invalid ID) |
| `429` | Rate limit exceeded |
| `503` | Unconfigured external integration (e.g., payment gateway stub) |

---

## 2. Health & Auth

| Method | Endpoint | Access | Notes |
|---|---|---|---|
| `GET` | `/health` | Public | Returns `{ status: 'ok', service, version: '2.0.0', mode: 'multi-tenant', timestamp }` |
| `POST` | `/api/v1/auth/login` | Public | Body: `{ username, password, clinic_slug? }`. Sets HttpOnly `clinic_session` cookie. Max password length 128; dummy bcrypt timing protection for unknown users. |
| `POST` | `/api/v1/auth/logout` | Any | Revokes token (if present) and clears cookie. Always returns `200`. |
| `GET` | `/api/v1/auth/me` | Authenticated | Returns current user and clinic context. |

---

## 3. SaaS, Super Admin & Platform Updates

| Method | Endpoint | Access | Notes |
|---|---|---|---|
| `GET` | `/api/v1/saas/plans` | Public | List active SaaS plans and feature lists. |
| `POST` | `/api/v1/saas/register` | `super_admin` | Provision an active clinic workspace and owner account after offline payment confirmation (no public self-signup). Logs `SAAS_CLINIC_REGISTERED` with the `super_admin` actor ID. |
| `GET` | `/api/v1/super-admin/overview` | `super_admin` | Platform MRR, revenue, total clinics, patients, users, and non-cancelled visits. |
| `GET` | `/api/v1/super-admin/clinics` | `super_admin` | List all clinics with live usage counts. |
| `PATCH` | `/api/v1/super-admin/clinics/:id` | `super_admin` | Suspend/activate clinic, change plan, toggle `enabled_features`, extend days (`extend_days`). Reactivating requires `mark_paid: true` (existing `plan_id` cannot bypass payment). `extend_days` alone does not force a new invoice. |
| `GET / POST` | `/api/v1/super-admin/plans` | `super_admin` | List or create subscription plans (enforces core workflow features). |
| `PUT` | `/api/v1/super-admin/plans/:id` | `super_admin` | Update plan limits, price, features, or active state. |
| `GET / POST` | `/api/v1/super-admin/updates` | `super_admin` | List or publish platform release notes. |
| `GET` | `/api/v1/platform-updates/latest` | Clinic user | Latest published platform release note. |

---

## 4. Clinic Profile, Print Templates & Staff

| Method | Endpoint | Access | Notes |
|---|---|---|---|
| `GET` | `/api/v1/clinic/profile` | Clinic user | Clinic branding, fees, print settings, enabled features, `assistant_lab_tests`, `patient_delete_user_ids`, `triage_settings`. |
| `PUT` | `/api/v1/clinic/profile` | `main_doctor` (owner) | Update name, fees (validated non-negative), paper size, `prescription_print_mode` (`system`/`clinic`), `enabled_features`, branding. |
| `GET` | `/api/v1/clinic/usage` | `main_doctor` (owner) | Usage meters (`patients`, `users`, `storage`) and invoices (internal disk paths are stripped). |
| `POST` | `/api/v1/clinic/subscription/upgrade` | `main_doctor` (owner) | Stub returning `503 PAYMENT_PROVIDER_NOT_CONFIGURED`. |
| `GET / POST` | `/api/v1/clinic/staff` | `main_doctor` | List or create staff accounts (transactional `max_users` check, bcrypt cost 12). |
| `PUT` | `/api/v1/clinic/staff/:id` | `main_doctor` | Update role, active status, or password. Reactivation enforces `max_users`; deactivation prunes the user from clinic allow-lists (e.g., patient deletion access). |
| `DELETE` | `/api/v1/clinic/staff/:id` | `main_doctor` | Remove/deactivate staff account. |
| `GET` | `/api/v1/clinic/templates/:kind` | Clinic user | Serve uploaded `logo`, `prescription`, or `report` image with `X-Content-Type-Options: nosniff` and `Cache-Control: no-store`. |
| `PUT` | `/api/v1/clinic/templates/:kind` | `main_doctor` | Upload JPG/PNG/WEBP image (max 12 MB, signature verified). |
| `PUT` | `/api/v1/clinic/templates/:kind/layout` | `main_doctor` | Save normalized field coordinates (`x`, `y`, `width` in `0..100`, `visible`, `show_label`). Prescription layout supports: `logo`, `patient_name`, `patient_code`, `date`, `address`, `p`, `a`, `e`, `male_children`, `female_children`, `ld`, `lmp`, `labs`, `medical_history`, `ultrasound`, **`previous_ultrasound`**, `medications`. |
| `DELETE` | `/api/v1/clinic/templates/:kind` | `main_doctor` | Delete uploaded template and reset its layout. |
| `PUT` | `/api/v1/clinic/assistant-labs` | `main_doctor` | Customize the clinic's assistant lab test list (canonicalized). |
| `PUT` | `/api/v1/clinic/triage-settings` | `main_doctor` | Configure visible initial-examination fields and receptionist initial-exam access. |
| `PUT` | `/api/v1/clinic/patient-delete-access` | `main_doctor` | Manage allow-list of staff permitted to delete patient records. |

---

## 5. Patients

| Method | Endpoint | Access | Notes |
|---|---|---|---|
| `GET` | `/api/v1/patients` | Clinic user | Search by name, phone, or code (`?search=&page=&limit=`). Safely ignores duplicate/array query params. |
| `GET` | `/api/v1/patients/:id` | Clinic user | Patient profile. Non-numeric IDs return `422`. Sensitive fields (`national_id`, `secondary_phone`, emergency contact) are stripped for `assistant_doctor`. |
| `POST` | `/api/v1/patients` | `receptionist`, `main_doctor` | Register patient (`full_name`, `phone`, optional `address`, `secondary_phone`, `national_id`, emergency contacts). Rejects `age` and `date_of_birth` (`400`) — age/DOB is recorded during initial examination. |
| `PUT` | `/api/v1/patients/:id` | Clinic user (field-restricted) | Update allowed fields. Assistants/receptionists attempting to write restricted fields receive `403`. |
| `DELETE` | `/api/v1/patients/:id` | `main_doctor` or allow-listed staff | Permanently deletes patient record and cascades attachments cleanup. |
| `GET` | `/api/v1/patients/:id/visits` | `assistant_doctor`, `main_doctor` | Complete EMR timeline with consultations, `obgyn_data`, batched prescription items, and attachments. Receptionists receive `403`. |

---

## 6. Appointments & Visits (Triage)

| Method | Endpoint | Access | Notes |
|---|---|---|---|
| `GET` | `/api/v1/appointments` | Clinic user | List appointments with optional `date` (`YYYY-MM-DD`) and `status` filters. |
| `GET` | `/api/v1/appointments/today` | Clinic user | Today's appointments in clinic timezone. |
| `GET` | `/api/v1/appointments/queue` | Clinic user | Active waiting queue. |
| `POST` | `/api/v1/appointments` | `receptionist`, `main_doctor` | Book appointment (`patient_id`, `visit_type`, strict `YYYY-MM-DD` `appointment_date`, `appointment_time`, `service_fee`). |
| `POST` | `/api/v1/appointments/:id/ensure-visit` | `receptionist`, `main_doctor`, `assistant_doctor` | Idempotently return or create the visit for a checked-in appointment. |
| `PUT` | `/api/v1/appointments/:id/visit-type` | `receptionist`, `assistant_doctor`, `main_doctor` | Update visit type. |
| `PUT` | `/api/v1/appointments/:id/status` | `receptionist`, `main_doctor` | Transactional `WHERE status = ?` state transitions (invalid jumps return `422`). |
| `DELETE` | `/api/v1/appointments/:id` | `receptionist`, `main_doctor` | Cancel an appointment. |
| `GET` | `/api/v1/visits/queue/triage` | `assistant_doctor`, `main_doctor` | Visits waiting for or in initial examination. |
| `GET` | `/api/v1/visits/queue/doctor` | `main_doctor` | Visits in `ready_for_doctor` or `in_consultation`. |
| `GET` | `/api/v1/visits/queue/today` | `assistant_doctor`, `main_doctor`, `receptionist` | Today's shared queue (when reception initial-exam view is enabled). |
| `GET` | `/api/v1/visits/:id` | `assistant_doctor`, `main_doctor`, `receptionist` | Visit details (clinical consultation & attachments excluded for receptionists). |
| `POST` | `/api/v1/visits/:id/triage-lock` | `assistant_doctor`, `main_doctor`, `receptionist` | Acquire or renew exclusive initial-exam lock lease (`lock_token`). Concurrent lock by another token returns `409`. |
| `DELETE` | `/api/v1/visits/:id/triage-lock` | Lock owner / `main_doctor` | Release triage lock lease. |
| `PUT` | `/api/v1/visits/:id/triage` | `assistant_doctor`, `main_doctor`, `receptionist` | Save vitals, GPLA history, `lmp_date` (UTC DST-safe EDD/GA), `last_delivery_*`, `patient_age`/`patient_date_of_birth`, `triage_notes` (max 4000 chars), `hsg_notes`, `lap_notes`, `requested_labs`, `lab_results` (canonicalized; `Blood Group` validated against `A+`, `A-`, `B+`, `B-`, `AB+`, `AB-`, `O+`, `O-` even when sent as `blood group`), `lab_result_dates`, and `mark_ready: true`. |

---

## 7. Consultations, Prescriptions, Drugs & Templates

| Method | Endpoint | Access | Notes |
|---|---|---|---|
| `POST` | `/api/v1/consultations` | `main_doctor` | Start consultation for a `ready_for_doctor` (or active) visit. |
| `GET` | `/api/v1/consultations/:id` | `main_doctor` | Retrieve consultation with batched prescriptions. |
| `PUT` | `/api/v1/consultations/:id` | `main_doctor` | Save `diagnosis`, `clinical_notes`, `ultrasound_report`, `operative_notes`, `follow_up_*`, `hsg_notes`, `lap_notes`, and structured `obgyn_data`. Completed consultations reject edits with `422`. |
| `POST` | `/api/v1/consultations/:id/complete` | `main_doctor` | Transactional completion of consultation, visit, and appointment. |
| `GET / POST` | `/api/v1/prescriptions/templates` | `main_doctor` | List or create reusable prescription templates. |
| `PUT / DELETE` | `/api/v1/prescriptions/templates/:id` | `main_doctor` | Update or delete prescription template. |
| `POST` | `/api/v1/prescriptions` | `main_doctor` | Create patient prescription (verifies drug ownership/accessibility in batch). |
| `GET` | `/api/v1/prescriptions/patient/:patientId` | `main_doctor` | List patient's prescriptions. |
| `GET / PUT` | `/api/v1/prescriptions/:id` | `main_doctor` | Read or update prescription (items loaded in a single batched query). |
| `PUT` | `/api/v1/prescriptions/:id/mark-printed` | `main_doctor` | Record print timestamp. |
| `GET` | `/api/v1/drugs` | `main_doctor` | Search global (`22,757+` Egyptian catalog + `49` starter) and clinic custom drugs via SQLite `FTS5` prefix search (`?search=`), with safe escaping and `LIKE` fallback. |
| `GET` | `/api/v1/drugs/favorites` | `main_doctor` | Clinic favorite drugs. |
| `GET` | `/api/v1/drugs/categories` | `main_doctor` | Distinct drug categories. |
| `POST / POST /bulk` | `/api/v1/drugs`, `/api/v1/drugs/bulk` | `main_doctor` | Add custom clinic drug(s). Automatically synced to `drugs_fts` triggers. |
| `PUT` | `/api/v1/drugs/:id` | `main_doctor` | Update custom clinic drug. |
| `PUT` | `/api/v1/drugs/:id/regimen` | `main_doctor` | Save default Arabic dosage/frequency/duration/instructions for the clinic. |
| `PUT` | `/api/v1/drugs/:id/favorite` | `main_doctor` | Toggle clinic favorite flag. |
| `GET` | `/api/v1/drugs/:id/alternatives` | `main_doctor` | List catalog alternatives sharing the same active ingredient (`generic_name`). |
| `GET` | `/api/v1/templates`, `/hidden`, `/:id` | `main_doctor` | List clinical & report templates (global + clinic-owned) and hidden global templates. |
| `POST` | `/api/v1/templates`, `/:id/copy`, `/:id/hide`, `/:id/restore` | `main_doctor` | Create custom template, copy/hide/restore global template. |
| `PUT / DELETE` | `/api/v1/templates/:id` | `main_doctor` | Update (validates non-empty `title` and valid `category`) or delete clinic-owned template. |

---

## 8. Uploads (Ultrasound & Documents)

| Method | Endpoint | Access | Notes |
|---|---|---|---|
| `POST` | `/api/v1/uploads/ultrasound` | `assistant_doctor`, `main_doctor` | `multipart/form-data`, max `20 MB`. Allowed: JPEG, PNG, WEBP, BMP, TIFF, PDF. Validates **magic-byte signature** (returns `415` on mismatch), writes to `.tmp`, then renames using canonical MIME extension (disguised extensions like `evil.php` become `.png`). Enforces storage quota. |
| `GET` | `/api/v1/uploads/:id` | `assistant_doctor`, `main_doctor` | Streams file with `X-Content-Type-Options: nosniff`, `dotfiles: 'deny'`, and RFC 5987 `filename*`. PDFs are always served with `Content-Disposition: attachment`. |
| `DELETE` | `/api/v1/uploads/:id` | Owner uploader / `main_doctor` | Removes DB record first, then deletes file from disk. |

---

## 9. Financial & Activity

All financial arithmetic uses integer minor units (`server/src/utils/money.js`) to eliminate floating-point drift. All dates default to `CLINIC_TIMEZONE` (`Africa/Cairo`).

| Method | Endpoint | Access | Notes |
|---|---|---|---|
| `GET` | `/api/v1/financial/refundable/:patientId` | `receptionist`, `main_doctor` | Payments with remaining refundable balance. |
| `POST` | `/api/v1/financial/record` | `receptionist`, `main_doctor` | Record payment (`patient_id`, `service_type`, `amount`, `payment_method`, optional `appointment_id`/`visit_id`) or refund (`is_refund: true`, `refund_of_id`, `refund_amount`, `refund_reason`). Rejects cancelled appointments, mismatched visit/appointment pairs, overpayments, and over-refunds (`422`). |
| `GET` | `/api/v1/financial/report/daily?date=YYYY-MM-DD` | `receptionist`, `main_doctor` | Daily collections, refunds, and transactions. |
| `GET` | `/api/v1/financial/report/weekly?date=YYYY-MM-DD` | `receptionist`, `main_doctor` | Weekly revenue summary. |
| `GET` | `/api/v1/financial/report/monthly?month=YYYY-MM` | `receptionist`, `main_doctor` | Monthly summary, service breakdown, and weekly totals. |
| `GET` | `/api/v1/financial/report/shift-end?date=YYYY-MM-DD` | `receptionist`, `main_doctor` | Drawer reconciliation (`cash_collected`, `card_collected`, `insurance_collected`, `cash_refunds`, `net_cash_in_drawer`), visit counts, and transactions. |
| `GET` | `/api/v1/activity/mine?date=YYYY-MM-DD` | Clinic user | Authenticated user's audit activity for the given clinic day. |
| `GET` | `/api/v1/activity/daily-summary?date=YYYY-MM-DD` | `main_doctor` (`daily_summary` feature) | Clinic-wide daily counts (registered patients, appointments, checked-in, triage completed, consultations completed, prescriptions, follow-ups, payments, refunds). |
