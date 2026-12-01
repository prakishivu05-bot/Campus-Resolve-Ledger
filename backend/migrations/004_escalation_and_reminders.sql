-- =============================================================================
-- Migration: 004_escalation_and_reminders.sql
-- Project: Campus Resolve Ledger
-- Engine: MySQL 8.0.46 (InnoDB, utf8mb4)
-- Description: Extends escalations with acknowledgement/resolution metadata and
--              cycle-aware uniqueness, and creates reminder_dispatches table.
-- =============================================================================

-- 1a. Add metadata columns, VIRTUAL cycle-key, and indexes on escalations
-- Note: active_cycle_key is VIRTUAL (not STORED) because MySQL 8.0 InnoDB
-- supports UNIQUE indexes on VIRTUAL generated columns without conflicting
-- with ON UPDATE CASCADE / ON DELETE SET NULL foreign keys.
ALTER TABLE `escalations`
  ADD COLUMN `acknowledged_by` INT UNSIGNED NULL AFTER `status`,
  ADD COLUMN `acknowledged_at` TIMESTAMP NULL DEFAULT NULL AFTER `acknowledged_by`,
  ADD COLUMN `resolved_by` INT UNSIGNED NULL AFTER `acknowledged_at`,
  ADD COLUMN `resolution_remarks` TEXT NULL AFTER `resolved_at`,
  ADD COLUMN `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER `resolution_remarks`,
  ADD COLUMN `active_cycle_key` VARCHAR(64) GENERATED ALWAYS AS (
    CASE
      WHEN `status` IN ('open', 'acknowledged') THEN CONCAT(`commitment_id`, ':', `escalation_level`)
      ELSE NULL
    END
  ) VIRTUAL AFTER `updated_at`,
  ADD INDEX `idx_escalations_acknowledged_by` (`acknowledged_by`),
  ADD INDEX `idx_escalations_resolved_by` (`resolved_by`),
  ADD UNIQUE KEY `uq_escalations_active_cycle` (`active_cycle_key`);

-- 1b. Add foreign key constraints referencing users(id)
ALTER TABLE `escalations`
  ADD CONSTRAINT `fk_escalations_acknowledged_by` FOREIGN KEY (`acknowledged_by`)
    REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT `fk_escalations_resolved_by` FOREIGN KEY (`resolved_by`)
    REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- 2. Create reminder_dispatches table for atomic database-backed deduplication
CREATE TABLE IF NOT EXISTS `reminder_dispatches` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `reminder_type` VARCHAR(50) NOT NULL,
  `entity_type` VARCHAR(30) NOT NULL,
  `entity_id` INT UNSIGNED NOT NULL,
  `reference_at` DATETIME NOT NULL,
  `recipient_user_id` INT UNSIGNED NOT NULL,
  `dispatched_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_reminder_dedup` (`reminder_type`, `entity_type`, `entity_id`, `reference_at`, `recipient_user_id`),
  INDEX `idx_reminder_entity` (`entity_type`, `entity_id`),
  INDEX `idx_reminder_recipient` (`recipient_user_id`),
  CONSTRAINT `fk_reminder_recipient` FOREIGN KEY (`recipient_user_id`)
    REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
