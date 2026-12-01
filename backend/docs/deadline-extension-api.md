# Campus Resolve Ledger — Deadline Extension API Documentation

The Deadline Extension module provides an institutional workflow for requesting, tracking, and reviewing adjustments to commitment completion deadlines.

---

## 1. Extension Lifecycle & Architecture

```
                    +---------------------------+
                    |          pending          |
                    +---------------------------+
                       /                     \
                      /                       \
        (HOD / Admin Approve)           (HOD / Admin Reject)
                    /                           \
                   v                             v
      +-------------------------+   +-------------------------+
      |        approved         |   |        rejected         |
      | (current_deadline moves)|   | (current_deadline stays)|
      +-------------------------+   +-------------------------+
              [TERMINAL]                    [TERMINAL]
```

### Core Business Rules & Invariants:
1. **Original Deadline Immutability**: `commitments.original_deadline` records the baseline institutional promise and is **strictly immutable**. No extension operation ever modifies `original_deadline`.
2. **Current Deadline Progression**: `commitments.current_deadline` is updated **only** upon formal approval of an extension request (`approval_status = 'approved'`).
3. **Rejection Invariant**: Rejection sets `approval_status = 'rejected'` with mandatory remarks; neither `original_deadline` nor `current_deadline` changes.
4. **Separation of Duties (Anti-Self-Approval)**: A requester is strictly prohibited from approving or rejecting their own extension request.
5. **Department Scoping**: Department Heads (HODs) can only review extensions for commitments belonging to their department. Administrators have global authority.
6. **Student Privacy**: Students have read-only visibility into extension history for complaints they filed.

---

## 2. API Endpoints Overview

| Method | Endpoint | Allowed Roles | Description |
|---|---|---|---|
| `POST` | `/api/commitments/:id/extensions` | `Staff` | Submit a deadline extension request for an active commitment. |
| `GET` | `/api/commitments/:id/extensions` | `Student`, `Staff`, `Department Head`, `Administrator` | Retrieve extension history for a specific commitment. |
| `GET` | `/api/extensions` | `Department Head`, `Administrator` | View extension review queue (with filters & pagination). |
| `GET` | `/api/extensions/:id` | `Student`, `Staff`, `Department Head`, `Administrator` | View details of a specific extension request. |
| `POST` | `/api/extensions/:id/approve` | `Department Head`, `Administrator` | Formally approve a pending extension request. |
| `POST` | `/api/extensions/:id/reject` | `Department Head`, `Administrator` | Formally reject a pending extension request. |

---

## 3. Endpoint Specifications

### 3.1 Submit Extension Request
- **Endpoint**: `POST /api/commitments/:id/extensions`
- **Authorized Roles**: `Staff` (must be assigned to the commitment)
- **Request Headers**: `Authorization: Bearer <token>`, `Content-Type: application/json`

#### Request Body
```json
{
  "requested_deadline": "2026-12-05T18:00:00.000Z",
  "reason": "Shipment of replacement optical fiber cabling delayed by vendor."
}
```
*Validation: `requested_deadline` must be an ISO 8601 future date later than the commitment's active `current_deadline`. `reason` must have at least 10 non-whitespace characters.*

#### Success Response (`201 Created`)
```json
{
  "success": true,
  "message": "Deadline extension requested successfully.",
  "data": {
    "extension": {
      "id": 101,
      "commitment_id": 45,
      "previous_deadline": "2026-11-28 17:00:00",
      "requested_deadline": "2026-12-05 18:00:00",
      "reason": "Shipment of replacement optical fiber cabling delayed by vendor.",
      "requested_by": 12,
      "approval_status": "pending",
      "created_at": "2026-11-26T01:00:00.000Z"
    }
  }
}
```

---

### 3.2 List Extension History for Commitment
- **Endpoint**: `GET /api/commitments/:id/extensions`
- **Authorized Roles**: `Student`, `Staff`, `Department Head`, `Administrator`
- **Scoping**:
  - `Student`: Only for complaints submitted by the student (`404` if not owner).
  - `Staff`: Only for commitments assigned to the staff member (`403` if not assigned).
  - `Department Head`: Only for commitments in their department (`403` if outside department).
  - `Administrator`: Global access.

#### Success Response (`200 OK`)
```json
{
  "success": true,
  "message": "Extension history retrieved successfully.",
  "data": {
    "extensions": [
      {
        "id": 101,
        "commitment_id": 45,
        "previous_deadline": "2026-11-28 17:00:00",
        "requested_deadline": "2026-12-05 18:00:00",
        "reason": "Shipment of replacement optical fiber cabling delayed by vendor.",
        "requested_by": 12,
        "requested_by_name": "John Doe",
        "approved_by": null,
        "approved_by_name": null,
        "approval_status": "pending",
        "approval_remarks": null,
        "requested_at": "2026-11-26 01:00:00",
        "reviewed_at": null
      }
    ]
  }
}
```

---

### 3.3 Get Extension Review Queue
- **Endpoint**: `GET /api/extensions`
- **Authorized Roles**: `Department Head`, `Administrator`
- **Query Parameters**:
  - `status` or `approval_status`: `'pending'` (default), `'approved'`, `'rejected'`, or `'all'`.
  - `commitment_id`: Optional positive integer.
  - `page`: Optional integer (default `1`).
  - `limit`: Optional integer (default `20`, max `50`).

#### Success Response (`200 OK`)
```json
{
  "success": true,
  "message": "Extension review queue retrieved successfully.",
  "data": [
    {
      "id": 101,
      "commitment_id": 45,
      "complaint_id": 12,
      "complaint_code": "CMP-2026-ABCD",
      "complaint_title": "Internet connectivity offline in Hostel 3",
      "responsible_user_id": 12,
      "responsible_user_name": "John Doe",
      "responsible_department_id": 2,
      "responsible_department_name": "IT Infrastructure",
      "previous_deadline": "2026-11-28 17:00:00",
      "requested_deadline": "2026-12-05 18:00:00",
      "reason": "Shipment of replacement optical fiber cabling delayed by vendor.",
      "requested_by": 12,
      "requested_by_name": "John Doe",
      "requested_by_email": "john.doe@campus.edu",
      "approved_by": null,
      "approved_by_name": null,
      "approval_status": "pending",
      "approval_remarks": null,
      "requested_at": "2026-11-26 01:00:00",
      "reviewed_at": null
    }
  ],
  "pagination": {
    "total": 1,
    "page": 1,
    "limit": 20,
    "total_pages": 1
  }
}
```

---

### 3.4 Get Individual Extension Details
- **Endpoint**: `GET /api/extensions/:id`
- **Authorized Roles**: `Student`, `Staff`, `Department Head`, `Administrator`
- **Scoping**: Respects ownership, assignment, and department boundaries; internal routing keys (`student_id`, `complaint_assigned_to`) are sanitized from output.

#### Success Response (`200 OK`)
```json
{
  "success": true,
  "message": "Extension details retrieved successfully.",
  "data": {
    "extension": {
      "id": 101,
      "commitment_id": 45,
      "complaint_id": 12,
      "complaint_code": "CMP-2026-ABCD",
      "complaint_title": "Internet connectivity offline in Hostel 3",
      "responsible_user_id": 12,
      "responsible_user_name": "John Doe",
      "responsible_department_id": 2,
      "responsible_department_name": "IT Infrastructure",
      "previous_deadline": "2026-11-28 17:00:00",
      "requested_deadline": "2026-12-05 18:00:00",
      "reason": "Shipment of replacement optical fiber cabling delayed by vendor.",
      "requested_by": 12,
      "requested_by_name": "John Doe",
      "requested_by_email": "john.doe@campus.edu",
      "approved_by": null,
      "approved_by_name": null,
      "approval_status": "pending",
      "approval_remarks": null,
      "requested_at": "2026-11-26 01:00:00",
      "reviewed_at": null
    }
  }
}
```

---

### 3.5 Approve Extension Request
- **Endpoint**: `POST /api/extensions/:id/approve`
- **Authorized Roles**: `Department Head`, `Administrator`

#### Request Body
```json
{
  "remarks": "Approved. Vendor supply chain invoice verified."
}
```
*Remarks are optional on approval.*

#### Success Response (`200 OK`)
```json
{
  "success": true,
  "message": "Deadline extension approved successfully.",
  "data": {
    "extension": {
      "id": 101,
      "commitment_id": 45,
      "approval_status": "approved",
      "approved_by": 20,
      "approval_remarks": "Approved. Vendor supply chain invoice verified.",
      "previous_deadline": "2026-11-28 17:00:00",
      "current_deadline": "2026-12-05 18:00:00",
      "original_deadline": "2026-11-28 17:00:00"
    }
  }
}
```

---

### 3.6 Reject Extension Request
- **Endpoint**: `POST /api/extensions/:id/reject`
- **Authorized Roles**: `Department Head`, `Administrator`

#### Request Body
```json
{
  "remarks": "Rejected: Local hardware stores carry this replacement part; expedite procurement locally."
}
```
*Validation: Remarks are strictly mandatory on rejection (minimum 5 non-whitespace characters).*

#### Success Response (`200 OK`)
```json
{
  "success": true,
  "message": "Deadline extension rejected successfully.",
  "data": {
    "extension": {
      "id": 101,
      "commitment_id": 45,
      "approval_status": "rejected",
      "approved_by": 20,
      "approval_remarks": "Rejected: Local hardware stores carry this replacement part; expedite procurement locally.",
      "previous_deadline": "2026-11-28 17:00:00",
      "current_deadline": "2026-11-28 17:00:00",
      "original_deadline": "2026-11-28 17:00:00"
    }
  }
}
```

---

## 4. Error Responses

| Status Code | Reason | Example Response |
|---|---|---|
| `400 Bad Request` | Invalid input, short reason/remarks, non-pending review attempt, or past date | `{"success": false, "message": "Reason for extension must be at least 10 non-whitespace characters."}` |
| `401 Unauthorized` | Missing, malformed, or expired Bearer token | `{"success": false, "message": "Authentication required. Authorization header is missing."}` |
| `403 Forbidden` | Insufficient role, cross-department HOD access, or self-approval attempt | `{"success": false, "message": "Separation of duties violation: Requesters are strictly prohibited from approving their own extension requests."}` |
| `404 Not Found` | Non-existent commitment/extension, or cross-student privacy probe | `{"success": false, "message": "Extension request not found."}` |
| `409 Conflict` | Competing pending extension exists, or stale deadline mismatch | `{"success": false, "message": "A deadline extension request is already pending review for this commitment."}` |
| `500 Internal Error` | Unexpected failure (sanitized, stack traces omitted) | `{"success": false, "message": "Internal server error."}` |
