# Campus Resolve Ledger — Backup & Recovery Plan

## 1. Backup Policy Recommendations
- **MySQL Database (`campus_resolve_ledger_crl`):**
  - **Frequency:** Daily automated logical backup (`mysqldump --single-transaction --routines --triggers --events`) + MySQL binary logs enabled for point-in-time recovery (PITR).
  - **Retention:** 30 daily snapshots, 12 monthly archives, stored offsite/encrypted.
- **Uploaded Evidence (`RESOLUTION_UPLOAD_DIR`):**
  - **Frequency:** Daily incremental filesystem sync (`rsync` / object-storage snapshot) synchronized with the MySQL backup window.
  - **Retention:** Match database retention (30 days minimum) so `attachments.stored_filename` records always resolve to files on disk.

## 2. Restoration Procedure
1. **Stop backend services** (including `SchedulerService`) to prevent writes during restore.
2. **Restore MySQL snapshot** into a staging/target schema using `crl_migrator` or DBA credentials:
   ```bash
   mysql -h <DB_HOST> -u <ADMIN_OR_MIGRATOR> -p campus_resolve_ledger_crl < backup_YYYYMMDD.sql
   ```
3. **Restore `RESOLUTION_UPLOAD_DIR`** from the matching timestamped filesystem backup so attachment rows and disk files stay consistent.
4. **Verify schema & migrations:**
   ```bash
   node backend/scripts/verify_migration_004.js --postflight
   ```
5. **Start backend** and verify `/api/health` and a sample evidence attachment download.

## 3. Migration Recovery Strategy
- Never bypass `verify_migration_004.js`.
- If a migration fails mid-way (`partial` state), restore the pre-migration snapshot before retrying.

## 4. Recovery Verification Checklist
- [ ] Row counts verified across `users`, `complaints`, `commitments`, `resolutions`, `attachments`.
- [ ] `verify_migration_004.js --postflight` reports `applied`.
- [ ] Sample attachment file exists on disk at `RESOLUTION_UPLOAD_DIR/<stored_filename>`.
- [ ] `GET /api/health` returns `200 OK` and scheduler acquires `crl_escalation_scheduler`.
