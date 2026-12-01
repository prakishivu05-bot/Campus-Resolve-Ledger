# Commitment & Deadline Management Module Documentation

**Project:** Campus Resolve Ledger — Campus Complaint & Commitment Accountability System  
**Module:** Commitment & Deadline Management (Task 6)  
**Location:** `backend/src/`  
**Architecture:** Node.js, Express, MySQL 8 (InnoDB), Zod  

---

## 1. Module Purpose

The Commitment & Deadline Management module establishes institutional accountability by allowing assigned staff members and authorized departmental leaders to record formal, binding promises for resolving student complaints.

A commitment captures:
* The linked complaint.
* The responsible staff member bound to the outcome.
* The responsible department.
* The formal required action / action statement.
* The expected outcome.
* The original deadline (strictly immutable once created).
* The current deadline (subject to formal extension workflows in subsequent modules).
* Lifecycle status (`active`, `fulfilled`, `overdue`, `cancelled`).
* Complete audit logging of creation and status mutations.

---

## 2. Database Relationships

The module operates directly on the established `commitments` table in MySQL 8:

```
  +------------------+
  |    complaints    |<-----------------------+
  +------------------+                        |
           ^                                  |
           |                                  |
  +------------------+             +----------------------+
  |      users       |<------------|     commitments      |
  | (staff/creators) |             +----------------------+
  +------------------+             | id                   |
           ^                       | complaint_id (FK)    |
           |                       | responsible_user (FK)|
  +------------------+             | responsible_dept (FK)|
  |   departments    |<------------| created_by (FK)      |
  +------------------+             | required_action      |
                                   | expected_outcome     |
                                   | original_deadline    |
                                   | current_deadline     |
                                   | status               |
                                   | fulfilled_at         |
                                   | created_at           |
                                   | updated_at           |
                                   +----------------------+
```

### Key Integrity Constraints:
* `chk_commitments_deadline_validity`: Enforces `current_deadline >= original_deadline`.
* `trg_commitments_prevent_original_deadline_update`: MySQL BEFORE UPDATE trigger enforcing that `original_deadline` can NEVER be modified after row creation.
* Foreign keys ensure referential integrity with `ON DELETE RESTRICT ON UPDATE CASCADE` to prevent orphaned commitments.

---

## 3. API Endpoints

| Method | Path | Authorized Roles | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/complaints/:id/commitments` | `Staff`, `Department Head`, `Administrator` | Creates a formal commitment for an active complaint |
| `GET` | `/api/complaints/:id/commitments` | `Student` (owner), `Staff` (assigned), `Department Head` (dept), `Administrator` | Lists all commitments for a complaint |
| `GET` | `/api/commitments/:id` | `Student` (owner), `Staff` (assigned), `Department Head` (dept), `Administrator` | Retrieves single commitment details |
| `PATCH` | `/api/commitments/:id/status` | `Staff` (responsible), `Department Head` (dept), `Administrator` | Updates commitment status (`fulfilled`, `overdue`, `cancelled`) |

---

## 4. Request & Response Examples

### 4.1 Create Commitment

**Request:**
`POST /api/complaints/101/commitments`  
Headers: `Authorization: Bearer <TOKEN>`  
Body:
```json
{
  "required_action": "Replace faulty capacitor and clean cooling vents in main electrical hub",
  "expected_outcome": "Power restored with full load stability in Academic Block 2",
  "deadline": "2026-12-05T18:00:00.000Z"
}
```

*Note: The API accepts either `required_action` or `action_statement` as the action statement field.*

**Response (201 Created):**
```json
{
  "success": true,
  "message": "Commitment created successfully.",
  "data": {
    "commitment": {
      "id": 88,
      "complaint_id": 101,
      "responsible_user_id": 12,
      "responsible_department_id": 2,
      "created_by": 12,
      "required_action": "Replace faulty capacitor and clean cooling vents in main electrical hub",
      "expected_outcome": "Power restored with full load stability in Academic Block 2",
      "original_deadline": "2026-12-05 18:00:00",
      "current_deadline": "2026-12-05 18:00:00",
      "status": "active"
    }
  }
}
```

### 4.2 List Commitments for Complaint

**Request:**
`GET /api/complaints/101/commitments`  
Headers: `Authorization: Bearer <TOKEN>`  

**Response (200 OK):**
```json
{
  "success": true,
  "message": "Commitments retrieved successfully.",
  "data": [
    {
      "id": 88,
      "complaint_id": 101,
      "responsible_user_id": 12,
      "responsible_user_name": "John Doe",
      "responsible_user_email": "john.doe@campus.edu",
      "responsible_department_id": 2,
      "responsible_department_name": "Electrical Works",
      "created_by": 12,
      "created_by_name": "John Doe",
      "required_action": "Replace faulty capacitor and clean cooling vents in main electrical hub",
      "expected_outcome": "Power restored with full load stability in Academic Block 2",
      "original_deadline": "2026-12-05T18:00:00.000Z",
      "current_deadline": "2026-12-05T18:00:00.000Z",
      "status": "active",
      "fulfilled_at": null,
      "created_at": "2026-11-25T15:30:00.000Z",
      "updated_at": "2026-11-25T15:30:00.000Z"
    }
  ]
}
```

### 4.3 Update Commitment Status

**Request:**
`PATCH /api/commitments/88/status`  
Headers: `Authorization: Bearer <TOKEN>`  
Body:
```json
{
  "status": "fulfilled"
}
```

**Response (200 OK):**
```json
{
  "success": true,
  "message": "Commitment status updated successfully.",
  "data": {
    "id": 88,
    "complaint_id": 101,
    "status": "fulfilled",
    "fulfilled_at": "2026-11-25T16:00:00.000Z"
  }
}
```

---

## 5. Authorization Rules

1. **Students:**
   * Strictly prohibited from creating commitments (`403 Forbidden`).
   * Strictly prohibited from updating commitment statuses (`403 Forbidden`).
   * Can only view commitments associated with their own submitted complaints (`student_id = req.user.id`). Lookups on complaints belonging to others return `404 Not Found` to prevent ID enumeration.
2. **Staff:**
   * Can only create commitments for complaints actively assigned to them (`complaints.current_assigned_to = req.user.id`).
   * Cannot assign commitments to other staff members.
   * Can view commitments for complaints assigned to them or where they are the designated responsible staff.
   * Can update status from `active` or `overdue` to `fulfilled`.
   * Cannot cancel commitments (`403 Forbidden` - cancellation requires administrative authority).
   * Cannot reopen fulfilled commitments (`403 Forbidden`).
3. **Department Heads (HOD):**
   * Can create commitments for complaints within their department (`complaints.department_id = req.user.department_id`).
   * Can only designate responsible staff members who belong to their department (`users.department_id = req.user.department_id`).
   * Can view commitments within their department.
   * Can update commitment statuses (including cancellation and reopening) within their department.
4. **Administrators:**
   * Global access across all complaints, departments, and commitments.
   * Can designate any active staff member as the responsible actor.

---

## 6. Status Transitions

Supported schema statuses: `['active', 'fulfilled', 'overdue', 'cancelled']`

* `active` $\rightarrow$ `['fulfilled', 'overdue', 'cancelled']`
* `overdue` $\rightarrow$ `['fulfilled', 'cancelled']`
* `fulfilled` $\rightarrow$ `['active']` (Department Head / Administrator only; **mandatory non-empty reason required**)
* `cancelled` $\rightarrow$ `[]` (Terminal state; no transitions permitted)

### Reopening Hardening (Task 6.1):
When transitioning a fulfilled commitment back to `active`:
* Only `Department Head` (within authorized department) and `Administrator` are authorized.
* Attempts by `Staff` or `Student` to reopen are rejected with `403 Forbidden`.
* A meaningful, non-empty `reason` or `reopening_reason` (minimum 5 characters) must be provided in the request payload. Reopening attempts without a reason are rejected with `400 Bad Request`.
* The reason, authenticated actor (`actor_user_id`), and action (`commitment_reopened`) are immutably recorded in the `audit_logs` table JSON metadata (`new_values.reason`).
* `original_deadline` and `current_deadline` remain strictly unmodified during reopening.

### Institutional Decoupling Guarantee:
Marking a commitment as `fulfilled` updates `commitments.status` and `commitments.fulfilled_at`, but **strictly does NOT mark the associated complaint as `resolved` or `closed`**. Resolution verification and closure remain exclusively part of the student verification workflow.

---

## 7. Deadline Integrity

* **Original Deadline (`original_deadline`):**
  * Stored upon commitment creation as an immutable timestamp.
  * Verified to be in the future relative to creation time.
  * Omitted from all `UPDATE` SQL statements.
  * Protected at the database layer by MySQL trigger `trg_commitments_prevent_original_deadline_update`.
* **Current Deadline (`current_deadline`):**
  * Initially initialized to `original_deadline`.
  * Cannot be earlier than `original_deadline` (enforced by CHECK constraint `chk_commitments_deadline_validity`).
  * Adjustments to `current_deadline` are prohibited from direct client mutation in Task 6 and reserved for the formal extension approval workflow in Task 7.

---

## 8. Test Results

* All 107 tests across 31 test suites passed with a 100% pass rate.
* Covered test vectors include:
  1. Successful commitment creation by assigned staff.
  2. Missing complaint rejection (404) and closed/rejected complaint rejection (400).
  3. Unauthorized staff assignment rejection (403).
  4. Student creation rejection (403).
  5. HOD cross-department complaint and staff boundary rejection (403).
  6. Administrator cross-department creation authorization.
  7. Past and malformed deadline rejection.
  8. Missing or short action statement / expected outcome rejection.
  9. Original deadline preservation verification during update and create.
  10. Role-based scoping and retrieval authorization (Student, Staff, HOD, Admin).
  11. Valid and invalid status transitions (including terminal cancellation and staff cancellation rejection).
  12. Audit log creation in transaction for creates and status updates.
  13. Transaction rollback on database failure.
  14. Inactive staff member rejection.
  15. Complaint access restriction bypass prevention.

---

## 9. Limitations & Forward Scope

* **Deadline Extension Requests:** Handled in Task 7 via the `deadline_extensions` table and dedicated approval endpoints.
* **Resolution Verification:** Handled in subsequent resolution verification modules; commitment fulfillment is decoupled from complaint resolution.
