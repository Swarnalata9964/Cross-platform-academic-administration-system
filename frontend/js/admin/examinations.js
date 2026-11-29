/**
 * Academic Administration System
 * Admin Examination Management Script (Phase 18.3.4)
 */

let allExaminations = [];
let allAssignments = [];
let examBsModal = null;

/** Debounce helper for text inputs that trigger server-side fetches */
function debounce(fn, delay) {
    let timer;
    return function (...args) {
        clearTimeout(timer);
        timer = setTimeout(() => fn.apply(this, args), delay);
    };
}

document.addEventListener("DOMContentLoaded", async () => {
    // 1. Guard Page â€” requires ADMIN role
    const currentUser = await auth.guardPage(["ADMIN"]);
    if (!currentUser) return;

    // Display user email in sidebar
    const emailEl = document.getElementById("user-display-email");
    if (emailEl) emailEl.textContent = currentUser.email;

    // Initialize Bootstrap Modal
    const modalEl = document.getElementById("exam-modal");
    if (modalEl) {
        examBsModal = new bootstrap.Modal(modalEl);
    }

    // Attach Event Listeners â€” row 1 filters
    document.getElementById("open-create-exam-modal-btn")?.addEventListener("click", openCreateModal);
    document.getElementById("exam-form")?.addEventListener("submit", handleFormSubmit);
    document.getElementById("exam-search-input")?.addEventListener("input", applyClientSearch);
    document.getElementById("exam-assignment-filter")?.addEventListener("change", () => loadExaminations());
    document.getElementById("exam-type-filter")?.addEventListener("change", () => loadExaminations());
    document.getElementById("exam-status-filter")?.addEventListener("change", () => loadExaminations());

    // Attach Event Listeners â€” row 2 filters
    document.getElementById("exam-date-filter")?.addEventListener("change", () => loadExaminations());
    document.getElementById("exam-faculty-filter")?.addEventListener("change", () => loadExaminations());
    document.getElementById("exam-subject-filter")?.addEventListener("change", () => loadExaminations());
    document.getElementById("exam-course-filter")?.addEventListener("change", () => loadExaminations());
    document.getElementById("exam-academic-year-filter")?.addEventListener(
        "input", debounce(() => loadExaminations(), 500)
    );
    document.getElementById("exam-section-filter")?.addEventListener(
        "input", debounce(() => loadExaminations(), 500)
    );

    // Clear filters button
    document.getElementById("exam-clear-filters-btn")?.addEventListener("click", clearFilters);

    // Load all master data dropdowns in parallel, then load table
    await Promise.all([
        loadAssignmentsDropdown(),
        loadFacultyDropdown(),
        loadSubjectsDropdown(),
        loadCoursesDropdown()
    ]);
    await loadExaminations();
});

/**
 * Fetch faculty-subject assignments and populate Assignment filter + form dropdowns.
 */
async function loadAssignmentsDropdown() {
    try {
        const res = await api.get("/faculty-subjects");
        if (res.ok && res.data) {
            allAssignments = res.data.assignments || res.data.data || [];

            // Populate Filter dropdown
            const filterSelect = document.getElementById("exam-assignment-filter");
            if (filterSelect) {
                filterSelect.innerHTML = '<option value="">All Assignments</option>';
                allAssignments.forEach(a => {
                    const subLabel = a.subject_code ? `${a.subject_name} (${a.subject_code})` : a.subject_name;
                    const opt = document.createElement("option");
                    opt.value = a.assignment_id;
                    opt.textContent = `${subLabel} - Sec ${a.section || "A"} [Term ${a.academic_year || "N/A"}]`;
                    filterSelect.appendChild(opt);
                });
            }

            // Populate Form dropdown
            const formSelect = document.getElementById("exam-assignment-input");
            if (formSelect) {
                formSelect.innerHTML = '<option value="">Select Assignment...</option>';
                allAssignments.forEach(a => {
                    const subLabel = a.subject_code ? `${a.subject_name} (${a.subject_code})` : a.subject_name;
                    const isActive = a.status === "ACTIVE";
                    const opt = document.createElement("option");
                    opt.value = a.assignment_id;
                    opt.textContent = `${subLabel} - Sec ${a.section || "A"} [Term ${a.academic_year || "N/A"}] ${isActive ? "" : "[INACTIVE]"}`;
                    formSelect.appendChild(opt);
                });
            }
        }
    } catch {
        console.error("Failed to load assignment dependencies");
    }
}

/**
 * Fetch all faculty records and populate the Faculty filter dropdown.
 * Verified response fields: faculty_id, first_name, last_name, employee_id
 */
async function loadFacultyDropdown() {
    try {
        const res = await api.get("/faculty");
        if (res.ok && res.data) {
            const facultyList = res.data.faculty || [];
            const select = document.getElementById("exam-faculty-filter");
            if (!select) return;
            select.innerHTML = '<option value="">All Faculty</option>';
            facultyList.forEach(f => {
                const fullName = `${f.first_name} ${f.last_name || ""}`.trim();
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
 * Fetch all subjects and populate the Subject filter dropdown.
 * Verified response fields: subject_id, subject_name, subject_code
 */
async function loadSubjectsDropdown() {
    try {
        const res = await api.get("/subjects");
        if (res.ok && res.data) {
            const subjectList = res.data.subjects || [];
            const select = document.getElementById("exam-subject-filter");
            if (!select) return;
            select.innerHTML = '<option value="">All Subjects</option>';
            subjectList.forEach(s => {
                const label = s.subject_code ? `${s.subject_name} (${s.subject_code})` : s.subject_name;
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
 * Fetch all courses and populate the Course filter dropdown.
 * Verified response fields: course_id, course_name, course_code
 */
async function loadCoursesDropdown() {
    try {
        const res = await api.get("/courses");
        if (res.ok && res.data) {
            const courseList = res.data.courses || [];
            const select = document.getElementById("exam-course-filter");
            if (!select) return;
            select.innerHTML = '<option value="">All Courses</option>';
            courseList.forEach(c => {
                const label = c.course_code ? `${c.course_name} (${c.course_code})` : c.course_name;
                const opt = document.createElement("option");
                opt.value = c.course_id;
                opt.textContent = label;
                select.appendChild(opt);
            });
        }
    } catch {
        console.error("Failed to load course filter dropdown");
    }
}

/**
 * Fetch all examinations from API, sending all 9 server-side filters as query params.
 */
async function loadExaminations() {
    showLoading("examinations-table-container");
    try {
        const queryParams = new URLSearchParams();

        // Row 1 server-side filters
        const assignmentId = document.getElementById("exam-assignment-filter")?.value;
        const examType     = document.getElementById("exam-type-filter")?.value;
        const status       = document.getElementById("exam-status-filter")?.value;

        // Row 2 server-side filters
        const examDate     = document.getElementById("exam-date-filter")?.value;
        const facultyId    = document.getElementById("exam-faculty-filter")?.value;
        const subjectId    = document.getElementById("exam-subject-filter")?.value;
        const courseId     = document.getElementById("exam-course-filter")?.value;
        const academicYear = (document.getElementById("exam-academic-year-filter")?.value || "").trim();
        const section      = (document.getElementById("exam-section-filter")?.value || "").trim();

        if (assignmentId)  queryParams.append("assignment_id",  assignmentId);
        if (examType)      queryParams.append("exam_type",       examType);
        if (status)        queryParams.append("status",          status);
        if (examDate)      queryParams.append("exam_date",       examDate);
        if (facultyId)     queryParams.append("faculty_id",      facultyId);
        if (subjectId)     queryParams.append("subject_id",      subjectId);
        if (courseId)      queryParams.append("course_id",       courseId);
        if (academicYear)  queryParams.append("academic_year",   academicYear);
        if (section)       queryParams.append("section",         section);

        const queryString = queryParams.toString() ? `?${queryParams.toString()}` : "";
        const res = await api.get(`/examinations${queryString}`);

        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error");
            showEmptyState("examinations-table-container", "Failed to load examination records.");
            return;
        }

        allExaminations = res.data?.examinations || res.data?.data || [];

        // Apply client-side text search on top of server-filtered results
        applyClientSearch();
    } catch {
        showAlert("An unexpected error occurred while fetching examinations.", "error");
        showEmptyState("examinations-table-container", "Error loading examination data.");
    }
}

/**
 * Apply real-time client-side text search across the server-filtered result set.
 * Does NOT trigger a new server request.
 */
function applyClientSearch() {
    const search = (document.getElementById("exam-search-input")?.value || "").trim().toLowerCase();

    const filtered = allExaminations.filter(ex => {
        if (!search) return true;
        return (
            (ex.exam_type    && ex.exam_type.toLowerCase().includes(search))    ||
            (ex.subject_name && ex.subject_name.toLowerCase().includes(search)) ||
            (ex.subject_code && ex.subject_code.toLowerCase().includes(search)) ||
            (ex.faculty_name && ex.faculty_name.toLowerCase().includes(search))
        );
    });

    renderExaminationsTable(filtered);
}

/**
 * Reset all 9 server-side filter controls and the client search box, then reload table.
 */
function clearFilters() {
    const el = id => document.getElementById(id);

    // Row 1
    const searchInput = el("exam-search-input");       if (searchInput)    searchInput.value    = "";
    const assignFilter = el("exam-assignment-filter"); if (assignFilter)   assignFilter.value   = "";
    const typeFilter   = el("exam-type-filter");       if (typeFilter)     typeFilter.value     = "";
    const statusFilter = el("exam-status-filter");     if (statusFilter)   statusFilter.value   = "";

    // Row 2
    const dateFilter    = el("exam-date-filter");          if (dateFilter)    dateFilter.value    = "";
    const facultyFilter = el("exam-faculty-filter");       if (facultyFilter) facultyFilter.value = "";
    const subjectFilter = el("exam-subject-filter");       if (subjectFilter) subjectFilter.value = "";
    const courseFilter  = el("exam-course-filter");        if (courseFilter)  courseFilter.value  = "";
    const yearFilter    = el("exam-academic-year-filter"); if (yearFilter)    yearFilter.value    = "";
    const secFilter     = el("exam-section-filter");       if (secFilter)     secFilter.value     = "";

    loadExaminations();
}

/**
 * Render Examinations Data Table
 */
function renderExaminationsTable(examinationsList) {
    const columns = [
        { key: "exam_id", label: "ID" },
        { key: "exam_type", label: "Exam Type" },
        {
            key: "subject_name",
            label: "Subject",
            render: (val, row) => row.subject_code ? `${val} (${row.subject_code})` : (val || `Subject #${row.subject_id || ""}`)
        },
        { key: "faculty_name", label: "Faculty", render: (val) => val || "N/A" },
        { key: "academic_year", label: "Academic Year" },
        { key: "section", label: "Section" },
        { key: "exam_date", label: "Exam Date" },
        { key: "start_time", label: "Start Time", render: (val) => val ? String(val).slice(0, 5) : "â€”" },
        { key: "max_marks", label: "Max Marks" },
        {
            key: "status",
            label: "Status",
            render: (val) => {
                if (val === "SCHEDULED") return `<span class="badge bg-primary">SCHEDULED</span>`;
                if (val === "COMPLETED") return setBadge("ACTIVE", "COMPLETED");
                if (val === "CANCELLED") return setBadge("INACTIVE", "CANCELLED");
                return setBadge(val);
            }
        }
    ];

    const options = {
        rowActions: (row) => {
            // Escape dynamic text for aria-label attribute values
            const escHtml = (s) => s == null ? "" : String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#039;");
            const examType = escHtml(row.exam_type || "examination");
            const subLabel = escHtml(row.subject_code ? `${row.subject_name || ""} (${row.subject_code})` : (row.subject_name || `Exam #${row.exam_id}`));
            const examDate = escHtml(row.exam_date || "");
            const examDesc = `${examType} for ${subLabel}${examDate ? " on " + examDate : ""}`;

            let statusActionBtn = "";
            if (row.status === "SCHEDULED") {
                statusActionBtn = `
                    <button type="button" class="btn btn-sm btn-outline-success me-1" onclick="handleStatusToggle(${row.exam_id}, 'COMPLETED')" aria-label="Complete ${examDesc}">
                        Complete
                    </button>
                    <button type="button" class="btn btn-sm btn-outline-danger" onclick="handleStatusToggle(${row.exam_id}, 'CANCELLED')" aria-label="Cancel ${examDesc}">
                        Cancel
                    </button>
                `;
            } else if (row.status === "COMPLETED") {
                statusActionBtn = `
                    <button type="button" class="btn btn-sm btn-outline-danger" onclick="handleStatusToggle(${row.exam_id}, 'CANCELLED')" aria-label="Cancel ${examDesc}">
                        Cancel
                    </button>
                `;
            } else {
                statusActionBtn = `
                    <button type="button" class="btn btn-sm btn-outline-secondary" onclick="handleStatusToggle(${row.exam_id}, 'SCHEDULED')" aria-label="Re-schedule ${examDesc}">
                        Re-schedule
                    </button>
                `;
            }

            return `
                <button type="button" class="btn btn-sm btn-outline-primary me-1" onclick="openEditModal(${row.exam_id})" aria-label="Edit ${examDesc}">
                    Edit
                </button>
                ${statusActionBtn}
            `;
        }
    };

    renderTable("examinations-table-container", columns, examinationsList, options);
}

/**
 * Open Modal for Scheduling Examination (Create Mode)
 */
function openCreateModal() {
    document.getElementById("exam-modal-title").textContent = "Schedule Examination";
    document.getElementById("exam-id-input").value = "";

    const assignmentSelect = document.getElementById("exam-assignment-input");
    assignmentSelect.value = "";
    assignmentSelect.disabled = false;

    document.getElementById("exam-type-input").value = "MID_TERM";
    document.getElementById("exam-date-input").value = new Date().toISOString().slice(0, 10);
    document.getElementById("exam-time-input").value = "09:00";
    document.getElementById("exam-maxmarks-input").value = "100";
    document.getElementById("exam-status-input").value = "SCHEDULED";
    document.getElementById("modal-alert-container").innerHTML = "";

    if (examBsModal) examBsModal.show();
}

/**
 * Open Modal for Editing Examination (Edit Mode)
 */
function openEditModal(examId) {
    const exam = allExaminations.find(ex => ex.exam_id === examId);
    if (!exam) return;

    document.getElementById("exam-modal-title").textContent = `Edit Examination (ID: ${exam.exam_id})`;
    document.getElementById("exam-id-input").value = exam.exam_id;

    // assignment_id is immutable on PUT â€” disable input in Edit mode
    const assignmentSelect = document.getElementById("exam-assignment-input");
    assignmentSelect.value = exam.assignment_id;
    assignmentSelect.disabled = true;

    document.getElementById("exam-type-input").value = exam.exam_type || "MID_TERM";
    document.getElementById("exam-date-input").value = exam.exam_date || "";
    document.getElementById("exam-time-input").value = exam.start_time ? String(exam.start_time).slice(0, 5) : "09:00";
    document.getElementById("exam-maxmarks-input").value = exam.max_marks || 100;
    document.getElementById("exam-status-input").value = exam.status || "SCHEDULED";
    document.getElementById("modal-alert-container").innerHTML = "";

    if (examBsModal) examBsModal.show();
}

/**
 * Form Submit Handler for Create / Update Examination
 */
async function handleFormSubmit(e) {
    e.preventDefault();
    const examId       = document.getElementById("exam-id-input").value;
    const assignmentId = document.getElementById("exam-assignment-input").value;
    const examType     = document.getElementById("exam-type-input").value.trim();
    const examDate     = document.getElementById("exam-date-input").value;
    const startTime    = document.getElementById("exam-time-input").value;
    const maxMarks     = parseInt(document.getElementById("exam-maxmarks-input").value, 10);
    const status       = document.getElementById("exam-status-input").value;

    const isEdit = Boolean(examId);
    const submitBtn = document.getElementById("exam-submit-btn");

    if (!isEdit && !assignmentId) {
        showAlert("Please select a faculty subject assignment.", "error", "modal-alert-container", 0);
        return;
    }

    if (!examType) {
        showAlert("Please select or specify an exam type.", "error", "modal-alert-container", 0);
        return;
    }

    if (examType.length > 50) {
        showAlert("Exam type cannot exceed 50 characters.", "error", "modal-alert-container", 0);
        return;
    }

    if (!examDate) {
        showAlert("Please select a valid exam date.", "error", "modal-alert-container", 0);
        return;
    }

    if (!startTime) {
        showAlert("Please enter a valid start time.", "error", "modal-alert-container", 0);
        return;
    }

    if (!maxMarks || isNaN(maxMarks) || maxMarks <= 0) {
        showAlert("Maximum marks must be a positive integer greater than 0.", "error", "modal-alert-container", 0);
        return;
    }

    // Check if selected assignment is inactive in Create mode
    if (!isEdit && assignmentId) {
        const selAssignment = allAssignments.find(a => String(a.assignment_id) === String(assignmentId));
        if (selAssignment && selAssignment.status !== "ACTIVE") {
            showAlert("Cannot schedule an examination for an inactive assignment.", "error", "modal-alert-container", 0);
            return;
        }
    }

    setButtonLoading(submitBtn, isEdit ? "Updating..." : "Scheduling...");

    try {
        let res;
        if (isEdit) {
            // PUT allows exam_type, exam_date, start_time, max_marks, status (assignment_id is immutable)
            const body = {
                exam_type:  examType,
                exam_date:  examDate,
                start_time: startTime.length === 5 ? `${startTime}:00` : startTime,
                max_marks:  maxMarks,
                status:     status
            };
            res = await api.put(`/examinations/${examId}`, body);
        } else {
            // POST requires assignment_id, exam_type, exam_date, start_time, max_marks, status
            const body = {
                assignment_id: parseInt(assignmentId, 10),
                exam_type:     examType,
                exam_date:     examDate,
                start_time:    startTime.length === 5 ? `${startTime}:00` : startTime,
                max_marks:     maxMarks,
                status:        status
            };
            res = await api.post("/examinations", body);
        }

        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error", "modal-alert-container", 0);
            resetButton(submitBtn);
            return;
        }

        showAlert(res.data?.message || (isEdit ? "Examination updated successfully!" : "Examination scheduled successfully!"), "success");
        resetButton(submitBtn);

        if (examBsModal) examBsModal.hide();
        await loadExaminations();
    } catch {
        showAlert("An unexpected error occurred. Please try again.", "error", "modal-alert-container", 0);
        resetButton(submitBtn);
    }
}

/**
 * Status Toggle Handler (SCHEDULED / COMPLETED / CANCELLED)
 */
async function handleStatusToggle(examId, targetStatus) {
    const confirmed = await showConfirmModal({
        title:          "Confirm Examination Status Change",
        message:        `Are you sure you want to change examination #${examId} status to ${targetStatus}?`,
        confirmText:    `Set to ${targetStatus}`,
        confirmVariant: targetStatus === "CANCELLED" ? "danger" : (targetStatus === "COMPLETED" ? "success" : "primary")
    });

    if (!confirmed) return;

    try {
        const res = await api.patch(`/examinations/${examId}/status`, { status: targetStatus });
        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error", "alert-container", 0);
            return;
        }

        showAlert(res.data?.message || `Examination status updated to ${targetStatus}.`, "success");
        await loadExaminations();
    } catch {
        showAlert("An unexpected error occurred while updating examination status.", "error");
    }
}
