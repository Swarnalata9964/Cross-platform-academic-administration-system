/**
 * Academic Administration System
 * Admin Department Management Page Script
 */

let allDepartments = [];
let departmentBsModal = null;

document.addEventListener("DOMContentLoaded", async () => {
    // 1. Guard Page — requires ADMIN role
    const currentUser = await auth.guardPage(["ADMIN"]);
    if (!currentUser) return;

    // Display user email in sidebar
    const emailEl = document.getElementById("user-display-email");
    if (emailEl) emailEl.textContent = currentUser.email;

    // Initialize Bootstrap Modal
    const modalEl = document.getElementById("department-modal");
    if (modalEl) {
        departmentBsModal = new bootstrap.Modal(modalEl);
    }

    // Attach Event Listeners
    document.getElementById("open-create-department-modal-btn")?.addEventListener("click", openCreateModal);
    document.getElementById("department-form")?.addEventListener("submit", handleFormSubmit);
    document.getElementById("department-search-input")?.addEventListener("input", applyFilters);
    document.getElementById("department-status-filter")?.addEventListener("change", applyFilters);

    // Initial Data Fetch
    await loadDepartments();
});

/**
 * Fetch all departments from API
 */
async function loadDepartments() {
    showLoading("departments-table-container");
    try {
        const res = await api.get("/departments");
        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error");
            showEmptyState("departments-table-container", "Failed to load departments.");
            return;
        }

        allDepartments = res.data?.departments || [];
        applyFilters();
    } catch {
        showAlert("An unexpected error occurred while fetching departments.", "error");
        showEmptyState("departments-table-container", "Error loading department data.");
    }
}

/**
 * Apply search and status filters
 */
function applyFilters() {
    const search = (document.getElementById("department-search-input")?.value || "").trim().toLowerCase();
    const status = document.getElementById("department-status-filter")?.value || "";

    const filtered = allDepartments.filter(d => {
        const matchesSearch = !search ||
            d.department_name.toLowerCase().includes(search) ||
            d.department_code.toLowerCase().includes(search);
        const matchesStatus = !status || d.status === status;
        return matchesSearch && matchesStatus;
    });

    renderDepartmentsTable(filtered);
}

/**
 * Render Departments Table
 */
function renderDepartmentsTable(deptsList) {
    const columns = [
        { key: "department_id", label: "Dept ID" },
        { key: "department_code", label: "Code" },
        { key: "department_name", label: "Department Name" },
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
            const safeName = escHtml(row.department_name || "");

            return `
                <button type="button" class="btn btn-sm btn-outline-primary me-1" onclick="openEditModal(${row.department_id})" aria-label="Edit department ${safeName}">
                    Edit
                </button>
                <button type="button" class="btn btn-sm ${toggleVariant}" onclick="handleStatusToggle(${row.department_id}, '${row.status}')" aria-label="${toggleText} department ${safeName}">
                    ${toggleText}
                </button>
            `;
        }
    };

    renderTable("departments-table-container", columns, deptsList, options);
}

function clearDepartmentFormErrors() {
    document.getElementById("modal-alert-container").innerHTML = "";
    ["department-code-input", "department-name-input"].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.classList.remove("is-invalid");
            el.removeAttribute("aria-invalid");
        }
    });
}

/**
 * Open Modal for Department Creation
 */
function openCreateModal() {
    document.getElementById("department-modal-title").textContent = "Create Department";
    document.getElementById("department-id-input").value = "";
    document.getElementById("department-code-input").value = "";
    document.getElementById("department-name-input").value = "";
    document.getElementById("department-status-input").value = "ACTIVE";
    clearDepartmentFormErrors();

    if (departmentBsModal) departmentBsModal.show();
}

/**
 * Open Modal for Editing Department
 */
function openEditModal(deptId) {
    const dept = allDepartments.find(d => d.department_id === deptId);
    if (!dept) return;

    document.getElementById("department-modal-title").textContent = `Edit Department (ID: ${dept.department_id})`;
    document.getElementById("department-id-input").value = dept.department_id;
    document.getElementById("department-code-input").value = dept.department_code;
    document.getElementById("department-name-input").value = dept.department_name;
    document.getElementById("department-status-input").value = dept.status;
    clearDepartmentFormErrors();

    if (departmentBsModal) departmentBsModal.show();
}

/**
 * Form Submit Handler for Create / Update Department
 */
async function handleFormSubmit(e) {
    e.preventDefault();
    const deptId = document.getElementById("department-id-input").value;
    const departmentCode = document.getElementById("department-code-input").value.trim();
    const departmentName = document.getElementById("department-name-input").value.trim();
    const status = document.getElementById("department-status-input").value;

    const isEdit = Boolean(deptId);
    const submitBtn = document.getElementById("department-submit-btn");

    clearDepartmentFormErrors();

    const setFieldError = (id, message) => {
        const el = document.getElementById(id);
        if (el) {
            el.classList.add("is-invalid");
            el.setAttribute("aria-invalid", "true");
            el.focus();
        }
        showAlert(message, "error", "modal-alert-container", 0);
    };

    if (!departmentCode) {
        setFieldError("department-code-input", "Please enter the department code.");
        return;
    }

    if (!departmentName) {
        setFieldError("department-name-input", "Please enter the department name.");
        return;
    }

    setButtonLoading(submitBtn, isEdit ? "Updating..." : "Creating...");

    try {
        let res;
        const body = {
            department_code: departmentCode,
            department_name: departmentName,
            status
        };

        if (isEdit) {
            res = await api.put(`/departments/${deptId}`, body);
        } else {
            res = await api.post("/departments", body);
        }

        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error", "modal-alert-container", 0);
            resetButton(submitBtn);
            return;
        }

        showAlert(res.data?.message || (isEdit ? "Department updated successfully!" : "Department created successfully!"), "success");
        resetButton(submitBtn);

        if (departmentBsModal) departmentBsModal.hide();
        await loadDepartments();
    } catch {
        showAlert("An unexpected error occurred. Please try again.", "error", "modal-alert-container", 0);
        resetButton(submitBtn);
    }
}

/**
 * Status Toggle Handler (ACTIVE / INACTIVE)
 */
async function handleStatusToggle(deptId, currentStatus) {
    const targetStatus = currentStatus === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    const confirmed = await showConfirmModal({
        title: "Confirm Status Change",
        message: `Are you sure you want to change department ID ${deptId} status to ${targetStatus}?`,
        confirmText: "Yes, Change Status",
        confirmVariant: targetStatus === "INACTIVE" ? "warning" : "success"
    });

    if (!confirmed) return;

    try {
        const res = await api.patch(`/departments/${deptId}/status`, { status: targetStatus });
        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error", "alert-container", 0);
            return;
        }

        showAlert(res.data?.message || `Department status updated to ${targetStatus}.`, "success");
        await loadDepartments();
    } catch {
        showAlert("An unexpected error occurred while updating status.", "error");
    }
}
