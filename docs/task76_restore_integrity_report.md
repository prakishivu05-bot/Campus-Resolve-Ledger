# Task 76 — Isolated Database Restore, Integrity Verification & Migration 005/006 Rehearsal Report

**Project:** Campus Resolve Ledger  
**Date:** 2026-12-03  
**Final Verdict:** **`BLOCKED`**

---

## 1. Phase Execution Summary

| Phase | Status | Details |
| --- | --- | --- |
| **Phase A — Provisioning Verification** | **`BLOCKED`** | `mysql_config_editor.exe print --all` returned empty (`LOGINPATH_EXIT=0`). Attempting `mysql.exe --login-path=crl_restore_test -h 127.0.0.1 -P 3306 campus_resolve_ledger_crl_restore_test` failed with `ERROR 1045 (28000): Access denied for user 'ODBC'@'localhost' (using password: NO)` (`MYSQL_EXIT=1`). Neither `crl_restore_tester`, `crl_migrator`, `crl_restore_app`, nor `campus_resolve_ledger_crl_restore_test` is provisioned/accessible. |
| **Phase B — Backup Checksum & Dump Preflight** | **PARTIAL (File Checks Passed; Restore NOT Executed)** | Backup file `D:\Backups\CRL\campus_resolve_ledger_crl_pre_m005_20261202_222812.sql` exists (`114,864` bytes), SHA-256 matches `1007AB092EDE5F5C4CE74E5D8FE1013242453928F75BC80D0D6A040D923BA4DF` exactly, and contains zero `CREATE DATABASE` or `USE` statements. **MySQL restore was NOT executed** because Phase A is blocked. |
| **Phase C — Migration 005 Rehearsal** | **NOT EXECUTED** | Blocked by Phases A and B. |
| **Phase D — Migration 006 Rehearsal** | **NOT EXECUTED** | Blocked by Phases A, B, and C. |
| **Phase E — Final Safety Checks** | **PASS** | `campus_resolve_ledger` and `campus_resolve_ledger_crl` untouched; no production DB accessed; `LIFECYCLE_V2_ENABLED=false`; no secrets printed; no Git commit/push/deployment. |

---

## 2. Actual Command Outputs & Exit Codes

### Login-Path Check
```powershell
& "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql_config_editor.exe" print --all
# Output: (empty)
# LOGINPATH_EXIT=0
```

### Restore-Test Connection Check
```powershell
& "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe" --login-path=crl_restore_test -h 127.0.0.1 -P 3306 campus_resolve_ledger_crl_restore_test -e "SELECT CURRENT_USER(), DATABASE();"
# Output: ERROR 1045 (28000): Access denied for user 'ODBC'@'localhost' (using password: NO)
# MYSQL_EXIT=1
```

### Backup File & SHA-256 Verification
```powershell
Get-Item "D:\Backups\CRL\campus_resolve_ledger_crl_pre_m005_20261202_222812.sql" | Select-Object FullName, Length
# Length: 114864

Get-FileHash "D:\Backups\CRL\campus_resolve_ledger_crl_pre_m005_20261202_222812.sql" -Algorithm SHA256
# Hash: 1007AB092EDE5F5C4CE74E5D8FE1013242453928F75BC80D0D6A040D923BA4DF
```

---

## 3. Schema & Data Comparison Results

- **Not Executed:** Because Phase A provisioning is incomplete and Phase B restore was not executed, live restored table count, foreign key count, and row comparisons against `campus_resolve_ledger_crl_restore_test` could not be performed.

---

## 4. Migration 005 & 006 Execution Results

- **Migration 005:** **NOT EXECUTED** (blocked by Phase A/B).
- **Migration 006:** **NOT EXECUTED** (blocked by Phase A/B/C).

---

## 5. Final Safety Checklist

- [x] Original database (`campus_resolve_ledger`) untouched and never accessed.
- [x] Development database (`campus_resolve_ledger_crl`) untouched and not migrated.
- [x] No production database accessed.
- [x] No passwords or secrets printed in reports.
- [x] `LIFECYCLE_V2_ENABLED` remains `false`.
- [x] No Git commit, push, or deployment performed.
- [x] No account creation or privilege escalation attempted.

**Unblocking Action Required:** A local MySQL administrator must execute [`backend/scripts/provision_crl_restore_test_accounts.sql`](../backend/scripts/provision_crl_restore_test_accounts.sql) and configure `--login-path=crl_restore_test` / `--login-path=crl_migrator_test` per [`docs/task75_mysql_restore_test_provisioning_runbook.md`](./task75_mysql_restore_test_provisioning_runbook.md).
