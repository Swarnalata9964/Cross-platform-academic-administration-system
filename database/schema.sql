-- ============================================================
-- CROSS-PLATFORM ACADEMIC ADMINISTRATION SYSTEM
-- Database Schema
-- MySQL 5.5 Compatible
-- ============================================================

CREATE DATABASE IF NOT EXISTS academic_administration_system;

USE academic_administration_system;


-- ============================================================
-- 1. USERS
-- Stores login and account information
-- ============================================================

CREATE TABLE IF NOT EXISTS users (
    user_id INT NOT NULL AUTO_INCREMENT,
    email VARCHAR(100) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('ADMIN', 'FACULTY', 'STUDENT') NOT NULL,
    status ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NULL,
    
    PRIMARY KEY (user_id),
    UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8;


-- ============================================================
-- 2. DEPARTMENTS
-- Stores academic departments
-- ============================================================

CREATE TABLE IF NOT EXISTS departments (
    department_id INT NOT NULL AUTO_INCREMENT,
    department_name VARCHAR(100) NOT NULL,
    department_code VARCHAR(20) NOT NULL,
    status ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (department_id),
    UNIQUE KEY uq_departments_name (department_name),
    UNIQUE KEY uq_departments_code (department_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8;


-- ============================================================
-- 3. COURSES
-- Course = academic program such as MCA, MBA, BCA
-- ============================================================

CREATE TABLE IF NOT EXISTS courses (
    course_id INT NOT NULL AUTO_INCREMENT,
    department_id INT NOT NULL,
    course_name VARCHAR(100) NOT NULL,
    course_code VARCHAR(20) NOT NULL,
    duration_years INT NOT NULL,
    status ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (course_id),
    UNIQUE KEY uq_courses_code (course_code),

    CONSTRAINT fk_courses_department
        FOREIGN KEY (department_id)
        REFERENCES departments(department_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8;


-- ============================================================
-- 4. STUDENTS
-- Stores student personal and academic profile
-- ============================================================

CREATE TABLE IF NOT EXISTS students (
    student_id INT NOT NULL AUTO_INCREMENT,
    user_id INT NOT NULL,
    usn VARCHAR(30) NOT NULL,
    first_name VARCHAR(50) NOT NULL,
    last_name VARCHAR(50) NULL,
    date_of_birth DATE NULL,
    gender VARCHAR(20) NULL,
    phone VARCHAR(15) NULL,
    address VARCHAR(255) NULL,
    course_id INT NOT NULL,
    current_semester INT NOT NULL,
    admission_date DATE NULL,
    status ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (student_id),
    UNIQUE KEY uq_students_user_id (user_id),
    UNIQUE KEY uq_students_usn (usn),

    CONSTRAINT fk_students_user
        FOREIGN KEY (user_id)
        REFERENCES users(user_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,

    CONSTRAINT fk_students_course
        FOREIGN KEY (course_id)
        REFERENCES courses(course_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8;


-- ============================================================
-- 5. FACULTY
-- Stores faculty personal and professional profile
-- ============================================================

CREATE TABLE IF NOT EXISTS faculty (
    faculty_id INT NOT NULL AUTO_INCREMENT,
    user_id INT NOT NULL,
    employee_id VARCHAR(30) NOT NULL,
    first_name VARCHAR(50) NOT NULL,
    last_name VARCHAR(50) NULL,
    phone VARCHAR(15) NULL,
    department_id INT NOT NULL,
    designation VARCHAR(50) NOT NULL,
    date_of_joining DATE NULL,
    status ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (faculty_id),
    UNIQUE KEY uq_faculty_user_id (user_id),
    UNIQUE KEY uq_faculty_employee_id (employee_id),

    CONSTRAINT fk_faculty_user
        FOREIGN KEY (user_id)
        REFERENCES users(user_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,

    CONSTRAINT fk_faculty_department
        FOREIGN KEY (department_id)
        REFERENCES departments(department_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8;


-- ============================================================
-- 6. SUBJECTS
-- Stores subjects offered under courses
-- ============================================================

CREATE TABLE IF NOT EXISTS subjects (
    subject_id INT NOT NULL AUTO_INCREMENT,
    course_id INT NOT NULL,
    subject_code VARCHAR(20) NOT NULL,
    subject_name VARCHAR(100) NOT NULL,
    semester INT NOT NULL,
    credits INT NOT NULL,
    status ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',

    PRIMARY KEY (subject_id),
    UNIQUE KEY uq_subjects_code (subject_code),

    CONSTRAINT fk_subjects_course
        FOREIGN KEY (course_id)
        REFERENCES courses(course_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8;


-- ============================================================
-- 7. FACULTY_SUBJECTS
-- Assigns faculty to a subject for an academic year and section
-- ============================================================

CREATE TABLE IF NOT EXISTS faculty_subjects (
    assignment_id INT NOT NULL AUTO_INCREMENT,
    faculty_id INT NOT NULL,
    subject_id INT NOT NULL,
    academic_year VARCHAR(20) NOT NULL,
    section VARCHAR(20) NOT NULL,
    status ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',

    PRIMARY KEY (assignment_id),

    UNIQUE KEY uq_faculty_subject_assignment
        (faculty_id, subject_id, academic_year, section),

    CONSTRAINT fk_faculty_subjects_faculty
        FOREIGN KEY (faculty_id)
        REFERENCES faculty(faculty_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,

    CONSTRAINT fk_faculty_subjects_subject
        FOREIGN KEY (subject_id)
        REFERENCES subjects(subject_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8;


-- ============================================================
-- 8. ENROLLMENTS
-- Connects students to academic subject offerings
-- ============================================================

CREATE TABLE IF NOT EXISTS enrollments (
    enrollment_id INT NOT NULL AUTO_INCREMENT,
    student_id INT NOT NULL,
    assignment_id INT NOT NULL,
    enrolled_on DATE NOT NULL,
    status ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',

    PRIMARY KEY (enrollment_id),

    UNIQUE KEY uq_student_assignment
        (student_id, assignment_id),

    CONSTRAINT fk_enrollments_student
        FOREIGN KEY (student_id)
        REFERENCES students(student_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,

    CONSTRAINT fk_enrollments_assignment
        FOREIGN KEY (assignment_id)
        REFERENCES faculty_subjects(assignment_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8;


-- ============================================================
-- 9. ATTENDANCE
-- Stores daily attendance for enrolled students
-- ============================================================

CREATE TABLE IF NOT EXISTS attendance (
    attendance_id INT NOT NULL AUTO_INCREMENT,
    enrollment_id INT NOT NULL,
    attendance_date DATE NOT NULL,
    status ENUM('PRESENT', 'ABSENT', 'LATE') NOT NULL,
    remarks VARCHAR(255) NULL,

    PRIMARY KEY (attendance_id),

    UNIQUE KEY uq_attendance_date
        (enrollment_id, attendance_date),

    CONSTRAINT fk_attendance_enrollment
        FOREIGN KEY (enrollment_id)
        REFERENCES enrollments(enrollment_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8;


-- ============================================================
-- 10. EXAMINATIONS
-- Stores examination schedules
-- ============================================================

CREATE TABLE IF NOT EXISTS examinations (
    exam_id INT NOT NULL AUTO_INCREMENT,
    assignment_id INT NOT NULL,
    exam_type VARCHAR(50) NOT NULL,
    exam_date DATE NOT NULL,
    start_time TIME NOT NULL,
    max_marks INT NOT NULL,
    status ENUM('SCHEDULED', 'COMPLETED', 'CANCELLED')
        NOT NULL DEFAULT 'SCHEDULED',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (exam_id),

    CONSTRAINT fk_examinations_assignment
        FOREIGN KEY (assignment_id)
        REFERENCES faculty_subjects(assignment_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8;


-- ============================================================
-- 11. RESULTS
-- Stores marks and grades for each examination
-- ============================================================

CREATE TABLE IF NOT EXISTS results (
    result_id INT NOT NULL AUTO_INCREMENT,
    exam_id INT NOT NULL,
    enrollment_id INT NOT NULL,
    marks DECIMAL(5,2) NOT NULL,
    grade VARCHAR(5) NOT NULL,
    remarks VARCHAR(255) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (result_id),

    UNIQUE KEY uq_exam_enrollment
        (exam_id, enrollment_id),

    CONSTRAINT fk_results_exam
        FOREIGN KEY (exam_id)
        REFERENCES examinations(exam_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,

    CONSTRAINT fk_results_enrollment
        FOREIGN KEY (enrollment_id)
        REFERENCES enrollments(enrollment_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8;


-- ============================================================
-- 12. TIMETABLE
-- Stores class schedules
-- ============================================================

CREATE TABLE IF NOT EXISTS timetable (
    timetable_id INT NOT NULL AUTO_INCREMENT,
    assignment_id INT NOT NULL,
    day_of_week VARCHAR(15) NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    room_no VARCHAR(30) NULL,
    status ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',

    PRIMARY KEY (timetable_id),

    CONSTRAINT fk_timetable_assignment
        FOREIGN KEY (assignment_id)
        REFERENCES faculty_subjects(assignment_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8;


-- ============================================================
-- 13. FEES
-- Stores student fee records and payments
-- ============================================================

CREATE TABLE IF NOT EXISTS fees (
    fee_id INT NOT NULL AUTO_INCREMENT,
    student_id INT NOT NULL,
    academic_year VARCHAR(20) NOT NULL,
    fee_type VARCHAR(50) NOT NULL,
    amount_due DECIMAL(10,2) NOT NULL,
    amount_paid DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    due_date DATE NULL,
    payment_date DATE NULL,
    receipt_no VARCHAR(50) NULL,
    status ENUM('PENDING', 'PARTIAL', 'PAID')
        NOT NULL DEFAULT 'PENDING',

    PRIMARY KEY (fee_id),
    UNIQUE KEY uq_fees_receipt_no (receipt_no),

    CONSTRAINT fk_fees_student
        FOREIGN KEY (student_id)
        REFERENCES students(student_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8;


-- ============================================================
-- 14. NOTIFICATIONS
-- Stores announcements and individual notifications
-- ============================================================

CREATE TABLE IF NOT EXISTS notifications (
    notification_id INT NOT NULL AUTO_INCREMENT,
    created_by INT NOT NULL,
    target_role ENUM('ADMIN', 'FACULTY', 'STUDENT') NULL,
    recipient_user_id INT NULL,
    title VARCHAR(150) NOT NULL,
    message TEXT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at DATETIME NULL,
    status ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',

    PRIMARY KEY (notification_id),

    CONSTRAINT fk_notifications_created_by
        FOREIGN KEY (created_by)
        REFERENCES users(user_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,

    CONSTRAINT fk_notifications_recipient
        FOREIGN KEY (recipient_user_id)
        REFERENCES users(user_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8;


-- ============================================================
-- 15. AUDIT_LOGS
-- Stores important user/system actions
-- ============================================================

CREATE TABLE IF NOT EXISTS audit_logs (
    log_id INT NOT NULL AUTO_INCREMENT,
    user_id INT NOT NULL,
    action VARCHAR(50) NOT NULL,
    entity_type VARCHAR(50) NOT NULL,
    entity_id INT NOT NULL,
    details TEXT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (log_id),

    CONSTRAINT fk_audit_logs_user
        FOREIGN KEY (user_id)
        REFERENCES users(user_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8;


-- ============================================================
-- 16. REVOKED_TOKENS
-- Stores cryptographic hashes of revoked JWT tokens for logout
-- ============================================================

CREATE TABLE IF NOT EXISTS revoked_tokens (
    token_hash VARCHAR(64) NOT NULL,
    user_id INT NOT NULL,
    expires_at DATETIME NOT NULL,
    revoked_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (token_hash),
    KEY idx_revoked_tokens_expires (expires_at),
    KEY idx_revoked_tokens_user (user_id),

    CONSTRAINT fk_revoked_tokens_user
        FOREIGN KEY (user_id)
        REFERENCES users(user_id)
        ON UPDATE CASCADE
        ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8;

-- ============================================================
-- END OF SCHEMA
-- ============================================================