# Task 75.1 — Final MySQL Provisioning and Migration Runner Safety Review

**Project:** Campus Resolve Ledger  
**Date:** 2026-12-03  
**Final Verdict:** **`READY FOR LOCAL MYSQL ADMINISTRATOR EXECUTION`**  
*(Note: The isolated database has **not** yet been provisioned or restore-verified in this environment; no MySQL connections or migrations were executed.)*

---

## 1. MySQL Host-Matching Fix (`@127.0.0.1` Alignment)

- **Issue Identified:** Task 75 initially defined `'crl_restore_tester'@'localhost'`, `'crl_migrator'@'localhost'`, and `'crl_restore_app'@'localhost'`, whereas `mysql_config_editor`, `backend/.env`, and PowerShell commands connect over TCP `127.0.0.1` (`--host=127.0.0.1`, `DB_HOST=127.0.0.1`). On Windows MySQL, TCP connections to `127.0.0.1` match `'@127.0.0.1'` rather than `'@localhost'` reliably.
- **Resolution:** Updated [`backend/scripts/provision_crl_restore_test_accounts.sql`](../backend/scripts/provision_crl_restore_test_accounts.sql) and [`docs/task75_mysql_restore_test_provisioning_runbook.md`](./task75_mysql_restore_test_provisioning_runbook.md) so all three accounts use `'127.0.0.1'` exclusively (no `'%'` wildcards, no cross-database grants).

---

## 2. Privilege Verification (Least Privilege on `campus_resolve_ledger_crl_restore_test` ONLY)

| Account | Privileges Granted | Justification |
| --- | --- | --- |
| `'crl_restore_tester'@'127.0.0.1'` | `CREATE, DROP, ALTER, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE, LOCK TABLES` | Required by `mysqldump` (`DROP TABLE IF EXISTS`, `CREATE TABLE`, `ALTER TABLE ... DISABLE/ENABLE KEYS`, `LOCK TABLES`, `INSERT INTO`) and `SELECT` integrity verification. |
| `'crl_migrator'@'127.0.0.1'` | `ALTER, CREATE, INDEX, REFERENCES, TRIGGER, SELECT, INSERT, UPDATE` | Required by Migration 005 (`ALTER TABLE`, `CREATE TABLE`, `CREATE TRIGGER`, `UPDATE`, `SELECT`) and Migration 006 (`UPDATE roles`, `INSERT IGNORE`, `ALTER TABLE`, `CREATE TABLE`). Zero `DROP` or `DELETE`. |
| `'crl_restore_app'@'127.0.0.1'` | `SELECT, INSERT, UPDATE, DELETE` | Runtime DML only for isolated Task 74 E2E tests. |

---

## 3. Migration Runner & Restore Command Verification

- **Runner Env Vars:** Both `migration005-runner.js` and `migration006-runner.js` read `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_MIGRATOR_USER || DB_USER`, and `DB_MIGRATOR_PASSWORD || DB_PASSWORD`, and never log passwords.
- **Allowlist & Ordering:** `migration006-runner.js` accepts **only** `campus_resolve_ledger_crl_restore_test`, rejects `campus_resolve_ledger` and `campus_resolve_ledger_crl`, requires Migration 005 state `'applied'`, requires Migration 006 preflight `'clean_unapplied'`, and verifies `'applied'` postflight.
- **Dump Safety:** Verified `D:\Backups\CRL\campus_resolve_ledger_crl_pre_m005_20261202_222812.sql` contains **zero** `CREATE DATABASE` or `USE` statements, so `cmd.exe /c '"C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe" --login-path=crl_restore_test campus_resolve_ledger_crl_restore_test < "..."'` targets only `campus_resolve_ledger_crl_restore_test` and surfaces non-zero `$LASTEXITCODE` on failure.

---

## 4. Static & Mocked Test Results (Zero MySQL Connections)

- **Command:** `cd Campus-Resolve-Ledger/backend; node --test tests/migration006-runner.test.js tests/migration005-runner.test.js tests/task71-six-role-workflow.test.js`
- **Result:** **`13` passed, `0` failed** (`2` suites, exit code `0`).
- **Safety Confirmed:** No provisioning SQL executed, no databases created/dropped, no backups restored, no migrations executed, `LIFECYCLE_V2_ENABLED` remains `false`, no Git commits/pushes.
