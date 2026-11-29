const resultService = require("../services/resultService");
const studentService = require("../services/studentService");
const facultyService = require("../services/facultyService");
const { isValidId } = require("../utils/validators");
const { getAuthenticatedFaculty, verifyExamOwnership } = require("../utils/facultyOwnership");

/**
 * Validate positive integer value (from request body or query)
 * @param {*} val
 * @returns {boolean}
 */
const isValidPositiveInt = (val) => {
    if (val === undefined || val === null || val === "") return false;
    if (typeof val === "boolean") return false;
    const num = Number(val);
    return Number.isInteger(num) && num > 0;
};

/**
 * Validate marks numeric value (non-negative, up to 2 decimal places, <= 999.99)
 * @param {*} marks
 * @returns {boolean}
 */
const isValidMarks = (marks) => {
    if (marks === undefined || marks === null || marks === "") return false;
    if (typeof marks === "boolean") return false;
    const str = String(marks).trim();
    if (!/^\d+(\.\d{1,2})?$/.test(str)) return false;
    const num = parseFloat(str);
    return !isNaN(num) && num >= 0 && num <= 999.99;
};

/**
 * Validate grade string (1 to 5 characters, trimmed, non-empty)
 * @param {*} grade
 * @returns {boolean}
 */
const isValidGrade = (grade) => {
    if (typeof grade !== "string") return false;
    const trimmed = grade.trim();
    return trimmed.length >= 1 && trimmed.length <= 5;
};

/**
 * Validate remarks string (optional, max 255 chars)
 * @param {*} remarks
 * @returns {boolean}
 */
const isValidRemarks = (remarks) => {
    if (remarks === undefined || remarks === null || remarks === "") return true;
    if (typeof remarks !== "string") return false;
    return remarks.trim().length <= 255;
};

/**
 * List results
 * GET /api/results
 *
 * - ADMIN: all results with optional filters
 * - FACULTY: only results for examinations belonging to their assigned subjects
 * - STUDENT: strictly their own results
 */
const listResults = async (req, res) => {
    try {
        const {
            exam_id,
            enrollment_id,
            student_id,
            assignment_id,
            grade,
            subject_id,
            faculty_id,
            academic_year,
            section
        } = req.query;

        const filters = {};

        if (exam_id !== undefined && exam_id !== "") {
            if (!isValidPositiveInt(exam_id)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid exam_id filter: must be a positive integer"
                });
            }
            filters.exam_id = exam_id;
        }

        if (enrollment_id !== undefined && enrollment_id !== "") {
            if (!isValidPositiveInt(enrollment_id)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid enrollment_id filter: must be a positive integer"
                });
            }
            filters.enrollment_id = enrollment_id;
        }

        if (student_id !== undefined && student_id !== "") {
            if (!isValidPositiveInt(student_id)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid student_id filter: must be a positive integer"
                });
            }
            filters.student_id = student_id;
        }

        if (assignment_id !== undefined && assignment_id !== "") {
            if (!isValidPositiveInt(assignment_id)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid assignment_id filter: must be a positive integer"
                });
            }
            filters.assignment_id = assignment_id;
        }

        if (grade !== undefined && grade !== "") {
            if (!isValidGrade(grade)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid grade filter: must be a string up to 5 characters"
                });
            }
            filters.grade = grade;
        }

        if (subject_id !== undefined && subject_id !== "") {
            if (!isValidPositiveInt(subject_id)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid subject_id filter: must be a positive integer"
                });
            }
            filters.subject_id = subject_id;
        }

        if (faculty_id !== undefined && faculty_id !== "") {
            if (!isValidPositiveInt(faculty_id)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid faculty_id filter: must be a positive integer"
                });
            }
            filters.faculty_id = faculty_id;
        }

        if (academic_year !== undefined && academic_year !== "") {
            if (typeof academic_year !== "string" || academic_year.trim().length === 0 || academic_year.trim().length > 20) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid academic_year filter: must be a non-empty string up to 20 characters"
                });
            }
            filters.academic_year = academic_year.trim();
        }

        if (section !== undefined && section !== "") {
            if (typeof section !== "string" || section.trim().length === 0 || section.trim().length > 10) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid section filter: must be a non-empty string up to 10 characters"
                });
            }
            filters.section = section.trim().toUpperCase();
        }

        // Apply role-based data isolation / scoping
        if (req.user.role === "STUDENT") {
            const student = await studentService.getStudentByUserId(req.user.user_id);
            if (!student) {
                return res.status(403).json({
                    success: false,
                    message: "Student profile not found for this account"
                });
            }
            if (student.status !== "ACTIVE") {
                return res.status(403).json({
                    success: false,
                    message: "Inactive student account"
                });
            }
            // Strict student isolation: force query to own student_id
            filters.student_id = student.student_id;
        } else if (req.user.role === "FACULTY") {
            const faculty = await facultyService.getFacultyByUserId(req.user.user_id);
            if (!faculty) {
                return res.status(403).json({
                    success: false,
                    message: "Faculty profile not found for this account"
                });
            }
            if (faculty.status !== "ACTIVE") {
                return res.status(403).json({
                    success: false,
                    message: "Inactive faculty account"
                });
            }

            // If assignment_id filter is passed, verify ownership
            if (assignment_id !== undefined && assignment_id !== "") {
                const assignment = await resultService.checkAssignmentExists(assignment_id);
                if (!assignment || assignment.faculty_id !== faculty.faculty_id) {
                    return res.status(403).json({
                        success: false,
                        message: "Access denied: you can only view results for your assigned subjects"
                    });
                }
            }

            // Strict faculty ownership: force query to own faculty_id
            filters.faculty_id = faculty.faculty_id;
        }

        const results = await resultService.getAllResults(filters);

        return res.status(200).json({
            success: true,
            count: results.length,
            results
        });
    } catch (error) {
        console.error("Error in listResults:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Get single result by ID
 * GET /api/results/:id
 *
 * - ADMIN: any result
 * - FACULTY: only if examination belongs to their assignment
 * - STUDENT: only if result belongs to them
 */
const getResultById = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid result ID parameter"
            });
        }

        const result = await resultService.getResultById(id);
        if (!result) {
            return res.status(404).json({
                success: false,
                message: "Result not found"
            });
        }

        // Student access verification
        if (req.user.role === "STUDENT") {
            const student = await studentService.getStudentByUserId(req.user.user_id);
            if (!student) {
                return res.status(403).json({
                    success: false,
                    message: "Student profile not found for this account"
                });
            }
            if (student.status !== "ACTIVE") {
                return res.status(403).json({
                    success: false,
                    message: "Inactive student account"
                });
            }
            if (result.student_id !== student.student_id) {
                return res.status(403).json({
                    success: false,
                    message: "Access denied: you can only view your own results"
                });
            }
        }

        // Faculty access verification
        if (req.user.role === "FACULTY") {
            const faculty = await facultyService.getFacultyByUserId(req.user.user_id);
            if (!faculty) {
                return res.status(403).json({
                    success: false,
                    message: "Faculty profile not found for this account"
                });
            }
            if (faculty.status !== "ACTIVE") {
                return res.status(403).json({
                    success: false,
                    message: "Inactive faculty account"
                });
            }
            if (result.faculty_id !== faculty.faculty_id) {
                return res.status(403).json({
                    success: false,
                    message: "Access denied: you can only view results for your assigned subjects"
                });
            }
        }

        return res.status(200).json({
            success: true,
            result
        });
    } catch (error) {
        console.error("Error in getResultById:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Record a student result for an examination
 * POST /api/results
 *
 * - ADMIN: allowed
 * - FACULTY: allowed only for examinations belonging to their own assignments
 * - STUDENT: forbidden (403)
 */
const createResult = async (req, res) => {
    try {
        if (!req.user || req.user.role !== "FACULTY") {
            return res.status(403).json({
                success: false,
                message: "Access forbidden: result creation is a faculty-owned academic operation"
            });
        }

        const faculty = await facultyService.getFacultyByUserId(req.user.user_id);
        if (!faculty) {
            return res.status(403).json({
                success: false,
                message: "Faculty profile not found for this account"
            });
        }
        if (faculty.status !== "ACTIVE") {
            return res.status(403).json({
                success: false,
                message: "Inactive faculty account"
            });
        }

        const allowedKeys = ["exam_id", "enrollment_id", "marks", "grade", "remarks"];
        const providedKeys = Object.keys(req.body);

        // Check for forbidden, immutable, or unknown fields
        const forbiddenOrUnknown = providedKeys.filter((k) => !allowedKeys.includes(k));
        if (forbiddenOrUnknown.length > 0) {
            return res.status(400).json({
                success: false,
                message: `Unrecognized, sensitive, or immutable fields not allowed: ${forbiddenOrUnknown.join(", ")}`
            });
        }

        const { exam_id, enrollment_id, marks, grade, remarks } = req.body;

        // Verify required fields
        if (exam_id === undefined || enrollment_id === undefined || marks === undefined || grade === undefined) {
            return res.status(400).json({
                success: false,
                message: "Missing required fields: exam_id, enrollment_id, marks, and grade are required"
            });
        }

        // Validate IDs
        if (!isValidPositiveInt(exam_id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid exam_id: must be a positive integer"
            });
        }

        if (!isValidPositiveInt(enrollment_id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid enrollment_id: must be a positive integer"
            });
        }

        // Validate marks
        if (!isValidMarks(marks)) {
            return res.status(400).json({
                success: false,
                message: "Invalid marks: must be a non-negative number with at most 2 decimal places"
            });
        }

        // Validate grade
        if (!isValidGrade(grade)) {
            return res.status(400).json({
                success: false,
                message: "Invalid grade: must be a non-empty string between 1 and 5 characters"
            });
        }

        // Validate remarks
        if (!isValidRemarks(remarks)) {
            return res.status(400).json({
                success: false,
                message: "Invalid remarks: must be a string up to 255 characters"
            });
        }

        // 1. Verify examination exists
        const exam = await resultService.checkExamExists(exam_id);
        if (!exam) {
            return res.status(404).json({
                success: false,
                message: "Examination not found"
            });
        }

        // 2. Verify enrollment exists
        const enrollment = await resultService.checkEnrollmentExists(enrollment_id);
        if (!enrollment) {
            return res.status(404).json({
                success: false,
                message: "Enrollment not found"
            });
        }

        // 3. Faculty ownership check
        if (req.user.role === "FACULTY" && faculty) {
            const assignment = await resultService.checkAssignmentExists(exam.assignment_id);
            if (!assignment || assignment.faculty_id !== faculty.faculty_id) {
                return res.status(403).json({
                    success: false,
                    message: "Access denied: you can only manage results for your assigned subjects"
                });
            }
        }

        // 4. Verify examination is NOT CANCELLED
        if (exam.status === "CANCELLED") {
            return res.status(400).json({
                success: false,
                message: "Cannot record result for a cancelled examination"
            });
        }

        // 5. Verify enrollment is ACTIVE
        if (enrollment.status !== "ACTIVE") {
            return res.status(400).json({
                success: false,
                message: "Cannot record result for an inactive enrollment"
            });
        }

        // 6. Verify enrollment assignment matches examination assignment
        if (enrollment.assignment_id !== exam.assignment_id) {
            return res.status(400).json({
                success: false,
                message: "Student enrollment does not match examination assignment"
            });
        }

        // 7. Verify marks do not exceed examination max_marks
        const numericMarks = parseFloat(marks);
        if (numericMarks > exam.max_marks) {
            return res.status(400).json({
                success: false,
                message: `Marks cannot exceed maximum marks (${exam.max_marks})`
            });
        }

        // 8. Verify no duplicate result for (exam_id, enrollment_id)
        const existingResult = await resultService.getResultByTuple(exam_id, enrollment_id);
        if (existingResult) {
            return res.status(409).json({
                success: false,
                message: "Result already exists for this student and examination"
            });
        }

        const newResult = await resultService.createResult({
            exam_id,
            enrollment_id,
            marks: numericMarks,
            grade: grade.trim(),
            remarks
        });

        return res.status(201).json({
            success: true,
            message: "Result recorded successfully",
            result: newResult
        });
    } catch (error) {
        console.error("Error in createResult:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Update an existing result record
 * PUT /api/results/:id
 *
 * - ADMIN: allowed
 * - FACULTY: allowed only for examinations belonging to their own assignments
 * - STUDENT: forbidden (403)
 */
const updateResult = async (req, res) => {
    try {
        if (!req.user || req.user.role !== "FACULTY") {
            return res.status(403).json({
                success: false,
                message: "Access forbidden: result modification is a faculty-owned academic operation"
            });
        }

        const { id } = req.params;
        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid result ID parameter"
            });
        }

        const faculty = await facultyService.getFacultyByUserId(req.user.user_id);
        if (!faculty) {
            return res.status(403).json({
                success: false,
                message: "Faculty profile not found for this account"
            });
        }
        if (faculty.status !== "ACTIVE") {
            return res.status(403).json({
                success: false,
                message: "Inactive faculty account"
            });
        }

        const allowedKeys = ["marks", "grade", "remarks"];
        const providedKeys = Object.keys(req.body);

        // Check for forbidden, immutable, or unknown fields
        const forbiddenOrUnknown = providedKeys.filter((k) => !allowedKeys.includes(k));
        if (forbiddenOrUnknown.length > 0) {
            return res.status(400).json({
                success: false,
                message: `Unrecognized, sensitive, or immutable fields not allowed: ${forbiddenOrUnknown.join(", ")}`
            });
        }

        const { marks, grade, remarks } = req.body;

        if (marks === undefined && grade === undefined && remarks === undefined) {
            return res.status(400).json({
                success: false,
                message: "At least one mutable field (marks, grade, remarks) must be provided"
            });
        }

        const existingResult = await resultService.getResultById(id);
        if (!existingResult) {
            return res.status(404).json({
                success: false,
                message: "Result not found"
            });
        }

        // Faculty ownership check on existing result
        if (req.user.role === "FACULTY" && faculty) {
            if (existingResult.faculty_id !== faculty.faculty_id) {
                return res.status(403).json({
                    success: false,
                    message: "Access denied: you can only manage results for your assigned subjects"
                });
            }
        }

        const updateData = {};

        if (marks !== undefined) {
            if (!isValidMarks(marks)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid marks: must be a non-negative number with at most 2 decimal places"
                });
            }
            const numericMarks = parseFloat(marks);
            if (numericMarks > existingResult.max_marks) {
                return res.status(400).json({
                    success: false,
                    message: `Marks cannot exceed maximum marks (${existingResult.max_marks})`
                });
            }
            updateData.marks = numericMarks;
        }

        if (grade !== undefined) {
            if (!isValidGrade(grade)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid grade: must be a non-empty string between 1 and 5 characters"
                });
            }
            updateData.grade = grade.trim();
        }

        if (remarks !== undefined) {
            if (!isValidRemarks(remarks)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid remarks: must be a string up to 255 characters"
                });
            }
            updateData.remarks = remarks;
        }

        const updatedResult = await resultService.updateResult(id, updateData);

        return res.status(200).json({
            success: true,
            message: "Result updated successfully",
            result: updatedResult
        });
    } catch (error) {
        console.error("Error in updateResult:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Submit complete class examination results for administrative approval (Bulk Results Workflow)
 * POST /api/results/bulk
 *
 * Faculty submits staged marks. Authoritative results table is NOT modified until Admin approval.
 */
const createBulkResults = async (req, res) => {
    try {
        if (!req.user || req.user.role !== "FACULTY") {
            return res.status(403).json({
                success: false,
                message: "Access forbidden: result submission is a faculty-owned academic operation"
            });
        }

        const { faculty, error: facErr } = await getAuthenticatedFaculty(req.user.user_id);
        if (facErr || !faculty) {
            return res.status(403).json({
                success: false,
                message: "Access forbidden: active faculty profile required"
            });
        }

        const body = req.body || {};
        const { exam_id, items, previous_submission_id } = body;

        if (exam_id === undefined || exam_id === null || exam_id === "") {
            return res.status(400).json({ success: false, message: "exam_id is required" });
        }
        if (!isValidPositiveInt(exam_id)) {
            return res.status(400).json({ success: false, message: "exam_id must be a positive integer" });
        }

        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ success: false, message: "items must be a non-empty array of student marks" });
        }

        // Verify faculty ownership over the examination
        const { isOwner, exam } = await verifyExamOwnership(faculty.faculty_id, exam_id);
        if (!exam) {
            return res.status(404).json({ success: false, message: "Examination not found" });
        }
        if (!isOwner) {
            return res.status(403).json({
                success: false,
                message: "Access denied: you can only submit results for examinations belonging to your assigned subjects"
            });
        }

        const submission = await resultService.createBulkResults({
            exam_id: parseInt(exam_id, 10),
            faculty_id: faculty.faculty_id,
            user_id: req.user.user_id,
            items,
            previous_submission_id: previous_submission_id ? parseInt(previous_submission_id, 10) : null
        });

        return res.status(201).json({
            success: true,
            message: "Results submitted for approval successfully",
            submission,
            count: submission.count
        });
    } catch (err) {
        const code = err.statusCode || 500;
        if (code === 500) console.error("createBulkResults error:", err.message);
        return res.status(code).json({ success: false, message: err.message });
    }
};

/**
 * List result submissions
 * GET /api/results/submissions
 *
 * - ADMIN: all submissions (optional filters)
 * - FACULTY: submissions for own assigned subjects only
 * - STUDENT: forbidden (403)
 */
const listSubmissions = async (req, res) => {
    try {
        if (req.user.role === "STUDENT") {
            return res.status(403).json({
                success: false,
                message: "Access forbidden: students cannot view result submissions"
            });
        }

        const { status, exam_id, assignment_id, faculty_id } = req.query || {};
        const filters = {};

        if (status !== undefined && status !== "") filters.status = status;
        if (exam_id !== undefined && exam_id !== "") {
            if (!isValidPositiveInt(exam_id)) {
                return res.status(400).json({ success: false, message: "exam_id filter must be a positive integer" });
            }
            filters.exam_id = exam_id;
        }
        if (assignment_id !== undefined && assignment_id !== "") {
            if (!isValidPositiveInt(assignment_id)) {
                return res.status(400).json({ success: false, message: "assignment_id filter must be a positive integer" });
            }
            filters.assignment_id = assignment_id;
        }

        if (req.user.role === "FACULTY") {
            const { faculty, error } = await getAuthenticatedFaculty(req.user.user_id);
            if (error || !faculty) {
                return res.status(403).json({ success: false, message: "Access forbidden: active faculty profile required" });
            }
            filters.faculty_id = faculty.faculty_id;
        } else if (req.user.role === "ADMIN") {
            if (faculty_id !== undefined && faculty_id !== "") {
                if (!isValidPositiveInt(faculty_id)) {
                    return res.status(400).json({ success: false, message: "faculty_id filter must be a positive integer" });
                }
                filters.faculty_id = faculty_id;
            }
        }

        const submissions = await resultService.listSubmissions(filters);
        return res.status(200).json({
            success: true,
            count: submissions.length,
            submissions
        });
    } catch (err) {
        console.error("listSubmissions error:", err.message);
        return res.status(500).json({ success: false, message: "Internal server error" });
    }
};

/**
 * Get detailed submission record by ID
 * GET /api/results/submissions/:id
 *
 * - ADMIN: any submission
 * - FACULTY: only own submissions (403 if another faculty's submission)
 * - STUDENT: forbidden (403)
 */
const getSubmissionById = async (req, res) => {
    try {
        if (req.user.role === "STUDENT") {
            return res.status(403).json({
                success: false,
                message: "Access forbidden: students cannot view result submissions"
            });
        }

        const { id } = req.params;
        if (!isValidPositiveInt(id)) {
            return res.status(400).json({ success: false, message: "Invalid submission ID" });
        }

        const submission = await resultService.getSubmissionById(parseInt(id, 10));
        if (!submission) {
            return res.status(404).json({ success: false, message: "Result submission not found" });
        }

        if (req.user.role === "FACULTY") {
            const { faculty, error } = await getAuthenticatedFaculty(req.user.user_id);
            if (error || !faculty) {
                return res.status(403).json({ success: false, message: "Access forbidden: active faculty profile required" });
            }
            if (Number(submission.faculty_id) !== Number(faculty.faculty_id)) {
                return res.status(403).json({
                    success: false,
                    message: "Access denied: you cannot view result submissions belonging to another faculty member"
                });
            }
        }

        return res.status(200).json({
            success: true,
            submission
        });
    } catch (err) {
        console.error("getSubmissionById error:", err.message);
        return res.status(500).json({ success: false, message: "Internal server error" });
    }
};

/**
 * Approve result submission (Admin only)
 * PATCH /api/results/submissions/:id/approve
 *
 * Transfers staged marks to authoritative results table and publishes them.
 */
const approveSubmission = async (req, res) => {
    try {
        if (req.user.role !== "ADMIN") {
            return res.status(403).json({
                success: false,
                message: "Access forbidden: only administrators can approve result submissions"
            });
        }

        const { id } = req.params;
        if (!isValidPositiveInt(id)) {
            return res.status(400).json({ success: false, message: "Invalid submission ID" });
        }

        const updated = await resultService.approveSubmission(parseInt(id, 10), req.user.user_id);
        return res.status(200).json({
            success: true,
            message: "Submission approved and results published successfully",
            submission: updated
        });
    } catch (err) {
        const code = err.statusCode || 500;
        if (code === 500) console.error("approveSubmission error:", err.message);
        return res.status(code).json({ success: false, message: err.message });
    }
};

/**
 * Reject result submission (Admin only)
 * PATCH /api/results/submissions/:id/reject
 *
 * Requires non-empty rejection reason.
 */
const rejectSubmission = async (req, res) => {
    try {
        if (req.user.role !== "ADMIN") {
            return res.status(403).json({
                success: false,
                message: "Access forbidden: only administrators can reject result submissions"
            });
        }

        const { id } = req.params;
        if (!isValidPositiveInt(id)) {
            return res.status(400).json({ success: false, message: "Invalid submission ID" });
        }

        const { rejection_reason } = req.body || {};
        if (rejection_reason === undefined || rejection_reason === null || typeof rejection_reason !== "string" || !rejection_reason.trim()) {
            return res.status(400).json({
                success: false,
                message: "Rejection reason is required"
            });
        }

        const updated = await resultService.rejectSubmission(parseInt(id, 10), req.user.user_id, rejection_reason);
        return res.status(200).json({
            success: true,
            message: "Submission rejected successfully",
            submission: updated
        });
    } catch (err) {
        const code = err.statusCode || 500;
        if (code === 500) console.error("rejectSubmission error:", err.message);
        return res.status(code).json({ success: false, message: err.message });
    }
};

/**
 * Resubmit results following rejection
 * PUT /api/results/resubmit/:id
 *
 * Faculty only — creates a new submission linked to the rejected previous_submission_id.
 */
const resubmitResults = async (req, res) => {
    try {
        if (!req.user || req.user.role !== "FACULTY") {
            return res.status(403).json({
                success: false,
                message: "Access forbidden: result submission is a faculty-owned academic operation"
            });
        }

        const { id } = req.params;
        if (!isValidPositiveInt(id)) {
            return res.status(400).json({ success: false, message: "Invalid submission ID" });
        }

        const { faculty, error: facErr } = await getAuthenticatedFaculty(req.user.user_id);
        if (facErr || !faculty) {
            return res.status(403).json({
                success: false,
                message: "Access forbidden: active faculty profile required"
            });
        }

        const { items } = req.body || {};
        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ success: false, message: "items must be a non-empty array of student marks" });
        }

        const submission = await resultService.resubmitResults({
            submission_id: parseInt(id, 10),
            faculty_id: faculty.faculty_id,
            user_id: req.user.user_id,
            items
        });

        return res.status(201).json({
            success: true,
            message: "Results resubmitted for approval successfully",
            submission,
            count: submission.count
        });
    } catch (err) {
        const code = err.statusCode || 500;
        if (code === 500) console.error("resubmitResults error:", err.message);
        return res.status(code).json({ success: false, message: err.message });
    }
};

module.exports = {
    listResults,
    getResultById,
    createResult,
    updateResult,
    createBulkResults,
    listSubmissions,
    getSubmissionById,
    approveSubmission,
    rejectSubmission,
    resubmitResults
};
