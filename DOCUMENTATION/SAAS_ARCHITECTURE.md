# Ob/Gyn Cloud — Multi-Tenant SaaS Architecture & Guide

## 1. SaaS Architecture Overview

The system has been upgraded from a single-clinic LAN application to a **Multi-Tenant SaaS Platform**:

- **Tenant Isolation (`clinic_id`)**: Every clinical, appointment, financial, and file record is strictly scoped to a `clinic_id`. Cross-tenant access is blocked in all Express route handlers and SQLite queries.
- **Per-Clinic Storage Isolation**: Ultrasound scans are stored under `uploads/ultrasounds/clinic_<id>/` and gated by per-plan storage quotas.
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
| `/api/v1/saas/register` | `POST` | Public | Self-service clinic onboarding + 14-day Pro trial |
| `/api/v1/clinic/profile` | `GET / PUT` | Clinic / `main_doctor` | View/update clinic branding, fees, Rx header/footer |
| `/api/v1/clinic/usage` | `GET` | `main_doctor` | Usage meters (`patients`, `users`, `storage`) & invoices |
| `/api/v1/clinic/subscription/upgrade` | `POST` | `main_doctor` | Activate/upgrade/renew plan & issue invoice |
| `/api/v1/clinic/staff` | `GET / POST` | `main_doctor` | List & invite staff accounts (enforces `max_users`) |
| `/api/v1/clinic/staff/:id` | `PUT` | `main_doctor` | Edit staff role, active state, or reset password |
| `/api/v1/super-admin/overview` | `GET` | `super_admin` | Platform MRR, total clinics, patients, visits, invoices |
| `/api/v1/super-admin/clinics` | `GET` | `super_admin` | List all tenant clinics with live usage stats |
| `/api/v1/super-admin/clinics/:id` | `PATCH` | `super_admin` | Suspend/activate clinic, change plan, extend days |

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

1. Set `NODE_ENV=production`, a unique random `JWT_SECRET` of at least 32 characters, and `CORS_ORIGINS=https://your-domain.com` in `server/.env`.
2. On first production startup, set `SUPER_ADMIN_USERNAME`, `SUPER_ADMIN_EMAIL`, and a unique `SUPER_ADMIN_PASSWORD` of at least 16 characters. Remove `SUPER_ADMIN_PASSWORD` after startup. Unchanged demo passwords are disabled automatically.
3. Set `VITE_API_URL=https://api.your-domain.com` in `client/.env` before running `npm run build`.
4. Persist `server/data/`, `uploads/`, and `backups/` on durable block storage.
