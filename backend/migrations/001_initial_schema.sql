-- =============================================================================
-- Migration: 001_initial_schema.sql
-- Project: Campus Resolve Ledger - Campus Complaint & Commitment Accountability System
-- Engine: MySQL 8 (InnoDB, utf8mb4)
-- Description: Core 16 tables, constraints, indexes, and referential integrity
-- =============================================================================

SET FOREIGN_KEY_CHECKS = 0;

-- -----------------------------------------------------------------------------
-- 1. ROLES
-- Official system roles: Student, Staff, Department Head, Administrator
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `roles` (
    `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `role_name` VARCHAR(50) NOT NULL,
    `description` VARCHAR(255) NULL,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_roles_role_name` (`role_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 2. DEPARTMENTS
-- Academic, administrative, facility, and support departments
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `departments` (
    `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `department_name` VARCHAR(100) NOT NULL,
    `description` TEXT NULL,
    `department_head_id` INT UNSIGNED NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_departments_department_name` (`department_name`),
    INDEX `idx_departments_head_id` (`department_head_id`),
    INDEX `idx_departments_is_active` (`is_active`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 3. USERS
-- Students, staff members, department heads, and system administrators
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `users` (
    `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `full_name` VARCHAR(150) NOT NULL,
    `email` VARCHAR(191) NOT NULL,
    `password_hash` VARCHAR(255) NOT NULL,
    `role_id` INT UNSIGNED NOT NULL,
    `department_id` INT UNSIGNED NULL,
    `student_identifier` VARCHAR(50) NULL,
    `phone` VARCHAR(25) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
    `email_verified_at` TIMESTAMP NULL,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_users_email` (`email`),
    INDEX `idx_users_role_id` (`role_id`),
    INDEX `idx_users_department_id` (`department_id`),
    INDEX `idx_users_student_identifier` (`student_identifier`),
    INDEX `idx_users_is_active` (`is_active`),
    CONSTRAINT `fk_users_role` FOREIGN KEY (`role_id`)
        REFERENCES `roles` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT `fk_users_department` FOREIGN KEY (`department_id`)
        REFERENCES `departments` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Add deferred foreign key for departments.department_head_id referencing users.id
ALTER TABLE `departments`
    ADD CONSTRAINT `fk_departments_head` FOREIGN KEY (`department_head_id`)
    REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- -----------------------------------------------------------------------------
-- 4. CATEGORIES
-- Reference classification for campus issues and complaints
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `categories` (
    `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `category_name` VARCHAR(100) NOT NULL,
    `description` TEXT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_categories_category_name` (`category_name`),
    INDEX `idx_categories_is_active` (`is_active`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 5. COMPLAINTS
-- Primary records of student grievances and campus issues
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `complaints` (
    `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `complaint_code` VARCHAR(50) NOT NULL,
    `student_id` INT UNSIGNED NOT NULL,
    `category_id` INT UNSIGNED NOT NULL,
    `department_id` INT UNSIGNED NULL,
    `title` VARCHAR(200) NOT NULL,
    `description` TEXT NOT NULL,
    `location` VARCHAR(150) NOT NULL,
    `severity` ENUM('low', 'medium', 'high', 'critical') NOT NULL DEFAULT 'medium',
    `priority_score` DECIMAL(5, 2) NULL,
    `priority_level` ENUM('low', 'medium', 'high', 'urgent') NULL,
    `status` ENUM(
        'submitted',
        'under_review',
        'assigned',
        'in_progress',
        'awaiting_verification',
        'reopened',
        'resolved',
        'closed',
        'rejected'
    ) NOT NULL DEFAULT 'submitted',
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    `closed_at` TIMESTAMP NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_complaints_complaint_code` (`complaint_code`),
    INDEX `idx_complaints_student_id` (`student_id`),
    INDEX `idx_complaints_category_id` (`category_id`),
    INDEX `idx_complaints_department_id` (`department_id`),
    INDEX `idx_complaints_status` (`status`),
    INDEX `idx_complaints_severity` (`severity`),
    INDEX `idx_complaints_priority_level` (`priority_level`),
    INDEX `idx_complaints_created_at` (`created_at`),
    FULLTEXT INDEX `idx_complaints_search` (`title`, `description`, `location`),
    CONSTRAINT `fk_complaints_student` FOREIGN KEY (`student_id`)
        REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT `fk_complaints_category` FOREIGN KEY (`category_id`)
        REFERENCES `categories` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT `fk_complaints_department` FOREIGN KEY (`department_id`)
        REFERENCES `departments` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 6. COMPLAINT_ASSIGNMENTS
-- Preserves immutable reassignment history when complaints are routed
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `complaint_assignments` (
    `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `complaint_id` INT UNSIGNED NOT NULL,
    `assigned_to` INT UNSIGNED NOT NULL,
    `assigned_by` INT UNSIGNED NOT NULL,
    `department_id` INT UNSIGNED NOT NULL,
    `assignment_notes` TEXT NULL,
    `assigned_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `unassigned_at` TIMESTAMP NULL,
    PRIMARY KEY (`id`),
    INDEX `idx_assignments_complaint_id` (`complaint_id`),
    INDEX `idx_assignments_assigned_to` (`assigned_to`),
    INDEX `idx_assignments_assigned_by` (`assigned_by`),
    INDEX `idx_assignments_department_id` (`department_id`),
    INDEX `idx_assignments_assigned_at` (`assigned_at`),
    CONSTRAINT `fk_assignments_complaint` FOREIGN KEY (`complaint_id`)
        REFERENCES `complaints` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT `fk_assignments_assigned_to` FOREIGN KEY (`assigned_to`)
        REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT `fk_assignments_assigned_by` FOREIGN KEY (`assigned_by`)
        REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT `fk_assignments_department` FOREIGN KEY (`department_id`)
        REFERENCES `departments` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 7. COMMITMENTS
-- Official commitments made by departments. Original deadline is strictly immutable.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `commitments` (
    `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `complaint_id` INT UNSIGNED NOT NULL,
    `responsible_user_id` INT UNSIGNED NOT NULL,
    `responsible_department_id` INT UNSIGNED NOT NULL,
    `created_by` INT UNSIGNED NOT NULL,
    `required_action` TEXT NOT NULL,
    `expected_outcome` TEXT NOT NULL,
    `original_deadline` DATETIME NOT NULL,
    `current_deadline` DATETIME NOT NULL,
    `status` ENUM('active', 'fulfilled', 'overdue', 'cancelled') NOT NULL DEFAULT 'active',
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    `fulfilled_at` TIMESTAMP NULL,
    PRIMARY KEY (`id`),
    INDEX `idx_commitments_complaint_id` (`complaint_id`),
    INDEX `idx_commitments_responsible_user` (`responsible_user_id`),
    INDEX `idx_commitments_responsible_dept` (`responsible_department_id`),
    INDEX `idx_commitments_created_by` (`created_by`),
    INDEX `idx_commitments_status` (`status`),
    INDEX `idx_commitments_current_deadline` (`current_deadline`),
    CONSTRAINT `chk_commitments_deadline_validity` CHECK (`current_deadline` >= `original_deadline`),
    CONSTRAINT `fk_commitments_complaint` FOREIGN KEY (`complaint_id`)
        REFERENCES `complaints` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT `fk_commitments_responsible_user` FOREIGN KEY (`responsible_user_id`)
        REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT `fk_commitments_responsible_dept` FOREIGN KEY (`responsible_department_id`)
        REFERENCES `departments` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT `fk_commitments_created_by` FOREIGN KEY (`created_by`)
        REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- TRIGGER: trg_commitments_prevent_original_deadline_update
-- Enforces absolute immutability of commitments.original_deadline on UPDATE operations.
-- Adjustments to current_deadline are permitted (e.g., via approved extension workflows).
-- Other columns such as status, fulfilled_at, and notes can be updated normally.
-- -----------------------------------------------------------------------------
DELIMITER $$

CREATE TRIGGER `trg_commitments_prevent_original_deadline_update`
BEFORE UPDATE ON `commitments`
FOR EACH ROW
BEGIN
    IF NEW.`original_deadline` <> OLD.`original_deadline` THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Integrity Violation: commitments.original_deadline is strictly immutable and cannot be updated.';
    END IF;
END$$

DELIMITER ;

-- -----------------------------------------------------------------------------
-- 8. DEADLINE_EXTENSIONS
-- Traceable records of all deadline extension requests and administrative reviews
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `deadline_extensions` (
    `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `commitment_id` INT UNSIGNED NOT NULL,
    `previous_deadline` DATETIME NOT NULL,
    `requested_deadline` DATETIME NOT NULL,
    `reason` TEXT NOT NULL,
    `requested_by` INT UNSIGNED NOT NULL,
    `approved_by` INT UNSIGNED NULL,
    `approval_status` ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
    `approval_remarks` TEXT NULL,
    `requested_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `reviewed_at` TIMESTAMP NULL,
    PRIMARY KEY (`id`),
    INDEX `idx_extensions_commitment_id` (`commitment_id`),
    INDEX `idx_extensions_requested_by` (`requested_by`),
    INDEX `idx_extensions_approved_by` (`approved_by`),
    INDEX `idx_extensions_approval_status` (`approval_status`),
    INDEX `idx_extensions_requested_at` (`requested_at`),
    CONSTRAINT `chk_extensions_deadline_progression` CHECK (`requested_deadline` > `previous_deadline`),
    CONSTRAINT `fk_extensions_commitment` FOREIGN KEY (`commitment_id`)
        REFERENCES `commitments` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT `fk_extensions_requested_by` FOREIGN KEY (`requested_by`)
        REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT `fk_extensions_approved_by` FOREIGN KEY (`approved_by`)
        REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 9. RESOLUTIONS
-- Submission of resolution proof and completion descriptions
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `resolutions` (
    `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `complaint_id` INT UNSIGNED NOT NULL,
    `commitment_id` INT UNSIGNED NULL,
    `submitted_by` INT UNSIGNED NOT NULL,
    `resolution_description` TEXT NOT NULL,
    `submitted_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `status` ENUM('submitted', 'accepted', 'disputed') NOT NULL DEFAULT 'submitted',
    PRIMARY KEY (`id`),
    INDEX `idx_resolutions_complaint_id` (`complaint_id`),
    INDEX `idx_resolutions_commitment_id` (`commitment_id`),
    INDEX `idx_resolutions_submitted_by` (`submitted_by`),
    INDEX `idx_resolutions_status` (`status`),
    INDEX `idx_resolutions_submitted_at` (`submitted_at`),
    CONSTRAINT `fk_resolutions_complaint` FOREIGN KEY (`complaint_id`)
        REFERENCES `complaints` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT `fk_resolutions_commitment` FOREIGN KEY (`commitment_id`)
        REFERENCES `commitments` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT `fk_resolutions_submitted_by` FOREIGN KEY (`submitted_by`)
        REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 10. ATTACHMENTS
-- Safe file metadata storage for complaint evidence and resolution proof
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `attachments` (
    `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `complaint_id` INT UNSIGNED NULL,
    `resolution_id` INT UNSIGNED NULL,
    `uploaded_by` INT UNSIGNED NOT NULL,
    `original_filename` VARCHAR(255) NOT NULL,
    `stored_filename` VARCHAR(255) NOT NULL,
    `mime_type` VARCHAR(100) NOT NULL,
    `file_size` BIGINT UNSIGNED NOT NULL,
    `storage_path` VARCHAR(500) NOT NULL,
    `uploaded_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    INDEX `idx_attachments_complaint_id` (`complaint_id`),
    INDEX `idx_attachments_resolution_id` (`resolution_id`),
    INDEX `idx_attachments_uploaded_by` (`uploaded_by`),
    CONSTRAINT `chk_attachments_exactly_one_parent` CHECK (
        (`complaint_id` IS NOT NULL AND `resolution_id` IS NULL) OR
        (`complaint_id` IS NULL AND `resolution_id` IS NOT NULL)
    ),
    CONSTRAINT `fk_attachments_complaint` FOREIGN KEY (`complaint_id`)
        REFERENCES `complaints` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `fk_attachments_resolution` FOREIGN KEY (`resolution_id`)
        REFERENCES `resolutions` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `fk_attachments_uploaded_by` FOREIGN KEY (`uploaded_by`)
        REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 11. RESOLUTION_VERIFICATIONS
-- Student or authority verification of resolutions (supports acceptance & dispute)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `resolution_verifications` (
    `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `resolution_id` INT UNSIGNED NOT NULL,
    `verified_by` INT UNSIGNED NOT NULL,
    `verification_status` ENUM('pending', 'accepted', 'disputed') NOT NULL DEFAULT 'pending',
    `remarks` TEXT NULL,
    `verified_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    INDEX `idx_verifications_resolution_id` (`resolution_id`),
    INDEX `idx_verifications_verified_by` (`verified_by`),
    INDEX `idx_verifications_status` (`verification_status`),
    INDEX `idx_verifications_verified_at` (`verified_at`),
    CONSTRAINT `fk_verifications_resolution` FOREIGN KEY (`resolution_id`)
        REFERENCES `resolutions` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT `fk_verifications_verified_by` FOREIGN KEY (`verified_by`)
        REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 12. ESCALATIONS
-- Escalation records for breached deadlines or unresponsive complaints
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `escalations` (
    `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `commitment_id` INT UNSIGNED NOT NULL,
    `complaint_id` INT UNSIGNED NOT NULL,
    `escalated_to` INT UNSIGNED NOT NULL,
    `escalated_by` INT UNSIGNED NULL,
    `escalation_level` INT UNSIGNED NOT NULL DEFAULT 1,
    `reason` TEXT NOT NULL,
    `status` ENUM('open', 'acknowledged', 'resolved') NOT NULL DEFAULT 'open',
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `resolved_at` TIMESTAMP NULL,
    PRIMARY KEY (`id`),
    INDEX `idx_escalations_commitment_id` (`commitment_id`),
    INDEX `idx_escalations_complaint_id` (`complaint_id`),
    INDEX `idx_escalations_escalated_to` (`escalated_to`),
    INDEX `idx_escalations_escalated_by` (`escalated_by`),
    INDEX `idx_escalations_status` (`status`),
    INDEX `idx_escalations_created_at` (`created_at`),
    CONSTRAINT `fk_escalations_commitment` FOREIGN KEY (`commitment_id`)
        REFERENCES `commitments` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT `fk_escalations_complaint` FOREIGN KEY (`complaint_id`)
        REFERENCES `complaints` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT `fk_escalations_escalated_to` FOREIGN KEY (`escalated_to`)
        REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT `fk_escalations_escalated_by` FOREIGN KEY (`escalated_by`)
        REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 13. NOTIFICATIONS
-- In-app notifications for users regarding assignments, deadlines, and updates
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `notifications` (
    `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `recipient_user_id` INT UNSIGNED NOT NULL,
    `complaint_id` INT UNSIGNED NULL,
    `commitment_id` INT UNSIGNED NULL,
    `notification_type` VARCHAR(50) NOT NULL,
    `title` VARCHAR(200) NOT NULL,
    `message` TEXT NOT NULL,
    `is_read` BOOLEAN NOT NULL DEFAULT FALSE,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `read_at` TIMESTAMP NULL,
    PRIMARY KEY (`id`),
    INDEX `idx_notifications_recipient` (`recipient_user_id`, `is_read`),
    INDEX `idx_notifications_complaint_id` (`complaint_id`),
    INDEX `idx_notifications_commitment_id` (`commitment_id`),
    INDEX `idx_notifications_created_at` (`created_at`),
    CONSTRAINT `fk_notifications_recipient` FOREIGN KEY (`recipient_user_id`)
        REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT `fk_notifications_complaint` FOREIGN KEY (`complaint_id`)
        REFERENCES `complaints` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT `fk_notifications_commitment` FOREIGN KEY (`commitment_id`)
        REFERENCES `commitments` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 14. AUDIT_LOGS
-- Immutable append-only audit trail for compliance, security, and governance
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `audit_logs` (
    `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `actor_user_id` INT UNSIGNED NULL,
    `entity_type` VARCHAR(50) NOT NULL,
    `entity_id` INT UNSIGNED NOT NULL,
    `action` VARCHAR(50) NOT NULL,
    `old_values` JSON NULL,
    `new_values` JSON NULL,
    `ip_address` VARCHAR(45) NULL,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    INDEX `idx_audit_entity` (`entity_type`, `entity_id`),
    INDEX `idx_audit_actor` (`actor_user_id`),
    INDEX `idx_audit_action` (`action`),
    INDEX `idx_audit_created_at` (`created_at`),
    CONSTRAINT `fk_audit_actor` FOREIGN KEY (`actor_user_id`)
        REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 15. DUPLICATE_REVIEWS
-- Review ledger for complaints flagged as potential duplicates (human-verified)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `duplicate_reviews` (
    `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `complaint_id` INT UNSIGNED NOT NULL,
    `potential_duplicate_id` INT UNSIGNED NOT NULL,
    `similarity_score` DECIMAL(5, 2) NULL,
    `review_status` ENUM('pending', 'confirmed_duplicate', 'not_duplicate') NOT NULL DEFAULT 'pending',
    `reviewed_by` INT UNSIGNED NULL,
    `review_notes` TEXT NULL,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `reviewed_at` TIMESTAMP NULL,
    PRIMARY KEY (`id`),
    INDEX `idx_duplicate_complaint_id` (`complaint_id`),
    INDEX `idx_duplicate_potential_id` (`potential_duplicate_id`),
    INDEX `idx_duplicate_reviewed_by` (`reviewed_by`),
    INDEX `idx_duplicate_review_status` (`review_status`),
    INDEX `idx_duplicate_created_at` (`created_at`),
    CONSTRAINT `chk_duplicate_not_self` CHECK (`complaint_id` <> `potential_duplicate_id`),
    CONSTRAINT `fk_duplicate_complaint` FOREIGN KEY (`complaint_id`)
        REFERENCES `complaints` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `fk_duplicate_potential` FOREIGN KEY (`potential_duplicate_id`)
        REFERENCES `complaints` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `fk_duplicate_reviewed_by` FOREIGN KEY (`reviewed_by`)
        REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 16. COMPLAINT_STATUS_HISTORY
-- Complete chronological lifecycle state transitions of each complaint
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `complaint_status_history` (
    `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `complaint_id` INT UNSIGNED NOT NULL,
    `previous_status` ENUM(
        'submitted',
        'under_review',
        'assigned',
        'in_progress',
        'awaiting_verification',
        'reopened',
        'resolved',
        'closed',
        'rejected'
    ) NULL,
    `new_status` ENUM(
        'submitted',
        'under_review',
        'assigned',
        'in_progress',
        'awaiting_verification',
        'reopened',
        'resolved',
        'closed',
        'rejected'
    ) NOT NULL,
    `changed_by` INT UNSIGNED NULL,
    `remarks` TEXT NULL,
    `changed_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    INDEX `idx_status_history_complaint_id` (`complaint_id`),
    INDEX `idx_status_history_changed_by` (`changed_by`),
    INDEX `idx_status_history_new_status` (`new_status`),
    INDEX `idx_status_history_changed_at` (`changed_at`),
    CONSTRAINT `fk_status_history_complaint` FOREIGN KEY (`complaint_id`)
        REFERENCES `complaints` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT `fk_status_history_changed_by` FOREIGN KEY (`changed_by`)
        REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;
