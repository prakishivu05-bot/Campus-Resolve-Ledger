# Role-Wise Login Account Discovery & Testing Audit

**Project:** Campus Resolve Ledger  
**Target Database:** `campus_resolve_ledger_crl` (read-only audit; `campus_resolve_ledger` untouched)  
**Audit Type:** Read-Only Discovery (zero database/file/account modifications)

---

## 1. Database Account Inventory Summary
Read-only `SELECT` across `users`, `roles`, and `departments` in `campus_resolve_ledger_crl` returned **53 total users** (**53 Active**, **0 Inactive**):
- **Administrator:** 4 Active (`0` Inactive)
- **Department Head (HOD):** 18 Active (`0` Inactive)
- **Staff (Faculty):** 16 Active (`0` Inactive)
- **Student:** 15 Active (`0` Inactive)

---

## 2. Role-Wise Login Account Table

### 2.1 Primary E2E Accounts Suitable for Manual Testing (`@campus.edu` — CSE Department)

| Role | Name | Email | Department | Active Status | Login Availability |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Student | Priya Sharma (ID `188`, USN `1BI24CS001`) | `1bi24cs001@campus.edu` | Computer Science & Engineering | Active | Existing E2E account (seeded by `seed_task17_4_e2e.js`) |
| Student | Priya Sharma (ID `184`, USN `1RN23CS001`) | `student.e2e@campus.edu` | Computer Science & Engineering | Active | Existing E2E account |
| Student | Prakhyath S (ID `80`, USN `1BI24CS154`) | `1bi24cs154@campus.edu` | None | Active | Existing registered student |
| Student | ABC (ID `401`, USN `1BI24CS123`) | `1bi24cs123@campus.edu` | None | Active | Existing registered student |
| Faculty / Staff | Prof. Ramesh Rao (ID `185`) | `staff.e2e@campus.edu` | Computer Science & Engineering | Active | Existing E2E account (seeded by `seed_task17_4_e2e.js`) |
| HOD / Department Head | Dr. Anand Kumar (ID `186`) | `hod.e2e@campus.edu` | Computer Science & Engineering | Active | Existing E2E account (seeded by `seed_task17_4_e2e.js`) |
| Administrator | Campus Admin (ID `187`) | `admin.e2e@campus.edu` | N/A | Active | Existing E2E account (seeded by `seed_task17_4_e2e.js`) |

### 2.2 Remaining Historical Test/Audit Accounts in `campus_resolve_ledger_crl`
All 46 remaining accounts are legacy test/audit fixtures (all Active, not intended for manual UI testing):
- **Administrator (3):** IDs `41` (`admin_1795754982882@audit.test`), `46` (`admin_1795755045644@audit.test`), `127` (`admin_1795795563446@audit.test`).
- **Department Head (17):** IDs `40`, `45`, `59`, `62`, `65`, `125`, `126` (`@audit.test`); IDs `90`, `91`, `95`, `96`, `99`, `100`, `103`, `104`, `107`, `108` (`@example.com`).
- **Staff (15):** IDs `37`, `38`, `42`, `43`, `58`, `61`, `64`, `122`, `123`, `124` (`@audit.test`); IDs `89`, `94`, `98`, `102`, `106` (`@example.com`).
- **Student (11):** IDs `39`, `44`, `57`, `60`, `63`, `120`, `121` (`@audit.test`); IDs `88`, `93`, `97`, `101` (`@example.com`).

---

## 3. Authentication & Account Provisioning Findings
Inspected `backend/src/routes/auth.routes.js`, `backend/src/services/auth.service.js`, `backend/src/routes/user.routes.js`, `backend/src/services/user.service.js`, `frontend/src/pages/Register.jsx`, and `frontend/src/pages/UserManagement.jsx`:
1. **Login Mechanism:** Uses `email` and `password` via `POST /api/auth/login`.
2. **Account Activation:** Required (`is_active = 1` enforced at login and re-checked on every request by `authenticate.js`).
3. **Public Registration (`POST /api/auth/register`):** Strictly `Student` only (`AuthService.registerStudent` hardcodes the `'Student'` role; `Register.jsx` blocks non-Student roles). Faculty, HOD, and Management **cannot** register publicly.
4. **Administrator User Management (`UserManagement.jsx` / `user.routes.js`):**
   - Supports listing (`GET /api/users`), viewing (`GET /api/users/:id`), editing profile/role (`PATCH /api/users/:id`), activating/deactivating (`PATCH /api/users/:id/status`), and assigning staff department (`PATCH /api/users/:id/department`).
   - **Gap:** There is **no** `POST /api/users` backend endpoint for creating Faculty, HOD, or Administrator accounts (`UserManagement.jsx` calls `POST /api/auth/register`, which only creates `Student` accounts).
5. **Password Reset:** **Not implemented** in `auth.routes.js` or `user.routes.js`.

---

## 4. Password Availability & Administrator Account Check
- **Administrator Account (`admin.e2e@campus.edu`):** Active (`is_active = 1`), ID `187`, belongs to `campus_resolve_ledger_crl`.
- **Documented Development Seed Credentials:** `backend/scripts/seed_task17_4_e2e.js` (line 8) and `backend/scripts/run_task17_4_browser_e2e.js` document the local development seed password used when seeding the 4 `@campus.edu` E2E accounts (redacted from public docs; see local seed script):
  - `1bi24cs001@campus.edu` (Student)
  - `staff.e2e@campus.edu` (Staff / Faculty)
  - `hod.e2e@campus.edu` (Department Head / HOD)
  - `admin.e2e@campus.edu` (Administrator)
- **Caveat:** Because this is a read-only audit and password hashes were neither inspected nor tested via login, if any of those 4 accounts had their password changed after `seed_task17_4_e2e.js` ran, their live password would be unknown. Passwords for the legacy `@audit.test` / `@example.com` / `1bi24cs154@campus.edu` / `1bi24cs123@campus.edu` accounts are **unknown** (not documented in seed scripts).
- **Administrator-Supported Provisioning:** No admin password-reset or non-student user-creation API currently exists.

---

## 5. Manual Testing Plan

### Pre-Flight Note on Safe Test Data
- **Safe on Existing Records (Read-Only):** Viewing dashboards, complaint lists, analytics, notifications, profiles, user/department lists.
- **Requires Designated Test Data (Mutating):** Submitting complaints, assigning/reassigning staff, creating commitments, requesting/approving/rejecting extensions, uploading resolution evidence, accepting/disputing resolutions, and toggling user/department status. Use a **newly created test complaint** (never existing institutional complaints `34`–`37`) when testing mutating lifecycle steps.

### Step-by-Step Role Testing
1. **Student (`1bi24cs001@campus.edu`):**
   - Go to `/login`, select **Student**, enter `1bi24cs001@campus.edu` and the E2E seed password → verify redirect to `/student-dashboard`.
   - Open **Submit Complaint**, submit a new test complaint (e.g., `Manual Test Complaint`), verify it appears in **My Complaints**.
   - Check **Notifications** and **My Profile** (verify `Priya Sharma` / `1BI24CS001`).
   - *(After Staff submits resolution)* Open the test complaint in **My Complaints** → **View Details** → test **Verify Resolution** (closes complaint, visible in **Complaint History**) or **Reopen Issue** (disputes with >= 15-char remarks, reopens complaint).
2. **Faculty / Staff (`staff.e2e@campus.edu`):**
   - Log in on `/login` as **Faculty** with `staff.e2e@campus.edu` → verify `/faculty-dashboard`.
   - Open the assigned test complaint, create a formal **Commitment** with a future deadline, optionally request a **Deadline Extension**, and submit a **Resolution** with a valid `.png`/`.jpg`/`.pdf` evidence file.
   - Check **My Profile** (`Prof. Ramesh Rao`) and **Notifications**.
3. **HOD / Department Head (`hod.e2e@campus.edu`):**
   - Log in on `/login` as **HOD** with `hod.e2e@campus.edu` → verify `/hod-dashboard` (CSE department-scoped).
   - Open **Department Complaints** to view CSE complaints, **Pending Verification** to review extension requests, and assign the test complaint to `Prof. Ramesh Rao`.
4. **Administrator (`admin.e2e@campus.edu`):**
   - Log in on `/login` as **Admin** with `admin.e2e@campus.edu` → verify `/admin-dashboard`.
   - Check **All Complaints** (global visibility + pagination), **User Management**, **Department Management**, **Reports & Analytics**, and **Notifications**.

---

## 6. Missing Issues & Recommended Next Steps
1. **Unresolved Provisioning Gap:** Add a dedicated `POST /api/users` endpoint (Administrator-only) if Administrators need to provision new `Staff`, `Department Head`, or `Administrator` accounts from the UI, and add a secure password-reset flow.
2. **Next Step:** Test logging in with the 4 `@campus.edu` E2E accounts (`1bi24cs001@campus.edu`, `staff.e2e@campus.edu`, `hod.e2e@campus.edu`, `admin.e2e@campus.edu`). If any E2E account's password no longer matches the `seed_task17_4_e2e.js` seed password, approve running `node backend/scripts/seed_task17_4_e2e.js` (or an explicit reset) before manual testing.
