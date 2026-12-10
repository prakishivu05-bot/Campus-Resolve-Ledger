# Task 59 — Secure Complaint Evidence Upload Integration Report

**Project:** Campus Resolve Ledger  
**Status:** Complete (No migrations executed; zero live MySQL connections; no visual/CSS changes)

---

## 1. Files Changed & Created

- `backend/src/middleware/upload.js` — Added configurable `UPLOAD_STORAGE_DIR`, `COMPLAINT_UPLOAD_DIR`, `MAX_EVIDENCE_FILES` (default `5`), `MAX_EVIDENCE_FILE_SIZE_BYTES` (default `10 MB`), and `MAX_EVIDENCE_TOTAL_SIZE_BYTES` (default `25 MB`); added `complaintUpload`, `handleComplaintUpload`, and `validateAndFinalizeUploadedFiles(...)`; tightened `evidenceFileFilter` and `removeUploadedFiles`.
- `backend/src/services/complaint.service.js` — Updated `createComplaint` to validate/finalize uploaded files, persist metadata into `attachments` (`complaint_id = id`, `resolution_id = NULL`, `uploaded_by = studentId`) inside the transaction, clean up disk files on any error/rollback, and omit `storage_path` from API responses; updated `getComplaintById` to return safe `attachments` metadata; added `getComplaintAttachment(complaintId, attachmentId, user, dbPool)`.
- `backend/src/controllers/complaint.controller.js` — Updated `create` to handle multipart/form-data (with string-to-integer coercion for `category_id`/`department_id`), enforce `Student`-only submission with upload cleanup on `403`/errors, and added `downloadAttachment` streaming files with `X-Content-Type-Options: nosniff`.
- `backend/src/routes/complaint.routes.js` — Wired `handleComplaintUpload` on `POST /api/complaints` and added `GET /api/complaints/:id/attachments/:attachmentId` and `GET /api/complaints/:id/attachments/:attachmentId/download`.
- `frontend/src/context/ComplaintContext.jsx` — Updated `addComplaint` to send `FormData` with `'evidence'` files when attachments are selected (preserving JSON submission when no files are attached).
- `frontend/src/components/issues/IssueForm.jsx` — Added `if (isSubmitting) return;` duplicate-submit guard and client-side extension/size/count checks in `handleFileChange` without altering CSS, layout, labels, colors, or animations.
- `backend/tests/task59-complaint-attachments.test.js` — Added 6 mocked unit/HTTP tests covering valid uploads, zero-attachment creation, invalid extensions/MIME/signatures/counts, DB rollback cleanup, role-scoped authorization, path traversal, and missing disk files.

---

## 2. Existing Schema Mapping (`attachments`)

No database tables or columns were created or altered. The existing `attachments` table in `001_initial_schema.sql` natively supports complaint-level attachments via `chk_attachments_exactly_one_parent`:
- `complaint_id`: populated with `complaints.id` (`resolution_id = NULL`)
- `uploaded_by`: authenticated `req.user.id`
- `original_filename`: sanitized basename (path separators stripped, `<= 255` chars, no control chars)
- `stored_filename`: server-generated `<uuid><canonicalExt>`
- `mime_type`: magic-byte-verified MIME (`image/jpeg`, `image/png`, `image/webp`, `application/pdf`)
- `file_size`: byte length
- `storage_path`: relative `uploads/complaints/<stored_filename>` (stored in DB only; never returned in API JSON)

---

## 3. Storage & Security Controls

- **Non-public storage:** Files are stored in `COMPLAINT_UPLOAD_DIR` (outside any `express.static` directory; `app.js` serves no static upload directory).
- **Configurable environment variables:** `UPLOAD_STORAGE_DIR`, `COMPLAINT_UPLOAD_DIR`, `MAX_EVIDENCE_FILES`, `MAX_EVIDENCE_FILE_SIZE_BYTES`, `MAX_EVIDENCE_TOTAL_SIZE_BYTES`.
- **Signature & MIME verification:** `detectVerifiedMimeType` inspects magic bytes (`FF D8 FF`, `89 50 4E 47 0D 0A 1A 0A`, `RIFF...WEBP`, `%PDF`) and rejects extension/MIME mismatches and dangerous extensions (`.exe`, `.svg`, `.js`, `.sh`, `.html`, etc.).
- **Authorization:** `getComplaintAttachment` enforces Student ownership (`404` for other students), Staff assignment (`404` for unassigned), HOD department scope (`404` for other departments), and Admin access.
- **Limitations:** No antivirus/malware scanning is implemented; hosting operator must mount a persistent disk at `UPLOAD_STORAGE_DIR` for production durability.

---

## 4. Verification Results

- **Task 59 Attachment Tests:** `6` passed, `0` failed, `0` skipped (`771.0207ms`, exit code `0`).
- **Mocked Backend Regression Suite (13 files):** `75` passed, `0` failed, `0` skipped across `16` suites (`8344.8242ms`, exit code `0`).
- **Frontend Test Suite:** `115` passed, `0` failed, `0` skipped across `41` suites (`2055.3031ms`, exit code `0`).
- **Frontend Vite Production Build:** Succeeded in `1.29s` (exit code `0`).
