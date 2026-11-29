/**
 * Academic Administration System
 * Admin Faculty Subject Assignment Management Script (Phase 18.3.1)
 */

let allAssignments = [];
let allFaculty = [];
let allSubjects = [];
let assignmentBsModal = null;

document.addEventListener("DOMContentLoaded", async () => {
    // 1. Guard Page — requires ADMIN role
    const currentUser = await auth.guardPage(["ADMIN"]);
    if (!currentUser) return;

    // Display user email in sidebar
    const emailEl = document.getElementById("user-display-email");
    if (emailEl) emailEl.textContent = currentUser.email;

    // Initialize Bootstrap Modal
    const modalEl = document.getElementById("assignment-modal");
    if (modalEl) {
        assignmentBsModal = new bootstrap.Modal(modalEl);
    }

    // Attach Event Listeners
    document.getElementById("open-create-assignment-modal-btn")?.addEventListener("click", openCreateModal);
    document.getElementById("assignment-form")?.addEventListener("submit", handleFormSubmit);
    document.getElementById("assignment-search-input")?.addEventListener("input", applyFilters);
    document.getElementById("assignment-faculty-filter")?.addEventListener("change", applyFilters);
    document.getElementById("assignment-subject-filter")?.addEventListener("change", applyFilters);
    document.getElementById("assignment-status-filter")?.addEventListener("change", applyFilters);

    // Initial Data Fetch
    await loadFacultyDropdown();
    await loadSubjectsDropdown();
    await loadAssignments();
});

/**
 * Fetch faculty list from API and populate dropdown options
 */
async function loadFacultyDropdown() {
    try {
        const res = await api.get("/faculty");
        if (res.ok && res.data) {
            allFaculty = res.data.faculty || res.data.data || [];

            // Populate Filter dropdown
            const filterSelect = document.getElementById("assignment-faculty-filter");
            if (filterSelect) {
                filterSelect.innerHTML = '<option value="">All Faculty</option>';
                allFaculty.forEach(f => {
                    const fullName = f.faculty_name || `${f.first_name || ''} ${f.last_name || ''}`.trim() || `Faculty #${f.faculty_id}`;
                    const opt = document.createElement("option");
                    opt.value = f.faculty_id;
                    opt.textContent = f.employee_id ? `${fullName} (Code: ${f.employee_id})` : fullName;
                    filterSelect.appendChild(opt);
                });
            }

            // Populate Form dropdown
            const formSelect = document.getElementById("assignment-faculty-input");
            if (formSelect) {
                formSelect.innerHTML = '<option value="">Select Faculty...</option>';
                allFaculty.forEach(f => {
                    const fullName = f.faculty_name || `${f.first_name || ''} ${f.last_name || ''}`.trim() || `Faculty #${f.faculty_id}`;
                    const opt = document.createElement("option");
                    opt.value = f.faculty_id;
                    opt.textContent = f.employee_id ? `${fullName} (Code: ${f.employee_id})` : fullName;
                    formSelect.appendChild(opt);
                });
            }
        }
    } catch {
        console.error("Failed to load faculty dependencies");
    }
}

/**
 * Fetch subjects list from API and populate dropdown options
 */
async function loadSubjectsDropdown() {
    try {
        const res = await api.get("/subjects");
        if (res.ok && res.data) {
            allSubjects = res.data.subjects || res.data.data || [];

            // Populate Filter dropdown
            const filterSelect = document.getElementById("assignment-subject-filter");
            if (filterSelect) {
                filterSelect.innerHTML = '<option value="">All Subjects</option>';
                allSubjects.forEach(s => {
                    const opt = document.createElement("option");
                    opt.value = s.subject_id;
                    opt.textContent = s.subject_code ? `${s.subject_name} (${s.subject_code})` : s.subject_name;
                    filterSelect.appendChild(opt);
                });
            }

            // Populate Form dropdown
            const formSelect = document.getElementById("assignment-subject-input");
            if (formSelect) {
                formSelect.innerHTML = '<option value="">Select Subject...</option>';
                allSubjects.forEach(s => {
                    const opt = document.createElement("option");
                    opt.value = s.subject_id;
                    opt.textContent = s.subject_code ? `${s.subject_name} (${s.subject_code})` : s.subject_name;
                    formSelect.appendChild(opt);
                });
            }
        }
    } catch {
        console.error("Failed to load subject dependencies");
    }
}

/**
 * Fetch all faculty subject assignments from API
 */
async function loadAssignments() {
    showLoading("assignments-table-container");
    try {
        const res = await api.get("/faculty-subjects");
        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error");
            showEmptyState("assignments-table-container", "Failed to load faculty subject assignments.");
            return;
        }

        allAssignments = res.data?.assignments || res.data?.data || [];
        applyFilters();
    } catch {
        showAlert("An unexpected error occurred while fetching assignments.", "error");
        showEmptyState("assignments-table-container", "Error loading assignment data.");
    }
}

/**
 * Apply search, faculty, subject, and status filters
 */
function applyFilters() {
    const search = (document.getElementById("assignment-search-input")?.value || "").trim().toLowerCase();
    const facultyId = document.getElementById("assignment-faculty-filter")?.value || "";
    const subjectId = document.getElementById("assignment-subject-filter")?.value || "";
    const status = document.getElementById("assignment-status-filter")?.value || "";

    const filtered = allAssignments.filter(a => {
        const facName = a.faculty_name || `${a.faculty_first_name || ''} ${a.faculty_last_name || ''}`.trim();
        const matchesSearch = !search ||
            facName.toLowerCase().includes(search) ||
            (a.subject_name && a.subject_name.toLowerCase().includes(search)) ||
            (a.subject_code && a.subject_code.toLowerCase().includes(search)) ||
            (a.academic_year && a.academic_year.toLowerCase().includes(search)) ||
            (a.section && a.section.toLowerCase().includes(search));
        
        const matchesFaculty = !facultyId || String(a.faculty_id) === String(facultyId);
        const matchesSubject = !subjectId || String(a.subject_id) === String(subjectId);
        const matchesStatus = !status || a.status === status;
        
        return matchesSearch && matchesFaculty && matchesSubject && matchesStatus;
    });

    renderAssignmentsTable(filtered);
}

/**
 * Render Faculty Subject Assignments Table
 */
function renderAssignmentsTable(assignmentsList) {
    const columns = [
        { key: "assignment_id", label: "ID" },
        {
            key: "faculty_name",
            label: "Faculty",
            render: (val, row) => {
                const name = val || `${row.faculty_first_name || ''} ${row.faculty_last_name || ''}`.trim() || `Faculty #${row.faculty_id}`;
                return row.employee_id ? `${name} (${row.employee_id})` : name;
            }
        },
        {
            key: "subject_name",
            label: "Subject",
            render: (val, row) => row.subject_code ? `${val} (${row.subject_code})` : (val || `Subject #${row.subject_id}`)
        },
        { key: "academic_year", label: "Academic Year" },
        { key: "section", label: "Section" },
        {
            key: "status",
            label: "Status",
            render: (val) => setBadge(val)
        }
    ];

    const options = {
        rowActions: (row) => {
            const toggleText = row.status === "ACTIVE" ? "Deactivate" : "Activate";
            const toggleVariant = row.status === "ACTIVE" ? "btn-outline-warning" : "btn-outline-success";
            // Escape dynamic text for aria-label attribute values
            const escHtml = (s) => s == null ? "" : String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#039;");
            const facName = escHtml(row.faculty_name || `${row.faculty_first_name || ""} ${row.faculty_last_name || ""}`.trim() || "");
            const subName = escHtml(row.subject_code ? `${row.subject_name} (${row.subject_code})` : (row.subject_name || ""));
            const acadYear = escHtml(row.academic_year || "");
            const base = facName && subName ? `${facName} \u2013 ${subName}` : (facName || subName || `assignment ${row.assignment_id}`);
            const label = acadYear ? `${base} \u2013 ${acadYear}` : base;

            return `
                <button type="button" class="btn btn-sm btn-outline-primary me-1" onclick="openEditModal(${row.assignment_id})" aria-label="Edit assignment ${label}">
                    Edit
                </button>
                <button type="button" class="btn btn-sm ${toggleVariant}" onclick="handleStatusToggle(${row.assignment_id}, '${row.status}')" aria-label="${toggleText} assignment ${label}">
                    ${toggleText}
                </button>
            `;
        }
    };

    renderTable("assignments-table-container", columns, assignmentsList, options);
}

function clearAssignmentFormErrors() {
    document.getElementById("modal-alert-container").innerHTML = "";
    ["assignment-faculty-input", "assignment-subject-input", "assignment-academicyear-input", "assignment-section-input"].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.classList.remove("is-invalid");
            el.removeAttribute("aria-invalid");
        }
    });
}

/**
 * Open Modal for Creating Assignment
 */
function openCreateModal() {
    document.getElementById("assignment-modal-title").textContent = "Create Faculty Assignment";
    document.getElementById("assignment-id-input").value = "";
    document.getElementById("assignment-faculty-input").value = "";
    document.getElementById("assignment-subject-input").value = "";
    document.getElementById("assignment-academicyear-input").value = "";
    document.getElementById("assignment-section-input").value = "";
    document.getElementById("assignment-status-input").value = "ACTIVE";
    clearAssignmentFormErrors();

    if (assignmentBsModal) assignmentBsModal.show();
}

/**
 * Open Modal for Editing Assignment
 */
function openEditModal(assignmentId) {
    const assignment = allAssignments.find(a => a.assignment_id === assignmentId);
    if (!assignment) return;

    document.getElementById("assignment-modal-title").textContent = `Edit Assignment (ID: ${assignment.assignment_id})`;
    document.getElementById("assignment-id-input").value = assignment.assignment_id;
    document.getElementById("assignment-faculty-input").value = assignment.faculty_id;
    document.getElementById("assignment-subject-input").value = assignment.subject_id;
    document.getElementById("assignment-academicyear-input").value = assignment.academic_year || "";
    document.getElementById("assignment-section-input").value = assignment.section || "";
    document.getElementById("assignment-status-input").value = assignment.status || "ACTIVE";
    clearAssignmentFormErrors();

    if (assignmentBsModal) assignmentBsModal.show();
}

/**
 * Form Submit Handler for Create / Update Assignment
 */
async function handleFormSubmit(e) {
    e.preventDefault();
    const assignmentId = document.getElementById("assignment-id-input").value;
    const facultyId = document.getElementById("assignment-faculty-input").value;
    const subjectId = document.getElementById("assignment-subject-input").value;
    const academicYear = document.getElementById("assignment-academicyear-input").value.trim();
    const section = document.getElementById("assignment-section-input").value.trim();
    const status = document.getElementById("assignment-status-input").value;

    const isEdit = Boolean(assignmentId);
    const submitBtn = document.getElementById("assignment-submit-btn");

    clearAssignmentFormErrors();

    const setFieldError = (id, message) => {
        const el = document.getElementById(id);
        if (el) {
            el.classList.add("is-invalid");
            el.setAttribute("aria-invalid", "true");
            el.focus();
        }
        showAlert(message, "error", "modal-alert-container", 0);
    };

    if (!facultyId) {
        setFieldError("assignment-faculty-input", "Please select a faculty member.");
        return;
    }

    if (!subjectId) {
        setFieldError("assignment-subject-input", "Please select a subject.");
        return;
    }

    if (!academicYear) {
        setFieldError("assignment-academicyear-input", "Please enter the academic year (e.g. 2025-2026).");
        return;
    }

    if (academicYear.length > 20) {
        setFieldError("assignment-academicyear-input", "Academic Year cannot exceed 20 characters.");
        return;
    }

    if (!section) {
        setFieldError("assignment-section-input", "Please enter the section.");
        return;
    }

    if (section.length > 20) {
        setFieldError("assignment-section-input", "Section cannot exceed 20 characters.");
        return;
    }

    setButtonLoading(submitBtn, isEdit ? "Updating..." : "Creating...");

    try {
        let res;
        const body = {
            faculty_id: parseInt(facultyId, 10),
            subject_id: parseInt(subjectId, 10),
            academic_year: academicYear,
            section: section,
            status: status
        };

        if (isEdit) {
            res = await api.put(`/faculty-subjects/${assignmentId}`, body);
        } else {
            res = await api.post("/faculty-subjects", body);
        }

        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error", "modal-alert-container", 0);
            resetButton(submitBtn);
            return;
        }

        showAlert(res.data?.message || (isEdit ? "Assignment updated successfully!" : "Assignment created successfully!"), "success");
        resetButton(submitBtn);

        if (assignmentBsModal) assignmentBsModal.hide();
        await loadAssignments();
    } catch {
        showAlert("An unexpected error occurred. Please try again.", "error", "modal-alert-container", 0);
        resetButton(submitBtn);
    }
}

/**
 * Status Toggle Handler (ACTIVE / INACTIVE)
 */
async function handleStatusToggle(assignmentId, currentStatus) {
    const targetStatus = currentStatus === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    const confirmed = await showConfirmModal({
        title: "Confirm Status Change",
        message: `Are you sure you want to change faculty subject assignment ID ${assignmentId} status to ${targetStatus}?`,
        confirmText: "Yes, Change Status",
        confirmVariant: targetStatus === "INACTIVE" ? "warning" : "success"
    });

    if (!confirmed) return;

    try {
        const res = await api.patch(`/faculty-subjects/${assignmentId}/status`, { status: targetStatus });
        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error", "alert-container", 0);
            return;
        }

        showAlert(res.data?.message || `Assignment status updated to ${targetStatus}.`, "success");
        await loadAssignments();
    } catch {
        showAlert("An unexpected error occurred while updating status.", "error");
    }
}
