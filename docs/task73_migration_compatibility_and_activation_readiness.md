# Task 73 — Migration 005/006 Compatibility, Database Safety & Workflow Activation Readiness

**Project:** Campus Resolve Ledger  
**Date:** 2026-12-03  
**Final Readiness Verdict:** **`BLOCKED — DO NOT ACTIVATE YET`** (Static compatibility fixed; isolated restore-test DB & `crl_restore_tester` / `crl_migrator` provisioning still required before any migration rehearsal or `LIFECYCLE_V2_ENABLED=true`).

---

## 1. Migration Dependency Order

1. `001_initial_schema.sql` — Base 17 tables (`roles`, `departments`, `users`, `categories`, `complaints`, `complaint_assignments`, `commitments`, `resolutions`, `resolution_verifications`, `attachments`, `complaint_status_history`, `notifications`, `audit_logs`, `duplicate_reviews`, etc.).
2. `002_seed_reference_data.sql` — Seeds baseline roles (`Student`, `Staff`, `Department Head`, `Administrator`), departments, and categories.
3. `003_add_student_identifier_unique.sql` — Adds unique constraint on `users.student_identifier`.
4. `004_escalation_and_reminders.sql` — Extends `escalations` (`active_cycle_key` VIRTUAL column) and adds `reminder_dispatches`.
5. `005_lifecycle_triage_and_dual_confirmation.sql` (**UNAPPLIED**) — Must execute **before** Migration 006:
   - Expands `complaints.status` and adds `admin_verified_*`, `hod_verified_*`.
   - Creates `complaint_verification_history` with append-only `BEFORE UPDATE`/`BEFORE DELETE` triggers (`chk_cvh_stage_actor` checks `'Administrator'` and `'Department Head'`).
   - Adds `resolutions.cycle_number` + `uq_resolutions_complaint_cycle`.
   - Adds `resolution_verifications.verifier_role`, `is_legacy`, `active_resolution_id`, `active_verifier_role`, `uq_res_verif_active_role`.
6. `006_six_role_workflow_and_management_routing.sql` (**UNAPPLIED — PROPOSAL ONLY**) — Depends strictly on Migration 005:
   - Maps `roles.role_name`: `'Staff' -> 'Faculty'`, `'Department Head' -> 'HOD'`, `'Administrator' -> 'System Admin'` and inserts `'Faculty Admin'`, `'Management'`.
   - Adds `users.approval_status` (`DEFAULT 'approved'`), `approved_by`, `approved_at`, `approval_remarks`.
   - Adds `complaints.reporter_user_id` (backfilled from `student_id`) and `complaints.reporter_role` (`DEFAULT 'Student'`).
   - Expands `complaints.status` ENUM with `clarification_requested`, `management_pending`, `management_approved`, `management_rejected`, `management_clarification`.
   - Creates `management_requests` and `complaint_progress_notes`.
   - Expands `resolution_verifications.verifier_role` and `active_verifier_role` ENUMs to `('Department Head', 'HOD', 'Student', 'Reporter')`.

---

## 2. Schema Compatibility Matrix (`WorkflowV2Service` vs. Migrations 001–006)

| Feature / Table | Columns Referenced by Task 71 (`WorkflowV2Service` / `AuthService`) | Migration Source | Status |
| --- | --- | --- | --- |
| `roles` | `'Student'`, `'Faculty'`, `'Faculty Admin'`, `'HOD'`, `'Management'`, `'System Admin'` | 001, 006 | Compatible |
| `users` | `approval_status`, `approved_by`, `approved_at`, `approval_remarks` | 001, 006 | Compatible |
| `complaints` | `reporter_user_id`, `reporter_role`, `admin_verified_*`, `hod_verified_*`, `closed_at`, expanded `status` ENUM | 001, 005, 006 | Compatible |
| `management_requests` | `complaint_id`, `requested_by`, `request_reason`, `support_details`, `decision`, `decision_by`, `decision_notes`, `sanctioned_amount`, `sanctioned_resources`, `release_details`, `hod_clarification_response`, `created_at`, `decided_at` | 006 | Compatible |
| `complaint_progress_notes` | `complaint_id`, `author_user_id`, `author_role`, `note_text`, `created_at` | 006 | Compatible |
| `resolutions` & `resolution_verifications` | `cycle_number`, `verifier_role` (`'Reporter'`, `'Department Head'`), `is_legacy`, `active_verifier_role` | 001, 005, **006 (fixed)** | **Fixed in 006** |
| `complaint_status_history`, `notifications`, `audit_logs`, `attachments`, `duplicate_reviews` | Standard Task 1–70 columns | 001–004 | Compatible |

---

## 3. Defects Found & Fixed During Compatibility Audit

1. **`resolution_verifications.verifier_role` ENUM Mismatch (Fixed in `006_six_role_workflow_and_management_routing.sql`):**
   - Migration 005 created `verifier_role` and generated `active_verifier_role` as `ENUM('Department Head', 'Student')`.
   - `WorkflowV2Service.confirmAsTwoParties` inserts `verifier_role = 'Reporter'` and checks `'Reporter'`, `'Student'`, `'Department Head'`, `'HOD'`.
   - Added Step 7 in `006_six_role_workflow_and_management_routing.sql` to `MODIFY COLUMN verifier_role` and `active_verifier_role` to `ENUM('Department Head', 'HOD', 'Student', 'Reporter')`.
2. **`ManagementDashboard.jsx` `decision` Field & Numeric `sanctioned_amount` Parsing (Fixed):**
   - `listManagementRequests` returns `mr.decision` (`pending`, `approved`, `rejected`, `clarification_requested`), not `mr.status`, and `managementDecisionSchema` validates `sanctioned_amount` as `z.number().nonnegative().nullable()`. Updated `mapManagementRequestRecord` and `submitEscalationDecision` accordingly.

---

## 4. Data Preservation & Role Migration Analysis

- **Existing Users:** `users.approval_status` defaults to `'approved'`, preserving login access for all existing accounts without manual re-approval.
- **Role Mapping Safety:** `Staff -> Faculty`, `Department Head -> HOD`, `Administrator -> System Admin`. `Faculty Admin` and `Management` are inserted via `INSERT IGNORE` and are **not** granted to any existing `Administrator`/`System Admin` users. `authorizeRoles` enforces strict canonical separation (`System Admin` gets `403` on Faculty Admin and Management routes).
- **Existing Complaints & `student_id`:** `complaints.student_id` remains intact; `reporter_user_id` is backfilled with `student_id` and `reporter_role = 'Student'` for all historical rows.
- **Attachments, Notifications, Audit Logs, Duplicate Reviews:** Zero destructive `ALTER`/`DROP`/`DELETE` statements; all historical records remain intact.

---

## 5. Migration Runner Safeguards & Rollback Considerations

- `backend/src/utils/migration005-runner.js` enforces:
  - `ALLOW_MIGRATION_005=true` and `MIGRATION_005_BACKUP_CONFIRMED=true`.
  - Non-empty `DB_NAME` and explicit rejection of `campus_resolve_ledger`.
  - `INFORMATION_SCHEMA` preflight state check (`clean_unapplied`), MySQL `>= 8.0.16` check, and resolution timestamp ambiguity check.
- **Rollback Considerations:** MySQL DDL statements (`ALTER TABLE`, `CREATE TABLE`, `CREATE TRIGGER`) cause implicit commits. Do **not** rerun partially applied migrations; restore from the verified pre-migration `mysqldump` snapshot if any DDL statement fails mid-execution.

---

## 6. Restore Verification & Rehearsal Status

- **Backup File:** `D:\Backups\CRL\campus_resolve_ledger_crl_pre_m005_20261202_222812.sql` (`114,864` bytes; `SHA-256: 1007AB092EDE5F5C4CE74E5D8FE1013242453928F75BC80D0D6A040D923BA4DF`).
- **Status:** **`BLOCKED`** (per [task58_backup_restore_verification_report.md](./task58_backup_restore_verification_report.md) and live `mysql_config_editor` check).
- **Exact Blockers Preventing Rehearsal & Activation:**
  1. Isolated restore-test database `campus_resolve_ledger_crl_restore_test` and `crl_restore_tester@localhost` (`--login-path=crl_restore_test`) have not been provisioned by a local MySQL administrator.
  2. `crl_migrator` credentials for Migration 005/006 execution are not provisioned in this environment.
  3. Because neither Migration 005 nor Migration 006 has been rehearsed on a verified restored database, `LIFECYCLE_V2_ENABLED` remains `false`.

### Exact Rehearsal Commands (Run ONLY After Admin Provisions `campus_resolve_ledger_crl_restore_test`)
```powershell
# 1. Verify backup SHA-256 and restore into isolated restore-test DB
Get-FileHash D:\Backups\CRL\campus_resolve_ledger_crl_pre_m005_20261202_222812.sql -Algorithm SHA256
mysql --login-path=crl_restore_test campus_resolve_ledger_crl_restore_test < D:\Backups\CRL\campus_resolve_ledger_crl_pre_m005_20261202_222812.sql

# 2. Rehearse Migration 005 against isolated restore-test DB
$env:DB_NAME='campus_resolve_ledger_crl_restore_test'; $env:ALLOW_MIGRATION_005='true'; $env:MIGRATION_005_BACKUP_CONFIRMED='true'
node backend/scripts/apply_migration_005.js

# 3. Rehearse Migration 006 against isolated restore-test DB (only after 005 succeeds)
mysql --login-path=crl_restore_test campus_resolve_ledger_crl_restore_test < backend/migrations/006_six_role_workflow_and_management_routing.sql
```
