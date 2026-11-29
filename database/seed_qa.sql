-- ============================================================
-- CROSS-PLATFORM ACADEMIC ADMINISTRATION SYSTEM
-- Synthetic QA Seed Data Baseline (Phase 34.1)
-- Environment: academic_administration_system_qa
-- Compatibility: MySQL 5.5+
-- ============================================================

USE academic_administration_system_qa;

-- Disable foreign key checks during clean initial load
SET FOREIGN_KEY_CHECKS = 0;

-- ------------------------------------------------------------
-- 1. USERS (1 Admin, 3 Faculty, 6 Students)
-- Passwords: All hashed with bcrypt (salt rounds 10), NFC normalized
-- Credential format: password_hash_version = 2, token_version = 0
-- ------------------------------------------------------------
INSERT INTO users (user_id, email, password_hash, role, status, token_version, password_hash_version, created_at)
VALUES
    (1, 'admin.qa@example.test', '$2b$10$cstQdbJbwXb9d3O/I6wAEu3g9J4bUlWo.drnYmSdNrCDmZt2q2AmS', 'ADMIN', 'ACTIVE', 0, 2, '2026-09-01 08:00:00'),
    (2, 'faculty.alan@example.test', '$2b$10$9i/EJjRusoyBuqaec5YqMud82IsVZIDXVX1xgte9Jr4A.rRa4Eaty', 'FACULTY', 'ACTIVE', 0, 2, '2026-09-01 08:00:00'),
    (3, 'faculty.grace@example.test', '$2b$10$kLnmEPekfkyQNIiDtidOEOY5jb37LpRKqUmyDt3qVSUQ8UjcpRiF2', 'FACULTY', 'ACTIVE', 0, 2, '2026-09-01 08:00:00'),
    (4, 'faculty.ada@example.test', '$2b$10$sFBcN/80geHU1X4HpN/Udunpt6XQHYvWZ2NzMgcl192gfzC14T8oG', 'FACULTY', 'ACTIVE', 0, 2, '2026-09-01 08:00:00'),
    (5, 'student.alice@example.test', '$2b$10$A.fY7I6GJD10qlmoNiAUTOLbPjt0htIaXlgVUFEUO6FzIJ2Rui.Sa', 'STUDENT', 'ACTIVE', 0, 2, '2026-09-01 08:00:00'),
    (6, 'student.bob@example.test', '$2b$10$yYZI856xHxYfWU8zGfPMXO642h91tiAm2QQozygm/QYNG2WCBHdZC', 'STUDENT', 'ACTIVE', 0, 2, '2026-09-01 08:00:00'),
    (7, 'student.charlie@example.test', '$2b$10$PlD0LQXa6axgM6cYNHWJFOEiq0dpHtdTlbEm5AqnUwVUkdn/RsvMO', 'STUDENT', 'ACTIVE', 0, 2, '2026-09-01 08:00:00'),
    (8, 'student.diana@example.test', '$2b$10$yuK2/uYFZGfQyzSgy0q8r.KwH0rHeGg30BL7uczkr7FVF0K3W4XJ.', 'STUDENT', 'ACTIVE', 0, 2, '2026-09-01 08:00:00'),
    (9, 'student.evan@example.test', '$2b$10$EVgAC6G.QvWV7hzG1XIKjeXSV4FwyhfjlrVWd0/okZj8wRMWFNd0q', 'STUDENT', 'ACTIVE', 0, 2, '2026-09-01 08:00:00'),
    (10, 'student.fiona@example.test', '$2b$10$xQzrTUAB3oFPDtn6gN00y.baVK0E/Wel2DIy3Q0Bd7/03EbwOYpvi', 'STUDENT', 'ACTIVE', 0, 2, '2026-09-01 08:00:00');

-- ------------------------------------------------------------
-- 2. DEPARTMENTS
-- ------------------------------------------------------------
INSERT INTO departments (department_id, department_name, department_code, status, created_at)
VALUES
    (1, 'Department of Computer Applications', 'MCA', 'ACTIVE', '2026-09-01 08:30:00'),
    (2, 'Department of Management Studies', 'MBA', 'ACTIVE', '2026-09-01 08:30:00');

-- ------------------------------------------------------------
-- 3. COURSES
-- ------------------------------------------------------------
INSERT INTO courses (course_id, department_id, course_name, course_code, duration_years, status, created_at)
VALUES
    (1, 1, 'Master of Computer Applications', 'MCA-PG', 2, 'ACTIVE', '2026-09-01 09:00:00'),
    (2, 2, 'Master of Business Administration', 'MBA-PG', 2, 'ACTIVE', '2026-09-01 09:00:00');

-- ------------------------------------------------------------
-- 4. FACULTY (3 Faculty Members)
-- ------------------------------------------------------------
INSERT INTO faculty (faculty_id, user_id, employee_id, first_name, last_name, phone, department_id, designation, date_of_joining, status, created_at)
VALUES
    (1, 2, 'EMP-QA-001', 'Alan', 'Turing', '9876543210', 1, 'Professor', '2020-01-15', 'ACTIVE', '2026-09-01 09:30:00'),
    (2, 3, 'EMP-QA-002', 'Grace', 'Hopper', '9876543211', 1, 'Associate Professor', '2021-06-01', 'ACTIVE', '2026-09-01 09:30:00'),
    (3, 4, 'EMP-QA-003', 'Ada', 'Lovelace', '9876543212', 2, 'Assistant Professor', '2022-08-10', 'ACTIVE', '2026-09-01 09:30:00');

-- ------------------------------------------------------------
-- 5. STUDENTS (6 Students: 4 MCA, 2 MBA)
-- ------------------------------------------------------------
INSERT INTO students (student_id, user_id, usn, first_name, last_name, date_of_birth, gender, phone, address, course_id, current_semester, admission_date, status, created_at)
VALUES
    (1, 5, '1MC26CS001', 'Alice', 'Smith', '2002-05-14', 'Female', '9876500001', '123 Innovation Boulevard, Tech City', 1, 1, '2026-08-01', 'ACTIVE', '2026-09-01 10:00:00'),
    (2, 6, '1MC26CS002', 'Bob', 'Jones', '2001-11-20', 'Male', '9876500002', '456 Cyber Way, Tech City', 1, 1, '2026-08-01', 'ACTIVE', '2026-09-01 10:00:00'),
    (3, 7, '1MC26CS003', 'Charlie', 'Brown', '2002-03-08', 'Male', '9876500003', '789 Silicon Crescent, Tech City', 1, 1, '2026-08-01', 'ACTIVE', '2026-09-01 10:00:00'),
    (4, 8, '1MC26CS004', 'Diana', 'Prince', '2002-09-25', 'Female', '9876500004', '321 Algorithm Avenue, Tech City', 1, 1, '2026-08-01', 'ACTIVE', '2026-09-01 10:00:00'),
    (5, 9, '1MB26BA001', 'Evan', 'Wright', '2001-07-19', 'Male', '9876500005', '555 Commerce Lane, Finance Park', 2, 1, '2026-08-01', 'ACTIVE', '2026-09-01 10:00:00'),
    (6, 10, '1MB26BA002', 'Fiona', 'Gallagher', '2002-01-30', 'Female', '9876500006', '777 Venture Road, Finance Park', 2, 1, '2026-08-01', 'ACTIVE', '2026-09-01 10:00:00');

-- ------------------------------------------------------------
-- 6. SUBJECTS (3 MCA Subjects, 2 MBA Subjects)
-- ------------------------------------------------------------
INSERT INTO subjects (subject_id, course_id, subject_code, subject_name, semester, credits, status)
VALUES
    (1, 1, '26MCA11', 'Advanced Data Structures and Algorithms', 1, 4, 'ACTIVE'),
    (2, 1, '26MCA12', 'Enterprise Cloud Architecture', 1, 4, 'ACTIVE'),
    (3, 1, '26MCA13', 'Relational & Distributed Database Engineering', 1, 4, 'ACTIVE'),
    (4, 2, '26MBA11', 'Strategic Financial Management', 1, 4, 'ACTIVE'),
    (5, 2, '26MBA12', 'Organizational Leadership and Ethics', 1, 4, 'ACTIVE');

-- ------------------------------------------------------------
-- 7. FACULTY_SUBJECTS (Subject Allocations)
-- ------------------------------------------------------------
INSERT INTO faculty_subjects (assignment_id, faculty_id, subject_id, academic_year, section, status)
VALUES
    (1, 1, 1, '2026-2027', 'A', 'ACTIVE'), -- Dr. Alan Turing -> 26MCA11 (DSA)
    (2, 2, 2, '2026-2027', 'A', 'ACTIVE'), -- Dr. Grace Hopper -> 26MCA12 (Cloud)
    (3, 1, 3, '2026-2027', 'A', 'ACTIVE'), -- Dr. Alan Turing -> 26MCA13 (Databases)
    (4, 3, 4, '2026-2027', 'A', 'ACTIVE'), -- Dr. Ada Lovelace -> 26MBA11 (Finance)
    (5, 3, 5, '2026-2027', 'A', 'ACTIVE'); -- Dr. Ada Lovelace -> 26MBA12 (Leadership)

-- ------------------------------------------------------------
-- 8. ENROLLMENTS
-- Students 1-4 enrolled in MCA Assignments 1, 2, 3
-- Students 5-6 enrolled in MBA Assignments 4, 5
-- ------------------------------------------------------------
INSERT INTO enrollments (enrollment_id, student_id, assignment_id, enrolled_on, status)
VALUES
    -- MCA Assignment 1 (26MCA11 - DSA)
    (1, 1, 1, '2026-09-01', 'ACTIVE'),
    (2, 2, 1, '2026-09-01', 'ACTIVE'),
    (3, 3, 1, '2026-09-01', 'ACTIVE'),
    (4, 4, 1, '2026-09-01', 'ACTIVE'),
    -- MCA Assignment 2 (26MCA12 - Cloud)
    (5, 1, 2, '2026-09-01', 'ACTIVE'),
    (6, 2, 2, '2026-09-01', 'ACTIVE'),
    (7, 3, 2, '2026-09-01', 'ACTIVE'),
    (8, 4, 2, '2026-09-01', 'ACTIVE'),
    -- MCA Assignment 3 (26MCA13 - Databases)
    (9, 1, 3, '2026-09-01', 'ACTIVE'),
    (10, 2, 3, '2026-09-01', 'ACTIVE'),
    (11, 3, 3, '2026-09-01', 'ACTIVE'),
    (12, 4, 3, '2026-09-01', 'ACTIVE'),
    -- MBA Assignment 4 (26MBA11 - Finance)
    (13, 5, 4, '2026-09-01', 'ACTIVE'),
    (14, 6, 4, '2026-09-01', 'ACTIVE'),
    -- MBA Assignment 5 (26MBA12 - Leadership)
    (15, 5, 5, '2026-09-01', 'ACTIVE'),
    (16, 6, 5, '2026-09-01', 'ACTIVE');

-- ------------------------------------------------------------
-- 9. TIMETABLE
-- ------------------------------------------------------------
INSERT INTO timetable (timetable_id, assignment_id, day_of_week, start_time, end_time, room_no, status)
VALUES
    (1, 1, 'Monday', '09:00:00', '10:00:00', 'Room 301', 'ACTIVE'),
    (2, 2, 'Monday', '10:15:00', '11:15:00', 'Cloud Lab 1', 'ACTIVE'),
    (3, 3, 'Tuesday', '09:00:00', '10:00:00', 'Room 301', 'ACTIVE'),
    (4, 1, 'Wednesday', '09:00:00', '10:00:00', 'Room 301', 'ACTIVE'),
    (5, 2, 'Wednesday', '11:30:00', '12:30:00', 'Cloud Lab 1', 'ACTIVE'),
    (6, 4, 'Thursday', '10:00:00', '11:00:00', 'Room 402', 'ACTIVE'),
    (7, 5, 'Friday', '10:00:00', '11:00:00', 'Room 402', 'ACTIVE');

-- ------------------------------------------------------------
-- 10. ATTENDANCE
-- 10 sessions recorded for Assignment 1 (enrollments 1, 2, 3, 4)
-- Designed attendance percentages:
--   Enrollment 1 (Alice): 10/10 Attended (10 Present) = 100.0% (>90%)
--   Enrollment 2 (Bob):   8/10 Attended (8 Present, 2 Absent) = 80.0% (~80%)
--   Enrollment 3 (Charlie): 7/10 Attended (6 Present, 1 Late, 3 Absent) = 70.0% (<75% - SHORTAGE ALERT)
--   Enrollment 4 (Diana):   9/10 Attended (9 Present, 1 Absent) = 90.0% (>=90%)
-- ------------------------------------------------------------
INSERT INTO attendance (attendance_id, enrollment_id, attendance_date, status, remarks)
VALUES
    -- Session 1: 2026-10-01
    (1, 1, '2026-10-01', 'PRESENT', 'On time'),
    (2, 2, '2026-10-01', 'PRESENT', 'On time'),
    (3, 3, '2026-10-01', 'PRESENT', 'On time'),
    (4, 4, '2026-10-01', 'PRESENT', 'On time'),
    -- Session 2: 2026-10-02
    (5, 1, '2026-10-02', 'PRESENT', 'Active participation'),
    (6, 2, '2026-10-02', 'PRESENT', 'On time'),
    (7, 3, '2026-10-02', 'ABSENT', 'Medical leave'),
    (8, 4, '2026-10-02', 'PRESENT', 'On time'),
    -- Session 3: 2026-10-05
    (9, 1, '2026-10-05', 'PRESENT', 'On time'),
    (10, 2, '2026-10-05', 'PRESENT', 'On time'),
    (11, 3, '2026-10-05', 'PRESENT', 'On time'),
    (12, 4, '2026-10-05', 'PRESENT', 'On time'),
    -- Session 4: 2026-10-06
    (13, 1, '2026-10-06', 'PRESENT', 'On time'),
    (14, 2, '2026-10-06', 'ABSENT', 'Unexcused'),
    (15, 3, '2026-10-06', 'ABSENT', 'Unexcused'),
    (16, 4, '2026-10-06', 'PRESENT', 'On time'),
    -- Session 5: 2026-10-07
    (17, 1, '2026-10-07', 'PRESENT', 'On time'),
    (18, 2, '2026-10-07', 'PRESENT', 'On time'),
    (19, 3, '2026-10-07', 'LATE', 'Traffic delay 10 mins'),
    (20, 4, '2026-10-07', 'PRESENT', 'On time'),
    -- Session 6: 2026-10-08
    (21, 1, '2026-10-08', 'PRESENT', 'On time'),
    (22, 2, '2026-10-08', 'PRESENT', 'On time'),
    (23, 3, '2026-10-08', 'PRESENT', 'On time'),
    (24, 4, '2026-10-08', 'ABSENT', 'Sports meet'),
    -- Session 7: 2026-10-09
    (25, 1, '2026-10-09', 'PRESENT', 'On time'),
    (26, 2, '2026-10-09', 'PRESENT', 'On time'),
    (27, 3, '2026-10-09', 'PRESENT', 'On time'),
    (28, 4, '2026-10-09', 'PRESENT', 'On time'),
    -- Session 8: 2026-10-12
    (29, 1, '2026-10-12', 'PRESENT', 'On time'),
    (30, 2, '2026-10-12', 'ABSENT', 'Sick leave'),
    (31, 3, '2026-10-12', 'ABSENT', 'Unexcused'),
    (32, 4, '2026-10-12', 'PRESENT', 'On time'),
    -- Session 9: 2026-10-13
    (33, 1, '2026-10-13', 'PRESENT', 'On time'),
    (34, 2, '2026-10-13', 'PRESENT', 'On time'),
    (35, 3, '2026-10-13', 'PRESENT', 'On time'),
    (36, 4, '2026-10-13', 'PRESENT', 'On time'),
    -- Session 10: 2026-10-14
    (37, 1, '2026-10-14', 'PRESENT', 'On time'),
    (38, 2, '2026-10-14', 'PRESENT', 'On time'),
    (39, 3, '2026-10-14', 'PRESENT', 'On time'),
    (40, 4, '2026-10-14', 'PRESENT', 'On time');

-- ------------------------------------------------------------
-- 11. EXAMINATIONS
-- ------------------------------------------------------------
INSERT INTO examinations (exam_id, assignment_id, exam_type, exam_date, start_time, max_marks, status, created_at)
VALUES
    (1, 1, 'MID_TERM', '2026-10-15', '10:00:00', 50, 'COMPLETED', '2026-09-15 10:00:00'),
    (2, 1, 'FINAL',    '2026-11-20', '14:00:00', 100, 'SCHEDULED', '2026-09-15 10:00:00'),
    (3, 2, 'MID_TERM', '2026-10-16', '10:00:00', 50, 'COMPLETED', '2026-09-15 10:00:00'),
    (4, 4, 'MID_TERM', '2026-10-17', '10:00:00', 50, 'COMPLETED', '2026-09-15 10:00:00');

-- ------------------------------------------------------------
-- 12. RESULTS
-- Marks for completed examinations (Exam 1, 3, 4)
-- ------------------------------------------------------------
INSERT INTO results (result_id, exam_id, enrollment_id, marks, grade, remarks, created_at)
VALUES
    -- Exam 1 (Assignment 1 - DSA Mid-Term, Max 50)
    (1, 1, 1, 46.50, 'A+', 'Outstanding analytical and problem-solving skills', '2026-10-20 11:00:00'),
    (2, 1, 2, 38.00, 'B+', 'Good comprehension of tree algorithms', '2026-10-20 11:00:00'),
    (3, 1, 3, 28.50, 'C',  'Satisfactory, needs improvement in dynamic programming', '2026-10-20 11:00:00'),
    (4, 1, 4, 44.00, 'A',  'Very good implementation in recursion questions', '2026-10-20 11:00:00'),
    -- Exam 3 (Assignment 2 - Cloud Mid-Term, Max 50)
    (5, 3, 5, 48.00, 'A+', 'Exceptional architecture diagramming', '2026-10-21 11:00:00'),
    (6, 3, 6, 41.00, 'A',  'Solid grasp of microservices patterns', '2026-10-21 11:00:00'),
    (7, 3, 7, 32.00, 'B',  'Adequate understanding of cloud networking', '2026-10-21 11:00:00'),
    (8, 3, 8, 45.00, 'A+', 'Clear analysis of serverless economics', '2026-10-21 11:00:00'),
    -- Exam 4 (Assignment 4 - Finance Mid-Term, Max 50)
    (9, 4, 13, 42.50, 'A',  'Proficient cash flow valuation', '2026-10-22 11:00:00'),
    (10, 4, 14, 37.00, 'B+', 'Sound understanding of capital budgeting', '2026-10-22 11:00:00');

-- ------------------------------------------------------------
-- 13. FEES
-- ------------------------------------------------------------
INSERT INTO fees (fee_id, student_id, academic_year, fee_type, amount_due, amount_paid, due_date, payment_date, receipt_no, status)
VALUES
    (1, 1, '2026-2027', 'TUITION', 50000.00, 50000.00, '2026-09-30', '2026-09-15', 'REC-QA-2026-001', 'PAID'),
    (2, 2, '2026-2027', 'TUITION', 50000.00, 25000.00, '2026-09-30', '2026-09-20', 'REC-QA-2026-002', 'PARTIAL'),
    (3, 3, '2026-2027', 'TUITION', 50000.00, 0.00,     '2026-09-30', NULL,         NULL,               'PENDING'),
    (4, 5, '2026-2027', 'TUITION', 60000.00, 60000.00, '2026-09-30', '2026-09-10', 'REC-QA-2026-003', 'PAID');

-- ------------------------------------------------------------
-- 14. NOTIFICATIONS
-- ------------------------------------------------------------
INSERT INTO notifications (notification_id, created_by, target_role, recipient_user_id, title, message, created_at, expires_at, status)
VALUES
    (1, 1, 'STUDENT', NULL, 'Mid-Term Examination Schedule Announced', 'The Mid-Term examination schedule for Semester 1 has been published. Please verify your exam timetable and hall tickets.', '2026-09-15 09:00:00', '2026-11-30 23:59:59', 'ACTIVE'),
    (2, 1, 'FACULTY', NULL, 'Curriculum Review Committee Meeting', 'All department faculty members are requested to attend the upcoming academic review meeting in Conference Room 1 on Friday at 3:00 PM.', '2026-09-16 10:00:00', '2026-11-30 23:59:59', 'ACTIVE'),
    (3, 1, NULL, 7, 'Attendance Shortage Advisory Notice', 'Your attendance in Advanced Data Structures and Algorithms is currently 70.0% (below the required 75.0% threshold). Please meet your course coordinator immediately.', '2026-10-15 16:00:00', '2026-11-30 23:59:59', 'ACTIVE'),
    (4, 1, 'STUDENT', NULL, 'Central Campus Library Extended Operating Hours', 'The central campus library will remain open until 10:00 PM daily throughout the examination period to support student study groups.', '2026-10-01 08:00:00', '2026-12-31 23:59:59', 'ACTIVE');

-- ------------------------------------------------------------
-- 15. AUDIT_LOGS
-- Identifiable synthetic audit entries
-- ------------------------------------------------------------
INSERT INTO audit_logs (log_id, user_id, action, entity_type, entity_id, details, created_at)
VALUES
    (1, 1, 'CREATE', 'DEPARTMENT', 1, '{"department_name":"Department of Computer Applications","department_code":"MCA"}', '2026-09-01 08:30:00'),
    (2, 1, 'CREATE', 'COURSE', 1, '{"course_name":"Master of Computer Applications","course_code":"MCA-PG","duration_years":2}', '2026-09-01 09:00:00'),
    (3, 1, 'CREATE', 'FACULTY', 1, '{"employee_id":"EMP-QA-001","name":"Alan Turing","department_id":1}', '2026-09-01 09:30:00'),
    (4, 1, 'CREATE', 'STUDENT', 1, '{"usn":"1MC26CS001","name":"Alice Smith","course_id":1}', '2026-09-01 10:00:00');

-- Re-enable foreign key checks
SET FOREIGN_KEY_CHECKS = 1;
