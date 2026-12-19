# Ob/Gyn Cloud — Multi-Tenant SaaS Architecture & Guide

## 1. SaaS Architecture Overview

The system has been upgraded from a single-clinic LAN application to a **Multi-Tenant SaaS Platform**:

- **Tenant Isolation (`clinic_id`)**: Every clinical, appointment, financial, and file record is strictly scoped to a `clinic_id`. Cross-tenant access is blocked in both Express route handlers and SQLite `BEFORE INSERT`/`UPDATE` triggers.
- **Per-Clinic Storage Isolation**: Set `UPLOAD_PATH=./uploads` (base folder). Ultrasound scans are stored under `<UPLOAD_PATH>/ultrasounds/clinic_<id>/` and clinic print designs under `<UPLOAD_PATH>/clinic-templates/clinic_<id>/`, gated by per-plan storage quotas.
- **Shared Global Catalog + Tenant Customization**:
  - `drugs`: Global Egyptian Ob/Gyn catalog (`clinic_id IS NULL`) + clinic custom drugs (`clinic_id = X`), with per-clinic favorites (`clinic_drug_favorites`).
  - `templates`: Starter clinical templates (`clinic_id IS NULL`) + clinic custom templates (`clinic_id = X`).
- **Subscription & Quota Enforcement**:
  - Plans (`subscription_plans`): `starter`, `pro`, `enterprise`.
  - Middleware `requireActiveSubscription` blocks write operations when a trial expires or a clinic is suspended (`402 Payment Required`).
  - Middleware `checkPlanLimit('patients' | 'users' | 'storage')` enforces tenant limits.

---

## 2. SaaS API Endpoints

| Endpoint | Method | Access | Purpose |
|---|---|---|---|
| `/api/v1/saas/plans` | `GET` | Public | List active SaaS plans & features |
| `/api/v1/saas/register` | `POST` | `super_admin` | Provision an active clinic workspace & owner account after offline payment confirmation (no public signup / no trial) |
| `/api/v1/clinic/profile` | `GET / PUT` | Clinic / `main_doctor` (owner) | View/update clinic branding, fees, Rx header/footer, print mode & paper size |
| `/api/v1/clinic/usage` | `GET` | `main_doctor` (owner) | Usage meters (`patients`, `users`, `storage`) & invoices (raw disk paths hidden) |
| `/api/v1/clinic/subscription/upgrade` | `POST` | `main_doctor` (owner) | Stub returning `503 PAYMENT_PROVIDER_NOT_CONFIGURED` until payment gateway integration |
| `/api/v1/clinic/staff` | `GET / POST` | `main_doctor` | List & invite staff accounts (transactional `max_users` check) |
| `/api/v1/clinic/staff/:id` | `PUT / DELETE` | `main_doctor` | Edit staff role, active state, or reset password (deactivation prunes allow-lists; reactivation enforces `max_users`) |
| `/api/v1/clinic/templates/:kind` | `GET / PUT / DELETE` | Clinic / `main_doctor` | Serve (`nosniff`, `no-store`), upload, or delete `logo`, `prescription`, or `report` images |
| `/api/v1/clinic/templates/:kind/layout` | `PUT` | `main_doctor` | Save normalized field coordinates (`0..100`), including `previous_ultrasound` on prescriptions |
| `/api/v1/clinic/assistant-labs` | `PUT` | `main_doctor` | Customize canonicalized initial-exam lab tests |
| `/api/v1/clinic/triage-settings` | `PUT` | `main_doctor` | Configure visible initial-exam fields and reception access |
| `/api/v1/clinic/patient-delete-access` | `PUT` | `main_doctor` | Manage allow-list for permanent patient deletion |
| `/api/v1/platform-updates/latest` | `GET` | Clinic user | View latest published platform release note |
| `/api/v1/activity/mine` | `GET` | Clinic user | Authenticated user's daily audit activity |
| `/api/v1/activity/daily-summary` | `GET` | `main_doctor` (`daily_summary`) | Daily clinic-wide operational & financial counts |
| `/api/v1/super-admin/overview` | `GET` | `super_admin` | Platform MRR, total clinics, patients, visits, invoices |
| `/api/v1/super-admin/clinics` | `GET` | `super_admin` | List all tenant clinics with live usage stats |
| `/api/v1/super-admin/clinics/:id` | `PATCH` | `super_admin` | Suspend/activate clinic (`mark_paid: true` required on reactivation), change plan, toggle features, `extend_days` |
| `/api/v1/super-admin/plans` | `GET / POST / PUT /:id` | `super_admin` | Manage subscription plans and required core workflow features |
| `/api/v1/super-admin/updates` | `GET / POST` | `super_admin` | List and publish platform updates |

---

## 3. Development-only Demo Accounts

Demo accounts are not created by default. Set `SEED_DEMO_ACCOUNTS=true` only for a disposable development database. A local platform administrator can be bootstrapped with `SUPER_ADMIN_USERNAME`, `SUPER_ADMIN_EMAIL`, and a 16+ character `SUPER_ADMIN_PASSWORD`; remove the password after startup. Production also requires this explicit bootstrap. Public clinic self-registration is disabled, and only a platform administrator can create clinic workspaces.

| Role | Username | Password | Scope |
|---|---|---|---|
| Platform Super Admin | `superadmin` | `SuperAdmin@123` | Global SaaS (`/admin`) |
| Main Doctor | `doctor` | `doctor123` | Demo Clinic (`demo-clinic`) |
| Assistant Doctor | `assistant` | `assistant123` | Demo Clinic (`demo-clinic`) |
| Receptionist | `reception` | `reception123` | Demo Clinic (`demo-clinic`) |

---

## 4. Production SaaS Deployment Checklist

1. Set `NODE_ENV=production`, a unique random `JWT_SECRET` of at least 32 characters, and exact `CORS_ORIGINS=https://your-domain.com` in `server/.env`. (Only for isolated plain-HTTP LAN deployments, set `COOKIE_SECURE=false` and `ALLOW_LAN_ORIGINS=true`.)
2. Set `TRUST_PROXY=1` (or appropriate hop count) when deploying behind a reverse proxy.
3. On first production startup, set `SUPER_ADMIN_USERNAME`, `SUPER_ADMIN_EMAIL`, and a unique `SUPER_ADMIN_PASSWORD` of at least 16 characters. Remove `SUPER_ADMIN_PASSWORD` after startup. Unchanged demo passwords are disabled automatically.
4. Configure `BACKUP_ENCRYPTION_KEY` for AES-256-GCM encrypted backups and optionally `BACKUP_RETENTION_COUNT` to prune old archives. Keep a copy of the encryption key offline.
5. Set `VITE_API_URL=https://api.your-domain.com` in `client/.env` before running `npm run build`.
6. Persist `server/data/`, `server/uploads/`, and `server/backups/` on durable block storage.
