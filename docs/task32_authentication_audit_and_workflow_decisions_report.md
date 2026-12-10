# Task 32 — Authentication Audit, Complaint Workflow Decisions & Functional Gap Closure Report

**Project:** Campus Resolve Ledger  
**Branch:** `main`  
**Target Database:** `campus_resolve_ledger_crl` (MySQL 8.0.46; `campus_resolve_ledger` untouched)

---

## 1. Initial Audit Findings

1. **Authentication Activity Auditing:**
   - `AuthService` (`backend/src/services/auth.service.js`) did not call `AuditService.logEvent(...)` on login, failed login, or student registration.
   - `AuditService.logEvent` (`backend/src/services/audit.service.js`) used `if (!entityType || !entityId || !action)` which rejected `entityId = 0`, preventing non-enumerating auth-failure events under the existing `audit_logs.entity_id INT UNSIGNED NOT NULL` constraint.
   - Authentication uses stateless HS256 JWTs with no `POST /api/auth/logout` endpoint or server-side session/revocation store, so client-side logout (`sessionStorage.removeItem('crl_access_token')`) is not reliably observable by the backend.
2. **Complaint Verification (`ComplaintVerification.jsx`) vs Resolution Verification (`ResolutionVerification.jsx`):**
   - `ComplaintVerification.jsx` mixes live **Deadline Extension Requests** (`GET /api/extensions`, `POST /api/extensions/:id/approve|reject`) with local-only pre-assignment verification actions (`Forward to HOD`, `Approve Without HOD`, `Request Information`) that only call `updateComplaint(...)` in React state and have no backend endpoints or database statuses.
   - `ResolutionVerification.jsx` accurately reflects that Student-only resolution verification (`POST /api/resolutions/:id/verify`) is the active backend workflow.
3. **Management Forwarding (`AssignComplaints.jsx` & `ManagementDashboard.jsx`):**
   - Canonical backend roles in MySQL `roles` are strictly `Student`, `Staff`, `Department Head`, and `Administrator`.
   - `Management` exists only in frontend routing/UI (`Login.jsx`, `Register.jsx`, `auth-roles.js`, `ManagementDashboard.jsx`, and `AssignComplaints.jsx` `"Forward to Management"`), mutating local React state (`status: 'Escalated to Management'`) with no backend persistence.
   - Meanwhile, a real backend escalation workflow already exists via `GET /api/escalations`, `GET /api/escalations/:id`, `PATCH /api/escalations/:id/acknowledge`, and `PATCH /api/escalations/:id/resolve` for `Administrator` and `Department Head`.

---

## 2. Files Changed & Rationale

| File | Purpose |
|---|---|
| `backend/src/services/audit.service.js` | Updated parameter guard from `!entityId` to `entityId === null \|\| entityId === undefined` so `entityId: 0` is accepted for non-enumerating `auth` events without altering existing `audit_logs` schema. |
| `backend/src/services/auth.service.js` | Added `_safeLogAuthEvent` best-effort wrapper and recorded `login_success`, `login_failed` (`invalid_credentials` and `account_inactive`), and `student_registered` via `AuditService.logEvent` without logging passwords, hashes, tokens, or emails. |
| `backend/src/controllers/auth.controller.js` | Passed `{ ipAddress: req.ip \|\| null }` context to `AuthService.registerStudent` and `AuthService.loginUser`. |
| `backend/tests/auth-audit.test.js` | Added 5 automated tests verifying `login_success`, identical non-enumerating `login_failed` for unknown email vs wrong password, `account_inactive` failure, `student_registered`, sensitive-data exclusion, and audit failure resilience. |

*(No frontend visual/CSS/layout files were modified in Task 32.)*

---

## 3. Authentication Events Implemented

| Event | Trigger | `actor_user_id` | `entity_type` | `entity_id` | `new_values` | Privacy & Security Guarantees |
|---|---|---|---|---|---|---|
| `login_success` | Valid credentials & active account | `user.id` | `'user'` | `user.id` | `{ role }` | Never logs password, `password_hash`, JWT token, or email. |
| `login_failed` (`invalid_credentials`) | Unknown email **or** wrong password | `NULL` | `'auth'` | `0` | `{ reason: 'invalid_credentials' }` | Identical payload for unknown email and wrong password; prevents account enumeration. |
| `login_failed` (`account_inactive`) | Valid credentials on deactivated account (`403`) | `user.id` | `'user'` | `user.id` | `{ reason: 'account_inactive' }` | Records deactivated-account attempt without secrets. |
| `student_registered` | `POST /api/auth/register` succeeds | `newUserId` | `'user'` | `newUserId` | `{ role: 'Student', department_id }` | Never logs password or hash. |
| `logout` | **Not implemented** | — | — | — | — | Stateless JWT; backend cannot reliably observe client `sessionStorage` clear or tab close without introducing a new logout/revocation endpoint. |

---

## 4. Database Changes & Migration Status

- **Schema changes required:** None (`0` new migrations). Existing `audit_logs` table (`entity_id INT UNSIGNED NOT NULL`, `actor_user_id INT UNSIGNED NULL`) supports `entity_type = 'auth'`, `entity_id = 0` directly under `crl_app` DML-only privileges.
- **Database verified:** `campus_resolve_ledger_crl` (`DB_MIGRATOR_USER` not needed; `campus_resolve_ledger` untouched).

---

## 5. Verification & Test Results

Executed after all Task 32 edits:

1. **Targeted Auth & Audit Tests (`cd backend; node --test tests/auth-audit.test.js tests/auth-service.test.js`):**
   - **13 passed, 0 failed, 0 skipped** across 5 suites.
2. **Full Backend Test Suite (`cd backend; npm test`):**
   - **461 passed, 0 failed, 0 skipped** across **94 suites** (exit code `0`).
3. **Frontend Test Suite (`cd frontend; node --test tests/*.test.js`):**
   - **109 passed, 0 failed, 0 skipped** across **41 suites** (exit code `0`).
4. **Frontend Production Build (`cd frontend; npm run build`):**
   - **Succeeded** in `3.90s` (exit code `0`).

---

## 6. Complaint Verification Decision Matrix (**NEEDS BUSINESS DECISION — NOT IMPLEMENTED**)

### Current State of `ComplaintVerification.jsx` Actions
- **`Forward to HOD`:** Updates local React state to `'Pending HOD Verification'` (no backend endpoint or DB status).
- **`Approve Without HOD`:** Updates local React state to `'Approved – Awaiting Assignment'` (no backend endpoint or DB status).
- **`Request Information`:** Updates local React state to `'Information Requested'` (no backend endpoint or DB status).
- **`Reject`:** Updates local React state to `'Rejected'` (backend `PATCH /api/complaints/:id/status` supports `rejected`, but `ComplaintVerification.jsx` does not call it).

### Options for Project Owner Approval

| Option | Description | Backend / DB Impact | Role Authorization | Conflict / Duplication with Assignment |
|---|---|---|---|---|
| **Option A (Recommended): Simplify to Match Active Lifecycle** | Remove local-only `Forward to HOD`, `Approve Without HOD`, and `Request Information` buttons; keep **Deadline Extension Requests** in this tab and wire `Reject` (if needed) to `PATCH /api/complaints/:id/status`. | Zero schema or lifecycle changes. | `Administrator` (and `Department Head` for dept extensions). | Eliminates conflict with `AssignComplaints.jsx` (`POST /api/complaints/:id/assign`), which already accepts `submitted` complaints directly. |
| **Option B: Add Formal Pre-Assignment Triage Gate** | Add DB statuses (`pending_hod_review`, `approved_for_assignment`, `info_requested`) + `POST /api/complaints/:id/verify` & HOD triage endpoint. | New migration (`ALTER TABLE complaints MODIFY status ENUM(...)`), new service/routes/tests, and update `assignComplaint` precondition. | `Administrator` triages `submitted`; `Department Head` reviews dept-forwarded items. | Adds an extra mandatory step before `AssignComplaints.jsx` can assign Staff. |
| **Option C: Keep Resolution Verification Student-Only (Unchanged)** | Preserve `POST /api/resolutions/:id/verify` as Student-only acceptance/dispute. | None. | `Student` (submitter only). | No conflict. |

---

## 7. Management Forwarding Decision Matrix (**NEEDS BUSINESS DECISION — NOT IMPLEMENTED**)

### Current Findings
- `Management` is **not** a canonical role in MySQL `roles` (`Student`, `Staff`, `Department Head`, `Administrator`).
- `AssignComplaints.jsx` `"Forward to Management"` only sets local React state (`Escalated to Management`) and `ManagementDashboard.jsx` displays `DEMO-001..DEMO-006` + local context updates.
- An institutional escalation workflow **already exists** in `backend/src/routes/escalation.routes.js` (`GET /api/escalations`, `PATCH /api/escalations/:id/acknowledge`, `PATCH /api/escalations/:id/resolve`) for `Administrator` and `Department Head`.

### Options for Project Owner Approval

| Option | Description | Impact & Consequences |
|---|---|---|
| **Option 1 (Recommended): Remove Unsupported `Management` Action & Portal** | Remove `"Forward to Management"` from `AssignComplaints.jsx` and retire `/management-dashboard` / `Management` option from `Login.jsx` & `Register.jsx` so UI matches the 4 canonical roles. | Eliminates misleading local-only state and fake `DEMO-*` records; zero backend changes. |
| **Option 2: Map Escalation UI to Existing `/api/escalations`** | Replace local Management forwarding with the existing `Administrator` + `Department Head` escalation monitoring/acknowledge/resolve workflow. | Reuses real backend `escalations` table and endpoints; no new role required. |
| **Option 3: Introduce `Management` as a 5th Canonical Role** | Add `'Management'` to `roles` table, update RBAC middleware, complaint assignment/escalation endpoints, and wire `ManagementDashboard.jsx` to live APIs. | Largest scope: requires DB migration, RBAC audit across all routes, and new backend/frontend test suites. |

---

## 8. Four-Role Functional Consistency Audit

| Role | Feature | Classification | Evidence / Notes |
|---|---|---|---|
| **Student** | Login & profile identity | **Fully implemented and backend connected** | `POST /api/auth/login`, `GET /api/auth/me`, `MyProfile.jsx`, dynamic `StudentDashboard.jsx`. |
| **Student** | Submit complaint | **Fully implemented and backend connected** | `POST /api/complaints` with live `GET /api/categories`. |
| **Student** | View complaint status & history | **Fully implemented and backend connected** | `GET /api/complaints`, `GET /api/complaints/:id`, `MyComplaints.jsx`, `ComplaintHistory.jsx`. |
| **Student** | View commitment & deadline | **Fully implemented and backend connected** | `GET /api/complaints/:id/commitments` in `IssueDetails.jsx`. |
| **Student** | Verify or dispute resolution | **Fully implemented and backend connected** | `POST /api/resolutions/:id/verify` + evidence download. |
| **Student** | Notifications | **Fully implemented and backend connected** | `GET /api/notifications`, unread count, mark read/all read. |
| **Staff** | View assigned complaints | **Fully implemented and backend connected** | `GET /api/complaints` scoped to assigned Staff. |
| **Staff** | Create commitment | **Fully implemented and backend connected** | `POST /api/complaints/:id/commitments` & `PATCH /api/commitments/:id/status`. |
| **Staff** | Request extension | **Fully implemented and backend connected** | `POST /api/commitments/:id/extensions` & `GET /api/commitments/:id/extensions`. |
| **Staff** | Submit resolution & evidence | **Fully implemented and backend connected** | `POST /api/complaints/:id/resolutions` with magic-byte validated uploads. |
| **Staff** | View history & notifications | **Fully implemented and backend connected** | `IssueDetails.jsx` + `FacultyNotifications.jsx`. |
| **Department Head** | View department complaints | **Fully implemented and backend connected** | `GET /api/complaints` + `GET /api/complaints/:id` in `HODDashboard.jsx`. |
| **Department Head** | Assign complaints to Staff | **Partially implemented** | Backend `POST /api/complaints/:id/assign` allows `Department Head` for own department, but assignment UI lives in Admin `AssignComplaints.jsx`; HOD dashboard has local-only `Pending Verification` tab. |
| **Department Head** | Review extension requests | **Fully implemented and backend connected** | `GET /api/extensions`, `POST /api/extensions/:id/approve\|reject`. |
| **Department Head** | Monitor commitments & escalations | **Partially implemented** | Commitments visible in complaint details; backend `GET /api/escalations` exists but HOD UI does not yet expose an escalation queue tab. |
| **Department Head** | View analytics & notifications | **Fully implemented and backend connected** | `GET /api/analytics/hod` & `GET /api/notifications`. |
| **Administrator** | Manage users, departments & categories | **Partially implemented** | Users (`GET/PATCH /api/users`) & Departments (`GET/POST/PATCH /api/departments`) are live; no `POST /api/users` or password reset, and no dedicated Admin category CRUD UI. |
| **Administrator** | View system-wide complaints & analytics | **Fully implemented and backend connected** | `AllComplaints.jsx`, `GET /api/analytics/admin`, `ReportsAnalytics.jsx`. |
| **Administrator** | Monitor escalation & audit activity | **Partially implemented** | Backend `GET /api/escalations` and `audit_logs` exist; no dedicated Admin audit-log viewer UI, and pre-assignment verification / Management forwarding in `ComplaintVerification.jsx` & `AssignComplaints.jsx` are **Blocked by a business decision** / **Frontend-only/local state**. |
| **Administrator** | Access administrative controls | **Partially implemented** | Role-guarded `/admin-dashboard` and `AdminSettings` (settings state is frontend-only). |

---

## 9. Remaining Blockers & Decisions Required

1. **Decision 1 (Stage C):** Choose Option A, B, or C for `ComplaintVerification.jsx` (`Forward to HOD`, `Approve Without HOD`, `Request Information`).
2. **Decision 2 (Stage D):** Choose Option 1, 2, or 3 for `"Forward to Management"` in `AssignComplaints.jsx` and `ManagementDashboard.jsx`.
3. **Optional Follow-up (Non-blocking):** Confirm whether `POST /api/auth/logout` + token revocation or an Admin `audit_logs` viewer UI is desired in a future task.

---

## 10. Git Status Confirmation

`git status --short` on branch `main` (no commit, merge, or push performed):
- Modified: `README.md`, `backend/src/controllers/auth.controller.js`, `backend/src/services/audit.service.js`, `backend/src/services/auth.service.js`, `frontend/src/context/ComplaintContext.jsx`, `frontend/src/pages/AdminDashboard.jsx`, `frontend/src/pages/FacultyDashboard.jsx`, `frontend/src/pages/HODDashboard.jsx`, `frontend/src/pages/StudentDashboard.jsx`
- Untracked: `backend/tests/auth-audit.test.js`, `docs/task31_functional_corrections_and_onboarding_report.md`, `docs/task32_authentication_audit_and_workflow_decisions_report.md`, `frontend/src/utils/user-display.js`, `frontend/tests/user-display.test.js`
