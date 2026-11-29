/**
 * Academic Administration System
 * Admin Course Management Page Script
 */

let allCourses = [];
let allDepartments = [];
let courseBsModal = null;

document.addEventListener("DOMContentLoaded", async () => {
    // 1. Guard Page — requires ADMIN role
    const currentUser = await auth.guardPage(["ADMIN"]);
    if (!currentUser) return;

    // Display user email in sidebar
    const emailEl = document.getElementById("user-display-email");
    if (emailEl) emailEl.textContent = currentUser.email;

    // Initialize Bootstrap Modal
    const modalEl = document.getElementById("course-modal");
    if (modalEl) {
        courseBsModal = new bootstrap.Modal(modalEl);
    }

    // Attach Event Listeners
    document.getElementById("open-create-course-modal-btn")?.addEventListener("click", openCreateModal);
    document.getElementById("course-form")?.addEventListener("submit", handleFormSubmit);
    document.getElementById("course-search-input")?.addEventListener("input", applyFilters);
    document.getElementById("course-department-filter")?.addEventListener("change", applyFilters);
    document.getElementById("course-status-filter")?.addEventListener("change", applyFilters);

    // Initial Data Fetch
    await loadDepartmentsDropdown();
    await loadCourses();
});

/**
 * Fetch departments from API and populate dropdown options
 */
async function loadDepartmentsDropdown() {
    try {
        const res = await api.get("/departments");
        if (res.ok && res.data) {
            allDepartments = res.data.departments || [];

            // Populate Filter dropdown
            const filterSelect = document.getElementById("course-department-filter");
            if (filterSelect) {
                filterSelect.innerHTML = '<option value="">All Departments</option>';
                allDepartments.forEach(d => {
                    const opt = document.createElement("option");
                    opt.value = d.department_id;
                    opt.textContent = `${d.department_name} (${d.department_code})`;
                    filterSelect.appendChild(opt);
                });
            }

            // Populate Form dropdown
            const formSelect = document.getElementById("course-department-input");
            if (formSelect) {
                formSelect.innerHTML = '<option value="">Select Department...</option>';
                allDepartments.forEach(d => {
                    const opt = document.createElement("option");
                    opt.value = d.department_id;
                    opt.textContent = `${d.department_name} (${d.department_code})`;
                    formSelect.appendChild(opt);
                });
            }
        }
    } catch {
        console.error("Failed to load department dependencies");
    }
}

/**
 * Fetch all courses from API
 */
async function loadCourses() {
    showLoading("courses-table-container");
    try {
        const res = await api.get("/courses");
        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error");
            showEmptyState("courses-table-container", "Failed to load courses.");
            return;
        }

        allCourses = res.data?.courses || [];
        applyFilters();
    } catch {
        showAlert("An unexpected error occurred while fetching courses.", "error");
        showEmptyState("courses-table-container", "Error loading course data.");
    }
}

/**
 * Apply search, department, and status filters
 */
function applyFilters() {
    const search = (document.getElementById("course-search-input")?.value || "").trim().toLowerCase();
    const deptId = document.getElementById("course-department-filter")?.value || "";
    const status = document.getElementById("course-status-filter")?.value || "";

    const filtered = allCourses.filter(c => {
        const matchesSearch = !search ||
            c.course_name.toLowerCase().includes(search) ||
            c.course_code.toLowerCase().includes(search);
        const matchesDept = !deptId || String(c.department_id) === String(deptId);
        const matchesStatus = !status || c.status === status;
        return matchesSearch && matchesDept && matchesStatus;
    });

    renderCoursesTable(filtered);
}

/**
 * Render Courses Table
 */
function renderCoursesTable(coursesList) {
    const columns = [
        { key: "course_id", label: "Course ID" },
        { key: "course_code", label: "Code" },
        { key: "course_name", label: "Course Name" },
        {
            key: "department_name",
            label: "Department",
            render: (val, row) => val ? `${val} (${row.department_code || ''})` : (allDepartments.find(d => d.department_id === row.department_id)?.department_name || `Dept #${row.department_id}`)
        },
        { key: "duration_years", label: "Duration (Yrs)" },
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
            const safeName = escHtml(row.course_name || "");
            const safeCode = escHtml(row.course_code || "");
            const label = safeCode ? `${safeName} (${safeCode})` : safeName;

            return `
                <button type="button" class="btn btn-sm btn-outline-primary me-1" onclick="openEditModal(${row.course_id})" aria-label="Edit course ${label}">
                    Edit
                </button>
                <button type="button" class="btn btn-sm ${toggleVariant}" onclick="handleStatusToggle(${row.course_id}, '${row.status}')" aria-label="${toggleText} course ${label}">
                    ${toggleText}
                </button>
            `;
        }
    };

    renderTable("courses-table-container", columns, coursesList, options);
}

function clearCourseFormErrors() {
    document.getElementById("modal-alert-container").innerHTML = "";
    ["course-department-input", "course-code-input", "course-name-input", "course-duration-input"].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.classList.remove("is-invalid");
            el.removeAttribute("aria-invalid");
        }
    });
}

/**
 * Open Modal for Course Creation
 */
function openCreateModal() {
    document.getElementById("course-modal-title").textContent = "Create Course";
    document.getElementById("course-id-input").value = "";
    document.getElementById("course-department-input").value = "";
    document.getElementById("course-code-input").value = "";
    document.getElementById("course-name-input").value = "";
    document.getElementById("course-duration-input").value = "4";
    document.getElementById("course-status-input").value = "ACTIVE";
    clearCourseFormErrors();

    if (courseBsModal) courseBsModal.show();
}

/**
 * Open Modal for Editing Course
 */
function openEditModal(courseId) {
    const course = allCourses.find(c => c.course_id === courseId);
    if (!course) return;

    document.getElementById("course-modal-title").textContent = `Edit Course (ID: ${course.course_id})`;
    document.getElementById("course-id-input").value = course.course_id;
    document.getElementById("course-department-input").value = course.department_id;
    document.getElementById("course-code-input").value = course.course_code;
    document.getElementById("course-name-input").value = course.course_name;
    document.getElementById("course-duration-input").value = course.duration_years;
    document.getElementById("course-status-input").value = course.status;
    clearCourseFormErrors();

    if (courseBsModal) courseBsModal.show();
}

/**
 * Form Submit Handler for Create / Update Course
 */
async function handleFormSubmit(e) {
    e.preventDefault();
    const courseId = document.getElementById("course-id-input").value;
    const departmentId = document.getElementById("course-department-input").value;
    const courseCode = document.getElementById("course-code-input").value.trim();
    const courseName = document.getElementById("course-name-input").value.trim();
    const durationYears = parseInt(document.getElementById("course-duration-input").value, 10);
    const status = document.getElementById("course-status-input").value;

    const isEdit = Boolean(courseId);
    const submitBtn = document.getElementById("course-submit-btn");

    clearCourseFormErrors();

    const setFieldError = (id, message) => {
        const el = document.getElementById(id);
        if (el) {
            el.classList.add("is-invalid");
            el.setAttribute("aria-invalid", "true");
            el.focus();
        }
        showAlert(message, "error", "modal-alert-container", 0);
    };

    if (!departmentId) {
        setFieldError("course-department-input", "Please select a department.");
        return;
    }

    if (!courseCode) {
        setFieldError("course-code-input", "Please enter the course code.");
        return;
    }

    if (!courseName) {
        setFieldError("course-name-input", "Please enter the course name.");
        return;
    }

    if (isNaN(durationYears) || durationYears <= 0) {
        setFieldError("course-duration-input", "Course duration must be a positive number of years (minimum 1).");
        return;
    }

    setButtonLoading(submitBtn, isEdit ? "Updating..." : "Creating...");

    try {
        let res;
        const body = {
            department_id: parseInt(departmentId, 10),
            course_code: courseCode,
            course_name: courseName,
            duration_years: durationYears,
            status
        };

        if (isEdit) {
            res = await api.put(`/courses/${courseId}`, body);
        } else {
            res = await api.post("/courses", body);
        }

        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error", "modal-alert-container", 0);
            resetButton(submitBtn);
            return;
        }

        showAlert(res.data?.message || (isEdit ? "Course updated successfully!" : "Course created successfully!"), "success");
        resetButton(submitBtn);

        if (courseBsModal) courseBsModal.hide();
        await loadCourses();
    } catch {
        showAlert("An unexpected error occurred. Please try again.", "error", "modal-alert-container", 0);
        resetButton(submitBtn);
    }
}

/**
 * Status Toggle Handler (ACTIVE / INACTIVE)
 */
async function handleStatusToggle(courseId, currentStatus) {
    const targetStatus = currentStatus === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    const confirmed = await showConfirmModal({
        title: "Confirm Status Change",
        message: `Are you sure you want to change course ID ${courseId} status to ${targetStatus}?`,
        confirmText: "Yes, Change Status",
        confirmVariant: targetStatus === "INACTIVE" ? "warning" : "success"
    });

    if (!confirmed) return;

    try {
        const res = await api.patch(`/courses/${courseId}/status`, { status: targetStatus });
        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error", "alert-container", 0);
            return;
        }

        showAlert(res.data?.message || `Course status updated to ${targetStatus}.`, "success");
        await loadCourses();
    } catch {
        showAlert("An unexpected error occurred while updating status.", "error");
    }
}
