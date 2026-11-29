/**
 * Academic Administration System
 * Admin Results Management Script (Phase 4 — Approval Workflow)
 *
 * API contracts (verified from backend):
 *
 * --- Submissions (Design B Approval Workflow) ---
 *   GET    /api/results/submissions                    - list submissions (Admin: all, Faculty: own)
 *   GET    /api/results/submissions/:id               - detail with items & audit_trail
 *   PATCH  /api/results/submissions/:id/approve       - approve (Admin only) → 200 { submission }
 *   PATCH  /api/results/submissions/:id/reject        - reject  (Admin only, body: { rejection_reason }) → 200
 *
 * listSubmissions response fields (per submission row):
 *   submission_id, exam_id, assignment_id, faculty_id, status, submitted_at,
 *   reviewed_by, reviewed_at, rejection_reason, previous_submission_id,
 *   exam_type, exam_date, max_marks, subject_code, subject_name,
 *   academic_year, section, faculty_name, reviewer_email, student_count
 *
 * getSubmissionById detail fields (adds to above):
 *   items[]  → submission_item_id, enrollment_id, marks, grade, is_absent, remarks,
 *               student_id, usn, student_first_name, student_last_name, student_name
 *   audit_trail[] → audit_id, submission_id, action, performed_by, performed_by_email, timestamp, remarks
 *
 * --- Published Results (read-only oversight) ---
 *   GET    /api/results          - list with filters
 *   GET    /api/results/:id      - single record
 *   POST   /api/results          - ADMIN: 403 Forbidden (faculty-owned)
 *   PUT    /api/results/:id      - ADMIN: 403 Forbidden (faculty-owned)
 *
 * Published result response fields (from resultService buildResultSelectSQL):
 *   result_id, exam_id, exam_type, exam_date, start_time, max_marks, exam_status,
 *   enrollment_id, student_id, usn, student_first_name, student_last_name, current_semester,
 *   assignment_id, academic_year, section, subject_id, subject_name, subject_code,
 *   course_id, course_name, course_code, faculty_id, faculty_first_name, faculty_last_name,
 *   faculty_name, marks, grade, remarks, created_at
 */

// ============================================================
// Module state
// ============================================================

let allResults = [];
let allSubmissions = [];
let currentSubmissionFilter = "";
let activeReviewSubmissionId = null;

// Bootstrap modal instances (populated after DOM ready)
let submissionReviewModal = null;
let approveConfirmModal = null;
let rejectModal = null;

/** Debounce helper for text inputs that trigger server-side fetches */
function debounce(fn, delay) {
    let timer;
    return function (...args) {
        clearTimeout(timer);
        timer = setTimeout(() => fn.apply(this, args), delay);
    };
}

// ============================================================
// DOMContentLoaded — boot
// ============================================================

document.addEventListener("DOMContentLoaded", async () => {
    // Guard — ADMIN only
    const currentUser = await auth.guardPage(["ADMIN"]);
    if (!currentUser) return;

    // Display user email
    const emailEl = document.getElementById("user-display-email");
    if (emailEl) emailEl.textContent = currentUser.email;

    // Initialise Bootstrap modals
    submissionReviewModal = new bootstrap.Modal(document.getElementById("submissionReviewModal"));
    approveConfirmModal   = new bootstrap.Modal(document.getElementById("approveConfirmModal"));
    rejectModal           = new bootstrap.Modal(document.getElementById("rejectModal"));

    // ---- Submissions section event listeners ----
    document.getElementById("refresh-submissions-btn")?.addEventListener("click", loadSubmissions);

    // Tab buttons (All / Pending / Approved / Rejected)
    document.querySelectorAll(".submission-tab-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            document.querySelectorAll(".submission-tab-btn").forEach(b => {
                b.classList.remove("active", "btn-warning", "btn-success", "btn-danger");
                b.classList.add(
                    b.dataset.status === "PENDING_APPROVAL" ? "btn-outline-warning"
                  : b.dataset.status === "APPROVED"        ? "btn-outline-success"
                  : b.dataset.status === "REJECTED"        ? "btn-outline-danger"
                  : "btn-outline-secondary"
                );
            });
            const status = btn.dataset.status;
            currentSubmissionFilter = status;
            btn.classList.add(
                "active",
                status === "PENDING_APPROVAL" ? "btn-warning"
              : status === "APPROVED"         ? "btn-success"
              : status === "REJECTED"         ? "btn-danger"
              : "btn-warning"
            );
            btn.classList.remove("btn-outline-warning", "btn-outline-success", "btn-outline-danger", "btn-outline-secondary");
            renderSubmissionsTable();
        });
    });

    // Approve confirmation
    document.getElementById("approve-confirm-btn")?.addEventListener("click", executeApprove);

    // Rejection reason char counter + confirm
    const reasonInput = document.getElementById("rejection-reason-input");
    if (reasonInput) {
        reasonInput.addEventListener("input", () => {
            const len = reasonInput.value.length;
            const counter = document.getElementById("rejection-char-count");
            if (counter) counter.textContent = len;
            reasonInput.classList.remove("is-invalid");
        });
    }
    document.getElementById("reject-confirm-btn")?.addEventListener("click", executeReject);

    // Modal approve/reject from review panel
    document.getElementById("modal-approve-btn")?.addEventListener("click", () => {
        if (!activeReviewSubmissionId) return;
        submissionReviewModal.hide();
        openApproveConfirm(activeReviewSubmissionId);
    });
    document.getElementById("modal-reject-btn")?.addEventListener("click", () => {
        if (!activeReviewSubmissionId) return;
        submissionReviewModal.hide();
        openRejectDialog(activeReviewSubmissionId);
    });

    // ---- Published results section event listeners ----
    document.getElementById("result-search-input")?.addEventListener("input", applyClientSearch);
    document.getElementById("result-exam-filter")?.addEventListener("change", () => loadResults());
    document.getElementById("result-enrollment-filter")?.addEventListener("change", () => loadResults());
    document.getElementById("result-grade-filter")?.addEventListener(
        "input", debounce(() => loadResults(), 500)
    );
    document.getElementById("result-student-filter")?.addEventListener("change", () => loadResults());
    document.getElementById("result-faculty-filter")?.addEventListener("change", () => loadResults());
    document.getElementById("result-subject-filter")?.addEventListener("change", () => loadResults());
    document.getElementById("result-assignment-filter")?.addEventListener("change", () => loadResults());
    document.getElementById("result-academic-year-filter")?.addEventListener(
        "input", debounce(() => loadResults(), 500)
    );
    document.getElementById("result-section-filter")?.addEventListener(
        "input", debounce(() => loadResults(), 500)
    );
    document.getElementById("result-clear-filters-btn")?.addEventListener("click", clearFilters);

    // Load everything in parallel
    await Promise.all([
        loadSubmissions(),
        loadExaminationsDropdown(),
        loadEnrollmentsDropdown(),
        loadStudentsDropdown(),
        loadFacultyDropdown(),
        loadSubjectsDropdown(),
        loadAssignmentsDropdown()
    ]);
    await loadResults();
});

// ============================================================
// SUBMISSIONS — load, stats, table, review
// ============================================================

/**
 * Fetch all result submissions (Admin sees all).
 * Updates summary cards and renders the table.
 *
 * API: GET /api/results/submissions
 * Response: { success, count, submissions[] }
 *   Each submission: submission_id, exam_id, assignment_id, faculty_id, status,
 *   submitted_at, reviewed_by, reviewed_at, rejection_reason, previous_submission_id,
 *   exam_type, exam_date, max_marks, subject_code, subject_name,
 *   academic_year, section, faculty_name, reviewer_email, student_count
 */
async function loadSubmissions() {
    showLoading("submissions-table-container");
    try {
        const res = await api.get("/results/submissions");
        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error");
            showEmptyState("submissions-table-container", "Failed to load result submissions.");
            return;
        }
        allSubmissions = res.data?.submissions || [];
        updateSubmissionStats();
        renderSubmissionsTable();
    } catch {
        showAlert("Unexpected error while loading result submissions.", "error");
        showEmptyState("submissions-table-container", "Error loading submissions.");
    }
}

/** Update the four summary stat cards. */
function updateSubmissionStats() {
    const total    = allSubmissions.length;
    const pending  = allSubmissions.filter(s => s.status === "PENDING_APPROVAL").length;
    const approved = allSubmissions.filter(s => s.status === "APPROVED").length;
    const rejected = allSubmissions.filter(s => s.status === "REJECTED").length;

    const setText = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    setText("stat-total",    total);
    setText("stat-pending",  pending);
    setText("stat-approved", approved);
    setText("stat-rejected", rejected);
}

/** Format a status into a Bootstrap badge. */
function submissionStatusBadge(status) {
    if (status === "PENDING_APPROVAL") return `<span class="badge" style="background:#ffc107;color:#212529">⏳ PENDING</span>`;
    if (status === "APPROVED")         return `<span class="badge bg-success">✅ APPROVED</span>`;
    if (status === "REJECTED")         return `<span class="badge bg-danger">❌ REJECTED</span>`;
    return `<span class="badge bg-secondary">${status || "—"}</span>`;
}

/** Render the submissions list table. Respects currentSubmissionFilter. */
function renderSubmissionsTable() {
    const filtered = currentSubmissionFilter
        ? allSubmissions.filter(s => s.status === currentSubmissionFilter)
        : allSubmissions;

    if (filtered.length === 0) {
        const labels = {
            "":                 "No result submissions found.",
            "PENDING_APPROVAL": "No pending submissions.",
            "APPROVED":         "No approved submissions.",
            "REJECTED":         "No rejected submissions."
        };
        showEmptyState("submissions-table-container", labels[currentSubmissionFilter] || "No submissions.");
        return;
    }

    const columns = [
        { key: "submission_id", label: "ID" },
        {
            key: "faculty_name",
            label: "Faculty",
            render: (val) => val || "—"
        },
        {
            key: "subject_name",
            label: "Subject",
            render: (val, row) => row.subject_code ? `${val || "?"} (${row.subject_code})` : (val || "—")
        },
        {
            key: "exam_type",
            label: "Examination",
            render: (val, row) => `${val || "?"} [Exam #${row.exam_id}]`
        },
        {
            key: "submitted_at",
            label: "Submitted",
            render: (val) => val ? new Date(val).toLocaleDateString("en-IN", { day:"2-digit", month:"short", year:"numeric" }) : "—"
        },
        {
            key: "student_count",
            label: "Students",
            render: (val) => val !== null && val !== undefined ? val : "—"
        },
        {
            key: "status",
            label: "Status",
            render: (val) => submissionStatusBadge(val)
        },
        {
            key: "submission_id",
            label: "Review",
            render: (val, row) => {
                const isPending = row.status === "PENDING_APPROVAL";
                return `
                    <div class="d-flex gap-1 flex-wrap">
                        <button type="button" class="btn btn-sm btn-outline-primary"
                            onclick="openSubmissionReview(${val})" title="View full submission details">
                            👁 Review
                        </button>
                        ${isPending ? `
                        <button type="button" class="btn btn-sm btn-success"
                            onclick="openApproveConfirm(${val})" title="Approve and publish results">
                            ✓
                        </button>
                        <button type="button" class="btn btn-sm btn-danger"
                            onclick="openRejectDialog(${val})" title="Reject submission">
                            ✕
                        </button>` : ""}
                    </div>
                `;
            }
        }
    ];

    renderTable("submissions-table-container", columns, filtered);
}

// ============================================================
// REVIEW MODAL — full detail sheet
// ============================================================

/**
 * Open the review modal and load full submission detail.
 * API: GET /api/results/submissions/:id
 * Response: { success, submission: { ...header, items[], audit_trail[] } }
 *
 * items fields: submission_item_id, enrollment_id, marks, grade, is_absent, remarks,
 *               student_id, usn, student_first_name, student_last_name, student_name
 * audit_trail fields: audit_id, action, performed_by_email, timestamp, remarks
 */
async function openSubmissionReview(submissionId) {
    activeReviewSubmissionId = submissionId;

    const bodyEl   = document.getElementById("submissionReviewModalBody");
    const footerEl = document.getElementById("submission-review-footer-info");
    const approveBtn = document.getElementById("modal-approve-btn");
    const rejectBtn  = document.getElementById("modal-reject-btn");

    if (bodyEl) bodyEl.innerHTML = `<div class="text-center py-5 text-muted">
        <div class="spinner-border spinner-border-sm me-2"></div> Loading…</div>`;
    if (approveBtn) approveBtn.style.display = "none";
    if (rejectBtn)  rejectBtn.style.display  = "none";

    submissionReviewModal.show();

    try {
        const res = await api.get(`/results/submissions/${submissionId}`);
        if (!res.ok) {
            if (bodyEl) bodyEl.innerHTML = `<div class="alert alert-danger">${api.getErrorMessage(res)}</div>`;
            return;
        }

        const sub = res.data?.submission;
        if (!sub) {
            if (bodyEl) bodyEl.innerHTML = `<div class="alert alert-danger">Submission data not found in response.</div>`;
            return;
        }

        // Render body
        if (bodyEl) bodyEl.innerHTML = renderSubmissionDetailHTML(sub);

        // Footer
        if (footerEl) {
            const reviewer = sub.reviewer_email
                ? `Reviewed by: ${sub.reviewer_email} on ${new Date(sub.reviewed_at).toLocaleString("en-IN")}`
                : "";
            footerEl.textContent = reviewer;
        }

        // Show action buttons only for PENDING
        const isPending = sub.status === "PENDING_APPROVAL";
        if (approveBtn) approveBtn.style.display = isPending ? "" : "none";
        if (rejectBtn)  rejectBtn.style.display  = isPending ? "" : "none";

    } catch {
        if (bodyEl) bodyEl.innerHTML = `<div class="alert alert-danger">Unexpected error loading submission.</div>`;
    }
}

/** Build the full HTML for a submission detail view (read-only). */
function renderSubmissionDetailHTML(sub) {
    const fmtDate = (d) => d ? new Date(d).toLocaleString("en-IN") : "—";
    const fmtShortDate = (d) => d ? new Date(d).toLocaleDateString("en-IN", { day:"2-digit", month:"short", year:"numeric" }) : "—";

    // Header info
    let html = `
        <div class="row g-3 mb-4">
            <div class="col-md-6">
                <table class="table table-sm table-borderless mb-0">
                    <tbody>
                        <tr><td class="text-muted fw-semibold" style="width:40%">Submission ID</td><td>#${sub.submission_id}</td></tr>
                        <tr><td class="text-muted fw-semibold">Faculty</td><td>${escTxt(sub.faculty_name || "—")}</td></tr>
                        <tr><td class="text-muted fw-semibold">Subject</td><td>${escTxt(sub.subject_code ? `${sub.subject_name} (${sub.subject_code})` : (sub.subject_name || "—"))}</td></tr>
                        <tr><td class="text-muted fw-semibold">Examination</td><td>${escTxt(sub.exam_type || "—")} (Exam #${sub.exam_id})</td></tr>
                        <tr><td class="text-muted fw-semibold">Exam Date</td><td>${fmtShortDate(sub.exam_date)}</td></tr>
                    </tbody>
                </table>
            </div>
            <div class="col-md-6">
                <table class="table table-sm table-borderless mb-0">
                    <tbody>
                        <tr><td class="text-muted fw-semibold" style="width:40%">Maximum Marks</td><td>${sub.max_marks ?? "—"}</td></tr>
                        <tr><td class="text-muted fw-semibold">Academic Year</td><td>${escTxt(sub.academic_year || "—")} / Section ${escTxt(sub.section || "—")}</td></tr>
                        <tr><td class="text-muted fw-semibold">Students</td><td>${sub.items ? sub.items.length : (sub.student_count ?? "—")}</td></tr>
                        <tr><td class="text-muted fw-semibold">Submitted</td><td>${fmtDate(sub.submitted_at)}</td></tr>
                        <tr><td class="text-muted fw-semibold">Status</td><td>${submissionStatusBadge(sub.status)}</td></tr>
                    </tbody>
                </table>
            </div>
        </div>`;

    // Rejection reason (if present)
    if (sub.status === "REJECTED" && sub.rejection_reason) {
        html += `<div class="alert alert-danger d-flex gap-2 align-items-start mb-4">
            <span class="fs-5">❌</span>
            <div><strong>Rejection Reason:</strong><br><span>${escTxt(sub.rejection_reason)}</span></div>
        </div>`;
    }

    // Result sheet — read-only, Admin cannot edit marks
    html += `<h6 class="fw-semibold mb-2">Class Result Sheet <span class="badge bg-secondary ms-1 fw-normal" style="font-size:0.75rem">READ-ONLY</span></h6>`;

    if (!sub.items || sub.items.length === 0) {
        html += `<p class="text-muted">No student items in this submission.</p>`;
    } else {
        html += `<div class="table-responsive mb-4">
            <table class="table table-hover table-sm align-middle">
                <thead class="table-light">
                    <tr>
                        <th scope="col">USN</th>
                        <th scope="col">Student Name</th>
                        <th scope="col" class="text-center">Marks / ${sub.max_marks ?? "?"}</th>
                        <th scope="col" class="text-center">Grade</th>
                        <th scope="col" class="text-center">Absent</th>
                        <th scope="col">Remarks</th>
                    </tr>
                </thead>
                <tbody>`;

        for (const item of sub.items) {
            const isAbsent = item.is_absent == 1 || item.is_absent === true;
            const marksDisplay = isAbsent ? `<span class="text-muted">—</span>` : `<strong>${item.marks ?? "—"}</strong>`;
            const gradeDisplay = `<span class="badge bg-secondary">${escTxt(item.grade || "—")}</span>`;
            const absentDisplay = isAbsent
                ? `<span class="badge bg-danger">ABSENT</span>`
                : `<span class="text-muted">—</span>`;

            html += `<tr>
                <td class="font-monospace small">${escTxt(item.usn || "—")}</td>
                <td>${escTxt(item.student_name || `${item.student_first_name || ""} ${item.student_last_name || ""}`.trim() || "—")}</td>
                <td class="text-center">${marksDisplay}</td>
                <td class="text-center">${gradeDisplay}</td>
                <td class="text-center">${absentDisplay}</td>
                <td class="text-muted small">${escTxt(item.remarks || "—")}</td>
            </tr>`;
        }

        html += `</tbody></table></div>`;
    }

    // Audit trail
    if (sub.audit_trail && sub.audit_trail.length > 0) {
        html += `<h6 class="fw-semibold mb-2 mt-2">Audit Trail</h6>
            <div class="table-responsive">
            <table class="table table-sm table-borderless">
                <thead class="table-light">
                    <tr><th>Action</th><th>By</th><th>When</th><th>Remarks</th></tr>
                </thead>
                <tbody>`;
        for (const a of sub.audit_trail) {
            html += `<tr>
                <td><span class="badge bg-secondary">${escTxt(a.action || "—")}</span></td>
                <td class="small text-muted">${escTxt(a.performed_by_email || "—")}</td>
                <td class="small text-muted">${a.timestamp ? new Date(a.timestamp).toLocaleString("en-IN") : "—"}</td>
                <td class="small text-muted">${escTxt(a.remarks || "—")}</td>
            </tr>`;
        }
        html += `</tbody></table></div>`;
    }

    return html;
}

/** Safe text escaping helper */
function escTxt(str) {
    const d = document.createElement("div");
    d.textContent = str;
    return d.innerHTML;
}

// ============================================================
// APPROVE workflow
// ============================================================

/** Open the approve confirmation modal. */
function openApproveConfirm(submissionId) {
    activeReviewSubmissionId = submissionId;

    const sub = allSubmissions.find(s => s.submission_id === submissionId) || {};
    const detailsEl = document.getElementById("approve-confirm-details");
    if (detailsEl) {
        const subjectLabel = sub.subject_code ? `${sub.subject_name} (${sub.subject_code})` : (sub.subject_name || `Submission #${submissionId}`);
        detailsEl.textContent = `Submission #${submissionId} — ${sub.exam_type || "Examination"} — ${subjectLabel} — Faculty: ${sub.faculty_name || "?"} — ${sub.student_count ?? "?"} student(s)`;
    }

    approveConfirmModal.show();
}

/** Execute the approve API call. */
async function executeApprove() {
    const submissionId = activeReviewSubmissionId;
    if (!submissionId) return;

    const confirmBtn = document.getElementById("approve-confirm-btn");
    if (confirmBtn) { confirmBtn.disabled = true; confirmBtn.textContent = "Approving…"; }

    try {
        const res = await api.patch(`/results/submissions/${submissionId}/approve`, {});
        if (res.ok) {
            approveConfirmModal.hide();
            showAlert(`Submission #${submissionId} approved. Results are now published to students.`, "success");
            await loadSubmissions();
            await loadResults();
        } else {
            showAlert(api.getErrorMessage(res) || "Approval failed.", "error");
        }
    } catch {
        showAlert("Unexpected error during approval.", "error");
    } finally {
        if (confirmBtn) { confirmBtn.disabled = false; confirmBtn.textContent = "✓ Yes, Approve & Publish"; }
    }
}

// ============================================================
// REJECT workflow
// ============================================================

/** Open the reject modal. */
function openRejectDialog(submissionId) {
    activeReviewSubmissionId = submissionId;

    const sub = allSubmissions.find(s => s.submission_id === submissionId) || {};
    const detailsEl = document.getElementById("reject-modal-details");
    if (detailsEl) {
        const subjectLabel = sub.subject_code ? `${sub.subject_name} (${sub.subject_code})` : (sub.subject_name || `Submission #${submissionId}`);
        detailsEl.textContent = `Rejecting Submission #${submissionId} — ${sub.exam_type || "Examination"} — ${subjectLabel} — Faculty: ${sub.faculty_name || "?"}. The Faculty will be shown the rejection reason and may resubmit.`;
    }

    // Reset input
    const reasonInput = document.getElementById("rejection-reason-input");
    if (reasonInput) { reasonInput.value = ""; reasonInput.classList.remove("is-invalid"); }
    const counter = document.getElementById("rejection-char-count");
    if (counter) counter.textContent = "0";

    rejectModal.show();
}

/** Execute the reject API call. */
async function executeReject() {
    const submissionId = activeReviewSubmissionId;
    if (!submissionId) return;

    const reasonInput = document.getElementById("rejection-reason-input");
    const reason = reasonInput ? reasonInput.value.trim() : "";

    if (!reason) {
        if (reasonInput) {
            reasonInput.classList.add("is-invalid");
            reasonInput.focus();
        }
        return;
    }

    const confirmBtn = document.getElementById("reject-confirm-btn");
    if (confirmBtn) { confirmBtn.disabled = true; confirmBtn.textContent = "Rejecting…"; }

    try {
        const res = await api.patch(`/results/submissions/${submissionId}/reject`, { rejection_reason: reason });
        if (res.ok) {
            rejectModal.hide();
            showAlert(`Submission #${submissionId} rejected. Faculty has been notified via rejection reason.`, "warning");
            await loadSubmissions();
        } else {
            showAlert(api.getErrorMessage(res) || "Rejection failed.", "error");
        }
    } catch {
        showAlert("Unexpected error during rejection.", "error");
    } finally {
        if (confirmBtn) { confirmBtn.disabled = false; confirmBtn.textContent = "✕ Reject Submission"; }
    }
}

// Attach functions to window for inline onclick handlers
window.openSubmissionReview = openSubmissionReview;
window.openApproveConfirm   = openApproveConfirm;
window.openRejectDialog     = openRejectDialog;
window.loadSubmissions      = loadSubmissions;
window.loadResults          = loadResults;

/**
 * Fetch all examinations and populate:
 * - #result-exam-filter (server-side filter dropdown)
 * - #result-exam-input  (form dropdown)
 *
 * Examination response fields used: exam_id, exam_type, exam_date, max_marks, status,
 *   subject_name, subject_code, faculty_name (from GET /api/examinations)
 */
async function loadExaminationsDropdown() {
    try {
        const res = await api.get("/examinations");
        if (res.ok && res.data) {
            allExaminationsForForm = res.data.examinations || res.data.data || [];

            // Filter dropdown
            const filterSelect = document.getElementById("result-exam-filter");
            if (filterSelect) {
                filterSelect.innerHTML = '<option value="">All Exams</option>';
                allExaminationsForForm.forEach(ex => {
                    const subLabel = ex.subject_code
                        ? `${ex.subject_name || "?"} (${ex.subject_code})`
                        : (ex.subject_name || `Exam #${ex.exam_id}`);
                    const opt = document.createElement("option");
                    opt.value = ex.exam_id;
                    opt.textContent = `#${ex.exam_id} ${ex.exam_type || ""} — ${subLabel} [${ex.exam_date || ""}]`;
                    filterSelect.appendChild(opt);
                });
            }

            // Form dropdown
            const formSelect = document.getElementById("result-exam-input");
            if (formSelect) {
                formSelect.innerHTML = '<option value="">Select Examination...</option>';
                allExaminationsForForm.forEach(ex => {
                    const subLabel = ex.subject_code
                        ? `${ex.subject_name || "?"} (${ex.subject_code})`
                        : (ex.subject_name || `Exam #${ex.exam_id}`);
                    const isCancelled = ex.status === "CANCELLED";
                    const opt = document.createElement("option");
                    opt.value = ex.exam_id;
                    opt.textContent = `#${ex.exam_id} ${ex.exam_type || ""} — ${subLabel} [${ex.exam_date || ""}]${isCancelled ? " [CANCELLED]" : ""}`;
                    if (isCancelled) opt.classList.add("text-muted");
                    formSelect.appendChild(opt);
                });
            }
        }
    } catch {
        console.error("Failed to load examinations dropdown");
    }
}

/**
 * Fetch all enrollments and populate:
 * - #result-enrollment-filter (server-side filter dropdown)
 * - #result-enrollment-input  (form dropdown)
 *
 * Enrollment response fields used: enrollment_id, student_name, student_first_name,
 *   student_last_name, student_usn, subject_name, subject_code, section, status
 */
async function loadEnrollmentsDropdown() {
    try {
        const res = await api.get("/enrollments");
        if (res.ok && res.data) {
            allEnrollmentsForForm = res.data.enrollments || res.data.data || [];

            // Filter dropdown
            const filterSelect = document.getElementById("result-enrollment-filter");
            if (filterSelect) {
                filterSelect.innerHTML = '<option value="">All Enrollments</option>';
                allEnrollmentsForForm.forEach(en => {
                    const stName = en.student_name
                        || `${en.student_first_name || ""} ${en.student_last_name || ""}`.trim()
                        || `Student #${en.student_id}`;
                    const subLabel = en.subject_code
                        ? `${en.subject_code}`
                        : (en.subject_name || `Assignment #${en.assignment_id}`);
                    const opt = document.createElement("option");
                    opt.value = en.enrollment_id;
                    opt.textContent = `${stName} (${en.student_usn || "No USN"}) — ${subLabel}`;
                    filterSelect.appendChild(opt);
                });
            }

            // Form dropdown
            const formSelect = document.getElementById("result-enrollment-input");
            if (formSelect) {
                formSelect.innerHTML = '<option value="">Select Enrollment...</option>';
                allEnrollmentsForForm.forEach(en => {
                    const stName = en.student_name
                        || `${en.student_first_name || ""} ${en.student_last_name || ""}`.trim()
                        || `Student #${en.student_id}`;
                    const subLabel = en.subject_code
                        ? `${en.subject_code} — ${en.subject_name}`
                        : (en.subject_name || `Assignment #${en.assignment_id}`);
                    const isActive = en.status === "ACTIVE";
                    const opt = document.createElement("option");
                    opt.value = en.enrollment_id;
                    opt.textContent = `${stName} (${en.student_usn || "No USN"}) — ${subLabel} (Sec ${en.section || "?"})${isActive ? "" : " [INACTIVE]"}`;
                    if (!isActive) opt.classList.add("text-muted");
                    formSelect.appendChild(opt);
                });
            }
        }
    } catch {
        console.error("Failed to load enrollments dropdown");
    }
}

/**
 * Fetch all students and populate #result-student-filter.
 * Student response fields: student_id, first_name, last_name, usn
 */
async function loadStudentsDropdown() {
    try {
        const res = await api.get("/students");
        if (res.ok && res.data) {
            const students = res.data.students || res.data.data || [];
            const select = document.getElementById("result-student-filter");
            if (!select) return;
            select.innerHTML = '<option value="">All Students</option>';
            students.forEach(s => {
                const fullName = `${s.first_name || ""} ${s.last_name || ""}`.trim() || `Student #${s.student_id}`;
                const label = s.usn ? `${s.usn} — ${fullName}` : fullName;
                const opt = document.createElement("option");
                opt.value = s.student_id;
                opt.textContent = label;
                select.appendChild(opt);
            });
        }
    } catch {
        console.error("Failed to load student filter dropdown");
    }
}

/**
 * Fetch all faculty and populate #result-faculty-filter.
 * Faculty response fields: faculty_id, first_name, last_name, employee_id
 */
async function loadFacultyDropdown() {
    try {
        const res = await api.get("/faculty");
        if (res.ok && res.data) {
            const facultyList = res.data.faculty || [];
            const select = document.getElementById("result-faculty-filter");
            if (!select) return;
            select.innerHTML = '<option value="">All Faculty</option>';
            facultyList.forEach(f => {
                const fullName = `${f.first_name || ""} ${f.last_name || ""}`.trim();
                const label = f.employee_id ? `${fullName} (${f.employee_id})` : fullName;
                const opt = document.createElement("option");
                opt.value = f.faculty_id;
                opt.textContent = label;
                select.appendChild(opt);
            });
        }
    } catch {
        console.error("Failed to load faculty filter dropdown");
    }
}

/**
 * Fetch all subjects and populate #result-subject-filter.
 * Subject response fields: subject_id, subject_name, subject_code
 */
async function loadSubjectsDropdown() {
    try {
        const res = await api.get("/subjects");
        if (res.ok && res.data) {
            const subjects = res.data.subjects || [];
            const select = document.getElementById("result-subject-filter");
            if (!select) return;
            select.innerHTML = '<option value="">All Subjects</option>';
            subjects.forEach(s => {
                const label = s.subject_code
                    ? `${s.subject_name} (${s.subject_code})`
                    : s.subject_name;
                const opt = document.createElement("option");
                opt.value = s.subject_id;
                opt.textContent = label;
                select.appendChild(opt);
            });
        }
    } catch {
        console.error("Failed to load subject filter dropdown");
    }
}

/**
 * Fetch all faculty-subject assignments and populate #result-assignment-filter.
 * Assignment response fields: assignment_id, subject_name, subject_code, section, academic_year
 */
async function loadAssignmentsDropdown() {
    try {
        const res = await api.get("/faculty-subjects");
        if (res.ok && res.data) {
            const assignments = res.data.assignments || res.data.data || [];
            const select = document.getElementById("result-assignment-filter");
            if (!select) return;
            select.innerHTML = '<option value="">All Assignments</option>';
            assignments.forEach(a => {
                const subLabel = a.subject_code
                    ? `${a.subject_name} (${a.subject_code})`
                    : (a.subject_name || `Assignment #${a.assignment_id}`);
                const opt = document.createElement("option");
                opt.value = a.assignment_id;
                opt.textContent = `${subLabel} — Sec ${a.section || "A"} [${a.academic_year || "N/A"}]`;
                select.appendChild(opt);
            });
        }
    } catch {
        console.error("Failed to load assignment filter dropdown");
    }
}

/**
 * Fetch all results from the API, sending all 9 supported server-side filters as query params.
 * Supported params: exam_id, enrollment_id, student_id, assignment_id, grade,
 *                   subject_id, faculty_id, academic_year, section
 */
async function loadResults() {
    showLoading("results-table-container");
    try {
        const queryParams = new URLSearchParams();

        // Row 1 server-side filters
        const examId      = document.getElementById("result-exam-filter")?.value;
        const enrollmentId = document.getElementById("result-enrollment-filter")?.value;
        const grade       = (document.getElementById("result-grade-filter")?.value || "").trim();

        // Row 2 server-side filters
        const studentId    = document.getElementById("result-student-filter")?.value;
        const facultyId    = document.getElementById("result-faculty-filter")?.value;
        const subjectId    = document.getElementById("result-subject-filter")?.value;
        const assignmentId = document.getElementById("result-assignment-filter")?.value;
        const academicYear = (document.getElementById("result-academic-year-filter")?.value || "").trim();
        const section      = (document.getElementById("result-section-filter")?.value || "").trim();

        if (examId)       queryParams.append("exam_id",       examId);
        if (enrollmentId) queryParams.append("enrollment_id", enrollmentId);
        if (grade)        queryParams.append("grade",         grade);
        if (studentId)    queryParams.append("student_id",    studentId);
        if (facultyId)    queryParams.append("faculty_id",    facultyId);
        if (subjectId)    queryParams.append("subject_id",    subjectId);
        if (assignmentId) queryParams.append("assignment_id", assignmentId);
        if (academicYear) queryParams.append("academic_year", academicYear);
        if (section)      queryParams.append("section",       section);

        const queryString = queryParams.toString() ? `?${queryParams.toString()}` : "";
        const res = await api.get(`/results${queryString}`);

        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error");
            showEmptyState("results-table-container", "Failed to load result records.");
            return;
        }

        allResults = res.data?.results || res.data?.data || [];

        // Apply client-side text search on top of server-filtered results
        applyClientSearch();
    } catch {
        showAlert("An unexpected error occurred while fetching results.", "error");
        showEmptyState("results-table-container", "Error loading result data.");
    }
}

/**
 * Apply real-time client-side text search across the server-filtered result set.
 * Searches: usn, student name, subject, grade, remarks.
 */
function applyClientSearch() {
    const search = (document.getElementById("result-search-input")?.value || "").trim().toLowerCase();

    const filtered = allResults.filter(r => {
        if (!search) return true;
        const studentName = `${r.student_first_name || ""} ${r.student_last_name || ""}`.toLowerCase();
        return (
            (r.usn           && r.usn.toLowerCase().includes(search))           ||
            studentName.includes(search)                                         ||
            (r.subject_name  && r.subject_name.toLowerCase().includes(search))  ||
            (r.subject_code  && r.subject_code.toLowerCase().includes(search))  ||
            (r.grade         && r.grade.toLowerCase().includes(search))         ||
            (r.remarks       && r.remarks.toLowerCase().includes(search))
        );
    });

    renderResultsTable(filtered);
}

/**
 * Reset all filter controls and client search, then reload the table.
 */
function clearFilters() {
    const el = id => document.getElementById(id);

    // Row 1
    const searchInput    = el("result-search-input");     if (searchInput)    searchInput.value    = "";
    const examFilter     = el("result-exam-filter");      if (examFilter)     examFilter.value     = "";
    const enrollFilter   = el("result-enrollment-filter"); if (enrollFilter)  enrollFilter.value   = "";
    const gradeFilter    = el("result-grade-filter");     if (gradeFilter)    gradeFilter.value    = "";

    // Row 2
    const studentFilter  = el("result-student-filter");    if (studentFilter)  studentFilter.value  = "";
    const facultyFilter  = el("result-faculty-filter");    if (facultyFilter)  facultyFilter.value  = "";
    const subjectFilter  = el("result-subject-filter");    if (subjectFilter)  subjectFilter.value  = "";
    const assignFilter   = el("result-assignment-filter"); if (assignFilter)   assignFilter.value   = "";
    const yearFilter     = el("result-academic-year-filter"); if (yearFilter)  yearFilter.value     = "";
    const secFilter      = el("result-section-filter");    if (secFilter)      secFilter.value      = "";

    loadResults();
}

/**
 * Render Results Data Table.
 * Only uses fields confirmed to exist in the result service response.
 */
function renderResultsTable(resultsList) {
    const columns = [
        { key: "result_id", label: "ID" },
        {
            key: "student_first_name",
            label: "Student",
            render: (val, row) => {
                const name = `${val || ""} ${row.student_last_name || ""}`.trim();
                return name || "—";
            }
        },
        { key: "usn", label: "USN", render: (val) => val || "—" },
        {
            key: "exam_type",
            label: "Exam",
            render: (val, row) => `${val || "?"} #${row.exam_id}`
        },
        {
            key: "subject_name",
            label: "Subject",
            render: (val, row) => row.subject_code
                ? `${val || "?"} (${row.subject_code})`
                : (val || `Subject #${row.subject_id || ""}`)
        },
        { key: "exam_date", label: "Exam Date", render: (val) => val || "—" },
        { key: "marks", label: "Marks", render: (val, row) => val !== undefined && val !== null ? `${val} / ${row.max_marks}` : "—" },
        {
            key: "grade",
            label: "Grade",
            render: (val) => val
                ? `<span class="badge bg-secondary">${val}</span>`
                : "—"
        },
        { key: "remarks", label: "Remarks", render: (val) => val || "—" },
        {
            key: "created_at",
            label: "Created At",
            render: (val) => val ? new Date(val).toLocaleDateString() : "—"
        }
    ];

    renderTable("results-table-container", columns, resultsList);
}
