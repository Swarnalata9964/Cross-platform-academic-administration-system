/**
 * Academic Administration System
 * Admin Subject Management Page Script
 */

let allSubjects = [];
let allCourses = [];
let subjectBsModal = null;

document.addEventListener("DOMContentLoaded", async () => {
    // 1. Guard Page — requires ADMIN role
    const currentUser = await auth.guardPage(["ADMIN"]);
    if (!currentUser) return;

    // Display user email in sidebar
    const emailEl = document.getElementById("user-display-email");
    if (emailEl) emailEl.textContent = currentUser.email;

    // Initialize Bootstrap Modal
    const modalEl = document.getElementById("subject-modal");
    if (modalEl) {
        subjectBsModal = new bootstrap.Modal(modalEl);
    }

    // Attach Event Listeners
    document.getElementById("open-create-subject-modal-btn")?.addEventListener("click", openCreateModal);
    document.getElementById("subject-form")?.addEventListener("submit", handleFormSubmit);
    document.getElementById("subject-search-input")?.addEventListener("input", applyFilters);
    document.getElementById("subject-course-filter")?.addEventListener("change", applyFilters);
    document.getElementById("subject-status-filter")?.addEventListener("change", applyFilters);

    // Initial Data Fetch
    await loadCoursesDropdown();
    await loadSubjects();
});

/**
 * Fetch courses from API and populate dropdown options
 */
async function loadCoursesDropdown() {
    try {
        const res = await api.get("/courses");
        if (res.ok && res.data) {
            allCourses = res.data.courses || [];

            // Populate Filter dropdown
            const filterSelect = document.getElementById("subject-course-filter");
            if (filterSelect) {
                filterSelect.innerHTML = '<option value="">All Courses</option>';
                allCourses.forEach(c => {
                    const opt = document.createElement("option");
                    opt.value = c.course_id;
                    opt.textContent = `${c.course_name} (${c.course_code})`;
                    filterSelect.appendChild(opt);
                });
            }

            // Populate Form dropdown
            const formSelect = document.getElementById("subject-course-input");
            if (formSelect) {
                formSelect.innerHTML = '<option value="">Select Course...</option>';
                allCourses.forEach(c => {
                    const opt = document.createElement("option");
                    opt.value = c.course_id;
                    opt.textContent = `${c.course_name} (${c.course_code})`;
                    formSelect.appendChild(opt);
                });
            }
        }
    } catch {
        console.error("Failed to load course dependencies");
    }
}

/**
 * Fetch all subjects from API
 */
async function loadSubjects() {
    showLoading("subjects-table-container");
    try {
        const res = await api.get("/subjects");
        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error");
            showEmptyState("subjects-table-container", "Failed to load subjects.");
            return;
        }

        allSubjects = res.data?.subjects || [];
        applyFilters();
    } catch {
        showAlert("An unexpected error occurred while fetching subjects.", "error");
        showEmptyState("subjects-table-container", "Error loading subject data.");
    }
}

/**
 * Apply search, course, and status filters
 */
function applyFilters() {
    const search = (document.getElementById("subject-search-input")?.value || "").trim().toLowerCase();
    const courseId = document.getElementById("subject-course-filter")?.value || "";
    const status = document.getElementById("subject-status-filter")?.value || "";

    const filtered = allSubjects.filter(s => {
        const matchesSearch = !search ||
            s.subject_name.toLowerCase().includes(search) ||
            s.subject_code.toLowerCase().includes(search);
        const matchesCourse = !courseId || String(s.course_id) === String(courseId);
        const matchesStatus = !status || s.status === status;
        return matchesSearch && matchesCourse && matchesStatus;
    });

    renderSubjectsTable(filtered);
}

/**
 * Render Subjects Table
 */
function renderSubjectsTable(subjectsList) {
    const columns = [
        { key: "subject_id", label: "Subject ID" },
        { key: "subject_code", label: "Code" },
        { key: "subject_name", label: "Subject Name" },
        {
            key: "course_name",
            label: "Course Program",
            render: (val, row) => val ? `${val} (${row.course_code || ''})` : (allCourses.find(c => c.course_id === row.course_id)?.course_name || `Course #${row.course_id}`)
        },
        { key: "semester", label: "Semester" },
        { key: "credits", label: "Credits" },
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
            const safeName = escHtml(row.subject_name || "");
            const safeCode = escHtml(row.subject_code || "");
            const label = safeCode ? `${safeName} (${safeCode})` : safeName;

            return `
                <button type="button" class="btn btn-sm btn-outline-primary me-1" onclick="openEditModal(${row.subject_id})" aria-label="Edit subject ${label}">
                    Edit
                </button>
                <button type="button" class="btn btn-sm ${toggleVariant}" onclick="handleStatusToggle(${row.subject_id}, '${row.status}')" aria-label="${toggleText} subject ${label}">
                    ${toggleText}
                </button>
            `;
        }
    };

    renderTable("subjects-table-container", columns, subjectsList, options);
}

function clearSubjectFormErrors() {
    document.getElementById("modal-alert-container").innerHTML = "";
    ["subject-course-input", "subject-code-input", "subject-name-input", "subject-semester-input", "subject-credits-input"].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.classList.remove("is-invalid");
            el.removeAttribute("aria-invalid");
        }
    });
}

/**
 * Open Modal for Subject Creation
 */
function openCreateModal() {
    document.getElementById("subject-modal-title").textContent = "Create Subject";
    document.getElementById("subject-id-input").value = "";
    document.getElementById("subject-course-input").value = "";
    document.getElementById("subject-code-input").value = "";
    document.getElementById("subject-name-input").value = "";
    document.getElementById("subject-semester-input").value = "1";
    document.getElementById("subject-credits-input").value = "4";
    document.getElementById("subject-status-input").value = "ACTIVE";
    clearSubjectFormErrors();

    if (subjectBsModal) subjectBsModal.show();
}

/**
 * Open Modal for Editing Subject
 */
function openEditModal(subjectId) {
    const subject = allSubjects.find(s => s.subject_id === subjectId);
    if (!subject) return;

    document.getElementById("subject-modal-title").textContent = `Edit Subject (ID: ${subject.subject_id})`;
    document.getElementById("subject-id-input").value = subject.subject_id;
    document.getElementById("subject-course-input").value = subject.course_id;
    document.getElementById("subject-code-input").value = subject.subject_code;
    document.getElementById("subject-name-input").value = subject.subject_name;
    document.getElementById("subject-semester-input").value = subject.semester;
    document.getElementById("subject-credits-input").value = subject.credits;
    document.getElementById("subject-status-input").value = subject.status;
    clearSubjectFormErrors();

    if (subjectBsModal) subjectBsModal.show();
}

/**
 * Form Submit Handler for Create / Update Subject
 */
async function handleFormSubmit(e) {
    e.preventDefault();
    const subjectId = document.getElementById("subject-id-input").value;
    const courseId = document.getElementById("subject-course-input").value;
    const subjectCode = document.getElementById("subject-code-input").value.trim();
    const subjectName = document.getElementById("subject-name-input").value.trim();
    const semester = parseInt(document.getElementById("subject-semester-input").value, 10);
    const credits = parseInt(document.getElementById("subject-credits-input").value, 10);
    const status = document.getElementById("subject-status-input").value;

    const isEdit = Boolean(subjectId);
    const submitBtn = document.getElementById("subject-submit-btn");

    clearSubjectFormErrors();

    const setFieldError = (id, message) => {
        const el = document.getElementById(id);
        if (el) {
            el.classList.add("is-invalid");
            el.setAttribute("aria-invalid", "true");
            el.focus();
        }
        showAlert(message, "error", "modal-alert-container", 0);
    };

    if (!courseId) {
        setFieldError("subject-course-input", "Please select a course program.");
        return;
    }

    if (!subjectCode) {
        setFieldError("subject-code-input", "Please enter the subject code.");
        return;
    }

    if (!subjectName) {
        setFieldError("subject-name-input", "Please enter the subject name.");
        return;
    }

    if (isNaN(semester) || semester <= 0) {
        setFieldError("subject-semester-input", "Semester must be a positive integer (minimum 1).");
        return;
    }

    if (isNaN(credits) || credits <= 0) {
        setFieldError("subject-credits-input", "Credits must be a positive integer (minimum 1).");
        return;
    }

    setButtonLoading(submitBtn, isEdit ? "Updating..." : "Creating...");

    try {
        let res;
        const body = {
            course_id: parseInt(courseId, 10),
            subject_code: subjectCode,
            subject_name: subjectName,
            semester,
            credits,
            status
        };

        if (isEdit) {
            res = await api.put(`/subjects/${subjectId}`, body);
        } else {
            res = await api.post("/subjects", body);
        }

        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error", "modal-alert-container", 0);
            resetButton(submitBtn);
            return;
        }

        showAlert(res.data?.message || (isEdit ? "Subject updated successfully!" : "Subject created successfully!"), "success");
        resetButton(submitBtn);

        if (subjectBsModal) subjectBsModal.hide();
        await loadSubjects();
    } catch {
        showAlert("An unexpected error occurred. Please try again.", "error", "modal-alert-container", 0);
        resetButton(submitBtn);
    }
}

/**
 * Status Toggle Handler (ACTIVE / INACTIVE)
 */
async function handleStatusToggle(subjectId, currentStatus) {
    const targetStatus = currentStatus === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    const confirmed = await showConfirmModal({
        title: "Confirm Status Change",
        message: `Are you sure you want to change subject ID ${subjectId} status to ${targetStatus}?`,
        confirmText: "Yes, Change Status",
        confirmVariant: targetStatus === "INACTIVE" ? "warning" : "success"
    });

    if (!confirmed) return;

    try {
        const res = await api.patch(`/subjects/${subjectId}/status`, { status: targetStatus });
        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error", "alert-container", 0);
            return;
        }

        showAlert(res.data?.message || `Subject status updated to ${targetStatus}.`, "success");
        await loadSubjects();
    } catch {
        showAlert("An unexpected error occurred while updating status.", "error");
    }
}
