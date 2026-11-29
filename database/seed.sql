-- ============================================================
-- CROSS-PLATFORM ACADEMIC ADMINISTRATION SYSTEM
-- Minimal Seed Data Baseline (Phase 0)
-- MySQL 5.5 Compatible
-- ============================================================

USE academic_administration_system;

-- ------------------------------------------------------------
-- 1. Minimal Initial Departments
-- ------------------------------------------------------------
INSERT INTO departments (department_name, department_code, status)
VALUES
    ('Master of Computer Applications', 'MCA', 'ACTIVE'),
    ('Master of Business Administration', 'MBA', 'ACTIVE')
ON DUPLICATE KEY UPDATE department_name = VALUES(department_name);

-- ------------------------------------------------------------
-- 2. Minimal Initial Courses
-- ------------------------------------------------------------
INSERT INTO courses (department_id, course_name, course_code, duration_years, status)
VALUES
    (1, 'Master of Computer Applications', 'MCA-PG', 2, 'ACTIVE'),
    (2, 'Master of Business Administration', 'MBA-PG', 2, 'ACTIVE')
ON DUPLICATE KEY UPDATE course_name = VALUES(course_name);
