const express = require("express");
const resultController = require("../controllers/resultController");
const { authenticateToken } = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const { validateIdParam } = require("../middleware/validateParams");

const router = express.Router();

// Enforce JWT authentication on all results endpoints
router.use(authenticateToken);

// 1. List results
//    ADMIN: all records (read-only oversight)
//    FACULTY: scoped to examinations on their assigned subjects
//    STUDENT: strictly scoped to own records
router.get("/", requireRole("ADMIN", "FACULTY", "STUDENT"), resultController.listResults);

// 2. Result Submissions & Approval Workflow (Design B Staging)
//    Submit complete class marks for approval (Faculty only)
router.post("/bulk", requireRole("FACULTY"), resultController.createBulkResults);

//    List submissions (Admin: all, Faculty: own only)
router.get("/submissions", requireRole("ADMIN", "FACULTY"), resultController.listSubmissions);

//    Get detailed submission by ID (Admin: all, Faculty: own only)
router.get("/submissions/:id", requireRole("ADMIN", "FACULTY"), validateIdParam("id", "Invalid submission ID parameter"), resultController.getSubmissionById);

//    Approve submission (Admin only -> transfers to results table)
router.patch("/submissions/:id/approve", requireRole("ADMIN"), validateIdParam("id", "Invalid submission ID parameter"), resultController.approveSubmission);

//    Reject submission (Admin only -> requires rejection reason)
router.patch("/submissions/:id/reject", requireRole("ADMIN"), validateIdParam("id", "Invalid submission ID parameter"), resultController.rejectSubmission);

//    Resubmit following rejection (Faculty only)
router.put("/resubmit/:id", requireRole("FACULTY"), validateIdParam("id", "Invalid submission ID parameter"), resultController.resubmitResults);

// 3. Get single authoritative result by ID
//    ADMIN: any record (read-only oversight)
//    FACULTY: only if examination belongs to their assignment
//    STUDENT: only if result belongs to own student profile
router.get("/:id", requireRole("ADMIN", "FACULTY", "STUDENT"), validateIdParam("id", "Invalid result ID parameter"), resultController.getResultById);

// 4. Record student result (legacy single-record)
//    FACULTY only — ADMIN and STUDENT are forbidden (403)
router.post("/", requireRole("FACULTY"), resultController.createResult);

// 5. Update student result
//    FACULTY only — ADMIN and STUDENT are forbidden (403)
router.put("/:id", requireRole("FACULTY"), validateIdParam("id", "Invalid result ID parameter"), resultController.updateResult);

module.exports = router;
