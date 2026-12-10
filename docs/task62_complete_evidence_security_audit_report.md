# Task 62 — Complete Evidence Workflow Security and Regression Audit Report

**Project:** Campus Resolve Ledger  
**Prerequisite:** [task61_resolution_evidence_upload_report.md](./task61_resolution_evidence_upload_report.md)

## Final Verdict

**`PASS WITH LIMITATIONS`**

*(All mocked backend/frontend test suites and the production Vite build passed with zero failures. Unit/mocked tests do not constitute a full production security guarantee; malware/antivirus scanning, Render persistent disk mounting, and reverse-proxy body-limit configuration remain operator responsibilities.)*

---

## 1. Phase A — Attachment Ownership & Storage Integrity

- **Complaint Evidence (Task 59):** Stored with `complaint_id = <id>`, `resolution_id = NULL`, `uploaded_by = <authenticated Student id>`.
- **Resolution Evidence (Task 61):** Stored with `complaint_id = NULL`, `resolution_id = <id>`, `uploaded_by = <authenticated Staff id>`.
- **Server-Generated Filenames & Non-Public Storage:** `multer.diskStorage` generates `<uuid>.upload`, `validateAndFinalizeUploadedFiles` validates magic bytes (`JPEG`, `PNG`, `WebP`, `PDF`) and renames to `<uuid><canonicalExt>` inside `COMPLAINT_UPLOAD_DIR` / `RESOLUTION_UPLOAD_DIR` (outside any `express.static` directory).
- **Path Traversal & Safe Retrieval:** `ComplaintService.getComplaintAttachment` and `ResolutionService.getEvidenceAttachment` both reject `..` or path separators in `stored_filename` and `storage_path`, resolve strictly within their configured upload directory (`startsWith(dirWithSep)`), and omit `storage_path` from JSON responses.

---

## 2. Phase B — Complete Authorization Matrix

| Endpoint / Operation | Student (Owner) | Student (Other) | Staff (Assigned) | Staff (Unassigned) | HOD (Same Dept) | HOD (Other Dept) | Admin | Unauth |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `POST /api/complaints` (with evidence) | `201` | `201` (own) | `403` | `403` | `403` | `403` | `403` | `401` |
| `GET /api/complaints/:id/attachments/:attId` | `200` | `404` | `200` | `404` | `200` | `404` | `200` | `401` |
| `POST /api/lifecycle/complaints/:id/resolutions` | `403` | `403` | `201` | `403` | `403` | `403` | `403` | `401` |
| `GET /api/resolutions/:id/attachments/:attId` | `200` | `403`/`404` | `200` | `403`/`404` | `200` | `403`/`404` | `200` | `401` |

---

## 3. Phase C & D — Lifecycle Preservation & Failure Testing

- **Reopening & Multi-Cycle Preservation:** Verified in `task61-resolution-evidence-upload.test.js` that Cycle 1 evidence remains bound to Cycle 1 `resolution_id` after Student dispute (`reopened`), and Cycle 2 evidence attaches to Cycle 2 `resolution_id` without overwriting or deleting Cycle 1 evidence. Cross-resolution access (`res2Id` + `att1Id`) is rejected (`404`).
- **Failure & Security Cases Tested:** Invalid magic-byte signatures, dangerous extensions (`.exe`), MIME mismatches, excessive file counts (`> 5`), DB transaction rollback cleanup (zero orphan disk files), missing disk files (`404`), path traversal (`400`), unauthorized downloads, and duplicate-submit guards.
- **Security Hardening Fix Applied:** Tightened `ResolutionService.getEvidenceAttachment` in `backend/src/services/resolution.service.js` to reject `..` or path separators in `stored_filename` and resolve strictly via `path.basename(storedName)` inside `RESOLUTION_UPLOAD_DIR`.

---

## 4. Phase E — Regression Test & Build Results (Mocked Only, Zero MySQL)

- **Mocked Backend Regression Suite (14 files):**
  `node --test tests/task61-resolution-evidence-upload.test.js tests/task59-complaint-attachments.test.js tests/task48-lifecycle-e2e-coverage.test.js tests/task46-cross-layer-e2e.test.js tests/task44-lifecycle-orchestrator.test.js tests/migration005-runner.test.js tests/task43-lifecycle-policy.test.js tests/ai-foundation.test.js tests/ai-chat.test.js tests/ai-context.test.js tests/ai-analysis.test.js tests/auth-audit.test.js tests/auth-service.test.js tests/hosting-config.test.js`
  - **Result:** `79` passed, `0` failed, `0` skipped across `17` suites (`9417.3834ms`, exit code `0`).
- **Frontend Test Suite (`cd frontend; node --test tests/*.test.js`):**
  - **Result:** `116` passed, `0` failed, `0` skipped across `41` suites (`1976.9082ms`, exit code `0`).
- **Frontend Vite Production Build (`cd frontend; npm run build`):**
  - **Result:** Succeeded in `834ms` (exit code `0`).

---

## 5. Hosting Limitations & Operator Requirements

1. **Persistent Disk:** Mount a persistent disk on Render (or equivalent host) and set `UPLOAD_STORAGE_DIR` to that mount path so uploaded files survive container restarts/redeploys.
2. **Reverse-Proxy Limits:** Ensure ingress/reverse-proxy max body size is `>= 25 MB` (`MAX_EVIDENCE_TOTAL_SIZE_BYTES`).
3. **Backup & Retention:** Back up `UPLOAD_STORAGE_DIR` alongside MySQL backups.
4. **Malware Scanning:** No antivirus/malware scanner is integrated.

---

## 6. Restrictions Confirmation

No database schema changes, no Migration 005 execution, no live MySQL connections, no `campus_resolve_ledger` access, no Git commits/pushes, no deployments, and no frontend visual/CSS changes were performed.
