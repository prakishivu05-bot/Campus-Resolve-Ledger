# Task 68 — Duplicate Detection Reliability and Security Hardening Report

**Project:** Campus Resolve Ledger  
**Final Readiness Verdict:** **`READY WITH MIGRATION-DEPENDENT LIMITATIONS`**

---

## 1. Actual Algorithm & Verified Score Scale

- **Tokenization (`extractKeywords`):** Lowercases text, preserves Unicode letters, combining marks, and digits (`/[^\p{L}\p{M}\p{N}\s]/gu`), splits on whitespace, filters tokens `< 3` chars and stopwords, deduplicates.
- **Score Scale (`0.00`–`100.00`):**
  - `textScore = max(titleSim, bodySim) * 0.65 + min(titleSim, bodySim) * 0.15`
  - Adjustments: shared `category_id` (`+0.12`), shared `department_id` (`+0.08`), different `department_id` (`-0.10`), location Jaccard (`+0.10 * locSim`).
  - False-positive guard: if both descriptions have `>= 3` keywords and description Jaccard `< 0.15`, returns `null` (prevents same-title different-problem matches). Also requires `bodySim >= 0.18 || titleSim >= 0.20` and final score `>= 30.00`.
  - Classification: `likely_duplicate` (`>= 60.00` with `titleSim >= 0.30 || bodySim >= 0.35`), `broadly_related` (`30.00`–`59.99`).

---

## 2. Hardening Changes Made

- `backend/src/services/duplicate-detection.service.js`:
  - Updated `extractKeywords` to `/[^\p{L}\p{M}\p{N}\s]/gu` so multilingual/Unicode combining marks (e.g., Devanagari) are preserved.
  - Added `descSim < 0.15` guard against same-title different-problem false positives and tightened `bodySim < 0.18`.
  - Added `SELECT id FROM complaints WHERE id = ? FOR UPDATE` and bidirectional pair lock (`FOR UPDATE`) in `recordDuplicateReview`.
- `backend/src/routes/complaint.routes.js`:
  - Added `duplicateRateLimiter` (`express-rate-limit`, 30 req/min per `req.user?.id`) on `/detect-related`, `/:id/related`, and `/:id/duplicate-reviews`.
- `backend/tests/task68-duplicate-hardening.test.js`:
  - Added mocked tests for Unicode/multilingual keywords, same-title false-positive rejection, `FOR UPDATE` concurrent review serialization, `429` rate limiting, `400` payload validation, and zero lifecycle mutations.

---

## 3. Privacy, Authorization & Concurrency

- Student draft detection returns zero IDs, complaint codes, titles, descriptions, attachments, or student identities.
- Candidate retrieval is bounded (`LIMIT 50`, 180-day window, excludes `rejected`), and Staff/HOD queries are strictly assignment/department-scoped.
- `recordDuplicateReview` logs only `complaint_id`, `potential_duplicate_id`, and `review_status` in `audit_logs` and never updates `complaints.status`.
- **Concurrency Limitation:** Without a database-level `UNIQUE` constraint on `duplicate_reviews(complaint_id, potential_duplicate_id)`, `FOR UPDATE` locking serializes concurrent InnoDB transactions on the primary complaint, but reversed-order concurrent pairs (`(A,B)` vs `(B,A)`) cannot be 100% prevented at the schema level without a future migration.

---

## 4. Regression & Build Results (Mocked Only, Zero MySQL)

- **Mocked Backend Regression Suite (17 files):** `91` passed, `0` failed, `0` skipped across `20` suites (`12318.6377ms`, exit code `0`).
- **Frontend Test Suite (`cd frontend; node --test tests/*.test.js`):** `121` passed, `0` failed, `0` skipped across `41` suites (`1536.1545ms`, exit code `0`).
- **Frontend Production Build (`cd frontend; npm run build`):** Succeeded in `684ms` (exit code `0`).

---

## 5. Remaining Migration-Dependent Improvements

1. Add a canonical `UNIQUE` constraint on `duplicate_reviews` (or normalized `(least_id, greatest_id)` generated columns).
2. Add a `related_only` value to `duplicate_reviews.review_status` if distinct tracking from `not_duplicate` is desired.
