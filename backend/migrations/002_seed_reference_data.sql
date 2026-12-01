-- =============================================================================
-- Migration: 002_seed_reference_data.sql
-- Project: Campus Resolve Ledger - Campus Complaint & Commitment Accountability System
-- Engine: MySQL 8 (InnoDB, utf8mb4)
-- Description: Official core system roles and initial category reference data.
-- Note: No fake users, mock passwords, or institutional personal data are seeded.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. SEED SYSTEM ROLES
-- The 4 official roles defined in the project synopsis.
-- -----------------------------------------------------------------------------
INSERT INTO `roles` (`role_name`, `description`) VALUES
('Student', 'Registered campus student authorized to submit, track, and verify complaints'),
('Staff', 'Departmental faculty or staff member assigned to investigate and fulfill commitments'),
('Department Head', 'Head of Department (HOD) responsible for assigning complaints and reviewing commitments'),
('Administrator', 'System administrator with oversight of all departments, roles, audits, and configurations')
ON DUPLICATE KEY UPDATE `description` = VALUES(`description`);

-- -----------------------------------------------------------------------------
-- 2. SEED INITIAL COMPLAINT CATEGORIES
-- Standard campus operational categories (customizable by administrator).
-- -----------------------------------------------------------------------------
INSERT INTO `categories` (`category_name`, `description`, `is_active`) VALUES
('Infrastructure & Facilities', 'Classrooms, laboratory equipment, washrooms, electrical fixtures, elevators, water supply, and building repairs', TRUE),
('Academic & Examinations', 'Timetables, lecture scheduling, syllabus coverage, grade inquiries, and examination hall arrangements', TRUE),
('Hostel & Residential', 'Room maintenance, cleanliness, hostel amenities, security, water availability, and curfew management', TRUE),
('Cafeteria & Food Services', 'Food quality, hygiene, pricing, mess menu, dining hall maintenance, and drinking water dispensing', TRUE),
('IT & Network Services', 'Campus Wi-Fi connectivity, computer labs, portal access, email services, and student management systems', TRUE),
('Transportation & Parking', 'College bus schedules, vehicle parking allocations, transit passes, and safety on transit routes', TRUE),
('Library & Information Resources', 'Book availability, digital repository access, quiet study spaces, reference assistance, and lending policies', TRUE),
('Administrative & Student Accounts', 'Fee payment processing, scholarship documentation, ID cards, certificate issuance, and front-desk services', TRUE)
ON DUPLICATE KEY UPDATE 
    `description` = VALUES(`description`),
    `is_active` = VALUES(`is_active`);
