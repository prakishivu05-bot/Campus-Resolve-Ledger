# Task 38A — Complete Complaint Lifecycle Audit & Resolve AI Requirements Alignment

**Project:** Campus Resolve Ledger (`amulya-codes27/Campus-Resolve-Ledger`)  
**Mode:** Discovery, auditing, and architecture planning only (no source-code or DB modifications in Task 38A).

---

## 1. Existing Architecture & Lifecycle Summary

- **Backend (`backend/src/`):** Express 5 (`app.js`), 12 route modules, 14 services, `mysql2/promise` pool, `authenticate` (live MySQL user + `is_active` validation), `authorizeRoles` (`Student`, `Staff`, `Department Head`, `Administrator`), `AuditService`, `NotificationService`, and `SchedulerService`.
- **Actual Complaint Statuses (`001_initial_schema.sql` lines 106–116):**
  `submitted`, `under_review`, `assigned`, `in_progress`, `awaiting_verification`, `reopened`, `resolved`, `closed`, `rejected`.
- **Actual Transitions (`complaint.service.js` lines 20–50 & `resolution.service.js`):**
  - `submitted` → `under_review` / `assigned` / `rejected` (`Department Head`, `Administrator`; also `POST /api/complaints/:id/assign` auto-transitions `submitted` / `under_review` → `assigned`).
  - `assigned` → `in_progress` (`Staff`, `Department Head`, `Administrator`), `under_review`, `rejected`.
  - `in_progress` → `awaiting_verification` (only via `POST /api/complaints/:id/resolutions` by assigned `Staff`), `under_review`.
  - `awaiting_verification` → `closed` (via `POST /api/resolutions/:id/verify` with `accepted` by submitting `Student`), `reopened` (via `POST /api/resolutions/:id/verify` with `disputed` by `Student`, or `PATCH /api/complaints/:id/status` by `Department Head` / `Administrator`).
  - `reopened` → `in_progress`, `assigned`, `under_review`, or `awaiting_verification` (new resolution submission).
  - `closed` → terminal state (no transitions allowed).

---

## 2. Target 10-Step Workflow Alignment Matrix

| Step | Target Requirement | Classification | Evidence & Gap / Conflict Details |
|---|---|---|---|
| 1 | Student complaint submission with supporting evidence | **PARTIALLY EXISTS** | `IssueForm.jsx` collects `files`, and `attachments` table (`001_initial_schema.sql:284–306`) has nullable `complaint_id` + `CHECK` constraint. However, `POST /api/complaints` (`complaint.routes.js:15`) has no `multer` middleware and `ComplaintContext.addComplaint` sends JSON only. |
| 2 | AI-assisted complaint classification & analysis | **MISSING** | No AI routes/services exist (`Home.jsx:278` is marketing text only). |
| 3 | Potential duplicate detection across students | **PARTIALLY EXISTS** | `duplicate_reviews` table exists (`001_initial_schema.sql:420–437`) with `similarity_score`, `review_status` (`pending`, `confirmed_duplicate`, `not_duplicate`), `reviewed_by`, `review_notes`, but zero backend services/routes/UI use it. |
| 4 | Admin verification of complaint genuineness | **CONFLICT** / **PARTIALLY EXISTS** | `ComplaintVerification.jsx` has local-only `Forward to HOD`, `Approve Without HOD`, `Request Information`, and `Reject` buttons that never call backend APIs. Backend allows `under_review`/`rejected` via `PATCH /api/complaints/:id/status`, but `AssignComplaints.jsx` assigns `submitted` complaints directly. |
| 5 | Relevant HOD verification of departmental relevance | **CONFLICT** / **MISSING** | `HODDashboard.jsx` has a local-only "Pending Verification" tab; backend has no `pending_hod_verification` status or HOD pre-assignment approval endpoint. |
| 6 | Faculty investigation & progress updates | **EXISTS** | `PATCH /api/complaints/:id/status` (`in_progress`), commitments (`POST /api/complaints/:id/commitments`, `PATCH /api/commitments/:id/status`), and extension requests (`POST /api/commitments/:id/extensions`). |
| 7 | HOD review of proposed resolution | **MISSING** | `POST /api/resolutions/:id/verify` (`resolution.routes.js:19–23`) is strictly `authorizeRoles('Student')`; HOD has no resolution review/confirmation endpoint. |
| 8 | Student confirmation or rejection of proposed resolution | **EXISTS** | `POST /api/resolutions/:id/verify` (`accepted` → `closed`, `disputed` → `reopened`). |
| 9 | Final resolution only after BOTH Student & HOD confirmation | **MISSING** / **REQUIRES DECISION** | Currently Student acceptance alone closes the complaint (`closed`). Dual Student+HOD confirmation requires a new verification state machine (e.g., tracking `student_decision` and `hod_decision` before transitioning to `closed`). |
| 10 | Complaint reopening with preserved history | **EXISTS** | Student dispute sets status to `reopened`, appends `complaint_status_history`, `resolution_verifications`, and `audit_logs`, and preserves prior resolutions/commitments. |

---

## 3. Duplicate Complaint & Privacy-Preserving Architecture

- **Candidate Pre-Filtering (SQL) + LLM Semantic Comparison:** Query recent complaints in the same department/category (`SELECT id, complaint_code, title, description, location, status, created_at FROM complaints WHERE ...`) without exposing student identity (`student_id`, `full_name`, `email`, `student_identifier`) to other students.
- **Student View:** Students may receive a generic non-PII warning during submission (*"A similar campus issue in this category/location is already being tracked"*), never another student's name, USN, or private complaint details.
- **Staff/HOD/Admin View:** Store candidates in `duplicate_reviews` (`review_status = 'pending'`). AI **never** auto-rejects or auto-closes a complaint as a duplicate; an authorized `Administrator` or `Department Head` reviews and confirms/dismisses via a dedicated endpoint.

---

## 4. Evidence Analysis Findings

- **Current Support (`backend/src/middleware/upload.js`):** Supports JPEG (`.jpg`/`.jpeg`), PNG (`.png`), WebP (`.webp`), and PDF (`.pdf`) up to **10 MB/file**, **5 files max**, verified by **magic-byte inspection**, stored with UUID filenames in `RESOLUTION_UPLOAD_DIR`, and downloaded only via `authenticate` + `verifyComplaintAccess` (`resolution.service.js:694–739`).
- **Gap for Student Evidence:** Reusing `upload.js` magic-byte validation on `POST /api/complaints` (writing to `attachments.complaint_id`) enables student submission evidence without schema changes.
- **AI Evidence Analysis Feasibility:**
  - Multimodal models (e.g., Gemini Flash) can summarize image relevance (e.g., identifying a broken projector vs. blank image) and flag missing evidence.
  - Perceptual hashing (pHash/dHash) or SHA-256 checksums can detect exact/near-duplicate uploaded images deterministically.
  - **Limitation:** AI **cannot** conclusively prove photo authenticity, timestamps, or absence of tampering; all AI evidence notes must be labeled advisory.

---

## 5. Auditable Milestone-Based Progress Model (Proposed — No DB Changes)

Progress is computed **deterministically** from `complaints.status`, `complaint_status_history`, `commitments`, and `resolutions`—**never** invented by an LLM:

| Milestone | Condition | Proposed Weight |
|---|---|---|
| 1. Submitted | Complaint created (`submitted`) | `10%` |
| 2. Triaged / Verified | Admin/HOD review completed (`under_review` / `assigned`) | `25%` |
| 3. Assigned & Investigation Started | Active assignment + `in_progress` or active `commitment` created | `50%` |
| 4. Commitment Fulfilled / Resolution Submitted | Resolution submitted (`awaiting_verification`) | `75%` |
| 5. Confirmed & Closed | Required confirmation(s) accepted (`resolved` / `closed`) | `100%` |

- **Edge Cases:**
  - `rejected`: Terminal `0%` / `"Closed — Rejected"` badge (do not show misleading `"50%"` progress bar).
  - `reopened`: Reverts milestone progress back to `50%` (active investigation) with an explicit `"Reopened — Under Re-investigation"` indicator and preserved history.

---

## 6. Security, Privacy & Blocking Decisions for Later Tasks

1. **Blocking Decision 1 (Steps 4–5):** Confirm whether Admin + HOD pre-assignment triage gates should be added to the backend lifecycle (or if `ComplaintVerification.jsx` / `HODDashboard` local-only triage should be removed).
2. **Blocking Decision 2 (Steps 7–9):** Confirm whether `closed` should require **both** Student and HOD confirmation (`REQUIRES DECISION`).
3. **Dependencies for Task 38:** Task 38 builds **only** the isolated backend AI foundation (`AI_ENABLED`, `AiProviderAdapter`, Gemini adapter, Zod schemas, rate limiter, timeouts/retries, mocked tests) with **zero** changes to complaint lifecycle, roles, or MySQL schema, so it has no conflict with Decisions 1–2.

---

## 7. Updated Phased Roadmap

- **Task 38 (Approved Independent Foundation):** Backend AI foundation & `AiProviderAdapter` (no workflow/DB changes).
- **Task 38B (Pending Decisions 1–2):** Complaint submission evidence (`POST /api/complaints` multipart), optional Admin/HOD triage & dual resolution confirmation if approved.
- **Tasks 39–47:** Frontend Resolve AI drawer, static policy/workflow KB, role-scoped live context, classification/summarization, `duplicate_reviews` integration, Staff resolution drafting, deterministic deadline/risk insights, Admin/HOD institutional summaries, and final security/privacy audit.
