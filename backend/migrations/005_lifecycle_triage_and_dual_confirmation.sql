-- ============================================================================
-- Migration 005: Triage, Dual Confirmation & Immutable Verification History
--
-- PRECONDITIONS (Enforced by backend/scripts/apply_migration_005.js):
--   1. Target MySQL server version >= 8.0.16 (enforced CHECK constraints).
--   2. Verified mysqldump backup exists and operator sets ALLOW_MIGRATION_005=true
--      and MIGRATION_005_BACKUP_CONFIRMED=true.
--   3. Preflight state inspection confirms 'clean_unapplied'.
--   4. Zero ambiguous (complaint_id, submitted_at) pairs exist in `resolutions`.
--   5. Target database is NOT `campus_resolve_ledger`.
--
-- NOTE: DDL statements (ALTER TABLE, CREATE TABLE, CREATE TRIGGER) cause
-- implicit commits in MySQL. Do NOT rerun blindly after partial failure.
-- ============================================================================

-- 1. Expand complaints.status (preserving all 9 baseline values) & latest triage summary
ALTER TABLE `complaints`
  MODIFY COLUMN `status` ENUM(
    'submitted',
    'admin_verified',
    'hod_verified',
    'under_review',
    'assigned',
    'in_progress',
    'awaiting_verification',
    'reopened',
    'resolved',
    'closed',
    'rejected'
  ) NOT NULL DEFAULT 'submitted',
  ADD COLUMN `admin_verified_by` INT UNSIGNED NULL AFTER `status`,
  ADD COLUMN `admin_verified_at` TIMESTAMP NULL AFTER `admin_verified_by`,
  ADD COLUMN `admin_verification_remarks` TEXT NULL AFTER `admin_verified_at`,
  ADD COLUMN `hod_verified_by` INT UNSIGNED NULL AFTER `admin_verification_remarks`,
  ADD COLUMN `hod_verified_at` TIMESTAMP NULL AFTER `hod_verified_by`,
  ADD COLUMN `hod_verification_remarks` TEXT NULL AFTER `hod_verified_at`,
  ADD CONSTRAINT `fk_complaints_admin_verified_by`
    FOREIGN KEY (`admin_verified_by`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT `fk_complaints_hod_verified_by`
    FOREIGN KEY (`hod_verified_by`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- 2. Create immutable append-only verification history table (no IF NOT EXISTS)
CREATE TABLE `complaint_verification_history` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `complaint_id` INT UNSIGNED NOT NULL,
  `stage` ENUM('admin_triage', 'hod_triage') NOT NULL,
  `decision` ENUM('approved', 'rejected', 'reassigned') NOT NULL,
  `actor_user_id` INT UNSIGNED NOT NULL,
  `actor_role` ENUM('Administrator', 'Department Head') NOT NULL,
  `department_id` INT UNSIGNED NULL,
  `department_name_snapshot` VARCHAR(100) NULL,
  `remarks` TEXT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_cvh_complaint_id` (`complaint_id`),
  INDEX `idx_cvh_actor_user_id` (`actor_user_id`),
  INDEX `idx_cvh_stage_created` (`stage`, `created_at`),
  CONSTRAINT `chk_cvh_stage_actor`
    CHECK (
      (`stage` = 'admin_triage' AND `actor_role` = 'Administrator' AND `department_id` IS NULL AND `department_name_snapshot` IS NULL) OR
      (`stage` = 'hod_triage' AND `actor_role` = 'Department Head' AND `department_id` IS NOT NULL AND `department_name_snapshot` IS NOT NULL AND CHAR_LENGTH(TRIM(`department_name_snapshot`)) > 0)
    ),
  CONSTRAINT `chk_cvh_stage_decision`
    CHECK (`decision` IN ('approved', 'rejected') OR (`stage` = 'hod_triage' AND `decision` = 'reassigned')),
  CONSTRAINT `fk_cvh_complaint`
    FOREIGN KEY (`complaint_id`) REFERENCES `complaints` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `fk_cvh_actor`
    FOREIGN KEY (`actor_user_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `fk_cvh_department`
    FOREIGN KEY (`department_id`) REFERENCES `departments` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Single-statement append-only triggers (no DELIMITER or BEGIN...END)
CREATE TRIGGER `trg_cvh_no_update`
BEFORE UPDATE ON `complaint_verification_history`
FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'complaint_verification_history is append-only; updates are prohibited.';

-- 4. Append-only DELETE trigger
CREATE TRIGGER `trg_cvh_no_delete`
BEFORE DELETE ON `complaint_verification_history`
FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'complaint_verification_history is append-only; deletes are prohibited.';

-- 5. Add resolution cycle_number WITHOUT unique index first
ALTER TABLE `resolutions`
  ADD COLUMN `cycle_number` INT UNSIGNED NOT NULL DEFAULT 1 AFTER `complaint_id`;

-- 6. Deterministic historical cycle reconciliation using resolutions.submitted_at ASC, id ASC
WITH `ranked_resolutions` AS (
  SELECT
    `id`,
    ROW_NUMBER() OVER (PARTITION BY `complaint_id` ORDER BY `submitted_at` ASC, `id` ASC) AS `rn`
  FROM `resolutions`
)
UPDATE `resolutions` r
JOIN `ranked_resolutions` rr ON r.`id` = rr.`id`
SET r.`cycle_number` = rr.`rn`;

-- 7. Add resolution cycle uniqueness ONLY AFTER reconciliation
ALTER TABLE `resolutions`
  ADD UNIQUE KEY `uq_resolutions_complaint_cycle` (`complaint_id`, `cycle_number`);

-- 8. Add legacy verification columns WITHOUT unique index first (preserves NULL legacy roles)
ALTER TABLE `resolution_verifications`
  ADD COLUMN `verifier_role` ENUM('Department Head', 'Student') NULL AFTER `verified_by`,
  ADD COLUMN `is_legacy` BOOLEAN NOT NULL DEFAULT FALSE AFTER `verifier_role`;

-- 9. Mark all existing historical verification rows as legacy BEFORE active-role CHECK & uniqueness
UPDATE `resolution_verifications`
SET `is_legacy` = TRUE
WHERE `is_legacy` = FALSE;

-- 10. Enforce non-NULL verifier_role for active rows & add generated composite unique index
ALTER TABLE `resolution_verifications`
  ADD CONSTRAINT `chk_res_verif_active_role_not_null`
    CHECK (`is_legacy` = TRUE OR `verifier_role` IS NOT NULL),
  ADD COLUMN `active_resolution_id` INT UNSIGNED
    GENERATED ALWAYS AS (
      IF(`is_legacy` = FALSE AND `verifier_role` IS NOT NULL, `resolution_id`, NULL)
    ) VIRTUAL AFTER `is_legacy`,
  ADD COLUMN `active_verifier_role` ENUM('Department Head', 'Student')
    GENERATED ALWAYS AS (
      IF(`is_legacy` = FALSE AND `verifier_role` IS NOT NULL, `verifier_role`, NULL)
    ) VIRTUAL AFTER `active_resolution_id`,
  ADD UNIQUE KEY `uq_res_verif_active_role` (`active_resolution_id`, `active_verifier_role`);
