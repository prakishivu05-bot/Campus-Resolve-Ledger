# Task 50 — Migration 005 Backup, Recovery and Operational Readiness Package

**Project:** Campus Resolve Ledger  
**Target Development Database:** `campus_resolve_ledger_crl`  
**Forbidden Baseline Database:** `campus_resolve_ledger` (MUST NEVER BE TOUCHED)  
**Disposable Restore-Test Database:** `campus_resolve_ledger_crl_restore_test`

> **Execution & Compliance Notice:** This document is an operational readiness and recovery procedure **only**. No database connection, `mysqldump`, restore, cleanup, or Migration 005 execution has been performed. Migration 005 remains unapplied, `LIFECYCLE_V2_ENABLED` remains `false`, and no backup is claimed to exist or to have been verified.

---

## 1. Windows PowerShell Backup Procedure (`campus_resolve_ledger_crl`)

### Requirements
- **Exact Target Database:** `campus_resolve_ledger_crl`
- **Explicit Refusal:** Script MUST refuse `campus_resolve_ledger` (and any unexpected database name).
- **Filename Convention:** `campus_resolve_ledger_crl_pre_m005_YYYYMMDD_HHMMSS.sql`
- **Secure Credential Handling:** Prompt via `Read-Host -AsSecureString` or `--defaults-extra-file` with restricted ACLs; **never** pass `-p<password>` on the command line or print passwords in logs/history.
- **Validation:** Check `$LASTEXITCODE -eq 0`, verify file exists and `(Get-Item $BackupFile).Length -gt 0`, and generate a `.sha256` checksum file.
- **Storage:** Store backup and `.sha256` outside the Git repository (e.g., `C:\Backups\CRL\` with restricted NTFS permissions), never inside `Campus-Resolve-Ledger`.

### Operator PowerShell Script (Do Not Execute Until Approved Maintenance Window)

```powershell
#Requires -Version 5.1
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$TargetDb = 'campus_resolve_ledger_crl'
$ForbiddenDb = 'campus_resolve_ledger'

if ($TargetDb -eq $ForbiddenDb -or $TargetDb -ne 'campus_resolve_ledger_crl') {
    throw "Refusing backup: target database '$TargetDb' is invalid or forbidden."
}

$DbHost = Read-Host 'MySQL Host (e.g. 127.0.0.1)'
$DbPort = Read-Host 'MySQL Port (default 3306)'
if ([string]::IsNullOrWhiteSpace($DbPort)) { $DbPort = '3306' }
$DbUser = Read-Host 'MySQL Backup User'
$SecurePass = Read-Host 'MySQL Password' -AsSecureString

$BackupDir = 'C:\Backups\CRL'
New-Item -ItemType Directory -Path $BackupDir -Force | Out-Null
$Timestamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$BackupFile = Join-Path $BackupDir "${TargetDb}_pre_m005_${Timestamp}.sql"
$HashFile = "${BackupFile}.sha256"

# Write temporary defaults-extra-file (never pass password on CLI)
$TmpCnf = Join-Path $env:TEMP ("crl_my_" + [guid]::NewGuid().ToString('N') + '.cnf')
$Bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($SecurePass)
try {
    $PlainPass = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($Bstr)
    @(
        '[client]'
        "user=$DbUser"
        "password=$PlainPass"
        "host=$DbHost"
        "port=$DbPort"
    ) | Set-Content -Path $TmpCnf -Encoding ASCII
} finally {
    [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($Bstr)
    Remove-Variable PlainPass -ErrorAction SilentlyContinue
}

try {
    & mysqldump "--defaults-extra-file=$TmpCnf" `
        --single-transaction `
        --routines `
        --triggers `
        --events `
        --set-gtid-purged=OFF `
        --databases $TargetDb `
        --result-file=$BackupFile

    if ($LASTEXITCODE -ne 0) {
        throw "mysqldump failed with exit code $LASTEXITCODE."
    }
    if (-not (Test-Path $BackupFile)) {
        throw "Backup file was not created: $BackupFile"
    }
    $FileInfo = Get-Item $BackupFile
    if ($FileInfo.Length -le 0) {
        throw "Backup file is empty (0 bytes): $BackupFile"
    }

    $Hash = (Get-FileHash -Path $BackupFile -Algorithm SHA256).Hash
    "$Hash  $($FileInfo.Name)" | Set-Content -Path $HashFile -Encoding ASCII
    Write-Output "Backup created: $BackupFile ($($FileInfo.Length) bytes)"
    Write-Output "SHA-256: $Hash (saved to $HashFile)"
} finally {
    if (Test-Path $TmpCnf) { Remove-Item $TmpCnf -Force }
}
```

---

## 2. Restore-Verification Procedure (`campus_resolve_ledger_crl_restore_test`)

### Isolation & Preconditions
- Use a **disposable database** (`campus_resolve_ledger_crl_restore_test`) — never restore over `campus_resolve_ledger` or `campus_resolve_ledger_crl`.
- Verify the `.sha256` checksum before restoring:
  ```powershell
  $Expected = ((Get-Content $HashFile) -split '\s+')[0]
  $Actual = (Get-FileHash -Path $BackupFile -Algorithm SHA256).Hash
  if ($Expected -ne $Actual) { throw "SHA-256 mismatch! Expected $Expected, got $Actual." }
  ```

### Restore & Application-Independent Verification Steps
1. **Create disposable schema & restore** (strip/rewrite `CREATE DATABASE` / `USE` if `--databases` was used, or pipe into disposable DB):
   ```powershell
   & mysql "--defaults-extra-file=$TmpCnf" -e "DROP DATABASE IF EXISTS campus_resolve_ledger_crl_restore_test; CREATE DATABASE campus_resolve_ledger_crl_restore_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
   (Get-Content $BackupFile -Raw) `
     -replace 'CREATE DATABASE /\*!32312 IF NOT EXISTS\*/ `campus_resolve_ledger_crl`', 'CREATE DATABASE IF NOT EXISTS `campus_resolve_ledger_crl_restore_test`' `
     -replace 'USE `campus_resolve_ledger_crl`;', 'USE `campus_resolve_ledger_crl_restore_test`;' |
     & mysql "--defaults-extra-file=$TmpCnf" campus_resolve_ledger_crl_restore_test
   if ($LASTEXITCODE -ne 0) { throw "Restore failed with exit code $LASTEXITCODE." }
   ```
2. **Schema & table-count comparison:**
   ```sql
   SELECT TABLE_SCHEMA, COUNT(*) AS table_count
   FROM INFORMATION_SCHEMA.TABLES
   WHERE TABLE_SCHEMA IN ('campus_resolve_ledger_crl', 'campus_resolve_ledger_crl_restore_test')
   GROUP BY TABLE_SCHEMA;
   ```
3. **Foreign-key & trigger checks:**
   ```sql
   SELECT TABLE_SCHEMA, COUNT(*) AS fk_count
   FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
   WHERE CONSTRAINT_TYPE = 'FOREIGN KEY'
     AND TABLE_SCHEMA IN ('campus_resolve_ledger_crl', 'campus_resolve_ledger_crl_restore_test')
   GROUP BY TABLE_SCHEMA;

   SELECT TRIGGER_SCHEMA, COUNT(*) AS trigger_count
   FROM INFORMATION_SCHEMA.TRIGGERS
   WHERE TRIGGER_SCHEMA IN ('campus_resolve_ledger_crl', 'campus_resolve_ledger_crl_restore_test')
   GROUP BY TRIGGER_SCHEMA;
   ```
4. **Data-count comparison (key tables):**
   ```sql
   SELECT 'users' AS tbl,
     (SELECT COUNT(*) FROM campus_resolve_ledger_crl.users) AS src_cnt,
     (SELECT COUNT(*) FROM campus_resolve_ledger_crl_restore_test.users) AS rst_cnt
   UNION ALL
   SELECT 'complaints',
     (SELECT COUNT(*) FROM campus_resolve_ledger_crl.complaints),
     (SELECT COUNT(*) FROM campus_resolve_ledger_crl_restore_test.complaints)
   UNION ALL
   SELECT 'resolutions',
     (SELECT COUNT(*) FROM campus_resolve_ledger_crl.resolutions),
     (SELECT COUNT(*) FROM campus_resolve_ledger_crl_restore_test.resolutions)
   UNION ALL
   SELECT 'resolution_verifications',
     (SELECT COUNT(*) FROM campus_resolve_ledger_crl.resolution_verifications),
     (SELECT COUNT(*) FROM campus_resolve_ledger_crl_restore_test.resolution_verifications);
   ```
5. **Cleanup (after verification passes):**
   ```sql
   DROP DATABASE IF EXISTS `campus_resolve_ledger_crl_restore_test`;
   ```

---

## 3. Static Migration Runner Audit

Inspected statically (zero MySQL connections):
- `backend/migrations/005_lifecycle_triage_and_dual_confirmation.sql` (126 lines, 10 ordered statements)
- `backend/src/utils/migration005-runner.js` (213 lines)
- `backend/scripts/apply_migration_005.js` (31 lines)

| Audit Area | Finding | Source Reference |
| --- | --- | --- |
| **Database-name safeguards** | `FORBIDDEN_DATABASES = new Set(['campus_resolve_ledger'])`. Requires explicit non-empty `DB_NAME`; refuses `campus_resolve_ledger` with an error. | `migration005-runner.js:5, 19-25` |
| **Feature & safety flags** | Requires both `ALLOW_MIGRATION_005=true` and `MIGRATION_005_BACKUP_CONFIRMED=true`. Requires `DB_HOST`, `DB_MIGRATOR_USER`/`DB_USER`, `DB_MIGRATOR_PASSWORD`/`DB_PASSWORD`. Passwords are never logged. | `migration005-runner.js:10-37, 153` |
| **MySQL version enforcement** | Queries `SELECT VERSION() AS version` and calls `LifecyclePolicyService.assertMySqlVersionSupportsCheck(versionStr)` (requires `>= 8.0.16` for enforced `CHECK` constraints). | `migration005-runner.js:165-167` |
| **Migration state detection** | `collectAndInspectMigration005State` queries `INFORMATION_SCHEMA` (`COLUMNS`, `TABLES`, `TABLE_CONSTRAINTS`, `REFERENTIAL_CONSTRAINTS`, `STATISTICS`, `TRIGGERS`) and delegates to `LifecyclePolicyService.inspectMigration005State`. | `migration005-runner.js:51-137, 169` |
| **No silent rerun after partial application** | Preflight aborts unless `preState.status === 'clean_unapplied'`. Any `'partial'`, `'applied'`, or `'conflict'` state throws immediately. | `migration005-runner.js:170-174` |
| **Ambiguous timestamp gate** | Aborts if `resolutions` has duplicate `(complaint_id, submitted_at)` pairs (`cnt > 1`) before running cycle reconciliation. | `migration005-runner.js:176-187` |
| **Sequential execution & `multipleStatements: false`** | Opens connection with `multipleStatements: false` and executes statements sequentially via `LifecyclePolicyService.executeMigrationStatements`, stopping on the first error. | `migration005-runner.js:161, 190-193` |
| **Implicit DDL commit risks** | Statements 1–5, 7–8, and 10 are DDL (`ALTER TABLE`, `CREATE TABLE`, `CREATE TRIGGER`), which cause implicit commits in MySQL. A failure mid-migration leaves earlier DDL committed and **cannot** be rolled back by a transaction. | `005_lifecycle_triage_and_dual_confirmation.sql:12-13` |
| **Failure reporting** | `apply_migration_005.js` catches errors, logs `[Migration 005 Error] <err.message>`, and exits with code `1`. | `apply_migration_005.js:27-30` |
| **Postflight verification** | Re-runs `collectAndInspectMigration005State` after execution and throws if `postState.status !== 'applied'`. | `migration005-runner.js:195-200` |

---

## 4. Recovery and Incident Response Procedures

| Incident | Required Operator Response |
| --- | --- |
| **1. Backup creation failure** | **STOP.** Do not proceed to restore verification or migration. Diagnose `mysqldump` error, disk space, or privileges; re-run backup until `$LASTEXITCODE -eq 0`, nonzero file size, and `.sha256` generation succeed. |
| **2. Restore verification failure** | **STOP.** Backup is untrusted. Do not run Migration 005. Re-take backup and re-verify on `campus_resolve_ledger_crl_restore_test`. |
| **3. Preflight failure** | **STOP.** Inspect `preState` details in the error output: (a) if `ambiguous resolution timestamps`, perform manual data reconciliation; (b) if `partial` or `conflict`, restore from verified backup into a clean target before retrying; (c) if MySQL `< 8.0.16`, upgrade MySQL first. |
| **4. Migration statement failure** | **STOP. DO NOT RERUN MIGRATION 005 BLINDLY.** Because MySQL DDL commits implicitly, earlier statements have already modified the schema. Capture the exact failed statement and error message, keep `LIFECYCLE_V2_ENABLED=false`, and restore `campus_resolve_ledger_crl` from the verified pre-migration backup. |
| **5. Partial migration** | **DO NOT RERUN.** Restore `campus_resolve_ledger_crl` from the verified pre-migration backup, verify table/row counts, fix the root cause of the failure, and restart from a clean `clean_unapplied` state. |
| **6. Postflight failure** | Keep `LIFECYCLE_V2_ENABLED=false`. Inspect `postState` diff against expected `applied` schema (missing constraints, triggers, or indexes). Restore from backup if structural integrity is compromised. |
| **7. Unexpected schema state** | **STOP.** Compare `INFORMATION_SCHEMA` output against `001`–`004` baseline; do not force DDL changes over an unknown schema. |
| **8. Application startup failure after migration** | Keep `LIFECYCLE_V2_ENABLED=false`, inspect backend startup logs, and if baseline routes fail due to schema mismatch, restore `campus_resolve_ledger_crl` from the verified backup. |

---

## 5. Go / No-Go Checklist

All items must be **YES** before executing `apply_migration_005.js`:

- [ ] **Verified backup:** `campus_resolve_ledger_crl_pre_m005_<timestamp>.sql` exists, is nonzero size, and has a `.sha256` checksum.
- [ ] **Verified restore:** Backup restored cleanly to `campus_resolve_ledger_crl_restore_test` with matching table, FK, trigger, and row counts, then disposable DB cleaned up.
- [ ] **Correct target database:** `DB_NAME=campus_resolve_ledger_crl` confirmed (never `campus_resolve_ledger`).
- [ ] **Confirmed MySQL version:** `SELECT VERSION()` is `>= 8.0.16`.
- [ ] **Clean migration preflight:** `preState.status === 'clean_unapplied'` and zero ambiguous `(complaint_id, submitted_at)` pairs.
- [ ] **Maintenance window:** Active maintenance window with traffic paused / no concurrent writes.
- [ ] **Migration operator approval:** Explicit operator sign-off with `ALLOW_MIGRATION_005=true` and `MIGRATION_005_BACKUP_CONFIRMED=true`.
- [ ] **Postflight schema inspection:** `postState.status === 'applied'` verified after execution.
- [ ] **Lifecycle feature gate:** `LIFECYCLE_V2_ENABLED` remains `false` until post-migration integration verification succeeds.

---

## 6. Non-Execution Statement

No database connection, backup, restore verification, cleanup, or Migration 005 execution was performed during Task 50. Migration 005 remains unapplied and `LIFECYCLE_V2_ENABLED` remains `false`.
