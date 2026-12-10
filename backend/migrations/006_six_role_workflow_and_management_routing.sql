-- =============================================================================
-- Migration: 006_six_role_workflow_and_management_routing.sql
-- Project: Campus Resolve Ledger
-- Status: PROPOSAL ONLY — DO NOT APPLY WITHOUT SEPARATE AUTHORIZATION
-- Preconditions:
--   1. Migration 005 must be applied and verified ('applied').
--   2. Verified backup of campus_resolve_ledger_crl must exist.
--   3. Target database must NOT be campus_resolve_ledger.
-- Rollback Considerations:
--   DDL statements cause implicit commits in MySQL. Restore from verified
--   pre-migration backup if any statement fails mid-execution.
-- =============================================================================

-- 1. Map existing roles safely and add Faculty Admin & Management roles
UPDATE `roles` SET `role_name` = 'Faculty' WHERE `role_name` = 'Staff';
UPDATE `roles` SET `role_name` = 'HOD' WHERE `role_name` = 'Department Head';
UPDATE `roles` SET `role_name` = 'System Admin' WHERE `role_name` = 'Administrator';

INSERT IGNORE INTO `roles` (`role_name`, `description`) VALUES
  ('Faculty Admin', 'Verifies complaint genuineness and evidence before forwarding to HOD'),
  ('Management', 'Reviews optional HOD support, funding, and institutional resource requests');

-- 2. Add privileged account approval tracking on users (existing users remain approved)
ALTER TABLE `users`
  ADD COLUMN `approval_status` ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'approved' AFTER `is_active`,
  ADD COLUMN `approved_by` INT UNSIGNED NULL AFTER `approval_status`,
  ADD COLUMN `approved_at` TIMESTAMP NULL AFTER `approved_by`,
  ADD COLUMN `approval_remarks` TEXT NULL AFTER `approved_at`,
  ADD INDEX `idx_users_approval_status` (`approval_status`),
  ADD CONSTRAINT `fk_users_approved_by`
    FOREIGN KEY (`approved_by`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- 3. Support Student, Faculty, and HOD as complaint reporters (backward-compatible with student_id)
ALTER TABLE `complaints`
  ADD COLUMN `reporter_user_id` INT UNSIGNED NULL AFTER `student_id`,
  ADD COLUMN `reporter_role` VARCHAR(50) NOT NULL DEFAULT 'Student' AFTER `reporter_user_id`,
  ADD INDEX `idx_complaints_reporter_user_id` (`reporter_user_id`),
  ADD CONSTRAINT `fk_complaints_reporter_user`
    FOREIGN KEY (`reporter_user_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

UPDATE `complaints`
SET `reporter_user_id` = `student_id`, `reporter_role` = 'Student'
WHERE `reporter_user_id` IS NULL;

-- 4. Expand complaints.status for Faculty Admin clarification & optional Management routing
ALTER TABLE `complaints`
  MODIFY COLUMN `status` ENUM(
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
  ) NOT NULL DEFAULT 'submitted';

-- 5. Management support requests (created ONLY when HOD explicitly forwards to Management)
CREATE TABLE IF NOT EXISTS `management_requests` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `complaint_id` INT UNSIGNED NOT NULL,
  `requested_by` INT UNSIGNED NOT NULL,
  `request_reason` TEXT NOT NULL,
  `support_details` TEXT NOT NULL,
  `decision` ENUM('pending', 'approved', 'rejected', 'clarification_requested') NOT NULL DEFAULT 'pending',
  `decision_by` INT UNSIGNED NULL,
  `decision_notes` TEXT NULL,
  `sanctioned_amount` DECIMAL(12, 2) NULL,
  `sanctioned_resources` TEXT NULL,
  `release_details` TEXT NULL,
  `hod_clarification_response` TEXT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `decided_at` TIMESTAMP NULL,
  PRIMARY KEY (`id`),
  INDEX `idx_mgmt_req_complaint_id` (`complaint_id`),
  INDEX `idx_mgmt_req_decision` (`decision`),
  CONSTRAINT `fk_mgmt_req_complaint` FOREIGN KEY (`complaint_id`) REFERENCES `complaints` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_mgmt_req_requested_by` FOREIGN KEY (`requested_by`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_mgmt_req_decision_by` FOREIGN KEY (`decision_by`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Persistent Faculty investigation progress notes
CREATE TABLE IF NOT EXISTS `complaint_progress_notes` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `complaint_id` INT UNSIGNED NOT NULL,
  `author_user_id` INT UNSIGNED NOT NULL,
  `author_role` VARCHAR(50) NOT NULL,
  `note_text` TEXT NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_cpn_complaint_id` (`complaint_id`),
  CONSTRAINT `fk_cpn_complaint` FOREIGN KEY (`complaint_id`) REFERENCES `complaints` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_cpn_author` FOREIGN KEY (`author_user_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. Expand resolution_verifications verifier_role & active_verifier_role to support Reporter & HOD two-party closure
ALTER TABLE `resolution_verifications`
  MODIFY COLUMN `verifier_role` ENUM('Department Head', 'HOD', 'Student', 'Reporter') NULL,
  MODIFY COLUMN `active_verifier_role` ENUM('Department Head', 'HOD', 'Student', 'Reporter')
    GENERATED ALWAYS AS (
      IF(`is_legacy` = FALSE AND `verifier_role` IS NOT NULL, `verifier_role`, NULL)
    ) VIRTUAL;
