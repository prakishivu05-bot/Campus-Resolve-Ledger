-- ============================================================================
-- Migration 007: Sync complaint_status_history ENUMs & Add Confidential Flag
--
-- PRECONDITIONS (Enforced by backend/scripts/apply_migration_007.js):
--   1. Target MySQL server version >= 8.0.16.
--   2. Verified mysqldump backup exists and operator sets ALLOW_MIGRATION_007=true
--      and MIGRATION_007_BACKUP_CONFIRMED=true.
--   3. Migration 005 & 006 are already applied on the target database.
--   4. Target database is restricted to `campus_resolve_ledger_crl_restore_test`.
-- ============================================================================

-- 1. Expand complaint_status_history ENUMs to match complaints.status (preserving nullability and existing rows)
ALTER TABLE `complaint_status_history`
  MODIFY COLUMN `previous_status` ENUM(
    'submitted',
    'clarification_requested',
    'admin_verified',
    'hod_verified',
    'management_pending',
    'management_approved',
    'management_rejected',
    'management_clarification',
    'under_review',
    'assigned',
    'in_progress',
    'awaiting_verification',
    'reopened',
    'resolved',
    'closed',
    'rejected'
  ) NULL,
  MODIFY COLUMN `new_status` ENUM(
    'submitted',
    'clarification_requested',
    'admin_verified',
    'hod_verified',
    'management_pending',
    'management_approved',
    'management_rejected',
    'management_clarification',
    'under_review',
    'assigned',
    'in_progress',
    'awaiting_verification',
    'reopened',
    'resolved',
    'closed',
    'rejected'
  ) NOT NULL;

-- 2. Add confidential complaint flag (default FALSE so existing complaints remain standard)
ALTER TABLE `complaints`
  ADD COLUMN `is_confidential` BOOLEAN NOT NULL DEFAULT FALSE AFTER `location`;
