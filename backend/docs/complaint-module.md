# Complaint Management Module Documentation

## 1. Overview & Architecture

The **Complaint Management Module** is a core component of the Campus Resolve Ledger application. It governs the end-to-end lifecycle of campus grievances, from submission by authenticated students through departmental routing, staff delegation, status transitions, and audit trail generation.

The module enforces:
- **Strict Role Boundaries**: Public registration only permits Students. Only authenticated Students can submit complaints. Only Administrators and Department Heads can assign staff. Only authorized roles can execute valid status transitions.
- **Role-Based Visibility Scoping**: Students see only their own complaints; Staff see complaints currently assigned to them; Department Heads see complaints routed to their authorized department; Administrators hold campus-wide visibility.
- **Transaction-Guarded Integrity**: Multi-table operations (creation, assignment, status change) execute inside ACID database transactions with automatic rollback on error.
- **Append-Only Auditing**: Every status change is captured in `complaint_status_history` and logged in `audit_logs`. Reassignments update `unassigned_at` on prior assignment rows rather than overwriting historical records.

---

## 2. API Endpoints

All complaint endpoints are mounted at `/api/complaints` and require a valid `Authorization: Bearer <token>` header.

### 2.1 Submit a Complaint
- **Route**: `POST /api/complaints`
- **Authorized Role**: `Student`
- **Request Body**:
  ```json
  {
    "title": "Ceiling fan malfunctioning in Room 202",
    "description": "The fan makes loud grinding noises and periodically stops spinning during lectures.",
    "category_id": 1,
    "department_id": 2,
    "location": "Room 202, Science Block",
    "severity": "medium"
  }
  ```
- **Validation**:
  - `title`: String (5–200 characters)
  - `description`: String (min 10 characters)
  - `category_id`: Positive integer; verified to exist and be active
  - `department_id`: Optional positive integer; verified to exist and be active
  - `location`: String (2–150 characters)
  - `severity`: Enum (`low`, `medium`, `high`, `critical`), default `medium`
  - `.strict()`: Rejects attempts to supply `student_id`, `complaint_code`, `status`, etc.
- **Response**: `201 Created`
  ```json
  {
    "success": true,
    "message": "Complaint submitted successfully.",
    "data": {
      "complaint": {
        "id": 1,
        "complaint_code": "CMP-2026-7K8P9",
        "student_id": 10,
        "title": "Ceiling fan malfunctioning in Room 202",
        "description": "...",
        "category_id": 1,
        "category_name": "Infrastructure & Facilities",
        "department_id": 2,
        "department_name": "Electrical Maintenance",
        "location": "Room 202, Science Block",
        "severity": "medium",
        "priority_score": 50.0,
        "priority_level": "medium",
        "status": "submitted",
        "created_at": "2026-11-25T14:45:00.000Z"
      }
    }
  }
  ```

---

### 2.2 List Complaints
- **Route**: `GET /api/complaints`
- **Authorized Roles**: `Student`, `Staff`, `Department Head`, `Administrator`
- **Query Parameters**:
  - `page`: Integer (min 1, default 1)
  - `limit`: Integer (min 1, max 50, default 10)
  - `status`: Optional enum filter
  - `category_id`: Optional positive integer
  - `department_id`: Optional positive integer (available to Administrators)
  - `search`: Optional string (searches `complaint_code`, `title`, `location`)
- **Role Visibility**:
  - `Student`: Filtered to `student_id = req.user.id`.
  - `Staff`: Filtered to complaints where active assignment (`unassigned_at IS NULL`) matches `assigned_to = req.user.id`.
  - `Department Head`: Filtered to complaints matching `department_id = req.user.department_id`.
  - `Administrator`: Unrestricted global campus visibility.
- **Response**: `200 OK`
  ```json
  {
    "success": true,
    "message": "Complaints retrieved successfully.",
    "data": [...],
    "pagination": {
      "total": 45,
      "page": 1,
      "limit": 10,
      "totalPages": 5,
      "hasNextPage": true,
      "hasPrevPage": false
    }
  }
  ```

---

### 2.3 Get Complaint Details
- **Route**: `GET /api/complaints/:id`
- **Authorized Roles**: `Student`, `Staff`, `Department Head`, `Administrator`
- **Ownership Enforcement**:
  - `Student`: Rejects requests for complaints belonging to other students with `404 Not Found` (enumeration protection).
  - `Staff`: Rejects complaints not actively assigned to the staff member with `404 Not Found`.
  - `Department Head`: Rejects complaints outside their assigned department with `404 Not Found`.
- **Response**: `200 OK`
  ```json
  {
    "success": true,
    "message": "Complaint details retrieved successfully.",
    "data": {
      "complaint": {
        "id": 1,
        "complaint_code": "CMP-2026-7K8P9",
        "title": "...",
        "description": "...",
        "status": "assigned",
        "student_name": "Alice Smith",
        "student_identifier": "1MS21CS001",
        "current_assigned_staff_name": "Dr. John Doe",
        "status_history": [...],
        "assignment_history": [...]
      }
    }
  }
  ```

---

### 2.4 Assign / Reassign Complaint
- **Route**: `POST /api/complaints/:id/assign`
- **Authorized Roles**: `Administrator`, `Department Head`
- **Request Body**:
  ```json
  {
    "assigned_to": 25,
    "department_id": 2,
    "assignment_notes": "Please inspect the breaker box on priority."
  }
  ```
- **Validation Rules**:
  - Target user must exist and be active (`is_active = TRUE`).
  - Target user must possess `Staff` or `Department Head` role.
  - If requester is a `Department Head`, target user and complaint must belong to the HOD's department.
- **Transaction Operations**:
  1. Closes any existing active assignment by setting `unassigned_at = CURRENT_TIMESTAMP`.
  2. Inserts new row into `complaint_assignments`.
  3. Transitions complaint status to `assigned` (if previously `submitted` or `under_review`).
  4. Records transition in `complaint_status_history`.
  5. Records audit log in `audit_logs`.
- **Response**: `200 OK`

---

### 2.5 Update Complaint Status
- **Route**: `PATCH /api/complaints/:id/status`
- **Authorized Roles**: `Staff`, `Department Head`, `Administrator`
- **Request Body**:
  ```json
  {
    "status": "in_progress",
    "remarks": "Technician dispatched to Room 202."
  }
  ```
- **Validation**:
  - Validates that the requested transition exists in the transition matrix.
  - Verifies that the requester's role is authorized for that specific transition.
  - Staff members can only update complaints currently assigned to them.
  - Department Heads can only update complaints within their department.
  - **No role (including Administrator) can directly resolve or close complaints via this endpoint**: Complaints must transition through `awaiting_verification` to the student resolution-verification workflow (Task 6+). Direct transition to `resolved` or `closed` is strictly blocked.
- **Transaction Operations**:
  1. Updates `complaints.status` and `closed_at` timestamp if applicable.
  2. Inserts transition record into `complaint_status_history`.
  3. Appends event to `audit_logs`.
- **Response**: `200 OK`

---

## 3. Role-Permission Matrix

| Operation | Student | Staff | Department Head | Administrator |
|---|:---:|:---:|:---:|:---:|
| `POST /api/complaints` (Submit) | **Yes** | No | No | No |
| `GET /api/complaints` (List) | Own records | Assigned records | Department records | All records |
| `GET /api/complaints/:id` (View) | Own record | Assigned record | Department record | All records |
| `POST /api/complaints/:id/assign` (Assign/Reassign) | No | No | Department staff | Any staff |
| `PATCH /api/complaints/:id/status` (Update status) | No | Assigned records | Department records | All records |

---

## 4. Status Transition Matrix

| Current Status | Allowed Next Statuses | Authorized Roles |
|---|---|---|
| `submitted` | `under_review` | Department Head, Administrator |
| | `assigned` | Department Head, Administrator |
| | `rejected` | Department Head, Administrator |
| `under_review` | `assigned` | Department Head, Administrator |
| | `rejected` | Department Head, Administrator |
| `assigned` | `in_progress` | Assigned Staff, Department Head, Administrator |
| | `under_review` | Department Head, Administrator |
| | `rejected` | Department Head, Administrator |
| `in_progress` | `awaiting_verification` | Assigned Staff, Department Head, Administrator |
| | `under_review` | Department Head, Administrator |
| `awaiting_verification` | `reopened` | Department Head, Administrator |
| | `under_review` | Department Head, Administrator |
| `reopened` | `in_progress` | Assigned Staff, Department Head, Administrator |
| | `assigned` | Department Head, Administrator |
| | `under_review` | Department Head, Administrator |
| `resolved` | `reopened` | Department Head, Administrator |
| `rejected` | `under_review` | Administrator |
| `closed` | *None* | *Terminal state* |

---

## 5. Proposed Database Migrations

- [003_add_student_identifier_unique.sql](../migrations/003_add_student_identifier_unique.sql): Replaces the non-unique index `idx_users_student_identifier` with `uq_users_student_identifier` on `users.student_identifier` to prevent duplicate student identifiers at the database engine level while allowing `NULL` for staff/admins.

---

## 6. Known Scope Boundaries (Unimplemented Modules)

- **Commitments & Deadlines**: Module handles complaint assignments and lifecycle states. Commitment pledges, immutable original deadlines, and deadline extensions will be implemented in subsequent tasks.
- **Resolution Verification**: Transition from `awaiting_verification` to `resolved` via student sign-off / dispute will be implemented in the resolution verification module.
- **File Attachments**: Uploading and associating file evidence will be handled in the file storage module.
