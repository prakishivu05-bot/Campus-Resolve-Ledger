# Campus Resolve Ledger — Notifications Module Pre-Implementation Audit Report

**Task:** Task 9.1 — Notifications Module Pre-Implementation Audit  
**Date:** November 2026  
**Auditor:** Antigravity AI (Engineering Audit Team)  
**Target System:** `Campus-Resolve-Ledger/backend/`  
**Database:** `campus_resolve_ledger_crl` (MySQL 8.0.46 via user `crl_app`)  
**Audit Status:** Complete Read-Only Technical Audit

---

## 1. Executive Summary

This pre-implementation audit examines the existing database schema, backend code, event workflows, transaction boundaries, and background job capabilities in the Campus Resolve Ledger backend to determine the current state and implementation requirements for an in-app notification module.

### Core Findings
1. **Database Schema Exists:** The `notifications` table was provisioned in the initial migration (`migrations/001_initial_schema.sql`) and physically exists in MySQL with complete foreign keys, constraints, and index definitions.
2. **Zero Code Implementation:** No notification services, controllers, routes, middleware, or background jobs exist in `src/`. Zero lines of code currently insert, select, or modify rows in the `notifications` table.
3. **Zero Event Integration:** None of the existing business workflows (`ComplaintService`, `CommitmentService`, `ExtensionService`, `ResolutionService`, `AuthService`) invoke notification dispatch upon state changes.
4. **Zero Background Schedulers:** No cron runner, scheduler library (e.g., `node-cron`, `bull`, `bree`), or interval timers are installed or configured in `package.json` or `src/`.
5. **No Existing Notification Data:** The live `notifications` table contains exactly 0 rows.

---

## 2. Actual Database Schema Findings

### 2.1 Table Structure (`notifications`)
Verified directly against the live MySQL 8 database (`campus_resolve_ledger_crl`) and `migrations/001_initial_schema.sql`:

```sql
CREATE TABLE IF NOT EXISTS `notifications` (
    `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `recipient_user_id` INT UNSIGNED NOT NULL,
    `complaint_id` INT UNSIGNED NULL,
    `commitment_id` INT UNSIGNED NULL,
    `notification_type` VARCHAR(50) NOT NULL,
    `title` VARCHAR(200) NOT NULL,
    `message` TEXT NOT NULL,
    `is_read` BOOLEAN NOT NULL DEFAULT FALSE,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `read_at` TIMESTAMP NULL,
    PRIMARY KEY (`id`),
    INDEX `idx_notifications_recipient` (`recipient_user_id`, `is_read`),
    INDEX `idx_notifications_complaint_id` (`complaint_id`),
    INDEX `idx_notifications_commitment_id` (`commitment_id`),
    INDEX `idx_notifications_created_at` (`created_at`),
    CONSTRAINT `fk_notifications_recipient` FOREIGN KEY (`recipient_user_id`)
        REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT `fk_notifications_complaint` FOREIGN KEY (`complaint_id`)
        REFERENCES `complaints` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT `fk_notifications_commitment` FOREIGN KEY (`commitment_id`)
        REFERENCES `commitments` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

### 2.2 Column Semantics & Integrity Rules
- `id`: Auto-incrementing unsigned integer primary key.
- `recipient_user_id`: Target recipient. Enforced by `ON DELETE RESTRICT` (a user with notifications cannot be deleted from the database without cleanup; accounts are soft-deactivated via `is_active = FALSE`).
- `complaint_id`: Associated complaint ID. `ON DELETE SET NULL` ensures notifications remain if a complaint is deleted, though complaints are also protected by `ON DELETE RESTRICT`.
- `commitment_id`: Associated commitment ID. `ON DELETE SET NULL`.
- `notification_type`: Unconstrained `VARCHAR(50)`. Standardized application string constants are required (e.g., `complaint_submitted`, `complaint_assigned`, `commitment_created`, `deadline_approaching`, `commitment_overdue`, `extension_requested`, `extension_approved`, `extension_rejected`, `resolution_submitted`, `resolution_accepted`, `resolution_disputed`).
- `title` & `message`: Notification summary (up to 200 chars) and detailed text message.
- `is_read`: Boolean (`TINYINT(1)` in MySQL), defaulting to `0` (`FALSE`).
- `created_at`: `TIMESTAMP`, defaults to `CURRENT_TIMESTAMP`.
- `read_at`: `TIMESTAMP NULL`, populated when marked as read.

### 2.3 Indexing Assessment
- `idx_notifications_recipient` on `(recipient_user_id, is_read)`: Highly optimal compound index for querying unread notifications (`WHERE recipient_user_id = ? AND is_read = FALSE`) and calculating unread counts.
- `idx_notifications_complaint_id`: Supports filtering/clearing notifications by complaint.
- `idx_notifications_commitment_id`: Supports filtering/clearing notifications by commitment.
- `idx_notifications_created_at`: Supports chronological ordering and cleanup/retention partitioning.

---

## 3. Existing Implementation Inventory

| Component | Path / Location | Current Status | Notes |
| :--- | :--- | :--- | :--- |
| **Notification Model / Schema** | `migrations/001_initial_schema.sql` | **Exists in DB** | Table defined; 0 rows in live database. |
| **Notification Service** | `src/services/notification.service.js` | **Missing** | Does not exist. |
| **Notification Controller** | `src/controllers/notification.controller.js` | **Missing** | Does not exist. |
| **Notification Routes** | `src/routes/notification.routes.js` | **Missing** | Does not exist. Not mounted in `src/app.js`. |
| **Notification Validation** | `src/utils/notification-validation.js` | **Missing** | Does not exist. |
| **Cron / Schedulers** | `src/jobs/` or `src/schedulers/` | **Missing** | No scheduling files exist. |
| **Notification Triggers** | `src/services/*.service.js` | **Missing** | Zero service calls create notifications. |
| **Automated Tests** | `tests/notification*.test.js` | **Missing** | Zero tests exist for notifications. |

---

## 4. Event Coverage Matrix (13 Mandatory Events)

| # | Event Description | Implemented? | Intended Recipient(s) | Role & Dept Scoping Rules | Transaction Strategy | Duplication & Failure Risks |
| :-: | :--- | :-: | :--- | :--- | :--- | :--- |
| **1** | **Complaint submitted** | ❌ No | • Department Head (if department assigned)<br>• Administrators (if unrouted/null dept)<br>• Submitting Student (confirmation) | HOD of `complaints.department_id`; Student owner (`complaints.student_id`). | Must be inside `ComplaintService.createComplaint()` transaction. | If outside transaction, notification could be lost on DB crash or dispatched for rolled-back complaint. Idempotent per complaint ID. |
| **2** | **Complaint assigned / reassigned** | ❌ No | • Assigned Staff member (new assignment)<br>• Submitting Student<br>• Previous Staff member (if reassigned) | Assigned user (`assigned_to`); Student owner (`student_id`). | Must be inside `ComplaintService.assignComplaint()` transaction. | Idempotent per `complaint_assignments.id`. Reassignment must notify both incoming and outgoing assignees. |
| **3** | **Complaint status changed** | ❌ No | • Submitting Student<br>• Assigned Staff<br>• Department Head | Scoped strictly to stakeholders of that specific complaint. | Must be inside `ComplaintService.updateComplaintStatus()` transaction. | Rapid status transitions could generate multiple notifications; must record clear `new_status`. |
| **4** | **Commitment created** | ❌ No | • Submitting Student<br>• Responsible Staff (if created by HOD/Admin) | Student owner; Staff responsible for commitment. | Must be inside `CommitmentService.createCommitment()` transaction. | Prevent duplicate alerts on retry; link to `commitments.id`. |
| **5** | **Commitment approaching deadline** | ❌ No | • Responsible Staff member<br>• Department Head (if threshold < 24h) | Responsible user and department HOD. | Background job (independent transaction). | **High duplication risk:** Recurring job tick will spam notifications unless protected by a reminder ledger or uniqueness key. Must use `current_deadline`. |
| **6** | **Commitment overdue** | ❌ No | • Responsible Staff member<br>• Department Head<br>• Administrator | Escalates across responsible staff, HOD, and global admin. | Background job (independent transaction). | **High duplication risk:** Overdue state persists until fulfilled/cancelled. Job must send exactly once per overdue transition. |
| **7** | **Commitment fulfilled or cancelled** | ❌ No | • Submitting Student<br>• Department Head<br>• Responsible Staff | Student owner; Department Head; Staff. | Must be inside `CommitmentService.updateCommitmentStatus()` transaction. | Status updates are already serialized; link `commitment_id`. |
| **8** | **Deadline extension requested** | ❌ No | • Department Head<br>• Administrators | HOD of `commitments.responsible_department_id`. | Must be inside `ExtensionService.requestExtension()` transaction. | Unique per pending extension request; link `commitment_id`. |
| **9** | **Deadline extension approved / rejected** | ❌ No | • Requesting Staff member<br>• Submitting Student (if approved, new deadline) | Staff requester (`requested_by`); Student owner. | Must be inside `ExtensionService.reviewExtension()` transaction. | Decision is terminal; link `commitment_id` and include remarks. |
| **10** | **Resolution submitted** | ❌ No | • Submitting Student<br>• Department Head | Complaint-owning Student (`student_id`); HOD. | Must be inside `ResolutionService.submitResolution()` transaction. | Notification informs student that action is required (verification/dispute). |
| **11** | **Resolution accepted & complaint closed** | ❌ No | • Submitting Staff member<br>• Department Head<br>• Student (confirmation) | Staff submitter (`submitted_by`); HOD; Student. | Must be inside `ResolutionService.verifyResolution()` transaction. | Terminal state; closure timestamp recorded. |
| **12** | **Resolution disputed & complaint reopened** | ❌ No | • Submitting Staff member<br>• Department Head | Staff submitter (`submitted_by`); HOD. | Must be inside `ResolutionService.verifyResolution()` transaction. | Critical priority: must contain student dispute remarks so staff can remediate. |
| **13** | **Escalation created** | ❌ No | • Escalated-to authority (HOD, Admin) | User specified in `escalations.escalated_to`. | Must be inside escalation service transaction. | `escalations` module is currently unimplemented. |

---

## 5. Notification API & Security Audit

### 5.1 Required Endpoints (Currently Missing)
The backend currently lacks all notification endpoints:
1. `GET /api/notifications`
   - **Purpose:** Retrieve paginated list of notifications for the authenticated user.
   - **Filter:** Strictly `WHERE recipient_user_id = req.user.id`.
   - **Sorting:** `ORDER BY created_at DESC, id DESC` (stable pagination).
   - **Parameters:** `page` (default 1), `limit` (default 20, max 50), `is_read` (optional boolean filter).
2. `GET /api/notifications/unread-count`
   - **Purpose:** Fast lightweight query returning `{ unread_count: N }`.
   - **Execution:** Uses `idx_notifications_recipient` (`WHERE recipient_user_id = ? AND is_read = FALSE`).
3. `PATCH /api/notifications/:id/read`
   - **Purpose:** Mark a single notification as read.
   - **Validation:** Must confirm notification belongs to `req.user.id`. If belongs to another user, return `404 Not Found` (preventing ID enumeration).
   - **Update:** Sets `is_read = TRUE, read_at = CURRENT_TIMESTAMP`.
4. `PATCH /api/notifications/mark-all-read`
   - **Purpose:** Mark all unread notifications for the authenticated user as read.
   - **Execution:** `UPDATE notifications SET is_read = TRUE, read_at = CURRENT_TIMESTAMP WHERE recipient_user_id = ? AND is_read = FALSE`.

### 5.2 Security & Data Privacy Risks
1. **Cross-User Data Leakage (IDOR Risk):**
   - If an endpoint accepts `notification_id` without verifying `recipient_user_id = req.user.id`, any user could read or mark another user's notifications.
   - **Mitigation:** Enforce `WHERE id = ? AND recipient_user_id = ?` on every row-level query.
2. **Sensitive Information Leakage in Notification Messages:**
   - Notification titles and messages must never include hashed passwords, internal disk file paths (`storage_path`), personal phone numbers, or unassigned staff details.
   - Student notifications must not reveal internal staff personal emails (maintaining the privacy rule established in Task 8.2B.1).
3. **Cross-Department Privacy:**
   - Department Heads must only receive notifications for complaints and staff belonging to their department.
   - Administrators receive global routing and escalation alerts.

---

## 6. Background Jobs & Scheduling Infrastructure Audit

### 6.1 Current Architecture State
- **Scheduler Infrastructure:** Non-existent. No background job processor, cron daemon, or task queue is installed.
- **Dependencies:** `package.json` contains no scheduling or queue libraries (`node-cron`, `agenda`, `bull`, `bullmq`, `bree`).

### 6.2 Technical Requirements for Background Schedulers
To support Event 5 (Commitment Approaching Deadline) and Event 6 (Commitment Overdue), the system requires a scheduled background task.

#### A. Execution Frequency & Recurrence
- A job running every 15 to 30 minutes is appropriate for campus SLA monitoring.
- Real-time event notifications (e.g., assignment, submission, verification) should remain transaction-coupled application events, not delayed background jobs.

#### B. Preventing Duplicate Notifications (Idempotency)
- **Problem:** If a cron job runs every 15 minutes and queries `WHERE current_deadline < NOW() AND status = 'active'`, it will find the same overdue commitment on every run and send duplicate notifications continuously.
- **Architectural Solution:**
  1. Add a dedicated tracking column to `commitments` (e.g., `warning_notified_at TIMESTAMP NULL`, `overdue_notified_at TIMESTAMP NULL`), OR
  2. Maintain an idempotent log / check `notifications` table for existing alerts before inserting:
     ```sql
     SELECT id FROM notifications 
     WHERE commitment_id = ? AND recipient_user_id = ? AND notification_type = 'deadline_warning'
     LIMIT 1;
     ```

#### C. Timezone & Date Comparison Semantics
- `commitments.current_deadline` is stored as `DATETIME` (local/wall-clock time without timezone offset).
- `notifications.created_at` is stored as `TIMESTAMP` (UTC converted).
- Comparing `commitments.current_deadline` against MySQL `NOW()` or Node.js `new Date()` requires explicit timezone alignment. If MySQL session timezone is UTC but local campus time is UTC+05:30, unadjusted comparisons will trigger reminders 5.5 hours early or late!

#### D. Extension Awareness
- Reminders and overdue jobs must strictly evaluate against `commitments.current_deadline`, never `commitments.original_deadline`.
- When an extension is approved, `commitments.current_deadline` updates forward; any existing "approaching deadline" flag should reset so a new reminder can be issued before the new deadline.

---

## 7. Transaction Integrity & Failure Modes

### 7.1 Transaction Coupling vs. Decoupling
Two architectural patterns exist for in-app notification dispatch:

1. **Same-Transaction Coupling (Recommended for Core In-App Alerts):**
   - The `INSERT INTO notifications` query executes inside the same DB transaction as the business operation (`connection`).
   - **Advantage:** Guarantees 100% consistency. A notification can never exist for an action that rolled back, and a successful action will never leave a missing notification.
   - **Trade-off:** If notification payload validation fails, the business transaction rolls back.

2. **Out-of-Band / Post-Commit Dispatch (Acceptable for External Push/Email):**
   - Notification dispatch runs after `await connection.commit()`.
   - **Trade-off:** If the process terminates between commit and dispatch, the notification is lost while the business state is committed.
   - For in-app database notifications, **same-transaction coupling** is strictly superior and aligns with the existing audit log architecture (`AuditService.logEvent(connection, ...)`).

---

## 8. Recommended Implementation Sequence

```
Phase 1: Notification Foundation
  ├── NotificationService (createNotification, getUserNotifications, getUnreadCount, markAsRead, markAllAsRead)
  ├── NotificationController & Routes (/api/notifications)
  └── Notification Unit & Integration Tests

Phase 2: Event Integration (Transaction-Coupled)
  ├── ComplaintService: complaint_submitted, complaint_assigned, complaint_reassigned, status_transition
  ├── CommitmentService: commitment_created, commitment_status_transition
  ├── ExtensionService: extension_requested, extension_approved, extension_rejected
  └── ResolutionService: resolution_submitted, resolution_accepted, resolution_disputed

Phase 3: Background Jobs & Automated Reminders
  ├── Scheduler Engine (cron worker utility)
  ├── Deadline Warning Worker (approaching deadline notification with idempotency check)
  └── Overdue Commitment Worker (overdue alert + commitment status transition)
```

---

## 9. Required Tests for Future Implementation

1. **Service Tests:**
   - User receives notification on complaint assignment.
   - Student receives notification when resolution is submitted.
   - Staff receives notification when resolution is disputed with remarks.
   - Only target recipient can view or mark notification read.
   - Unread count accurately increments and decrements.
   - Transaction rollback rolls back notification cleanly.
2. **Route Integration Tests:**
   - `GET /api/notifications` requires auth (401).
   - `GET /api/notifications` returns paginated list scoped to authenticated user.
   - `PATCH /api/notifications/:id/read` rejects unauthorized user (404/403).
   - `PATCH /api/notifications/mark-all-read` updates all unread notifications.
3. **Idempotency & Concurrency Tests:**
   - Duplicate deadline reminder prevention.
   - Concurrent mark-as-read requests.
