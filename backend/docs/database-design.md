# Campus Resolve Ledger – Database Architecture & Design Document

## 1. Database Purpose & Overview

The **Campus Resolve Ledger** database is designed for MySQL 8 using the InnoDB engine with the `utf8mb4` character set. Its core mission is to provide an immutable, accountable record of student complaints, institutional commitments, deadline adherence, extension governance, and resolution verification within a campus environment.

> [!IMPORTANT]
> **MySQL Version Prerequisite**:
> MySQL version **8.0.16 or later** is strictly required. Prior releases of MySQL (including MySQL 5.7 and 8.0.0–8.0.15) accepted `CHECK` constraint syntax but ignored enforcement. In MySQL 8.0.16+, `CHECK` constraints (such as table-level XOR parent validation and deadline boundaries) are actively verified and enforced by the database engine.

Traditional ticketing systems allow dates to be quietly pushed back and responsibilities obscured. Campus Resolve Ledger enforces strict accountability by:
- Preserving the **original deadline** immutably once a commitment is registered.
- Tracking every **deadline extension request** with requesting staff, approving authority, previous date, requested date, and remarks.
- Recording full chronological **assignment history**, **status change logs**, and **immutable audit records**.
- Empowering students to either **accept** or **dispute** resolution proofs before a complaint is officially resolved or closed.

---

## 2. Roles & Governance Architecture

The database schema strictly adheres to the **four official system roles** specified in the project synopsis:

1. **Student**: Submits grievances, uploads initial evidence, monitors progress, and verifies or disputes resolutions.
2. **Staff**: Faculty/staff member assigned to resolve specific issues, makes commitments, submits resolution proofs, and requests extensions when justified.
3. **Department Head (HOD)**: Oversees departmental complaints, assigns staff members, reviews/approves commitments and initial escalation tiers.
4. **Administrator**: System-wide governance, category management, cross-department routing, audit log monitoring, and high-level escalations.

### Discrepancy Note (Frontend vs. Specification)
The existing mock frontend includes a 5th role termed `Management` in `Login.jsx` and `ManagementDashboard.jsx`. In accordance with official specifications, the backend schema and seed data strictly define the 4 authorized roles (`Student`, `Staff`, `Department Head`, `Administrator`). The frontend discrepancy is documented for administrative resolution.

---

## 3. Database Schema: 16 Core Tables

### 3.1 `roles`
Stores the definitive system roles.
- `id` (INT UNSIGNED, PK, AUTO_INCREMENT)
- `role_name` (VARCHAR(50), NOT NULL, UNIQUE) – e.g., 'Student', 'Staff', 'Department Head', 'Administrator'.
- `description` (VARCHAR(255), NULL)
- `created_at` (TIMESTAMP, NOT NULL, DEFAULT CURRENT_TIMESTAMP)

### 3.2 `departments`
Academic and administrative divisions responsible for campus operations.
- `id` (INT UNSIGNED, PK, AUTO_INCREMENT)
- `department_name` (VARCHAR(100), NOT NULL, UNIQUE)
- `description` (TEXT, NULL)
- `department_head_id` (INT UNSIGNED, NULL, FK -> `users.id` ON DELETE SET NULL)
- `is_active` (BOOLEAN, NOT NULL, DEFAULT TRUE)
- `created_at` (TIMESTAMP, NOT NULL, DEFAULT CURRENT_TIMESTAMP)
- `updated_at` (TIMESTAMP, NOT NULL, ON UPDATE CURRENT_TIMESTAMP)

### 3.3 `users`
Accounts for all institutional stakeholders. Plaintext passwords are strictly forbidden; only bcrypt hashes are stored.
- `id` (INT UNSIGNED, PK, AUTO_INCREMENT)
- `full_name` (VARCHAR(150), NOT NULL)
- `email` (VARCHAR(191), NOT NULL, UNIQUE)
- `password_hash` (VARCHAR(255), NOT NULL)
- `role_id` (INT UNSIGNED, NOT NULL, FK -> `roles.id` ON DELETE RESTRICT)
- `department_id` (INT UNSIGNED, NULL, FK -> `departments.id` ON DELETE SET NULL)
- `student_identifier` (VARCHAR(50), NULL) – USN or student enrollment number.
- `phone` (VARCHAR(25), NULL)
- `is_active` (BOOLEAN, NOT NULL, DEFAULT TRUE)
- `email_verified_at` (TIMESTAMP, NULL)
- `created_at` (TIMESTAMP, NOT NULL, DEFAULT CURRENT_TIMESTAMP)
- `updated_at` (TIMESTAMP, NOT NULL, ON UPDATE CURRENT_TIMESTAMP)

### 3.4 `categories`
Taxonomy for classifying campus issues.
- `id` (INT UNSIGNED, PK, AUTO_INCREMENT)
- `category_name` (VARCHAR(100), NOT NULL, UNIQUE)
- `description` (TEXT, NULL)
- `is_active` (BOOLEAN, NOT NULL, DEFAULT TRUE)
- `created_at` (TIMESTAMP, NOT NULL, DEFAULT CURRENT_TIMESTAMP)

### 3.5 `complaints`
Primary entity representing student complaints.
- `id` (INT UNSIGNED, PK, AUTO_INCREMENT)
- `complaint_code` (VARCHAR(50), NOT NULL, UNIQUE) – Human-readable identifier (e.g. `CMP-2026-0001`).
- `student_id` (INT UNSIGNED, NOT NULL, FK -> `users.id` ON DELETE RESTRICT)
- `category_id` (INT UNSIGNED, NOT NULL, FK -> `categories.id` ON DELETE RESTRICT)
- `department_id` (INT UNSIGNED, NULL, FK -> `departments.id` ON DELETE SET NULL)
- `title` (VARCHAR(200), NOT NULL)
- `description` (TEXT, NOT NULL)
- `location` (VARCHAR(150), NOT NULL)
- `severity` (`ENUM('low', 'medium', 'high', 'critical')`, NOT NULL, DEFAULT 'medium')
- `priority_score` (DECIMAL(5, 2), NULL) – Calculated algorithmically based on urgency/impact.
- `priority_level` (`ENUM('low', 'medium', 'high', 'urgent')`, NULL)
- `status` (`ENUM('submitted', 'under_review', 'assigned', 'in_progress', 'awaiting_verification', 'reopened', 'resolved', 'closed', 'rejected')`, NOT NULL, DEFAULT 'submitted')
- `created_at` (TIMESTAMP, NOT NULL, DEFAULT CURRENT_TIMESTAMP)
- `updated_at` (TIMESTAMP, NOT NULL, ON UPDATE CURRENT_TIMESTAMP)
- `closed_at` (TIMESTAMP, NULL)

### 3.6 `complaint_assignments`
Preserves reassignment history. Reassigning a complaint adds a new record and updates `unassigned_at` on the prior record.
- `id` (INT UNSIGNED, PK, AUTO_INCREMENT)
- `complaint_id` (INT UNSIGNED, NOT NULL, FK -> `complaints.id` ON DELETE RESTRICT)
- `assigned_to` (INT UNSIGNED, NOT NULL, FK -> `users.id` ON DELETE RESTRICT)
- `assigned_by` (INT UNSIGNED, NOT NULL, FK -> `users.id` ON DELETE RESTRICT)
- `department_id` (INT UNSIGNED, NOT NULL, FK -> `departments.id` ON DELETE RESTRICT)
- `assignment_notes` (TEXT, NULL)
- `assigned_at` (TIMESTAMP, NOT NULL, DEFAULT CURRENT_TIMESTAMP)
- `unassigned_at` (TIMESTAMP, NULL)

### 3.7 `commitments`
Formal pledge made by a department or staff member.
- `id` (INT UNSIGNED, PK, AUTO_INCREMENT)
- `complaint_id` (INT UNSIGNED, NOT NULL, FK -> `complaints.id` ON DELETE RESTRICT)
- `responsible_user_id` (INT UNSIGNED, NOT NULL, FK -> `users.id` ON DELETE RESTRICT)
- `responsible_department_id` (INT UNSIGNED, NOT NULL, FK -> `departments.id` ON DELETE RESTRICT)
- `created_by` (INT UNSIGNED, NOT NULL, FK -> `users.id` ON DELETE RESTRICT)
- `required_action` (TEXT, NOT NULL)
- `expected_outcome` (TEXT, NOT NULL)
- `original_deadline` (DATETIME, NOT NULL) – **STRICTLY IMMUTABLE** once inserted. Protected by a `BEFORE UPDATE` database trigger.
- `current_deadline` (DATETIME, NOT NULL) – Updated only upon approved extension.
- `status` (`ENUM('active', 'fulfilled', 'overdue', 'cancelled')`, NOT NULL, DEFAULT 'active')
- `created_at` (TIMESTAMP, NOT NULL, DEFAULT CURRENT_TIMESTAMP)
- `updated_at` (TIMESTAMP, NOT NULL, ON UPDATE CURRENT_TIMESTAMP)
- `fulfilled_at` (TIMESTAMP, NULL)
- Constraint: `chk_commitments_deadline_validity` ensures `current_deadline >= original_deadline`.
- Trigger: `trg_commitments_prevent_original_deadline_update` fires `BEFORE UPDATE` and raises `SQLSTATE '45000'` if `NEW.original_deadline <> OLD.original_deadline`, ensuring the original commitment promise can never be overwritten in the database. Updating `current_deadline`, `status`, and `fulfilled_at` remains fully supported.

### 3.8 `deadline_extensions`
Audit-trailed requests for adjusting commitment delivery dates.
- `id` (INT UNSIGNED, PK, AUTO_INCREMENT)
- `commitment_id` (INT UNSIGNED, NOT NULL, FK -> `commitments.id` ON DELETE RESTRICT)
- `previous_deadline` (DATETIME, NOT NULL)
- `requested_deadline` (DATETIME, NOT NULL)
- `reason` (TEXT, NOT NULL)
- `requested_by` (INT UNSIGNED, NOT NULL, FK -> `users.id` ON DELETE RESTRICT)
- `approved_by` (INT UNSIGNED, NULL, FK -> `users.id` ON DELETE RESTRICT)
- `approval_status` (`ENUM('pending', 'approved', 'rejected')`, NOT NULL, DEFAULT 'pending')
- `approval_remarks` (TEXT, NULL)
- `requested_at` (TIMESTAMP, NOT NULL, DEFAULT CURRENT_TIMESTAMP)
- `reviewed_at` (TIMESTAMP, NULL)
- Constraint: `chk_extensions_deadline_progression` ensures `requested_deadline > previous_deadline`.

### 3.9 `resolutions`
Documented resolution proposals and explanations.
- `id` (INT UNSIGNED, PK, AUTO_INCREMENT)
- `complaint_id` (INT UNSIGNED, NOT NULL, FK -> `complaints.id` ON DELETE RESTRICT)
- `commitment_id` (INT UNSIGNED, NULL, FK -> `commitments.id` ON DELETE SET NULL)
- `submitted_by` (INT UNSIGNED, NOT NULL, FK -> `users.id` ON DELETE RESTRICT)
- `resolution_description` (TEXT, NOT NULL)
- `submitted_at` (TIMESTAMP, NOT NULL, DEFAULT CURRENT_TIMESTAMP)
- `status` (`ENUM('submitted', 'accepted', 'disputed')`, NOT NULL, DEFAULT 'submitted')

### 3.10 `attachments`
Secure metadata for files stored on disk / object storage. File bytes are never stored directly in MySQL.
- `id` (INT UNSIGNED, PK, AUTO_INCREMENT)
- `complaint_id` (INT UNSIGNED, NULL, FK -> `complaints.id` ON DELETE RESTRICT ON UPDATE RESTRICT)
- `resolution_id` (INT UNSIGNED, NULL, FK -> `resolutions.id` ON DELETE RESTRICT ON UPDATE RESTRICT)
- `uploaded_by` (INT UNSIGNED, NOT NULL, FK -> `users.id` ON DELETE RESTRICT ON UPDATE CASCADE)
- `original_filename` (VARCHAR(255), NOT NULL)
- `stored_filename` (VARCHAR(255), NOT NULL)
- `mime_type` (VARCHAR(100), NOT NULL)
- `file_size` (BIGINT UNSIGNED, NOT NULL)
- `storage_path` (VARCHAR(500), NOT NULL)
- `uploaded_at` (TIMESTAMP, NOT NULL, DEFAULT CURRENT_TIMESTAMP)
- Constraint: `chk_attachments_exactly_one_parent` enforces an exclusive-OR (XOR) relationship:
  `((complaint_id IS NOT NULL AND resolution_id IS NULL) OR (complaint_id IS NULL AND resolution_id IS NOT NULL))`.
  This strictly prevents unassociated attachments (both NULL) as well as ambiguous attachments belonging to both a complaint and a resolution simultaneously (both populated). Both foreign key relations enforce safe `ON DELETE RESTRICT ON UPDATE RESTRICT` behavior (mandated by MySQL 8 error 3823 prohibiting `CASCADE` on columns evaluated in `CHECK` constraints).

### 3.11 `resolution_verifications`
Independent sign-off by the reporting student or verification officer.
- `id` (INT UNSIGNED, PK, AUTO_INCREMENT)
- `resolution_id` (INT UNSIGNED, NOT NULL, FK -> `resolutions.id` ON DELETE RESTRICT)
- `verified_by` (INT UNSIGNED, NOT NULL, FK -> `users.id` ON DELETE RESTRICT)
- `verification_status` (`ENUM('pending', 'accepted', 'disputed')`, NOT NULL, DEFAULT 'pending')
- `remarks` (TEXT, NULL)
- `verified_at` (TIMESTAMP, NOT NULL, DEFAULT CURRENT_TIMESTAMP)

### 3.12 `escalations`
Records automated or administrative escalation when commitments breach SLAs or go overdue.
- `id` (INT UNSIGNED, PK, AUTO_INCREMENT)
- `commitment_id` (INT UNSIGNED, NOT NULL, FK -> `commitments.id` ON DELETE RESTRICT)
- `complaint_id` (INT UNSIGNED, NOT NULL, FK -> `complaints.id` ON DELETE RESTRICT)
- `escalated_to` (INT UNSIGNED, NOT NULL, FK -> `users.id` ON DELETE RESTRICT)
- `escalated_by` (INT UNSIGNED, NULL, FK -> `users.id` ON DELETE SET NULL) – NULL if triggered by automated cron/job.
- `escalation_level` (INT UNSIGNED, NOT NULL, DEFAULT 1) – Tier 1 (HOD), Tier 2 (Management/Principal), Tier 3 (Admin).
- `reason` (TEXT, NOT NULL)
- `status` (`ENUM('open', 'acknowledged', 'resolved')`, NOT NULL, DEFAULT 'open')
- `created_at` (TIMESTAMP, NOT NULL, DEFAULT CURRENT_TIMESTAMP)
- `resolved_at` (TIMESTAMP, NULL)

### 3.13 `notifications`
System and in-app alerts dispatched to users.
- `id` (INT UNSIGNED, PK, AUTO_INCREMENT)
- `recipient_user_id` (INT UNSIGNED, NOT NULL, FK -> `users.id` ON DELETE RESTRICT)
- `complaint_id` (INT UNSIGNED, NULL, FK -> `complaints.id` ON DELETE SET NULL)
- `commitment_id` (INT UNSIGNED, NULL, FK -> `commitments.id` ON DELETE SET NULL)
- `notification_type` (VARCHAR(50), NOT NULL) – e.g. 'deadline_warning', 'extension_requested', 'verification_pending'.
- `title` (VARCHAR(200), NOT NULL)
- `message` (TEXT, NOT NULL)
- `is_read` (BOOLEAN, NOT NULL, DEFAULT FALSE)
- `created_at` (TIMESTAMP, NOT NULL, DEFAULT CURRENT_TIMESTAMP)
- `read_at` (TIMESTAMP, NULL)

### 3.14 `audit_logs`
Immutable record of all critical database operations, state transitions, and actor actions.
- `id` (INT UNSIGNED, PK, AUTO_INCREMENT)
- `actor_user_id` (INT UNSIGNED, NULL, FK -> `users.id` ON DELETE SET NULL) – NULL indicates automated system worker.
- `entity_type` (VARCHAR(50), NOT NULL) – e.g., 'complaint', 'commitment', 'extension'.
- `entity_id` (INT UNSIGNED, NOT NULL)
- `action` (VARCHAR(50), NOT NULL) – e.g., 'created', 'updated', 'approved', 'disputed'.
- `old_values` (JSON, NULL)
- `new_values` (JSON, NULL)
- `ip_address` (VARCHAR(45), NULL)
- `created_at` (TIMESTAMP, NOT NULL, DEFAULT CURRENT_TIMESTAMP)

### 3.15 `duplicate_reviews`
Tracks potential duplicate complaints flagged by keyword analysis or similarity matching.
- `id` (INT UNSIGNED, PK, AUTO_INCREMENT)
- `complaint_id` (INT UNSIGNED, NOT NULL, FK -> `complaints.id` ON DELETE RESTRICT)
- `potential_duplicate_id` (INT UNSIGNED, NOT NULL, FK -> `complaints.id` ON DELETE RESTRICT)
- `similarity_score` (DECIMAL(5, 2), NULL) – Percentage score (0.00 to 100.00).
- `review_status` (`ENUM('pending', 'confirmed_duplicate', 'not_duplicate')`, NOT NULL, DEFAULT 'pending')
- `reviewed_by` (INT UNSIGNED, NULL, FK -> `users.id` ON DELETE SET NULL)
- `review_notes` (TEXT, NULL)
- `created_at` (TIMESTAMP, NOT NULL, DEFAULT CURRENT_TIMESTAMP)
- `reviewed_at` (TIMESTAMP, NULL)
- Constraint: `chk_duplicate_not_self` prevents comparing a complaint with itself. Both complaint foreign key associations enforce `ON DELETE RESTRICT ON UPDATE RESTRICT` to ensure compatibility with MySQL 8 CHECK constraints.

### 3.16 `complaint_status_history`
Chronological transition journal for complaint state machines.
- `id` (INT UNSIGNED, PK, AUTO_INCREMENT)
- `complaint_id` (INT UNSIGNED, NOT NULL, FK -> `complaints.id` ON DELETE RESTRICT)
- `previous_status` (ENUM(...), NULL)
- `new_status` (ENUM(...), NOT NULL)
- `changed_by` (INT UNSIGNED, NULL, FK -> `users.id` ON DELETE SET NULL)
- `remarks` (TEXT, NULL)
- `changed_at` (TIMESTAMP, NOT NULL, DEFAULT CURRENT_TIMESTAMP)

---

## 4. Referential Integrity & Foreign Key Policies

To maintain institutional compliance and avoid data loss:
- **`ON DELETE RESTRICT`** is strictly applied across core business tables (`complaints`, `commitments`, `roles`, `resolutions`, `attachments`). If a user record or department is decommissioned, associated institutional grievances and ledger commitments cannot be cascade-deleted. Inactive accounts must be deactivated via `is_active = FALSE`.
- **`ON DELETE SET NULL`** is reserved for non-essential reference associations, such as `changed_by`, `reviewed_by`, or `department_head_id`, ensuring historical action records remain fully intact even if a referencing administrative user account is removed.
- **`ON UPDATE CASCADE`** is applied across foreign keys to preserve integrity if primary keys undergo migration, **except** for columns evaluated within MySQL 8 `CHECK` constraints (`attachments.complaint_id`, `attachments.resolution_id`, `duplicate_reviews.complaint_id`, `duplicate_reviews.potential_duplicate_id`). For these columns, MySQL 8 strictly forbids cascading updates/deletes alongside check constraints (Error 3823), requiring **`ON UPDATE RESTRICT`** and **`ON DELETE RESTRICT`**. This guarantees strict integrity without compromising primary key immutability.

---

## 5. Indexing & Search Strategy

1. **Exact-Match & Filter Indexes**:
   - `complaints`: `idx_complaints_status`, `idx_complaints_category_id`, `idx_complaints_department_id`, `idx_complaints_created_at`, `idx_complaints_student_id`.
   - `commitments`: `idx_commitments_status`, `idx_commitments_current_deadline`, `idx_commitments_responsible_user`.
   - `notifications`: Compound index `idx_notifications_recipient (recipient_user_id, is_read)` for instant unread notification count queries.
2. **Fulltext Search**:
   - `complaints`: FULLTEXT index `idx_complaints_search (title, description, location)` enables high-performance keyword searches across student complaints.
3. **Audit & Timeline Indexes**:
   - Indexed on `created_at` / `changed_at` / `assigned_at` across history and audit tables for rapid time-series dashboard filtering and SLA reporting.

---

## 6. Lifecycle States & Status Transitions

```
[Complaint Lifecycle]
submitted -> under_review -> assigned -> in_progress -> awaiting_verification -> resolved -> closed
     \                                                       |
      +-----> rejected                                       +-----> disputed -> reopened -> in_progress
```

- **Commitment Statuses**: `active`, `fulfilled`, `overdue`, `cancelled`
- **Deadline Extension Statuses**: `pending`, `approved`, `rejected`
- **Resolution Verification Statuses**: `pending`, `accepted`, `disputed`
- **Escalation Statuses**: `open`, `acknowledged`, `resolved`
- **Duplicate Review Statuses**: `pending`, `confirmed_duplicate`, `not_duplicate`

---

## 7. Commitment Immutability & Extension Logic

1. When a commitment is created:
   - `original_deadline` is established.
   - `current_deadline` is initialized to match `original_deadline`.
2. When a staff member requires more time:
   - A row is inserted in `deadline_extensions` with `approval_status = 'pending'`.
   - The commitment's `original_deadline` and `current_deadline` remain unaltered while awaiting review.
3. Upon review by HOD/Admin:
   - If **Rejected**: `deadline_extensions.approval_status` is set to `'rejected'`. No dates change.
   - If **Approved**: `deadline_extensions.approval_status` is set to `'approved'`. In the same transaction, `commitments.current_deadline` is updated to `deadline_extensions.requested_deadline`. `commitments.original_deadline` is **never updated**.

### Immutability Enforcement Mechanism
- The `trg_commitments_prevent_original_deadline_update` database trigger actively enforces that `commitments.original_deadline` cannot be altered once inserted (`SIGNAL SQLSTATE '45000'`).
- The trigger only guards `original_deadline`. Normal operational updates to `current_deadline` (via the future approved extension workflow), status changes (`active` -> `fulfilled` / `overdue` / `cancelled`), and completion timestamps (`fulfilled_at`) execute without restriction.
- **Architectural Scope Boundary**: The trigger is an integrity safeguard against accidental or unauthorized modification of the initial promise. The trigger does **not** validate or execute the extension approval workflow itself; that multi-step approval workflow and role-based validation will be implemented in the backend application services in subsequent tasks.

---

## 8. Audit History & Append-Only Governance

- `audit_logs` is structurally append-only. Application database users in production must not be granted `DELETE` or `UPDATE` privileges on `audit_logs`.
- Every transition of complaints is preserved in `complaint_status_history`.
- Reassignments are preserved via start/end timestamps in `complaint_assignments`.
- Human duplicate reviews prevent accidental deletion or uncoordinated merging of complaints.
