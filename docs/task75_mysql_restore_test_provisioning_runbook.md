# Task 75 — Isolated MySQL Restore Database Provisioning & Guarded Migration Runbook

**Project:** Campus Resolve Ledger  
**Date:** 2026-12-03  
**Final Status:** **`BLOCKED`** (Awaiting local MySQL administrator execution of provisioning, backup restore, and Migration 005/006 rehearsal on `campus_resolve_ledger_crl_restore_test`).

---

## 1. Exact Required MySQL Privileges (Scoped to `campus_resolve_ledger_crl_restore_test` ONLY)

No global privileges (`*.*`) and **zero** access to `campus_resolve_ledger` or `campus_resolve_ledger_crl` are granted.

| Account | Purpose | Exact Privileges on `` `campus_resolve_ledger_crl_restore_test`.* `` |
| --- | --- | --- |
| `'crl_restore_tester'@'127.0.0.1'` | Restore pre-M005 `mysqldump` (`17` base tables, `0` triggers/views/routines) | `CREATE, DROP, ALTER, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE, LOCK TABLES` |
| `'crl_migrator'@'127.0.0.1'` | Execute Migration 005 (`ALTER`, `CREATE`, `TRIGGER`, `UPDATE`) & Migration 006 | `ALTER, CREATE, INDEX, REFERENCES, TRIGGER, SELECT, INSERT, UPDATE` |
| `'crl_restore_app'@'127.0.0.1'` | Isolated Task 74 E2E runtime verification | `SELECT, INSERT, UPDATE, DELETE` |

Provisioning SQL script: [`backend/scripts/provision_crl_restore_test_accounts.sql`](../backend/scripts/provision_crl_restore_test_accounts.sql).

---

## 2. Administrator Commands (Local MySQL Administrator Only)

> **Important:** Windows PowerShell does **not** support `<` input redirection. Use `cmd.exe /c '...'` as shown below, and replace `<STRONG_...>` placeholders in `provision_crl_restore_test_accounts.sql` before executing.

### Step A — Provision Isolated Database & Scoped Accounts
```powershell
cmd.exe /c '"C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe" -h 127.0.0.1 -P 3306 -u root -p < "<REPO_ROOT>\backend\scripts\provision_crl_restore_test_accounts.sql"'
if ($LASTEXITCODE -ne 0) { throw "Provisioning failed with exit code $LASTEXITCODE" }
```

### Step B — Store Login-Paths (Optional Convenience, Zero Passwords in Repo)
```powershell
& "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql_config_editor.exe" set --login-path=crl_restore_test --host=127.0.0.1 --port=3306 --user=crl_restore_tester --password
& "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql_config_editor.exe" set --login-path=crl_migrator_test --host=127.0.0.1 --port=3306 --user=crl_migrator --password
```

---

## 3. Safe Restore & Rehearsal Checklist (PowerShell-Compatible)

1. **Backup Checksum Verification (Developer / Admin):**
   ```powershell
   Get-FileHash "D:\Backups\CRL\campus_resolve_ledger_crl_pre_m005_20261202_222812.sql" -Algorithm SHA256
   # Expected: 1007AB092EDE5F5C4CE74E5D8FE1013242453928F75BC80D0D6A040D923BA4DF
   ```
2. **Isolated Database Restoration (`crl_restore_tester` via `cmd.exe /c`):**
   ```powershell
   cmd.exe /c '"C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe" --login-path=crl_restore_test campus_resolve_ledger_crl_restore_test < "D:\Backups\CRL\campus_resolve_ledger_crl_pre_m005_20261202_222812.sql"'
   if ($LASTEXITCODE -ne 0) { throw "Backup restore failed with exit code $LASTEXITCODE" }
   ```
3. **Restore Integrity Checks (`crl_restore_tester`):**
   ```powershell
   & "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe" --login-path=crl_restore_test campus_resolve_ledger_crl_restore_test -e "SELECT DATABASE() AS db; SELECT COUNT(*) AS table_count FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA='campus_resolve_ledger_crl_restore_test'; SHOW TABLES;"
   # Confirm original campus_resolve_ledger is untouched (crl_restore_tester must receive access denied if queried).
   ```
4. **Migration 005 Rehearsal (`crl_migrator`, guarded runner):**
   ```powershell
   cd "<REPO_ROOT>\backend"
   $env:DB_HOST="127.0.0.1"; $env:DB_PORT="3306"; $env:DB_NAME="campus_resolve_ledger_crl_restore_test"
   $env:DB_MIGRATOR_USER="crl_migrator"; $env:DB_MIGRATOR_PASSWORD="<MIGRATOR_PASSWORD>"
   $env:ALLOW_MIGRATION_005="true"; $env:MIGRATION_005_BACKUP_CONFIRMED="true"
   node scripts/apply_migration_005.js
   ```
5. **Migration 006 Rehearsal (`crl_migrator`, guarded runner):**
   ```powershell
   $env:ALLOW_MIGRATION_006="true"; $env:MIGRATION_006_BACKUP_CONFIRMED="true"
   node scripts/apply_migration_006.js
   ```
6. **Post-Migration Schema Checks:**
   ```powershell
   & "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe" --login-path=crl_migrator_test campus_resolve_ledger_crl_restore_test -e "SELECT id, role_name FROM roles ORDER BY id; SHOW TABLES LIKE 'management_requests'; SHOW TABLES LIKE 'complaint_progress_notes';"
   ```
7. **Six-Role Verification:** Run Task 74 E2E verification strictly pointing a temporary isolated backend process at `campus_resolve_ledger_crl_restore_test` (`DB_USER=crl_restore_app`).
8. **Workflow Feature-Flag Verification:** Keep `LIFECYCLE_V2_ENABLED=false` in `backend/.env` (normal development) until production migration approval is granted.

---

## 4. Guarded Migration 006 Runner & Mocked Test Results

- **Runner:** [`backend/src/utils/migration006-runner.js`](../backend/src/utils/migration006-runner.js) & [`backend/scripts/apply_migration_006.js`](../backend/scripts/apply_migration_006.js)
  - Rejects missing `ALLOW_MIGRATION_006=true`, missing `MIGRATION_006_BACKUP_CONFIRMED=true`, empty `DB_NAME`, `campus_resolve_ledger`, `campus_resolve_ledger_crl`, and any DB other than `campus_resolve_ledger_crl_restore_test`.
  - Verifies Migration 005 state is `'applied'` before running Migration 006.
  - Verifies Migration 006 preflight state is `'clean_unapplied'` and postflight state is `'applied'`.
- **Mocked Tests (`node --test tests/migration006-runner.test.js tests/migration005-runner.test.js tests/task71-six-role-workflow.test.js`):**
  - `12` tests across `2` suites — **`12` passed, `0` failed** (exit code `0`, zero live MySQL connections).
