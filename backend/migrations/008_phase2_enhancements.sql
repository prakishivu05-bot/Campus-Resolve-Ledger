-- =============================================================================
-- Migration: 008_phase2_enhancements.sql
-- Project: Campus Resolve Ledger (Phase 2 Enhancements)
-- Status: PROPOSAL ONLY — DO NOT EXECUTE WITHOUT EXPLICIT APPROVAL
-- Target DB (when approved): campus_resolve_ledger_crl_restore_test
-- =============================================================================

-- 1. Admin-configurable external departments (Exam / Placement / etc.)
CREATE TABLE IF NOT EXISTS `external_departments` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `department_key` VARCHAR(60) NOT NULL,
  `department_name` VARCHAR(150) NOT NULL,
  `official_email` VARCHAR(191) NULL,
  `portal_url` VARCHAR(500) NULL,
  `description` TEXT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_by` INT UNSIGNED NULL,
  `updated_by` INT UNSIGNED NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_ext_dept_key` (`department_key`),
  INDEX `idx_ext_dept_active` (`is_active`),
  CONSTRAINT `fk_ext_dept_created_by` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_ext_dept_updated_by` FOREIGN KEY (`updated_by`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. External referral tracking (original complaint remains traceable & open in CRL)
CREATE TABLE IF NOT EXISTS `external_referrals` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `complaint_id` INT UNSIGNED NOT NULL,
  `external_department_id` INT UNSIGNED NOT NULL,
  `referred_by` INT UNSIGNED NOT NULL,
  `referral_summary` TEXT NOT NULL,
  `referral_status` ENUM('referred', 'acknowledged', 'in_review', 'resolved_externally', 'returned') NOT NULL DEFAULT 'referred',
  `portal_opened_at` TIMESTAMP NULL,
  `email_prepared_at` TIMESTAMP NULL,
  `email_sent_at` TIMESTAMP NULL,
  `email_recipient` VARCHAR(191) NULL,
  `external_reference` VARCHAR(120) NULL,
  `latest_update` TEXT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_ext_ref_complaint` (`complaint_id`),
  INDEX `idx_ext_ref_dept` (`external_department_id`),
  INDEX `idx_ext_ref_status` (`referral_status`),
  CONSTRAINT `fk_ext_ref_complaint` FOREIGN KEY (`complaint_id`) REFERENCES `complaints` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_ext_ref_dept` FOREIGN KEY (`external_department_id`) REFERENCES `external_departments` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_ext_ref_user` FOREIGN KEY (`referred_by`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Reopening & False Dispute Verification Cycles
CREATE TABLE IF NOT EXISTS `complaint_reopen_cycles` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `complaint_id` INT UNSIGNED NOT NULL,
  `cycle_number` INT UNSIGNED NOT NULL DEFAULT 1,
  `reopened_by` INT UNSIGNED NOT NULL,
  `reopen_reason` TEXT NOT NULL,
  `assigned_faculty_id` INT UNSIGNED NULL,
  `faculty_inspection_result` ENUM('pending', 'confirmed_unresolved', 'already_resolved_not_genuine') NOT NULL DEFAULT 'pending',
  `faculty_explanation` TEXT NULL,
  `faculty_evidence_summary` TEXT NULL,
  `faculty_verified_at` TIMESTAMP NULL,
  `admin_decision` ENUM('pending', 'continue_workflow', 'closed_false_dispute') NOT NULL DEFAULT 'pending',
  `admin_decided_by` INT UNSIGNED NULL,
  `admin_closure_reason` TEXT NULL,
  `admin_decided_at` TIMESTAMP NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_reopen_complaint_cycle` (`complaint_id`, `cycle_number`),
  INDEX `idx_reopen_admin_decision` (`admin_decision`),
  CONSTRAINT `fk_reopen_complaint` FOREIGN KEY (`complaint_id`) REFERENCES `complaints` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_reopen_user` FOREIGN KEY (`reopened_by`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_reopen_faculty` FOREIGN KEY (`assigned_faculty_id`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_reopen_admin` FOREIGN KEY (`admin_decided_by`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Detailed Dynamic Journey Transitions (Forward & Backward Movement)
CREATE TABLE IF NOT EXISTS `complaint_journey_events` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `complaint_id` INT UNSIGNED NOT NULL,
  `previous_status` VARCHAR(60) NULL,
  `new_status` VARCHAR(60) NOT NULL,
  `previous_owner_id` INT UNSIGNED NULL,
  `new_owner_id` INT UNSIGNED NULL,
  `performed_by` INT UNSIGNED NULL,
  `reason` TEXT NULL,
  `evidence_ref` VARCHAR(255) NULL,
  `reopening_cycle_number` INT UNSIGNED NOT NULL DEFAULT 0,
  `stage_key` VARCHAR(60) NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_journey_complaint_time` (`complaint_id`, `created_at`),
  CONSTRAINT `fk_journey_complaint` FOREIGN KEY (`complaint_id`) REFERENCES `complaints` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_journey_prev_owner` FOREIGN KEY (`previous_owner_id`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_journey_new_owner` FOREIGN KEY (`new_owner_id`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_journey_actor` FOREIGN KEY (`performed_by`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Repeated Complaint Clusters & Dynamic Priority History
CREATE TABLE IF NOT EXISTS `complaint_cluster_groups` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `cluster_key` VARCHAR(191) NOT NULL,
  `category_id` INT UNSIGNED NULL,
  `department_id` INT UNSIGNED NULL,
  `common_location` VARCHAR(150) NULL,
  `building_hint` VARCHAR(80) NULL,
  `room_hint` VARCHAR(40) NULL,
  `report_count` INT UNSIGNED NOT NULL DEFAULT 1,
  `unique_reporter_count` INT UNSIGNED NOT NULL DEFAULT 1,
  `current_priority` ENUM('low', 'medium', 'high', 'urgent') NOT NULL DEFAULT 'medium',
  `last_notified_at` TIMESTAMP NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_cluster_key` (`cluster_key`),
  INDEX `idx_cluster_dept_priority` (`department_id`, `current_priority`),
  CONSTRAINT `fk_cluster_category` FOREIGN KEY (`category_id`) REFERENCES `categories` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_cluster_dept` FOREIGN KEY (`department_id`) REFERENCES `departments` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `complaint_cluster_members` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `cluster_id` INT UNSIGNED NOT NULL,
  `complaint_id` INT UNSIGNED NOT NULL,
  `reporter_id` INT UNSIGNED NOT NULL,
  `added_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_cluster_member_complaint` (`complaint_id`),
  INDEX `idx_cluster_member_group` (`cluster_id`, `reporter_id`),
  CONSTRAINT `fk_cm_cluster` FOREIGN KEY (`cluster_id`) REFERENCES `complaint_cluster_groups` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_cm_complaint` FOREIGN KEY (`complaint_id`) REFERENCES `complaints` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_cm_reporter` FOREIGN KEY (`reporter_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `complaint_priority_history` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `complaint_id` INT UNSIGNED NOT NULL,
  `cluster_id` INT UNSIGNED NULL,
  `previous_priority` VARCHAR(30) NULL,
  `new_priority` VARCHAR(30) NOT NULL,
  `reason` TEXT NOT NULL,
  `changed_by` INT UNSIGNED NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_cph_complaint` (`complaint_id`),
  CONSTRAINT `fk_cph_complaint` FOREIGN KEY (`complaint_id`) REFERENCES `complaints` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_cph_cluster` FOREIGN KEY (`cluster_id`) REFERENCES `complaint_cluster_groups` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_cph_actor` FOREIGN KEY (`changed_by`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Formal Deadline Delay Justifications (does not auto-extend deadline)
CREATE TABLE IF NOT EXISTS `deadline_delay_justifications` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `complaint_id` INT UNSIGNED NOT NULL,
  `commitment_id` INT UNSIGNED NULL,
  `submitted_by` INT UNSIGNED NOT NULL,
  `delay_reason` TEXT NOT NULL,
  `current_progress` TEXT NOT NULL,
  `remaining_work` TEXT NOT NULL,
  `revised_expected_date` DATETIME NOT NULL,
  `evidence_notes` TEXT NULL,
  `submitted_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_ddj_complaint` (`complaint_id`),
  INDEX `idx_ddj_commitment` (`commitment_id`),
  CONSTRAINT `fk_ddj_complaint` FOREIGN KEY (`complaint_id`) REFERENCES `complaints` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_ddj_commitment` FOREIGN KEY (`commitment_id`) REFERENCES `commitments` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_ddj_user` FOREIGN KEY (`submitted_by`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
