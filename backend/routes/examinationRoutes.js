const express = require("express");
const examinationController = require("../controllers/examinationController");
const { authenticateToken } = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const { validateIdParam } = require("../middleware/validateParams");

const router = express.Router();

// Enforce JWT authentication on all examination endpoints
router.use(authenticateToken);

// 1. List examination records
//    ADMIN, FACULTY: all records (with optional filters)
//    STUDENT: own records only (restricted to ACTIVE enrollments, enforced inside controller)
router.get("/", requireRole("ADMIN", "FACULTY", "STUDENT"), examinationController.listExaminations);

// 2. Get single examination record by ID
//    ADMIN, FACULTY: any record
//    STUDENT: only if they have an ACTIVE enrollment for that assignment (ownership enforced inside controller)
router.get("/:id", requireRole("ADMIN", "FACULTY", "STUDENT"), validateIdParam("id", "Invalid examination ID"), examinationController.getExaminationById);

// 3. Schedule a new examination
//    ADMIN: allowed for any assignment
//    FACULTY: allowed only for their own faculty_subjects assignment (ownership enforced inside controller)
//    STUDENT: forbidden (403)
router.post("/", requireRole("ADMIN", "FACULTY"), examinationController.createExamination);

// 4. Update an examination record (mutable fields only)
//    ADMIN: allowed for any examination
//    FACULTY: allowed only for their own assignment (ownership enforced inside controller)
//    STUDENT: forbidden (403)
router.put("/:id", requireRole("ADMIN", "FACULTY"), validateIdParam("id", "Invalid examination ID"), examinationController.updateExamination);

// 5. Change examination status only
//    ADMIN: allowed for any examination
//    FACULTY: allowed only for their own assignment (ownership enforced inside controller)
//    STUDENT: forbidden (403)
//    Note: No DELETE endpoint — cancelled examinations use PATCH to set status='CANCELLED'
router.patch("/:id/status", requireRole("ADMIN", "FACULTY"), validateIdParam("id", "Invalid examination ID"), examinationController.updateExaminationStatus);

module.exports = router;
