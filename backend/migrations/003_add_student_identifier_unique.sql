-- =============================================================================
-- Migration: 003_add_student_identifier_unique.sql
-- Project: Campus Resolve Ledger
-- Description: Replace non-unique index on users.student_identifier with a UNIQUE constraint
-- Note: MySQL permits multiple NULL values in a UNIQUE constraint, so non-student
--       records (staff, admins) with NULL student_identifier remain valid.
-- =============================================================================

ALTER TABLE `users`
    DROP INDEX `idx_users_student_identifier`,
    ADD UNIQUE KEY `uq_users_student_identifier` (`student_identifier`);
