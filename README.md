# Campus Resolve Ledger (CRL)

An institutional grievance, commitment-tracking, and resolution-verification platform built for colleges and universities. Campus Resolve Ledger enforces accountable complaint lifecycles—from student submission and department assignment through formal staff commitments, deadline extensions, evidence-backed resolutions, automated reminders/escalations, and student-owned closure verification.

---

## A. Project Overview

### Problem Statement
Campus issue tracking often breaks down when complaints are handled informally: deadlines slip silently, accountability is lost during staff reassignments, and issues are marked "resolved" without student confirmation or verifiable evidence.

### Objectives & Main Capabilities
- **Accountable Lifecycle:** Enforces strict status transitions and prevents staff/HOD/admin from closing complaints without student verification.
- **Formal Commitments & Immutable Original Deadlines:** Tracks required actions, expected outcomes, and preserves `original_deadline` at the database trigger level even when extensions are approved.
- **Role-Based Dashboards:** Dedicated portals for **Students**, **Faculty/Staff**, **Department Heads (HOD)**, and **Administrators**.
- **Automated Reminders & Multi-Level Escalations:** Background scheduler protected by a MySQL advisory lock (`GET_LOCK`) with deduplication.
- **Evidence Security:** Magic-byte verified file uploads stored outside the web root and streamed only to authorized users.

---

## B. Verified Features

- **Student Complaint Submission & Tracking:** Priority scoring, unique `complaint_code` generation, category/department routing, and live status tracking.
- **HOD/Admin Assignment & Reassignment:** Full `complaint_assignments` history preserving prior assignees (`unassigned_at` timestamps) and notifications to outgoing/incoming staff.
- **Formal Commitments & Deadline Management:** Staff-created commitments with `active`, `fulfilled`, `overdue`, and `cancelled` states (fulfilling a commitment does **not** auto-close the complaint).
- **Deadline Extension Requests & 4-Eyes Review:** Staff request extensions; HOD/Admin approve or reject with mandatory remarks (`requested_by !== approved_by`).
- **Resolution Submission & Evidence Upload:** Staff submit resolution descriptions with up to 5 verified files (JPEG, PNG, WebP, PDF; max 10 MB each).
- **Student Resolution Verification & Dispute/Reopen:** Owning student accepts (`closed`) or disputes with >= 15-char remarks (`reopened`), preserving full history.
- **In-App Notifications & Audit Logs:** Transactional notifications and append-only `audit_logs` + `complaint_status_history`.
- **Automated Reminders & Escalations:** R1 (approaching deadline), R2 (pending extension), R3 (pending verification), Level-1 HOD escalation, Level-2 Admin escalation, and HOD/Admin acknowledgement/resolution.
- **Analytics, Department, Category & User Management:** Role-scoped analytics (`/api/analytics/*`) and Admin management portals.

---

## C. User Roles & Permissions

| Role | Permitted Actions | Restrictions |
| :--- | :--- | :--- |
| **Student** | Public registration; submit complaints; view own complaints & history; receive notifications; accept or dispute (`Reopen Issue`) submitted resolutions; view student analytics & read-only profile. | Cannot view other students' complaints (`404`); cannot assign complaints, create commitments, request/approve extensions, or submit resolutions. |
| **Faculty / Staff** | View actively assigned complaints; transition `assigned/reopened → in_progress`; create commitments; request deadline extensions; submit resolutions with evidence; view staff analytics & read-only profile. | Cannot view unassigned complaints; cannot directly close/resolve complaints; cannot approve own extensions; cannot cancel commitments; cannot access `/api/escalations`. |
| **Department Head (HOD)** | View department-scoped complaints; assign/reassign staff within own department; approve/reject department extension requests; acknowledge/resolve department escalations; view department analytics. | Strictly scoped to `user.department_id`; cannot access other departments; cannot verify student resolutions (`Student`-only). |
| **Administrator** | Global complaint visibility; assign/reassign across departments; manage users (`GET/PATCH /api/users`), departments, and categories; review escalations; view global analytics. | Cannot bypass student resolution verification to directly close complaints; cannot create non-student users via public registration. |

---

## D. Complete Complaint Lifecycle

```text
Student submits complaint (submitted)
  → HOD / Admin reviews & assigns staff (assigned)
  → Staff creates formal commitment (active, original_deadline locked)
  → [Optional] Staff requests deadline extension → HOD / Admin approves or rejects
  → Staff handles complaint (in_progress) & submits resolution + evidence (awaiting_verification)
  → Owning Student verifies:
      ├── Accepted → Complaint closed (closed, terminal)
      └── Disputed → Complaint reopened (reopened) for further staff action
```

- **Notifications:** Dispatched transactionally on submission, assignment/reassignment, status updates, commitment creation/fulfillment, extension requests/reviews, resolution submission/verification, and reminders/escalations.
- **Audit History:** Every state transition writes to `complaint_status_history` and `audit_logs`.

---

## E. Technology Stack

| Layer | Technologies & Versions (from `package.json`) |
| :--- | :--- |
| **Frontend** | React `19.3.1`, React Router DOM `7.18.5`, Lucide React `1.71.0`, Vite `8.3.6` |
| **Backend** | Node.js (ESM), Express `5.3.0`, Zod `4.6.7`, Multer `2.5.0` |
| **Database** | MySQL `8.0.46` (InnoDB, `utf8mb4`), `mysql2` `3.24.6` |
| **Auth & Security** | `jsonwebtoken` `9.0.3` (`HS256`), `bcryptjs` `3.0.3`, `helmet` `8.3.0`, `cors` `2.8.6`, `express-rate-limit` `8.7.5` |
| **Testing** | Node.js built-in test runner (`node --test`) |

---

## F. System Architecture

1. **React SPA (`frontend/`)** communicates with the **Express REST API (`backend/src/app.js`)** via `frontend/src/utils/api.js` using `VITE_API_BASE_URL` and `sessionStorage` JWT injection.
2. **Authentication Middleware (`authenticate.js`)** verifies the JWT signature and re-queries MySQL (`users` + `roles`) on every request so deactivated users or role changes take effect immediately.
3. **Services (`backend/src/services/`)** execute multi-step writes inside ACID MySQL transactions with `SELECT ... FOR UPDATE` row locks.
4. **Evidence Storage (`upload.js`)** inspects 16-byte magic headers, renames files to UUIDs, stores them in `RESOLUTION_UPLOAD_DIR`, and serves downloads only through authenticated `/api/resolutions/:id/attachments/:attachmentId`.
5. **Scheduler (`SchedulerService`)** runs periodic ticks guarded by MySQL advisory lock `GET_LOCK('crl_escalation_scheduler', 0)` for multi-instance safety and shuts down gracefully on `SIGTERM`/`SIGINT`.

---

## G. Folder Structure

```text
Campus-Resolve-Ledger/
├── backend/
│   ├── docs/                  # Module & audit documentation
│   ├── migrations/            # Sequential SQL migrations (001–004)
│   ├── scripts/               # Migration guards, audits & seed scripts
│   ├── src/
│   │   ├── config/            # MySQL pool & escalation policy config
│   │   ├── controllers/       # Express route handlers
│   │   ├── middleware/        # Auth, RBAC, upload magic-bytes, error handler
│   │   ├── routes/            # REST API route definitions
│   │   ├── services/          # Transactional business logic & scheduler
│   │   ├── utils/             # JWT, password, Zod schemas, audit cleanup
│   │   ├── app.js             # Express app wiring
│   │   └── server.js          # HTTP server & scheduler lifecycle
│   ├── tests/                 # Backend unit, integration & E2E suites
│   ├── uploads/resolutions/   # Private evidence storage (gitignored)
│   ├── .env.example
│   └── package.json
├── docs/                      # Deployment, operations, backup & release reports
├── frontend/
│   ├── src/
│   │   ├── components/        # ProtectedRoute & shared issue components
│   │   ├── context/           # AuthContext & ComplaintContext
│   │   ├── pages/             # Role dashboards & portal pages
│   │   ├── utils/             # API client, normalizers & helpers
│   │   └── App.jsx            # Router & role-guarded routes
│   ├── tests/                 # Frontend unit & integration tests
│   ├── .env.example
│   ├── vite.config.js
│   └── package.json
├── .gitignore
└── README.md
```

---

## H. Database

- **Database Name:** `campus_resolve_ledger_crl`
- **Required MySQL Version:** MySQL `8.0+` (verified on `8.0.46`, InnoDB, `utf8mb4`)
- **Core Tables (17):** `roles`, `departments`, `users`, `categories`, `complaints`, `complaint_assignments`, `complaint_status_history`, `commitments`, `deadline_extensions`, `resolutions`, `resolution_verifications`, `attachments`, `notifications`, `audit_logs`, `escalations`, `reminder_dispatches`, `duplicate_reviews`.
- **Migrations (`backend/migrations/`, execute in strict order):**
  1. `001_initial_schema.sql`
  2. `002_seed_reference_data.sql`
  3. `003_add_student_identifier_unique.sql`
  4. `004_escalation_and_reminders.sql`
- **Account Separation:**
  - `crl_app`: Runtime DML-only account (`SELECT, INSERT, UPDATE, DELETE` on `campus_resolve_ledger_crl.*`). Never grant DDL privileges.
  - `crl_migrator`: Privileged DDL/DML account used **only** for CLI migrations (`apply_migration_004.js`).
- **Safety Warning:** Never run reset/drop/truncate scripts against live institutional data, and never bypass `verify_migration_004.js`.

---

## I. Environment Variables

### Backend (`backend/.env` — Runtime)
| Variable | Required | Phase | Purpose | Example Placeholder |
| :--- | :--- | :--- | :--- | :--- |
| `PORT` | Optional (`5000`) | Runtime | Express HTTP port | `5000` |
| `NODE_ENV` | Optional (`development`) | Runtime | Runtime mode (`production` in prod) | `development` |
| `DB_HOST` | **Required** | Runtime | MySQL host | `localhost` |
| `DB_PORT` | Optional (`3306`) | Runtime | MySQL port | `3306` |
| `DB_USER` | **Required** | Runtime | Runtime DML DB user | `crl_app` |
| `DB_PASSWORD` | **Required** | Runtime | Runtime DB password | `your_database_password_here` |
| `DB_NAME` | **Required** | Runtime | MySQL schema name | `campus_resolve_ledger_crl` |
| `DB_CONNECTION_LIMIT` | Optional (`10`) | Runtime | Connection pool limit | `10` |
| `JWT_SECRET` | **Required** | Runtime | HS256 secret (`>= 32` chars) | `replace_with_32_plus_char_secret` |
| `JWT_EXPIRES_IN` | Optional (`1d`) | Runtime | JWT token TTL | `1d` |
| `CLIENT_URL` | Optional (`http://localhost:5173`) | Runtime | Allowed CORS origin | `http://localhost:5173` |
| `RESOLUTION_UPLOAD_DIR` | Optional (`backend/uploads/resolutions`) | Runtime | Evidence upload directory | `/var/data/crl/uploads` |
| `SCHEDULER_INTERVAL_MS` | Optional (`60000`) | Runtime | Scheduler interval (`>= 1000` ms) | `60000` |
| `REMINDER_DEADLINE_HOURS` | Optional (`24`) | Runtime | R1 reminder window (hours) | `24` |
| `REMINDER_EXTENSION_HOURS` | Optional (`24`) | Runtime | R2 reminder window (hours) | `24` |
| `REMINDER_VERIFICATION_HOURS` | Optional (`48`) | Runtime | R3 reminder window (hours) | `48` |
| `ESCALATION_LEVEL2_HOURS` | Optional (`24`) | Runtime | Level-2 escalation delay (hours) | `24` |
| `DISABLE_SCHEDULER` | Optional (`false`) | Runtime | Disable scheduler ticks | `false` |

### CLI Migration / Verification Variables (Not for runtime `crl_app` process)
`DB_MIGRATOR_USER`, `DB_MIGRATOR_PASSWORD`, `VERIFY_DB_USER`, `VERIFY_DB_PASSWORD`.

### Frontend (`frontend/.env` — Build-time)
| Variable | Required | Phase | Purpose | Example Placeholder |
| :--- | :--- | :--- | :--- | :--- |
| `VITE_API_BASE_URL` | Optional in dev (`http://localhost:5000/api`) | **Build-time** | Backend `/api` base URL | `http://localhost:5000/api` |

---

## J. Beginner-Friendly Setup & Everyday Execution (Windows PowerShell)

### 1. Prerequisites
- Node.js v20+ LTS and npm
- MySQL 8.0+ Server running locally
- Git

### 2. One-Time Setup
```powershell
# 1. Clone the repository
git clone https://github.com/amulya-codes27/Campus-Resolve-Ledger.git
cd Campus-Resolve-Ledger

# 2. Install backend dependencies
cd backend
npm install
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
# Generate a 64-char hex secret for JWT_SECRET:
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
# Edit backend\.env with your local DB_USER, DB_PASSWORD, DB_NAME=campus_resolve_ledger_crl, and the generated JWT_SECRET

# 3. Install frontend dependencies
cd ..\frontend
npm install
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
# Edit frontend\.env if your backend runs on a non-default URL
```

### 3. Database Preparation & Migrations
1. Create `campus_resolve_ledger_crl` in MySQL 8.0 (`utf8mb4` / `utf8mb4_unicode_ci`) and provision `crl_migrator` (DDL+DML) and `crl_app` (DML-only).
2. Apply `backend/migrations/001_initial_schema.sql`, `002_seed_reference_data.sql`, and `003_add_student_identifier_unique.sql` using `crl_migrator`.
3. Check and apply Migration 004 safely:
```powershell
cd backend
node scripts/verify_migration_004.js --preflight
# If status is clean_unapplied:
node scripts/apply_migration_004.js
node scripts/verify_migration_004.js --postflight
```

### 4. Everyday Execution (Two Separate PowerShell Terminals)

**Terminal 1 — Backend:**
```powershell
cd "Campus-Resolve-Ledger\backend"
npm start
```
*(API runs at `http://localhost:5000`, health check at `http://localhost:5000/api/health`.)*

**Terminal 2 — Frontend:**
```powershell
cd "Campus-Resolve-Ledger\frontend"
npm run dev
```
*(UI runs at `http://localhost:5173`.)*

---

## K. Testing & Production Build Commands

```powershell
# Backend test suite (run in backend/)
cd "Campus-Resolve-Ledger\backend"
npm test

# Frontend unit & integration tests (run in frontend/)
cd "Campus-Resolve-Ledger\frontend"
node --test tests/*.test.js

# Frontend production build (run in frontend/)
cd "Campus-Resolve-Ledger\frontend"
npm run build

# Database migration postflight verification (run in backend/)
cd "Campus-Resolve-Ledger\backend"
node scripts/verify_migration_004.js --postflight
```

---

## L. API Overview

| Prefix | Endpoints | Purpose |
| :--- | :--- | :--- |
| `/api/health` | `GET /` | Service health check |
| `/api/auth` | `POST /register`, `POST /login`, `GET /me` | Student registration, login, live profile |
| `/api/complaints` | `POST /`, `GET /`, `GET /:id`, `POST /:id/assign`, `PATCH /:id/status` | Complaint lifecycle & assignment |
| `/api/complaints` | `POST /:id/commitments`, `GET /:id/commitments`, `POST /:id/resolutions`, `GET /:id/resolutions` | Complaint commitments & resolutions |
| `/api/commitments` | `GET /:id`, `PATCH /:id/status`, `POST /:id/extensions`, `GET /:id/extensions` | Commitment status & extension requests |
| `/api/extensions` | `GET /`, `GET /:id`, `POST /:id/approve`, `POST /:id/reject` | HOD/Admin extension review queue |
| `/api/resolutions` | `GET /:id`, `GET /:id/attachments/:attachmentId`, `POST /:id/verify` | Evidence download & Student verification |
| `/api/notifications` | `GET /`, `GET /unread-count`, `PATCH /mark-all-read`, `PATCH /:id/read` | In-app notifications |
| `/api/escalations` | `GET /`, `GET /:id`, `PATCH /:id/acknowledge`, `PATCH /:id/resolve` | HOD/Admin escalation management |
| `/api/analytics` | `GET /student`, `GET /staff`, `GET /hod`, `GET /admin` | Role-scoped analytics |
| `/api/users` | `GET /`, `GET /:id`, `PATCH /:id`, `PATCH /:id/status`, `PATCH /:id/department` | Admin user management |
| `/api/departments` | `GET /`, `POST /`, `PATCH /:id`, `PATCH /:id/status` | Department management |
| `/api/categories` | `GET /`, `POST /`, `PATCH /:id`, `PATCH /:id/status` | Category management |
| `/api/staff` | `GET /` | Department staff directory for assignment |

---

## M. Scheduler & Escalations

- **Reminders:** `R1` (approaching deadline within `REMINDER_DEADLINE_HOURS`), `R2` (pending extension within `REMINDER_EXTENSION_HOURS`), `R3` (awaiting student verification within `REMINDER_VERIFICATION_HOURS`), deduplicated via `reminder_dispatches`.
- **Escalations:** Overdue active commitments transition to `overdue` and trigger Level-1 escalation to the department's active HOD (fallback to active Admins if no HOD). Open unacknowledged Level-1 escalations escalate to Level-2 (Admin) after `ESCALATION_LEVEL2_HOURS`; `acknowledged` pauses Level-2 escalation.
- **Multi-Instance Safety:** Acquires MySQL `GET_LOCK('crl_escalation_scheduler', 0)` per tick and releases on completion; `gracefulShutdown` drains in-flight ticks on `SIGTERM`/`SIGINT`.

---

## N. Security Controls

- **Authentication & Authorization:** `HS256` JWT (`JWT_SECRET >= 32` chars) paired with live MySQL user/role/active re-validation on every request and role/department middleware.
- **Password & Input Hardening:** `bcryptjs` hashing, strict Zod validation schemas, parameterized `mysql2` SQL queries (`?` placeholders), `1 MB` JSON limit (`413` on overflow), and `express-rate-limit` on auth routes.
- **HTTP & Upload Security:** `helmet`, strict `CLIENT_URL` CORS, stack-trace redaction in `errorHandler`, and 16-byte magic-byte + UUID filename enforcement for private evidence downloads.

---

## O. Development Test Accounts

Designated local E2E test accounts in `campus_resolve_ledger_crl` (seeded by `backend/scripts/seed_task17_4_e2e.js` for local development/testing only; credentials are not published here and may change):
- **Student:** `1bi24cs001@campus.edu`
- **Faculty / Staff:** `staff.e2e@campus.edu`
- **HOD / Department Head:** `hod.e2e@campus.edu`
- **Administrator:** `admin.e2e@campus.edu`

---

## P. Troubleshooting

- **`[Security Error] JWT_SECRET environment variable is missing.` (or `< 32` chars):** Generate a strong key in PowerShell with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` and set `JWT_SECRET=...` inside `backend/.env`.
- **MySQL Connection Error / Missing Env Vars:** Ensure `backend/.env` exists with `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, and `JWT_SECRET` (`>= 32` chars).
- **Port Already in Use (`5000` / `5173`):** Stop existing Node/Vite processes or set `PORT` in `backend/.env` and update `VITE_API_BASE_URL` in `frontend/.env`.
- **CORS Errors:** Ensure `CLIENT_URL` in `backend/.env` matches the exact frontend origin (`http://localhost:5173`).
- **Migration Issues:** Run `node scripts/verify_migration_004.js --preflight` before applying Migration 004; never rerun an already-applied migration.
- **Upload / Download Issues:** Only JPEG, PNG, WebP, and PDF files (<= 10 MB, max 5 files) matching their magic-byte headers are accepted, and downloads require a valid JWT.

---

## Q. Known Limitations & Future Improvements

- **Known Limitations:**
  - Public registration is restricted to `Student`; there is no `POST /api/users` endpoint to create Faculty/HOD/Admin accounts via the UI.
  - No password-reset endpoint is implemented.
  - Student and Staff `My Profile` views are read-only (no self-service profile edit endpoint).
  - Production hosting/TLS/automated backup crons are documented in `docs/` (`DEPLOYMENT.md`, `OPERATIONS.md`, `BACKUP_RECOVERY.md`) and await target infrastructure provisioning.
- **Future Phase (Planned, Not Yet Implemented):**
  - 3D frontend visual transformation (Three.js / React Three Fiber) and UI modernization while keeping backend API contracts and business rules intact.

---

## R. Contribution & Safe Development

- Keep business logic in `backend/src/services/` with full ACID transaction boundaries and Zod validation.
- Never commit `.env` files, uploaded evidence (`backend/uploads/resolutions/*`), database dumps, or secrets.
- Run `npm test` (`backend/`) and `node --test tests/*.test.js` + `npm run build` (`frontend/`) before committing.
- Frontend deployment is configured for Vercel (`frontend/` root directory, Vite `dist/` output, SPA rewrites in `frontend/vercel.json`).
