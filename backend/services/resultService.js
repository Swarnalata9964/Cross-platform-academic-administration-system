const db = require("../config/database");

/**
 * Authoritative Institutional Grading Scale:
 * - O  (Outstanding): Marks >= 90%
 * - A+ (Excellent):   Marks 80% to 89%
 * - A  (Very Good):   Marks 70% to 79%
 * - B+ (Good):        Marks 60% to 69%
 * - B  (Above Avg):   Marks 55% to 59%
 * - C  (Pass):        Marks 50% to 54%
 * - F  (Fail):        Marks < 50%
 * - F  (Absent):      When isAbsent is true
 */
const calculateGrade = (marks, maxMarks, isAbsent = false) => {
    if (isAbsent) return "F";
    const m = parseFloat(marks);
    const max = parseFloat(maxMarks);
    if (isNaN(m) || isNaN(max) || max <= 0) return "F";
    const pct = (m / max) * 100;
    if (pct >= 90) return "O";
    if (pct >= 80) return "A+";
    if (pct >= 70) return "A";
    if (pct >= 60) return "B+";
    if (pct >= 55) return "B";
    if (pct >= 50) return "C";
    return "F";
};

/**
 * Check if an examination exists by exam_id.
 * Returns the examination row with assignment_id, max_marks, and status.
 * @param {number|string} examId
 * @returns {Promise<Object|null>}
 */
const checkExamExists = async (examId) => {
    const [rows] = await db.query(
        "SELECT exam_id, assignment_id, exam_type, exam_date, start_time, max_marks, status FROM examinations WHERE exam_id = ?",
        [examId]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Check if an enrollment exists by enrollment_id.
 * Returns the enrollment row with student_id, assignment_id, and status.
 * @param {number|string} enrollmentId
 * @returns {Promise<Object|null>}
 */
const checkEnrollmentExists = async (enrollmentId) => {
    const [rows] = await db.query(
        "SELECT enrollment_id, student_id, assignment_id, enrolled_on, status FROM enrollments WHERE enrollment_id = ?",
        [enrollmentId]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Check if a faculty_subjects assignment exists by assignment_id.
 * @param {number|string} assignmentId
 * @returns {Promise<Object|null>}
 */
const checkAssignmentExists = async (assignmentId) => {
    const [rows] = await db.query(
        "SELECT assignment_id, faculty_id, subject_id, academic_year, section, status FROM faculty_subjects WHERE assignment_id = ?",
        [assignmentId]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Check for an existing result with the same (exam_id, enrollment_id).
 * Enforces the UNIQUE KEY uq_exam_enrollment at the application layer.
 * @param {number} examId
 * @param {number} enrollmentId
 * @returns {Promise<Object|null>}
 */
const getResultByTuple = async (examId, enrollmentId) => {
    const [rows] = await db.query(
        "SELECT result_id, exam_id, enrollment_id, marks, grade, remarks, created_at FROM results WHERE exam_id = ? AND enrollment_id = ?",
        [examId, enrollmentId]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Base SELECT query with all required JOINs for rich result responses.
 * Never selects password_hash or sensitive system internals.
 */
const buildResultSelectSQL = () => `
    SELECT
        r.result_id,
        r.exam_id,
        ex.exam_type,
        DATE_FORMAT(ex.exam_date, '%Y-%m-%d')                    AS exam_date,
        TIME_FORMAT(ex.start_time, '%H:%i:%s')                   AS start_time,
        ex.max_marks,
        ex.status                                                AS exam_status,
        r.enrollment_id,
        en.student_id,
        s.usn,
        s.first_name                                             AS student_first_name,
        s.last_name                                              AS student_last_name,
        s.current_semester,
        fs.assignment_id,
        fs.academic_year,
        fs.section,
        sub.subject_id,
        sub.subject_name,
        sub.subject_code,
        c.course_id,
        c.course_name,
        c.course_code,
        f.faculty_id,
        f.first_name                                             AS faculty_first_name,
        f.last_name                                              AS faculty_last_name,
        CONCAT(f.first_name, ' ', COALESCE(f.last_name, ''))     AS faculty_name,
        r.marks,
        r.grade,
        r.remarks,
        r.created_at
    FROM results r
    JOIN examinations ex     ON r.exam_id       = ex.exam_id
    JOIN enrollments en      ON r.enrollment_id = en.enrollment_id
    JOIN students s          ON en.student_id   = s.student_id
    JOIN faculty_subjects fs ON ex.assignment_id= fs.assignment_id
    JOIN subjects sub        ON fs.subject_id   = sub.subject_id
    JOIN courses c           ON sub.course_id   = c.course_id
    JOIN faculty f           ON fs.faculty_id   = f.faculty_id
`;

/**
 * Fetch a single result record by its primary key (result_id).
 * @param {number|string} resultId
 * @returns {Promise<Object|null>}
 */
const getResultById = async (resultId) => {
    const sql = `${buildResultSelectSQL()} WHERE r.result_id = ?`;
    const [rows] = await db.query(sql, [resultId]);
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Fetch all results with optional filters.
 * Supported filters: exam_id, enrollment_id, student_id, assignment_id, grade,
 *                    subject_id, faculty_id, academic_year, section.
 * @param {Object} filters
 * @returns {Promise<Array<Object>>}
 */
const getAllResults = async (filters = {}) => {
    const conditions = [];
    const params = [];

    if (filters.exam_id !== undefined && filters.exam_id !== null && filters.exam_id !== "") {
        conditions.push("r.exam_id = ?");
        params.push(parseInt(filters.exam_id, 10));
    }

    if (filters.enrollment_id !== undefined && filters.enrollment_id !== null && filters.enrollment_id !== "") {
        conditions.push("r.enrollment_id = ?");
        params.push(parseInt(filters.enrollment_id, 10));
    }

    if (filters.student_id !== undefined && filters.student_id !== null && filters.student_id !== "") {
        conditions.push("en.student_id = ?");
        params.push(parseInt(filters.student_id, 10));
    }

    if (filters.assignment_id !== undefined && filters.assignment_id !== null && filters.assignment_id !== "") {
        conditions.push("ex.assignment_id = ?");
        params.push(parseInt(filters.assignment_id, 10));
    }

    if (filters.grade !== undefined && filters.grade !== null && filters.grade !== "") {
        conditions.push("LOWER(TRIM(r.grade)) = LOWER(TRIM(?))");
        params.push(String(filters.grade).trim());
    }

    if (filters.subject_id !== undefined && filters.subject_id !== null && filters.subject_id !== "") {
        conditions.push("fs.subject_id = ?");
        params.push(parseInt(filters.subject_id, 10));
    }

    if (filters.faculty_id !== undefined && filters.faculty_id !== null && filters.faculty_id !== "") {
        conditions.push("fs.faculty_id = ?");
        params.push(parseInt(filters.faculty_id, 10));
    }

    if (filters.academic_year !== undefined && filters.academic_year !== null && filters.academic_year !== "") {
        conditions.push("fs.academic_year = ?");
        params.push(String(filters.academic_year).trim());
    }

    if (filters.section !== undefined && filters.section !== null && filters.section !== "") {
        conditions.push("fs.section = ?");
        params.push(String(filters.section).trim().toUpperCase());
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const sql = `${buildResultSelectSQL()} ${whereClause} ORDER BY r.result_id ASC`;

    const [rows] = await db.query(sql, params);
    return rows;
};

/**
 * Create a new result record.
 * @param {Object} data
 * @param {number} data.exam_id
 * @param {number} data.enrollment_id
 * @param {number|string} data.marks
 * @param {string} data.grade
 * @param {string|null} [data.remarks]
 * @returns {Promise<Object>} The enriched newly created result record
 */
const createResult = async ({ exam_id, enrollment_id, marks, grade, remarks = null }) => {
    const cleanRemarks = remarks !== undefined && remarks !== null && String(remarks).trim() !== ""
        ? String(remarks).trim()
        : null;

    const [result] = await db.query(
        "INSERT INTO results (exam_id, enrollment_id, marks, grade, remarks) VALUES (?, ?, ?, ?, ?)",
        [exam_id, enrollment_id, marks, String(grade).trim(), cleanRemarks]
    );

    return await getResultById(result.insertId);
};

/**
 * Update an existing result record (marks, grade, remarks).
 * @param {number|string} resultId
 * @param {Object} data
 * @param {number|string} [data.marks]
 * @param {string} [data.grade]
 * @param {string|null} [data.remarks]
 * @returns {Promise<Object>} The enriched updated result record
 */
const updateResult = async (resultId, data) => {
    const fields = [];
    const params = [];

    if (data.marks !== undefined) {
        fields.push("marks = ?");
        params.push(data.marks);
    }

    if (data.grade !== undefined) {
        fields.push("grade = ?");
        params.push(String(data.grade).trim());
    }

    if (data.remarks !== undefined) {
        const cleanRemarks = data.remarks !== null && String(data.remarks).trim() !== ""
            ? String(data.remarks).trim()
            : null;
        fields.push("remarks = ?");
        params.push(cleanRemarks);
    }

    if (fields.length > 0) {
        params.push(resultId);
        await db.query(
            `UPDATE results SET ${fields.join(", ")} WHERE result_id = ?`,
            params
        );
    }

    return await getResultById(resultId);
};

/**
 * Submit complete class examination results for administrative approval (Design B Staging).
 * Staged in result_submissions and result_submission_items without modifying authoritative results table.
 * @param {Object} params
 * @returns {Promise<Object>} Submission summary
 */
const createBulkResults = async ({
    exam_id,
    faculty_id,
    user_id,
    items,
    previous_submission_id = null
}) => {
    // 1. Verify examination exists
    const exam = await checkExamExists(exam_id);
    if (!exam) {
        const error = new Error("Examination not found");
        error.statusCode = 404;
        throw error;
    }

    const maxMarks = parseFloat(exam.max_marks);
    const assignmentId = exam.assignment_id;

    // 2. Prevent multiple pending submissions for this exam
    const [pendingRows] = await db.query(
        "SELECT submission_id FROM result_submissions WHERE exam_id = ? AND status = 'PENDING_APPROVAL'",
        [exam_id]
    );
    if (pendingRows.length > 0) {
        const error = new Error("A pending result submission already exists for this examination");
        error.statusCode = 409;
        throw error;
    }

    // 3. If resubmission, verify previous submission exists and is in REJECTED status
    if (previous_submission_id) {
        const [prevRows] = await db.query(
            "SELECT submission_id, exam_id, status FROM result_submissions WHERE submission_id = ?",
            [previous_submission_id]
        );
        if (prevRows.length === 0) {
            const error = new Error("Previous submission not found");
            error.statusCode = 404;
            throw error;
        }
        if (prevRows[0].status !== "REJECTED") {
            const error = new Error(`Cannot resubmit from submission in '${prevRows[0].status}' status. Only REJECTED submissions can be resubmitted.`);
            error.statusCode = 400;
            throw error;
        }
    }

    // 4. Fetch all active enrollments for this subject assignment
    const [activeEnrollments] = await db.query(
        "SELECT enrollment_id, student_id FROM enrollments WHERE assignment_id = ? AND status = 'ACTIVE'",
        [assignmentId]
    );

    if (activeEnrollments.length === 0) {
        const error = new Error("No active student enrollments found for this examination's subject assignment");
        error.statusCode = 400;
        throw error;
    }

    const activeEnrollmentIdSet = new Set(activeEnrollments.map(e => e.enrollment_id));

    // 5. Validate items completeness and marks boundaries
    if (!Array.isArray(items) || items.length === 0) {
        const error = new Error("items must be a non-empty array of student result entries");
        error.statusCode = 400;
        throw error;
    }

    const submittedEnrollmentIds = new Set();
    for (const item of items) {
        if (!item || item.enrollment_id === undefined || item.enrollment_id === null) {
            const error = new Error("Each result item must include a valid enrollment_id");
            error.statusCode = 400;
            throw error;
        }
        const eid = Number(item.enrollment_id);
        if (!Number.isInteger(eid) || eid <= 0) {
            const error = new Error("enrollment_id must be a positive integer");
            error.statusCode = 400;
            throw error;
        }

        if (submittedEnrollmentIds.has(eid)) {
            const error = new Error(`Duplicate student enrollment_id ${eid} in results submission`);
            error.statusCode = 400;
            throw error;
        }
        submittedEnrollmentIds.add(eid);

        if (!activeEnrollmentIdSet.has(eid)) {
            const error = new Error(`Student enrollment_id ${eid} is not an active enrolled student in this subject`);
            error.statusCode = 400;
            throw error;
        }

        const isAbsent = Boolean(item.is_absent);
        if (!isAbsent) {
            if (item.marks === undefined || item.marks === null || item.marks === "") {
                const error = new Error(`Marks are required for present student (enrollment_id ${eid})`);
                error.statusCode = 400;
                throw error;
            }
            const marksNum = parseFloat(item.marks);
            if (isNaN(marksNum) || marksNum < 0) {
                const error = new Error(`Invalid marks for enrollment_id ${eid}: must be a non-negative number`);
                error.statusCode = 400;
                throw error;
            }
            if (marksNum > maxMarks) {
                const error = new Error(`Marks cannot exceed maximum marks of ${maxMarks} for examination (enrollment_id ${eid} has ${marksNum})`);
                error.statusCode = 400;
                throw error;
            }
        }

        if (item.grade === undefined || item.grade === null || typeof item.grade !== "string" || item.grade.trim() === "") {
            const error = new Error(`Grade is required for student (enrollment_id ${eid})`);
            error.statusCode = 400;
            throw error;
        }
        if (item.grade.trim().length > 5) {
            const error = new Error(`Grade for enrollment_id ${eid} must not exceed 5 characters`);
            error.statusCode = 400;
            throw error;
        }

        // Authoritative grade validation: grade must match the institutional scale
        const submittedGrade = item.grade.trim().toUpperCase();
        const expectedGrade = calculateGrade(isAbsent ? 0 : item.marks, maxMarks, isAbsent);
        if (submittedGrade !== expectedGrade) {
            const error = new Error(
                `Grade mismatch for enrollment_id ${eid}: submitted '${submittedGrade}', but calculated grade is '${expectedGrade}' for marks ${isAbsent ? 'ABSENT' : item.marks}/${maxMarks}`
            );
            error.statusCode = 400;
            throw error;
        }
    }

    // Check for missing students
    if (submittedEnrollmentIds.size !== activeEnrollmentIdSet.size) {
        const missingIds = [...activeEnrollmentIdSet].filter(id => !submittedEnrollmentIds.has(id));
        const error = new Error(`Result submission is incomplete. Missing ${missingIds.length} enrolled student(s): ${missingIds.join(", ")}`);
        error.statusCode = 400;
        throw error;
    }

    // 6. Atomic staging transaction
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const [subResult] = await connection.query(
            `INSERT INTO result_submissions (exam_id, assignment_id, faculty_id, status, previous_submission_id, submitted_at)
             VALUES (?, ?, ?, 'PENDING_APPROVAL', ?, NOW())`,
            [exam_id, assignmentId, faculty_id, previous_submission_id || null]
        );
        const submissionId = subResult.insertId;

        // Insert items
        for (const item of items) {
            const eid = Number(item.enrollment_id);
            const isAbsent = Boolean(item.is_absent);
            const marksVal = isAbsent ? (item.marks !== undefined && item.marks !== null ? parseFloat(item.marks) : 0) : parseFloat(item.marks);
            const gradeVal = String(item.grade).trim().toUpperCase();
            const remarksVal = (item.remarks !== undefined && item.remarks !== null && String(item.remarks).trim() !== "")
                ? String(item.remarks).trim()
                : null;

            await connection.query(
                `INSERT INTO result_submission_items (submission_id, enrollment_id, marks, grade, is_absent, remarks)
                 VALUES (?, ?, ?, ?, ?, ?)`,
                [submissionId, eid, marksVal, gradeVal, isAbsent ? 1 : 0, remarksVal]
            );
        }

        // Insert audit trail entry
        const actionType = previous_submission_id ? "RESUBMITTED" : "SUBMITTED";
        await connection.query(
            `INSERT INTO result_submission_audit (submission_id, action, performed_by, remarks)
             VALUES (?, ?, ?, ?)`,
            [submissionId, actionType, user_id, previous_submission_id ? `Resubmission linked to #${previous_submission_id}` : "Initial bulk submission"]
        );

        await connection.commit();

        return {
            submission_id: submissionId,
            exam_id,
            assignment_id: assignmentId,
            faculty_id,
            status: "PENDING_APPROVAL",
            previous_submission_id: previous_submission_id || null,
            count: items.length
        };
    } catch (err) {
        await connection.rollback();
        throw err;
    } finally {
        connection.release();
    }
};

/**
 * List result submissions with optional filters
 * @param {Object} filters
 * @returns {Promise<Array<Object>>}
 */
const listSubmissions = async (filters = {}) => {
    let sql = `
        SELECT
            s.submission_id,
            s.exam_id,
            s.assignment_id,
            s.faculty_id,
            s.status,
            s.submitted_at,
            s.reviewed_by,
            s.reviewed_at,
            s.rejection_reason,
            s.previous_submission_id,
            ex.exam_type,
            DATE_FORMAT(ex.exam_date, '%Y-%m-%d') AS exam_date,
            ex.max_marks,
            sub.subject_code,
            sub.subject_name,
            fs.academic_year,
            fs.section,
            CONCAT(f.first_name, ' ', COALESCE(f.last_name, '')) AS faculty_name,
            u_rev.email AS reviewer_email,
            (SELECT COUNT(*) FROM result_submission_items rsi WHERE rsi.submission_id = s.submission_id) AS student_count
        FROM result_submissions s
        JOIN examinations ex ON s.exam_id = ex.exam_id
        JOIN faculty_subjects fs ON s.assignment_id = fs.assignment_id
        JOIN subjects sub ON fs.subject_id = sub.subject_id
        JOIN faculty f ON s.faculty_id = f.faculty_id
        LEFT JOIN users u_rev ON s.reviewed_by = u_rev.user_id
    `;
    const conditions = [];
    const params = [];

    if (filters.status !== undefined && filters.status !== null && filters.status !== "") {
        conditions.push("s.status = ?");
        params.push(String(filters.status).trim().toUpperCase());
    }

    if (filters.exam_id !== undefined && filters.exam_id !== null && filters.exam_id !== "") {
        conditions.push("s.exam_id = ?");
        params.push(parseInt(filters.exam_id, 10));
    }

    if (filters.faculty_id !== undefined && filters.faculty_id !== null && filters.faculty_id !== "") {
        conditions.push("s.faculty_id = ?");
        params.push(parseInt(filters.faculty_id, 10));
    }

    if (filters.assignment_id !== undefined && filters.assignment_id !== null && filters.assignment_id !== "") {
        conditions.push("s.assignment_id = ?");
        params.push(parseInt(filters.assignment_id, 10));
    }

    if (conditions.length > 0) {
        sql += ` WHERE ${conditions.join(" AND ")}`;
    }

    sql += " ORDER BY s.submitted_at DESC, s.submission_id DESC";

    const [rows] = await db.query(sql, params);
    return rows;
};

/**
 * Get detailed submission record by ID including items and audit trail
 * @param {number|string} submissionId
 * @returns {Promise<Object|null>}
 */
const getSubmissionById = async (submissionId) => {
    const numericId = parseInt(submissionId, 10);
    const sql = `
        SELECT
            s.submission_id,
            s.exam_id,
            s.assignment_id,
            s.faculty_id,
            s.status,
            s.submitted_at,
            s.reviewed_by,
            s.reviewed_at,
            s.rejection_reason,
            s.previous_submission_id,
            ex.exam_type,
            DATE_FORMAT(ex.exam_date, '%Y-%m-%d') AS exam_date,
            ex.max_marks,
            sub.subject_code,
            sub.subject_name,
            fs.academic_year,
            fs.section,
            CONCAT(f.first_name, ' ', COALESCE(f.last_name, '')) AS faculty_name,
            u_rev.email AS reviewer_email
        FROM result_submissions s
        JOIN examinations ex ON s.exam_id = ex.exam_id
        JOIN faculty_subjects fs ON s.assignment_id = fs.assignment_id
        JOIN subjects sub ON fs.subject_id = sub.subject_id
        JOIN faculty f ON s.faculty_id = f.faculty_id
        LEFT JOIN users u_rev ON s.reviewed_by = u_rev.user_id
        WHERE s.submission_id = ?
    `;
    const [subRows] = await db.query(sql, [numericId]);
    if (subRows.length === 0) return null;

    const submission = subRows[0];

    // Fetch items
    const [items] = await db.query(
        `SELECT
            rsi.submission_item_id,
            rsi.submission_id,
            rsi.enrollment_id,
            rsi.marks,
            rsi.grade,
            rsi.is_absent,
            rsi.remarks,
            s.student_id,
            s.usn,
            s.first_name AS student_first_name,
            s.last_name AS student_last_name,
            CONCAT(s.first_name, ' ', COALESCE(s.last_name, '')) AS student_name
        FROM result_submission_items rsi
        JOIN enrollments e ON rsi.enrollment_id = e.enrollment_id
        JOIN students s ON e.student_id = s.student_id
        WHERE rsi.submission_id = ?
        ORDER BY s.usn ASC`,
        [numericId]
    );

    // Fetch audit trail
    const [auditTrail] = await db.query(
        `SELECT
            rsa.audit_id,
            rsa.submission_id,
            rsa.action,
            rsa.performed_by,
            u.email AS performed_by_email,
            rsa.timestamp,
            rsa.remarks
        FROM result_submission_audit rsa
        JOIN users u ON rsa.performed_by = u.user_id
        WHERE rsa.submission_id = ?
        ORDER BY rsa.timestamp ASC`,
        [numericId]
    );

    return {
        ...submission,
        items,
        audit_trail: auditTrail
    };
};

/**
 * Approve result submission (Admin only).
 * Atomically updates submission status to APPROVED, records reviewer and audit,
 * and transfers all staged marks into the authoritative results table.
 * @param {number|string} submissionId
 * @param {number} adminUserId
 * @returns {Promise<Object>} Updated submission
 */
const approveSubmission = async (submissionId, adminUserId) => {
    const numericId = parseInt(submissionId, 10);
    const existing = await getSubmissionById(numericId);
    if (!existing) {
        const error = new Error("Result submission not found");
        error.statusCode = 404;
        throw error;
    }

    if (existing.status !== "PENDING_APPROVAL") {
        const error = new Error(`Submission cannot be approved because it is in '${existing.status}' status`);
        error.statusCode = 409;
        throw error;
    }

    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        // 1. Update submission header
        await connection.query(
            "UPDATE result_submissions SET status = 'APPROVED', reviewed_by = ?, reviewed_at = NOW() WHERE submission_id = ?",
            [adminUserId, numericId]
        );

        // 2. Transfer staged items to authoritative results table
        const [items] = await connection.query(
            "SELECT enrollment_id, marks, grade, is_absent, remarks FROM result_submission_items WHERE submission_id = ?",
            [numericId]
        );

        for (const item of items) {
            await connection.query(
                `INSERT INTO results (submission_id, exam_id, enrollment_id, marks, grade, is_absent, remarks)
                 VALUES (?, ?, ?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE
                     submission_id = VALUES(submission_id),
                     marks = VALUES(marks),
                     grade = VALUES(grade),
                     is_absent = VALUES(is_absent),
                     remarks = VALUES(remarks)`,
                [numericId, existing.exam_id, item.enrollment_id, item.marks, item.grade, item.is_absent, item.remarks]
            );
        }

        // 3. Record audit trail entry
        await connection.query(
            `INSERT INTO result_submission_audit (submission_id, action, performed_by, remarks)
             VALUES (?, 'APPROVED', ?, 'Admin approved results submission and published to results table')`,
            [numericId, adminUserId]
        );

        await connection.commit();
        return await getSubmissionById(numericId);
    } catch (err) {
        await connection.rollback();
        throw err;
    } finally {
        connection.release();
    }
};

/**
 * Reject result submission (Admin only).
 * Requires mandatory rejection reason.
 * @param {number|string} submissionId
 * @param {number} adminUserId
 * @param {string} rejectionReason
 * @returns {Promise<Object>} Updated submission
 */
const rejectSubmission = async (submissionId, adminUserId, rejectionReason) => {
    const numericId = parseInt(submissionId, 10);
    if (!rejectionReason || typeof rejectionReason !== "string" || !rejectionReason.trim()) {
        const error = new Error("Rejection reason is required");
        error.statusCode = 400;
        throw error;
    }

    const cleanReason = rejectionReason.trim();

    const existing = await getSubmissionById(numericId);
    if (!existing) {
        const error = new Error("Result submission not found");
        error.statusCode = 404;
        throw error;
    }

    if (existing.status !== "PENDING_APPROVAL") {
        const error = new Error(`Submission cannot be rejected because it is in '${existing.status}' status`);
        error.statusCode = 409;
        throw error;
    }

    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        await connection.query(
            "UPDATE result_submissions SET status = 'REJECTED', reviewed_by = ?, reviewed_at = NOW(), rejection_reason = ? WHERE submission_id = ?",
            [adminUserId, cleanReason, numericId]
        );

        await connection.query(
            `INSERT INTO result_submission_audit (submission_id, action, performed_by, remarks)
             VALUES (?, 'REJECTED', ?, ?)`,
            [numericId, adminUserId, cleanReason]
        );

        await connection.commit();
        return await getSubmissionById(numericId);
    } catch (err) {
        await connection.rollback();
        throw err;
    } finally {
        connection.release();
    }
};

/**
 * Resubmit results following a rejection.
 * @param {Object} params
 * @returns {Promise<Object>} New submission summary
 */
const resubmitResults = async ({ submission_id, faculty_id, user_id, items }) => {
    const numericId = parseInt(submission_id, 10);
    const existing = await getSubmissionById(numericId);
    if (!existing) {
        const error = new Error("Referenced submission not found");
        error.statusCode = 404;
        throw error;
    }

    if (existing.faculty_id !== faculty_id) {
        const error = new Error("Access denied: you can only resubmit your own rejected submissions");
        error.statusCode = 403;
        throw error;
    }

    if (existing.status !== "REJECTED") {
        const error = new Error(`Cannot resubmit from submission in '${existing.status}' status. Only REJECTED submissions can be resubmitted.`);
        error.statusCode = 400;
        throw error;
    }

    return await createBulkResults({
        exam_id: existing.exam_id,
        faculty_id,
        user_id,
        items,
        previous_submission_id: numericId
    });
};

module.exports = {
    calculateGrade,
    checkExamExists,
    checkEnrollmentExists,
    checkAssignmentExists,
    getResultByTuple,
    getResultById,
    getAllResults,
    createResult,
    updateResult,
    createBulkResults,
    listSubmissions,
    getSubmissionById,
    approveSubmission,
    rejectSubmission,
    resubmitResults
};
