# Campus Resolve Ledger — Database Deployment & Permissions

## 1. Compatibility & Schema
- **Engine:** MySQL 8.0+ (verified on MySQL `8.0.46`, InnoDB, `utf8mb4`, `utf8mb4_unicode_ci`).
- **Tables:** 16 core tables including `roles`, `departments`, `users`, `categories`, `complaints`, `complaint_assignments`, `commitments`, `deadline_extensions`, `resolutions`, `resolution_verifications`, `attachments`, `notifications`, `audit_logs`, `complaint_status_history`, `escalations`, and `reminder_dispatches`.
- **Integrity Features:**
  - Trigger `trg_commitments_prevent_original_deadline_update` enforces `original_deadline` immutability.
  - Generated column `active_cycle_key` + unique index on `escalations` prevents duplicate active escalations per commitment.
  - Unique deduplication key on `reminder_dispatches` prevents duplicate reminder dispatches.

## 2. Migration Ordering & Verification
Migrations reside in `backend/migrations/` and must be applied sequentially:
1. `001_initial_schema.sql`
2. `002_seed_reference_data.sql`
3. `003_add_student_identifier_unique.sql`
4. `004_escalation_and_reminders.sql`

Use the built-in guard scripts for Migration 004:
- **Preflight:** `node backend/scripts/verify_migration_004.js --preflight` (`clean_unapplied` | `applied` | `partial`)
- **Apply:** `node backend/scripts/apply_migration_004.js` (executes only when `clean_unapplied`)
- **Postflight:** `node backend/scripts/verify_migration_004.js --postflight`

## 3. Privilege Separation (`crl_app` vs `crl_migrator`)

| Account | Purpose | Allowed Privileges | Prohibited |
| :--- | :--- | :--- | :--- |
| `crl_app` | Runtime Express API & Scheduler | `SELECT, INSERT, UPDATE, DELETE` on `campus_resolve_ledger_crl.*` (plus `GET_LOCK`/`RELEASE_LOCK` session functions) | `CREATE`, `ALTER`, `DROP`, `TRIGGER`, `GRANT`, `SUPER` |
| `crl_migrator` | CLI schema migrations only | `ALL` (DDL + DML) on `campus_resolve_ledger_crl.*` | Never used in `backend/.env` for the running web server |

## 4. Connection Pool Settings
Configured in `backend/src/config/database.js`:
- `waitForConnections: true`, `connectionLimit: 10` (configurable via `DB_CONNECTION_LIMIT`), `queueLimit: 0`, `enableKeepAlive: true`, `keepAliveInitialDelay: 10000`.
