# Campus Resolve Ledger: Frontend & Backend Integration Readiness Audit

**Document:** `backend/docs/frontend-backend-integration-audit.md`  
**Date:** November 2026  
**Auditor:** Principal Full-Stack Engineering & Security Architecture Audit  
**Scope:** Complete repository inspection of `frontend/` and `backend/` for Campus Resolve Ledger  
**Classification:** Technical Architecture & Integration Specification  

---

## Executive Summary

Campus Resolve Ledger comprises a completed, enterprise-grade backend engineered in Node.js/Express with MySQL 8.0.46, featuring strict transactional boundaries, cryptographic RBAC, fine-grained row-locking concurrency controls, and comprehensive unit/integration test coverage (290 tests passing, 0 failures). 

In contrast, the React frontend is currently a **high-fidelity static UI prototype**. Across the entire frontend codebase (`frontend/src`), there are **zero API network requests** (no `fetch` or `axios` invocations). All interactive workflows, dashboards, complaint lifecycles, and verification modals currently operate purely on in-memory state or browser `localStorage` seeded with mock dummy datasets. Furthermore, the frontend is designed around five distinct role portals (Student, Faculty, HOD, Admin, Management), whereas the backend defines four database roles (`Student`, `Staff`, `Department Head`, `Administrator`).

This document provides the exhaustive, read-only audit of every frontend screen, backend endpoint, integration gap, and broken workflow to enable seamless full-stack integration without altering the frozen visual identity of the application.

---

## 1. Frontend Inventory & Component Audit

### 1.1 Architecture & State Overview
- **Routing Engine:** `react-router-dom` v7.9.6 in `App.jsx`.
- **Global Routes Mounted:**
  - `/` &rarr; `Home.jsx` (Landing page)
  - `/login` &rarr; `Login.jsx` (Unified authentication portal)
  - `/register` &rarr; `Register.jsx` (User registration page)
  - `/student-dashboard` &rarr; `StudentDashboard.jsx`
  - `/faculty-dashboard` &rarr; `FacultyDashboard.jsx`
  - `/hod-dashboard` &rarr; `HODDashboard.jsx`
  - `/admin-dashboard` &rarr; `AdminDashboard.jsx`
  - `/management-dashboard` &rarr; `ManagementDashboard.jsx`
- **Sub-View Navigation:** Handled via internal component tab state (`activeMenu` / `activeTab`) within each dashboard rather than nested URL routes.
- **Data Persistence:** `ComplaintContext.jsx` syncs state to browser `localStorage` key `campusResolveComplaints`. If empty, it falls back to `initialComplaints` in `complaintContext.js`.
- **UI Styling:** Vanilla CSS modules matching a custom institutional theme with dynamic dark/light/system theme toggling (`portalAppearance.js`).

---

### 1.2 Screen-by-Screen Component Breakdown

#### A. Public & Authentication Screens
1. **Landing Page (`Home.jsx`):**
   - Public hero section, feature cards, workflow preview, footer links.
   - Fully static; links to `/login` and `/register`.
2. **Login (`Login.jsx`):**
   - Role switcher (Student, Faculty, HOD, Management, Admin).
   - Validates USN regex (`/^1BI\d{2}[A-Z]{2}\d{3}$/`) for Students, email regex for other roles.
   - **Current State:** Demo mock only. Alerts if regex fails, otherwise redirects immediately to the corresponding dashboard without calling `POST /api/auth/login` or storing JWT tokens.
3. **Register (`Register.jsx`):**
   - Offers registration for Student, Faculty, HOD, Management.
   - Validates full name, department, phone, passwords, USN/email.
   - **Current State:** Triggers `alert('All validations successful!')` on submit and stops. Does not call `POST /api/auth/register`. Note: Backend only allows public self-registration for Students; staff/HOD registration is restricted to institutional administrators.

#### B. Student Portal (`StudentDashboard.jsx`)
- **Dashboard Tab:** Displays hardcoded statistics (Total: 12, Pending: 04, In Progress: 03, Resolved: 05) and static list of recent complaints (`CLR-0009` through `CLR-0012`).
- **Submit Complaint (`SubmitComplaint.jsx`):**
  - Form containing title, description, category, priority, location, file uploads, confidentiality toggle.
  - **Current State:** Invokes `addComplaint()` in `ComplaintContext`, which assigns a local `CLR-xxxx` ID with hardcoded student name ("Amulya K A"), USN ("1BI23CS111"), and department ("CSE"). Files are converted to strings; no binary upload to backend.
- **My Complaints (`MyComplaints.jsx`):**
  - Renders hardcoded array of 5 complaints. Search and filter operate purely in local React state. Does not consume context or API.
- **Complaint Details (`ComplaintDetails.jsx` / `IssueDetails.jsx`):**
  - Modal/view showing complaint metadata, timeline, status badges, and evidence preview. Operates on local mock objects.
- **Complaint History (`ComplaintHistory.jsx`):**
  - Historical table of resolved/closed complaints. Fully static mock rows.
- **Notifications (`Notifications.jsx`):**
  - Renders 5 static notifications with unread badges. Mark as read modifies local component state.
- **Profile & Settings (`MyProfile.jsx`, `Settings.jsx`):**
  - Edit profile, change password, theme preferences. Only theme preference persists (via `localStorage`). Password update shows dummy alert.

#### C. Faculty / Staff Portal (`FacultyDashboard.jsx`)
- Corresponds to backend `Staff` role.
- **Dashboard Tab:** Static metrics and reported issue counts.
- **Report Issue (`IssueForm.jsx`):** Allows faculty to log an infrastructure issue. Saves to local state.
- **Reported Issues:** Lists issues submitted by faculty (`sampleReportedIssues` in local state).
- **Assigned Issues:** Intended for staff technicians assigned to complaints. Operates off static array.
- **Faculty Notifications & Profile (`FacultyNotifications.jsx`, `FacultyMyProfile.jsx`, `FacultySettings.jsx`):** Hardcoded notifications and profile data.

#### D. Department Head Portal (`HODDashboard.jsx`)
- Corresponds to backend `Department Head` role.
- **Department Complaints Tab:** Consumes `ComplaintContext` to display departmental issues.
- **Assign Issues Tab:** Assigns staff member to complaint. Modifies local context object only.
- **Commitment & Deadlines Tab:** Displays commitment deadlines and mock extension requests. Form to approve/reject extensions updates local state with dummy alerts.
- **Verify Resolution Tab:** Reviews staff resolution submissions. Modifies local state.
- **Escalations Tab:** Shows complaints escalated past deadline. Static data.

#### E. Institutional Administrator Portal (`AdminDashboard.jsx`)
- Corresponds to backend `Administrator` role.
- **Verify Complaints (`ComplaintVerification.jsx`):** Verification queue for newly submitted complaints. Admin can approve or reject. Updates `ComplaintContext` in `localStorage`.
- **All Complaints (`AllComplaints.jsx`):** Global complaint ledger. Consumes `ComplaintContext` with client-side search/filters.
- **Assign Complaints (`AssignComplaints.jsx`):** Assigns complaints to hardcoded faculty members (`Dr. Anil Kumar`, `Prof. Meera Rao`, etc.).
- **Verify Resolutions (`ResolutionVerification.jsx`):** Lists resolutions awaiting verification. Admin can accept or reject with remarks. Modifies local state.
- **User Management (`UserManagement.jsx`):** CRUD interface for college users. Operates purely on static array of 8 dummy users (`STU001`, `FAC001`, etc.). Add/edit/deactivate modals modify local array.
- **Department Management (`DepartmentManagement.jsx`):** CRUD interface for college departments (`CSE`, `ISE`, `ECE`, etc.). Operates on static array of 6 dummy departments.
- **Reports & Analytics (`ReportsAnalytics.jsx`):** Calculates statistical cards and SVG bar charts from hardcoded `reportData` array. Export CSV creates local blob from mock array.
- **Admin Notifications (`AdminNotifications.jsx`):** 6 static system alerts.

#### F. Management Portal (`ManagementDashboard.jsx`)
- High-level executive dashboard for college principals, trustees, and governing bodies.
- Displays `DEMO_COMPLAINTS` (`DEMO-001` through `DEMO-006`).
- Tabs: Assigned to Management, Escalated Complaints, All Complaints Overview, Institutional Reports.
- All actions (resolve, return, acknowledge) update in-memory React state.

---

## 2. Backend API Inventory & Audit

All 30 backend endpoints mounted in `src/app.js` have been verified through automated test suites and real MySQL 8.0.46 audits.

| Method | Endpoint | Authorized Roles | Request Format | Response Format | Database Operations | Status |
|---|---|---|---|---|---|---|
| `GET` | `/api/health` | Public | None | JSON `{ success, status, timestamp }` | None | Verified |
| `POST` | `/api/auth/register` | Public (Rate-limited) | JSON `{ full_name, email, password, student_identifier, department_id }` | JSON `{ success, message, data: { user, token } }` | `INSERT INTO users`, `INSERT INTO students` | Verified |
| `POST` | `/api/auth/login` | Public (Rate-limited) | JSON `{ email, password }` | JSON `{ success, message, data: { user, token } }` | `SELECT users`, `bcrypt.compare` | Verified |
| `GET` | `/api/auth/me` | Authenticated | Bearer JWT | JSON `{ success, data: { user } }` | `SELECT users JOIN roles JOIN departments` | Verified |
| `GET` | `/api/auth/admin-check` | Administrator | Bearer JWT | JSON `{ success, message, data }` | Role check middleware | Verified |
| `POST` | `/api/complaints` | Student | JSON `{ title, description, category_id, department_id, location, severity }` | JSON `{ success, message, data: { complaint } }` | `INSERT complaints`, `INSERT status_history`, `INSERT audit_logs`, `INSERT notifications` | Verified |
| `GET` | `/api/complaints` | Authenticated | Query `{ page, limit, status, category_id, department_id, search }` | JSON `{ success, data: { complaints, pagination } }` | `SELECT complaints` scoped by role/department | Verified |
| `GET` | `/api/complaints/:id` | Authenticated | URL Param `id` | JSON `{ success, data: { complaint } }` | `SELECT complaints` with assignments & history | Verified |
| `POST` | `/api/complaints/:id/assign` | Admin, HOD | JSON `{ assigned_to, assignment_notes, department_id? }` | JSON `{ success, message, data: { assignment } }` | `UPDATE assignments (unassign)`, `INSERT assignments`, `UPDATE complaints`, `INSERT notifications` | Verified |
| `PATCH` | `/api/complaints/:id/status` | Staff, HOD, Admin | JSON `{ status, remarks }` | JSON `{ success, message, data: { complaint } }` | Lifecycle state validation, `UPDATE complaints`, `INSERT status_history`, `INSERT notifications` | Verified |
| `POST` | `/api/complaints/:id/commitments` | Staff, HOD, Admin | JSON `{ required_action, expected_outcome, deadline, responsible_user_id? }` | JSON `{ success, message, data: { commitment } }` | `INSERT commitments`, `INSERT audit_logs`, `INSERT notifications` | Verified |
| `GET` | `/api/complaints/:id/commitments` | Authenticated | URL Param `id` | JSON `{ success, data: { commitments } }` | `SELECT commitments` with role scoping | Verified |
| `POST` | `/api/complaints/:id/resolutions` | Staff | Multipart FormData: `resolution_description`, `commitment_id?`, `evidence` (up to 5 files) | JSON `{ success, message, data: { resolution, files_uploaded } }` | Multer memory check, magic byte sniff, secure disk write, `INSERT resolutions`, `INSERT attachments`, `INSERT notifications` | Verified |
| `GET` | `/api/complaints/:id/resolutions` | Authenticated | URL Param `id` | JSON `{ success, data: { resolutions } }` | `SELECT resolutions` with submitter email sanitization | Verified |
| `GET` | `/api/commitments/:id` | Authenticated | URL Param `id` | JSON `{ success, data: { commitment } }` | `SELECT commitments` with role scoping | Verified |
| `PATCH` | `/api/commitments/:id/status` | Staff, HOD, Admin | JSON `{ status, reason? }` | JSON `{ success, message, data: { commitment } }` | `UPDATE commitments`, `INSERT audit_logs`, `INSERT notifications` | Verified |
| `POST` | `/api/commitments/:id/extensions` | Staff | JSON `{ requested_deadline, reason }` | JSON `{ success, message, data: { extension } }` | Validation, `INSERT deadline_extensions`, `INSERT notifications` | Verified |
| `GET` | `/api/commitments/:id/extensions` | Authenticated | URL Param `id` | JSON `{ success, data: { extensions } }` | `SELECT deadline_extensions` | Verified |
| `GET` | `/api/extensions` | HOD, Admin | Query `{ page, limit, status }` | JSON `{ success, data: { extensions, pagination } }` | `SELECT deadline_extensions` review queue scoped by department | Verified |
| `GET` | `/api/extensions/:id` | Authenticated | URL Param `id` | JSON `{ success, data: { extension } }` | `SELECT deadline_extensions` | Verified |
| `POST` | `/api/extensions/:id/approve` | HOD, Admin | JSON `{ remarks }` | JSON `{ success, message, data: { extension } }` | Stale check, `UPDATE deadline_extensions`, `UPDATE commitments (current_deadline)`, `INSERT notifications` | Verified |
| `POST` | `/api/extensions/:id/reject` | HOD, Admin | JSON `{ remarks }` | JSON `{ success, message, data: { extension } }` | `UPDATE deadline_extensions`, `INSERT notifications` | Verified |
| `GET` | `/api/resolutions/:id` | Authenticated | URL Param `id` | JSON `{ success, data: { resolution } }` | `SELECT resolutions` with attachments and verification entries | Verified |
| `GET` | `/api/resolutions/:id/attachments/:attachmentId` | Authenticated | URL Params | Binary stream (inline) | Scoped access check, path traversal prevention, stream file | Verified |
| `GET` | `/api/resolutions/:id/attachments/:attachmentId/download` | Authenticated | URL Params | Binary stream (attachment) | Scoped access check, sanitized filename download header | Verified |
| `POST` | `/api/resolutions/:id/verify` | Student | JSON `{ decision, remarks? }` | JSON `{ success, message, data: { resolution, complaint } }` | Row lock `FOR UPDATE`, `INSERT resolution_verifications`, `UPDATE resolutions`, `UPDATE complaints`, `INSERT notifications` | Verified |
| `GET` | `/api/notifications` | Authenticated | Query `{ unread_only, limit, offset }` | JSON `{ success, data: { notifications, pagination } }` | `SELECT notifications` strictly scoped to `req.user.id` | Verified |
| `GET` | `/api/notifications/unread-count` | Authenticated | None | JSON `{ success, data: { unread_count } }` | `SELECT COUNT(*)` where `is_read = FALSE` | Verified |
| `PATCH` | `/api/notifications/mark-all-read` | Authenticated | None | JSON `{ success, message, data: { marked_count } }` | `UPDATE notifications SET is_read = TRUE, read_at = NOW()` | Verified |
| `PATCH` | `/api/notifications/:id/read` | Authenticated | URL Param `id` | JSON `{ success, message, data: { notification } }` | Ownership check, `UPDATE notifications SET is_read = TRUE` | Verified |

---

## 3. Frontend-to-Backend Screen Mapping & Integration Gaps

The following matrix cross-references every frontend view against its required backend API, highlighting the exact integration gap:

| Existing Screen / Component | Required Backend API | Current Implementation | Missing Functionality & Integration Gap |
|---|---|---|---|
| **Login (`Login.jsx`)** | `POST /api/auth/login` | Regex validation & hardcoded route push | No HTTP POST; credentials not verified; no JWT received or saved; user role unverified. |
| **Register (`Register.jsx`)** | `POST /api/auth/register` | Regex validation & browser `alert()` | No HTTP POST; does not persist student; allows non-student roles which backend strictly rejects. |
| **Student Dashboard (`StudentDashboard.jsx`)** | `GET /api/complaints`, `GET /api/notifications/unread-count` | Hardcoded `statistics` and `complaints` arrays | Live counts and recent complaint list are never fetched from backend. |
| **Submit Complaint (`SubmitComplaint.jsx`)** | `POST /api/complaints` | Saves to `localStorage` via `ComplaintContext` | No network call; student USN and department are hardcoded; attachments are not uploaded via multipart form. |
| **My Complaints (`MyComplaints.jsx`)** | `GET /api/complaints?student_id=me` | Hardcoded array of 5 complaints in component | Does not query backend; ignores newly submitted complaints; pagination missing. |
| **Complaint History (`ComplaintHistory.jsx`)** | `GET /api/complaints?status=closed,resolved` | Hardcoded historical table rows | Does not fetch closed complaints; audit history cannot be reviewed. |
| **Complaint Details (`ComplaintDetails.jsx`)** | `GET /api/complaints/:id`, `GET /api/complaints/:id/commitments`, `GET /api/complaints/:id/resolutions` | Reads from `ComplaintContext` or hardcoded props | Timeline events, commitments, and staff assignments are client-synthesized; live resolution evidence missing. |
| **Student Notifications (`Notifications.jsx`)** | `GET /api/notifications`, `PATCH /api/notifications/:id/read`, `PATCH /api/notifications/mark-all-read` | Hardcoded local state array of 5 items | Notifications are not retrieved from DB; mark-as-read does not persist to MySQL. |
| **Faculty Dashboard (`FacultyDashboard.jsx`)** | `GET /api/complaints` (assigned to me) | Hardcoded `sampleReportedIssues` array | No fetch for complaints assigned to staff; metrics are static. |
| **Faculty Report Issue (`IssueForm.jsx`)** | `POST /api/complaints` | Saves to local state | In backend, staff cannot submit complaints directly (only students). Backend schema requires category and student ID. |
| **HOD Department Complaints (`HODDashboard.jsx`)** | `GET /api/complaints` (scoped to department) | Reads `ComplaintContext` from `localStorage` | Real departmental complaints from MySQL are never fetched. |
| **HOD Assign Complaints (`HODDashboard.jsx` / `AssignComplaints.jsx`)** | `POST /api/complaints/:id/assign`, `GET /api/departments/:id/staff` | Modifies local `ComplaintContext` object | No HTTP POST to assign; faculty dropdown is hardcoded mock array (`FAC001`...); staff endpoint does not exist. |
| **HOD Commitments & Extensions (`HODDashboard.jsx`)** | `GET /api/extensions`, `POST /api/extensions/:id/approve`, `POST /api/extensions/:id/reject` | Local state array and dummy alerts | Does not query extension review queue; approval/rejection does not update commitments or deadlines in DB. |
| **Admin Complaint Verification (`ComplaintVerification.jsx`)** | `PATCH /api/complaints/:id/status` | Modifies `status` in `localStorage` | Does not persist status transition (`submitted` &rarr; `assigned` / `rejected`); no audit log created in DB. |
| **Admin All Complaints (`AllComplaints.jsx`)** | `GET /api/complaints` | Filters `ComplaintContext` in browser | Only displays localStorage items; cannot view full institution complaint volume. |
| **Admin Verify Resolutions (`ResolutionVerification.jsx`)** | `GET /api/resolutions/:id`, `POST /api/resolutions/:id/verify` | Hardcoded `resolutions` state array | In backend, resolution verification is restricted to **Student** role (Task 8.2B). Admin has no verification endpoint. |
| **Staff Resolution Upload** | `POST /api/complaints/:id/resolutions` | None (UI missing dedicated upload form) | Frontend lacks a dedicated staff screen to select resolution files and POST multipart evidence to backend. |
| **Student Resolution Acceptance/Dispute** | `POST /api/resolutions/:id/verify` | Partial modal in `ResolutionVerification` | Student portal lacks the UI button/modal to review resolution proof and accept/dispute with remarks. |
| **User Management (`UserManagement.jsx`)** | `GET /api/users`, `POST /api/users`, `PATCH /api/users/:id` | Hardcoded `users` state array | **Missing Backend Endpoint:** No user management API exists in backend. |
| **Department Management (`DepartmentManagement.jsx`)** | `GET /api/departments`, `POST /api/departments`, `PATCH /api/departments/:id` | Hardcoded `departments` state array | **Missing Backend Endpoint:** No department CRUD API exists in backend. |
| **Reports & Analytics (`ReportsAnalytics.jsx`)** | `GET /api/analytics/summary`, `GET /api/analytics/trends` | Hardcoded `reportData` array | **Missing Backend Endpoint:** No analytics/reporting endpoints exist in backend. |
| **Portal Appearance / Settings (`Settings.jsx`)** | `PATCH /api/auth/profile`, `POST /api/auth/change-password` | LocalStorage for appearance; alerts for password | Appearance properly persists locally; password change does not connect to backend bcrypt update. |

---

## 4. End-to-End User Journey Audit (12 Workflows)

### Journey 1: Student Registration & Login
1. Student fills out `Register.jsx` with USN, Email, Name, Department, Password.
2. Form validates regex client-side and triggers `alert('All validations successful!')`.
3. **Break Point:** Execution stops. No record created in database. If student navigates to `/login` and enters USN/Password, `Login.jsx` simply navigates to `/student-dashboard` without authenticating against MySQL. No JWT token is stored in `localStorage` or `sessionStorage`.

### Journey 2: Complaint Submission
1. Student logs in and navigates to "Submit Complaint" (`SubmitComplaint.jsx`).
2. Student enters title, description, category, and attaches sample files.
3. Form submits to `addComplaint()` in `ComplaintContext.jsx`.
4. **Break Point:** Complaint is written to browser `localStorage` as `CLR-0050` with hardcoded student name "Amulya K A". The real backend `POST /api/complaints` endpoint is never called. Files remain as string names in browser memory; no file is uploaded to `uploads/`. No priority score is calculated; no DB notification is sent to HOD.

### Journey 3: Complaint Review & Departmental Assignment
1. HOD logs into `/hod-dashboard` and opens "Assign Issues" (`AssignComplaints.jsx`).
2. HOD views unassigned complaints and selects a faculty technician from dropdown.
3. HOD clicks "Assign".
4. **Break Point:** Component updates `localStorage` complaint object. The real endpoint `POST /api/complaints/:id/assign` is never called. Furthermore, the faculty dropdown is populated with hardcoded static entries (`FAC001`, `Dr. Anil Kumar`) rather than actual staff users from the MySQL database. No assignment history or notification is created.

### Journey 4: Staff Complaint Management
1. Staff member logs into `/faculty-dashboard`.
2. Staff opens "Assigned Issues" to see pending work.
3. **Break Point:** Dashboard shows static mock data (`sampleReportedIssues`). Newly assigned complaints from Journey 3 are invisible because there is no API query (`GET /api/complaints`) filtered by the logged-in staff ID. Status transition to `in_progress` cannot be dispatched to `PATCH /api/complaints/:id/status`.

### Journey 5: Commitment Creation
1. Staff or HOD commits to resolving a complaint by a specific date.
2. In `HODDashboard.jsx`, user opens "Commitment & Deadlines".
3. **Break Point:** UI displays static table of commitments. There is no active form or modal connected to `POST /api/complaints/:id/commitments`. Required fields (`required_action`, `expected_outcome`, `deadline`, `responsible_user_id`) cannot be submitted to the backend.

### Journey 6: Deadline Extension Request & Approval
1. Staff requires more time and requests an extension.
2. In frontend, no form exists for Staff to trigger `POST /api/commitments/:id/extensions`.
3. In `HODDashboard.jsx`, an extension request appears in mock state. HOD clicks "Approve" or "Reject".
4. **Break Point:** Clicking "Approve" updates local React state and shows `alert('Extension approved')`. It does not call `POST /api/extensions/:id/approve`. In MySQL, the commitment's `current_deadline` remains unchanged.

### Journey 7: Commitment Monitoring & SLA Tracking
1. HOD or Admin checks overdue commitments in `ReportsAnalytics.jsx` or dashboard widgets.
2. **Break Point:** All charts, SLA percentages, and overdue counts are calculated using static constants in `ReportsAnalytics.jsx`. Real MySQL commitment statuses (`active`, `fulfilled`, `cancelled`) are never inspected.

### Journey 8: Resolution Submission & Evidence Upload
1. Staff finishes physical repair and prepares resolution notes and photographic evidence.
2. Staff opens dashboard to upload proof.
3. **Break Point:** The frontend completely lacks a dedicated multipart file upload component for resolutions. The robust backend pipeline (`POST /api/complaints/:id/resolutions` accepting up to 5 image/PDF files with magic byte validation) has no corresponding form in the frontend.

### Journey 9: Student Acceptance or Dispute
1. Student checks status of complaint in `StudentDashboard.jsx`.
2. In backend Task 8.2B, resolution verification is strictly restricted to the **Student owner**.
3. In frontend, resolution verification is placed inside **Admin Dashboard** (`ResolutionVerification.jsx`), where Admin clicks Accept/Reject on mock data!
4. **Break Point:** Role misalignment. The student who owns the complaint has no UI to review resolution notes/evidence and click "Accept" or "Dispute" (with 15+ char mandatory remarks) to trigger `POST /api/resolutions/:id/verify`.

### Journey 10: Complaint Closure & Reopening
1. Upon acceptance, complaint transitions to `closed`; upon dispute, complaint transitions to `reopened`.
2. **Break Point:** Because Journey 9 is broken in the frontend, this status transition never occurs in the database. The complaint remains in its initial status.

### Journey 11: In-App Notification Creation & Display
1. Backend dispatches transactional notifications on all business events (Task 9.3B).
2. User clicks the notification bell in the sidebar (`Notifications.jsx`).
3. **Break Point:** `Notifications.jsx` renders 5 static mock notifications. `GET /api/notifications` and `GET /api/notifications/unread-count` are never requested. Clicking "Mark as Read" updates local array only.

### Journey 12: Role-Specific Dashboard Metrics
1. User logs into Student, Faculty, HOD, Admin, or Management dashboard.
2. **Break Point:** Summary cards (Total Complaints, Pending, In Progress, Resolved) are hardcoded numeric strings in every dashboard. No database aggregation queries are fetched.

---

## 5. Missing Backend Endpoints Required by Frontend

While the backend core resolution ledger is complete, the frontend UI features several tabs and screens that anticipate backend endpoints that do not yet exist:

1. **Department Management API:**
   - Required by: `DepartmentManagement.jsx`
   - Missing:
     - `GET /api/departments` (List all departments with staff/student counts)
     - `POST /api/departments` (Create new department)
     - `PATCH /api/departments/:id` (Update department name/HOD)
     - `PATCH /api/departments/:id/status` (Deactivate/activate department)
2. **User Management API:**
   - Required by: `UserManagement.jsx`
   - Missing:
     - `GET /api/users` (List users with search, role, and department filters)
     - `POST /api/users` (Admin provisioning of Staff, HOD, and Admin accounts)
     - `PATCH /api/users/:id` (Update user profile, department, role)
     - `PATCH /api/users/:id/status` (Deactivate/activate user accounts)
3. **Categories Reference API:**
   - Required by: `SubmitComplaint.jsx`, `IssueForm.jsx`
   - Missing:
     - `GET /api/categories` (Fetch active complaint categories dynamically)
4. **Departmental Staff Directory API:**
   - Required by: `AssignComplaints.jsx`, `HODDashboard.jsx`
   - Missing:
     - `GET /api/departments/:id/staff` (List active assignable technicians for a department)
5. **Analytics & Aggregated Reports API:**
   - Required by: `ReportsAnalytics.jsx`, `ManagementDashboard.jsx`, and dashboard statistic cards
   - Missing:
     - `GET /api/analytics/metrics` (Role-scoped summary counts: total, pending, in-progress, resolved)
     - `GET /api/analytics/trends` (Monthly resolution volumes, department SLA compliance rates)
6. **Escalations API & Engine:**
   - Anticipated by: `HODDashboard.jsx` (Escalations tab), `ManagementDashboard.jsx`
   - Missing:
     - `GET /api/escalations`
     - Database table and automated escalation scheduler.

---

## 6. Role Discrepancies & Conceptual Alignments

| Concept | Frontend Representation | Backend Implementation | Required Alignment |
|---|---|---|---|
| **Technician / Faculty** | Displayed as "Faculty" with teacher icons (`FacultyDashboard.jsx`, `Register.jsx`, `Login.jsx`). | Implemented as `Staff` in `roles` table and RBAC middleware. | Map frontend "Faculty" role selection and portal to backend `Staff` role transparently without changing UI labels. |
| **Management Role** | Separate portal `/management-dashboard` (`ManagementDashboard.jsx`) with Principal / Trustee features. | Role does not exist in backend schema (`roles` has Student, Staff, Department Head, Administrator). | Treat Management portal as an executive view powered by `Administrator` or elevated `Department Head` read-only privileges. |
| **Resolution Verification Ownership** | Screen placed in `AdminDashboard.jsx` (`ResolutionVerification.jsx`). | Verified in Task 8.2B: Restricted strictly to **Student complaint owner**; Admin/Staff verification returns HTTP 403 Forbidden. | Preserve Admin resolution monitoring view as read-only resolution history; connect active verification actions (Accept/Dispute) inside Student's `ComplaintDetails.jsx`. |
| **Public Registration** | Form allows registering as Student, Faculty, HOD, Management. | Backend `POST /api/auth/register` strictly enforces role `Student` and rejects other roles with 400. | In `Register.jsx`, hide non-student role buttons or explain that staff/HOD accounts are provisioned by Administration. |

---

## 7. Recommended Implementation Order (Phased Roadmap)

To bring Campus Resolve Ledger to complete full-stack functionality without modifying the visual identity or design:

```mermaid
flowchart TD
    Phase1["Phase 1: API Client & Auth Integration"] --> Phase2["Phase 2: Complaint Submission & Context Wiring"]
    Phase2 --> Phase3["Phase 3: Assignment & Commitment Workflow"]
    Phase3 --> Phase4["Phase 4: Resolution Upload & Student Verification"]
    Phase4 --> Phase5["Phase 5: Real-time In-App Notifications"]
    Phase5 --> Phase6["Phase 6: Reference Data & Admin APIs"]
    Phase6 --> Phase7["Phase 7: Analytics & Role Dashboard Metrics"]
```

### Phase 1: API Client & Unified Authentication
1. Implement a lightweight HTTP client utility (`frontend/src/utils/api.js`) wrapping native `fetch` with automatic `Authorization: Bearer <token>` injection, base URL configuration (`import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000'`), and 401 interceptor.
2. Wire `Login.jsx` to `POST /api/auth/login`. Store JWT and user object in `localStorage`.
3. Wire `Register.jsx` to `POST /api/auth/register`. Store JWT and navigate to `/student-dashboard`.
4. Wrap dashboard routes in an `AuthGuard` component that checks token validity and redirects unauthenticated users to `/login`.

### Phase 2: Complaint Context Refactoring & Real Submission
1. Refactor `ComplaintContext.jsx` to replace `localStorage` reads with `GET /api/complaints`.
2. Wire `SubmitComplaint.jsx` to `POST /api/complaints`. Replace hardcoded student USN with authenticated user state from `AuthContext`.
3. Wire `MyComplaints.jsx` to consume complaints from `ComplaintContext` rather than internal mock array.

### Phase 3: Assignment, Commitments & Status Lifecycles
1. Wire `AssignComplaints.jsx` in HOD/Admin portals to `POST /api/complaints/:id/assign`.
2. Connect status dropdowns in complaint detail modals to `PATCH /api/complaints/:id/status`.
3. Add modal in `HODDashboard` to submit formal commitment via `POST /api/complaints/:id/commitments`.
4. Connect extension review buttons to `POST /api/extensions/:id/approve` and `POST /api/extensions/:id/reject`.

### Phase 4: Resolution Upload & Student Verification
1. Implement multipart form handler in staff dashboard to upload resolution notes and evidence files via `POST /api/complaints/:id/resolutions`.
2. In student's `IssueDetails.jsx`, add resolution review section displaying evidence preview links (`GET /api/resolutions/:id/attachments/:attachmentId`).
3. Wire Student "Accept" and "Dispute" buttons to `POST /api/resolutions/:id/verify`.

### Phase 5: Live Notifications
1. Wire `Notifications.jsx`, `FacultyNotifications.jsx`, and `AdminNotifications.jsx` to `GET /api/notifications` and `GET /api/notifications/unread-count`.
2. Wire "Mark as read" click handlers to `PATCH /api/notifications/:id/read` and `PATCH /api/notifications/mark-all-read`.

### Phase 6: Reference Data & Administrator Management Endpoints
1. Create lightweight backend read endpoints:
   - `GET /api/categories`
   - `GET /api/departments`
   - `GET /api/departments/:id/staff`
2. Wire `DepartmentManagement.jsx` and `UserManagement.jsx` to real backend endpoints.

### Phase 7: Analytics & Live Dashboard Metrics
1. Implement `GET /api/analytics/dashboard-metrics` in backend returning role-scoped counts.
2. Wire statistic cards in all 5 dashboards to live counts.

---

## 8. End-to-End Testing Requirements

Before institutional release, verify the full stack with end-to-end integration tests (Playwright or Cypress):
1. **Auth & Session Persistence:** Student registers &rarr; logs out &rarr; logs in &rarr; page refresh preserves session.
2. **Complaint Lifecycle:** Student submits complaint &rarr; HOD assigns staff &rarr; Staff creates commitment &rarr; Staff uploads resolution proof &rarr; Student accepts &rarr; Complaint closes.
3. **Dispute Lifecycle:** Student disputes resolution &rarr; Complaint reopens &rarr; History logs dispute remarks &rarr; Staff receives notification.
4. **File Upload & Download:** Staff uploads JPEG/PDF resolution evidence &rarr; Student previews image and downloads PDF &rarr; Path traversal is rejected.
5. **Notification Consistency:** Every business event generates an unread badge on recipient's bell icon &rarr; Clicking mark-all-read clears badge.
