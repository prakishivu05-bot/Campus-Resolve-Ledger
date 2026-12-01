# Campus Resolve Ledger — Analytics & Reporting Module Pre-Implementation Audit Report

**Task:** Task 9.2 — Analytics & Reporting Module Pre-Implementation Audit  
**Date:** November 2026  
**Auditor:** Antigravity AI (Engineering Audit Team)  
**Target System:** `Campus-Resolve-Ledger/backend/`  
**Database:** `campus_resolve_ledger_crl` (MySQL 8.0.46 via user `crl_app`)  
**Audit Status:** Complete Read-Only Technical Audit

---

## 1. Executive Summary

This pre-implementation audit investigates the operational metrics, reporting capabilities, data model integrity, indexing, role-based scoping, and performance risks for the future Analytics & Reporting Module of Campus Resolve Ledger.

### Key Conclusions
1. **Rich Underpinning Data Model:** The database schema captures rich longitudinal lifecycle data: immutable original deadlines (`commitments.original_deadline` protected by database triggers), extension histories (`deadline_extensions`), reassignment histories (`complaint_assignments`), transition timestamps (`complaint_status_history`), resolution verifications (`resolution_verifications`), and immutable audit logs (`audit_logs`).
2. **High Feasibility for Core Operational Metrics:** 12 of the 14 operational metrics can be computed directly and accurately with the current schema. Only metrics relating to unpopulated tables (e.g., `escalations`, which currently has 0 rows and no service implementation) or those requiring clear definition of timezone boundaries have caveats.
3. **Strict Role-Scoping Required:** Analytical queries must be bounded by role to prevent institutional data leakage. Department Heads must be restricted to their department, Staff to their own assigned workload, and Students to their submitted grievances.
4. **Join Multiplication Risk Identified:** Several entities (complaints to assignments, commitments to extensions, resolutions to verifications) exhibit 1-to-many relationships. Naive joins across multiple 1:N relations will produce cartesian inflation; aggregation must be structured using independent subqueries, CTEs, or partitioned window functions.
5. **No Existing Analytics Code:** The backend currently contains 0 analytics routes, controllers, or services. All reporting must be engineered cleanly following the repository's established layered architecture.

---

## 2. Actual Data Model Inventory

| Table Name | Relevant Analytics Columns | Key Relationships & Foreign Keys | Data Types & Time Semantics |
| :--- | :--- | :--- | :--- |
| **`complaints`** | `id`, `complaint_code`, `student_id`, `category_id`, `department_id`, `severity`, `priority_score`, `priority_level`, `status`, `created_at`, `closed_at` | FK -> `users(id)`<br>FK -> `categories(id)`<br>FK -> `departments(id)` | `created_at` (TIMESTAMP)<br>`closed_at` (TIMESTAMP NULL)<br>`status` ENUM (9 states) |
| **`complaint_status_history`** | `id`, `complaint_id`, `previous_status`, `new_status`, `changed_by`, `changed_at` | FK -> `complaints(id)`<br>FK -> `users(id)` | `changed_at` (TIMESTAMP)<br>Enables historical lifecycle duration analysis. |
| **`complaint_assignments`** | `id`, `complaint_id`, `assigned_to`, `assigned_by`, `department_id`, `assigned_at`, `unassigned_at` | FK -> `complaints(id)`<br>FK -> `users(id)`<br>FK -> `departments(id)` | `assigned_at` (TIMESTAMP)<br>`unassigned_at` (TIMESTAMP NULL)<br>Active assignment: `unassigned_at IS NULL`. |
| **`commitments`** | `id`, `complaint_id`, `responsible_user_id`, `responsible_department_id`, `original_deadline`, `current_deadline`, `status`, `created_at`, `fulfilled_at` | FK -> `complaints(id)`<br>FK -> `users(id)`<br>FK -> `departments(id)` | `original_deadline` (DATETIME, immutable)<br>`current_deadline` (DATETIME)<br>`fulfilled_at` (TIMESTAMP NULL) |
| **`deadline_extensions`** | `id`, `commitment_id`, `previous_deadline`, `requested_deadline`, `approval_status`, `requested_at`, `reviewed_at` | FK -> `commitments(id)`<br>FK -> `users(id)` | `approval_status` ENUM ('pending', 'approved', 'rejected')<br>`requested_at`, `reviewed_at` (TIMESTAMP) |
| **`resolutions`** | `id`, `complaint_id`, `commitment_id`, `submitted_by`, `status`, `submitted_at` | FK -> `complaints(id)`<br>FK -> `commitments(id)`<br>FK -> `users(id)` | `status` ENUM ('submitted', 'accepted', 'disputed')<br>`submitted_at` (TIMESTAMP) |
| **`resolution_verifications`** | `id`, `resolution_id`, `verified_by`, `verification_status`, `remarks`, `verified_at` | FK -> `resolutions(id)`<br>FK -> `users(id)` | `verification_status` ENUM ('pending', 'accepted', 'disputed')<br>`verified_at` (TIMESTAMP) |
| **`escalations`** | `id`, `commitment_id`, `complaint_id`, `escalated_to`, `escalation_level`, `status`, `created_at`, `resolved_at` | FK -> `commitments(id)`<br>FK -> `complaints(id)`<br>FK -> `users(id)` | `status` ENUM ('open', 'acknowledged', 'resolved')<br>`created_at`, `resolved_at` (TIMESTAMP) |
| **`departments`** | `id`, `department_name`, `is_active` | Ref by complaints, assignments, users | Reference table for departmental categorization. |
| **`categories`** | `id`, `category_name`, `is_active` | Ref by complaints | Reference taxonomy for campus grievances. |
| **`users`** | `id`, `full_name`, `role_id`, `department_id`, `is_active` | FK -> `roles(id)`<br>FK -> `departments(id)` | Stakeholders: Students, Staff, HOD, Admin. |
| **`audit_logs`** | `id`, `actor_user_id`, `entity_type`, `entity_id`, `action`, `created_at` | FK -> `users(id)` | Immutable verification of system actions. |

---

## 3. Metric Feasibility Matrix (14 Mandatory Operational Metrics)

| # | Operational Metric | Source Table(s) & Column(s) | Proposed SQL / Calculation Logic | Directly Available? | Accuracy & Limitations Assessment |
| :-: | :--- | :--- | :--- | :-: | :--- |
| **1** | **Total complaints** | `complaints.id` | `SELECT COUNT(id) FROM complaints [WHERE filters]` | ✅ Yes | **100% accurate.** Direct count. Can be filtered by date range, department, category, and severity. |
| **2** | **Complaints by current status** | `complaints.status` | `SELECT status, COUNT(*) FROM complaints [WHERE filters] GROUP BY status` | ✅ Yes | **100% accurate.** Bounded by 9 ENUM values (`submitted`, `under_review`, `assigned`, `in_progress`, `awaiting_verification`, `reopened`, `resolved`, `closed`, `rejected`). |
| **3** | **Complaints by department** | `complaints.department_id`, `departments.department_name` | `SELECT c.department_id, COALESCE(d.department_name, 'Unassigned') AS dept_name, COUNT(*) FROM complaints c LEFT JOIN departments d ON c.department_id = d.id GROUP BY c.department_id, d.department_name` | ✅ Yes | **Accurate with caveat:** Unrouted complaints have `department_id IS NULL`. Query must use `LEFT JOIN` and label nulls as "Unassigned / General". |
| **4** | **Complaints by category** | `complaints.category_id`, `categories.category_name` | `SELECT c.category_id, cat.category_name, COUNT(*) FROM complaints c JOIN categories cat ON c.category_id = cat.id GROUP BY c.category_id, cat.category_name` | ✅ Yes | **100% accurate.** `category_id` is mandatory (`NOT NULL`) in `complaints`. |
| **5** | **Complaints submitted over time** | `complaints.created_at` | `SELECT DATE(created_at) as day, COUNT(*) FROM complaints WHERE created_at BETWEEN ? AND ? GROUP BY DATE(created_at) ORDER BY day ASC` | ✅ Yes | **Accurate with timezone caveat:** `created_at` is `TIMESTAMP` (UTC). Must convert to local campus timezone (`CONVERT_TZ(created_at, '+00:00', '+05:30')`) to avoid boundary shifts. |
| **6** | **Average time: submission to assignment** | `complaints.created_at`, `complaint_assignments.assigned_at` | `SELECT AVG(TIMESTAMPDIFF(SECOND, c.created_at, first_assign.first_assigned_at)) AS avg_assignment_seconds FROM complaints c JOIN (SELECT complaint_id, MIN(assigned_at) AS first_assigned_at FROM complaint_assignments GROUP BY complaint_id) first_assign ON c.id = first_assign.complaint_id` | ⚠️ Needs History Join | **Accurate when properly aggregated:** Must strictly use `MIN(assigned_at)` to measure first assignment SLA. Must exclude complaints never assigned (`assigned_at IS NULL`). |
| **7** | **Average time: submission to verified closure** | `complaints.created_at`, `complaints.closed_at` | `SELECT AVG(TIMESTAMPDIFF(SECOND, created_at, closed_at)) AS avg_resolution_seconds FROM complaints WHERE status = 'closed' AND closed_at IS NOT NULL` | ✅ Yes | **Accurate.** `closed_at` is populated exclusively upon verified closure (Task 8.2B). If a complaint was reopened and re-closed, `closed_at` reflects the final closure date. |
| **8** | **Open and overdue commitments** | `commitments.status`, `commitments.current_deadline` | • Open: `WHERE status = 'active'`<br>• Overdue (stored): `WHERE status = 'overdue'`<br>• Overdue (real-time): `WHERE status = 'active' AND current_deadline < NOW()` | ⚠️ Real-Time Semantics | **Important Semantic Nuance:** Relying solely on `status = 'overdue'` can undercount if an automated background updater has not run. Real-time metric must evaluate `(status = 'overdue' OR (status = 'active' AND current_deadline < NOW()))`. |
| **9** | **Commitments fulfilled on time vs late** | `commitments.status`, `commitments.fulfilled_at`, `commitments.current_deadline`, `commitments.original_deadline` | • On-time (Extended SLA): `status = 'fulfilled' AND fulfilled_at <= current_deadline`<br>• On-time (Original SLA): `status = 'fulfilled' AND fulfilled_at <= original_deadline`<br>• Late: `status = 'fulfilled' AND fulfilled_at > current_deadline` | ✅ Yes | **High Analytical Value:** Campus Resolve Ledger can report two distinct metrics: **Original Promise Adherence** vs **Extended Delivery Adherence**. Crucial for governance. |
| **10** | **Deadline extension counts (Req/App/Rej)** | `deadline_extensions.approval_status` | `SELECT approval_status, COUNT(*) FROM deadline_extensions GROUP BY approval_status` | ✅ Yes | **100% accurate.** Bounded by ENUM ('pending', 'approved', 'rejected'). Can compute extension approval rate (`approved / total_reviewed`). |
| **11** | **Resolution acceptance vs dispute counts** | `resolution_verifications.verification_status` | `SELECT verification_status, COUNT(*) FROM resolution_verifications GROUP BY verification_status` | ✅ Yes | **100% accurate.** Bounded by ENUM ('accepted', 'disputed'). Provides critical quality metric on staff work quality. |
| **12** | **Reopened complaint counts** | `complaint_status_history.new_status` | `SELECT COUNT(DISTINCT complaint_id) FROM complaint_status_history WHERE new_status = 'reopened'` | ⚠️ Needs History Table | **Accurate via History:** Querying `complaints.status = 'reopened'` only returns *currently* reopened complaints. Querying `complaint_status_history` returns all complaints that were ever disputed/reopened. |
| **13** | **Escalation counts and outstanding escalations** | `escalations.status`, `escalations.escalation_level` | `SELECT status, COUNT(*) FROM escalations GROUP BY status` (Outstanding: `status IN ('open', 'acknowledged')`) | ⚠️ Table Unpopulated | **Schema exists, but 0 data:** Table schema is ready in MySQL, but no backend service currently creates escalations. Metric will report 0 until Task 10 (Escalations). |
| **14** | **Staff workload (Active assignments & commitments)** | `complaint_assignments.assigned_to`, `complaint_assignments.unassigned_at`, `commitments.responsible_user_id`, `commitments.status` | • Active complaints: `FROM complaint_assignments ca JOIN complaints c ON ca.complaint_id = c.id WHERE ca.unassigned_at IS NULL AND c.status NOT IN ('closed', 'rejected')`<br>• Active commitments: `FROM commitments WHERE status = 'active'` | ✅ Yes | **Accurate.** Must group by `user_id` and join with `users` to present staff name and department. Must not double-count reassigned complaints. |

---

## 4. Role-Based Reporting Scopes & Authorization

To maintain institutional privacy and prevent unauthorized surveillance or data harvesting:

```
[Administrator]
  └── Institution-Wide Access: Global KPI cards, all departments, all categories, system-wide SLA trends.
[Department Head (HOD)]
  └── Department-Scoped Access: Only their department (c.department_id = req.user.department_id).
       Staff workload breakdown, departmental SLA compliance, dispute rates.
[Staff]
  └── Self-Workload Scope: Only their assigned complaints (ca.assigned_to = req.user.id)
       and responsible commitments (cm.responsible_user_id = req.user.id).
[Student]
  └── Personal Grievance Scope: Only complaints submitted by student (c.student_id = req.user.id).
```

### Detailed Authorization Policies:
1. **Student Role:**
   - Permitted: Summary of personal complaints (total submitted, active, awaiting verification, closed).
   - Prohibited: Access to staff workload, departmental comparison, extension statistics, or global dispute rates. Any attempt must return `403 Forbidden`.
2. **Staff Role:**
   - Permitted: Personal operational dashboard (complaints assigned to them, active commitments, approaching deadlines, personal fulfillment on-time rate).
   - Prohibited: Peer staff comparison, other departments' workload, or overall institutional performance.
3. **Department Head (HOD) Role:**
   - Permitted: Aggregate statistics strictly scoped to `req.user.department_id`. Breakdown of departmental staff workload, department-level extension frequency, dispute ratios.
   - Prohibited: Cross-department visibility (viewing another department's internal workload or grievances).
4. **Administrator Role:**
   - Permitted: Global access across all departments, cross-department comparison, system-wide average SLA times, category heatmaps, and audit summaries.

---

## 5. Query Performance, Indexing & Accuracy Risks

### 5.1 Join Multiplication (Cartesian Explosion Risk)
- **The Pitfall:** In MySQL, joining 1:N relations simultaneously (e.g., joining a complaint to its assignments, commitments, and status history rows) multiplies rows (`N * M * K`). Naive `COUNT(commitments.id)` on such a join returns inflated counts.
- **Remedy:** Never join multiple 1:N relations in a single flat query. Use CTEs (Common Table Expressions) or independent subqueries for each dimensional aggregate:
  ```sql
  SELECT 
    d.id,
    d.department_name,
    COALESCE(comp.total_complaints, 0) AS total_complaints,
    COALESCE(comm.active_commitments, 0) AS active_commitments
  FROM departments d
  LEFT JOIN (
    SELECT department_id, COUNT(*) AS total_complaints 
    FROM complaints GROUP BY department_id
  ) comp ON d.id = comp.department_id
  LEFT JOIN (
    SELECT responsible_department_id, COUNT(*) AS active_commitments 
    FROM commitments WHERE status = 'active' GROUP BY responsible_department_id
  ) comm ON d.id = comm.responsible_department_id;
  ```

### 5.2 Date Type & Timezone Mismatch Risks
- `TIMESTAMP` vs `DATETIME`:
  - `complaints.created_at`, `complaints.closed_at`, `commitments.fulfilled_at` are `TIMESTAMP` (converted to UTC on write, converted to session timezone on read).
  - `commitments.original_deadline`, `commitments.current_deadline` are `DATETIME` (stored as literal dates without timezone conversion).
- **Risk:** Comparing `fulfilled_at <= current_deadline` directly in SQL can be off by the session timezone offset (e.g., 5.5 hours in IST).
- **Remedy:** Ensure the MySQL session runs in a deterministic timezone (e.g., `SET time_zone = '+00:00'` or application-level UTC formatting) when evaluating deadline comparisons.

### 5.3 Existing Index Coverage Assessment
- **Existing Strengths:**
  - `complaints`: Indexed on `status`, `category_id`, `department_id`, `created_at`, `student_id`.
  - `commitments`: Indexed on `status`, `current_deadline`, `responsible_user_id`, `responsible_department_id`.
  - `complaint_status_history`: Indexed on `complaint_id`, `new_status`, `changed_at`.
  - `complaint_assignments`: Indexed on `complaint_id`, `assigned_to`, `department_id`, `assigned_at`.
  - `deadline_extensions`: Indexed on `commitment_id`, `approval_status`, `requested_at`.
- **Performance Optimization Recommendations for Scale (Future):**
  - Composite index `(department_id, status, created_at)` on `complaints` for rapid departmental dashboard date-range filtering.
  - Composite index `(responsible_user_id, status)` on `commitments` for fast staff workload queries.
  - Filtered index on `complaint_assignments (complaint_id, unassigned_at)` for instant active assignment lookup.

---

## 6. Recommended Endpoint Structure (For Future Implementation)

```
GET /api/analytics/dashboard
  ├── Query: ?startDate=&endDate=&departmentId=
  └── Returns high-level KPI cards (Total, In Progress, Awaiting Verification, Closed, Reopened Rate)

GET /api/analytics/complaints-by-status
  └── Returns distribution of complaints across the 9 lifecycle statuses

GET /api/analytics/complaints-by-department
  └── Scoped: Global for Admin; own department for HOD; blocked for Staff/Student

GET /api/analytics/complaints-by-category
  └── Category distribution with severity breakdown

GET /api/analytics/time-to-resolution
  └── Average assignment time, average resolution time, and 30-day rolling trend

GET /api/analytics/commitment-adherence
  └── On-time vs late fulfillment (original SLA vs extended SLA), extension approval rate

GET /api/analytics/staff-workload
  └── Scoped: HOD (department staff) / Admin (all); active complaints and open commitments per staff
```

---

## 7. Required Test Cases (For Future Implementation)

1. **Role-Based Scoping Tests:**
   - Admin receives global metrics across all departments.
   - HOD querying dashboard receives counts strictly filtered to `department_id`.
   - Staff receives 403 when requesting departmental workload analytics.
   - Student receives 403 when requesting institutional metrics.
2. **Calculation Accuracy Tests:**
   - Total complaints matches raw SQL `COUNT(*)`.
   - First-assignment duration excludes subsequent reassignments.
   - Verified closure duration excludes unclosed complaints.
   - On-time commitment calculation accounts for approved extensions without corrupting original SLA tracking.
   - Reopened complaint metric counts complaints that have ever been reopened via history.
3. **Cartesian Product Regression Test:**
   - Verify that adding multiple assignments, commitments, and extensions to a complaint does not multiply complaint count totals in multi-table aggregated reports.
