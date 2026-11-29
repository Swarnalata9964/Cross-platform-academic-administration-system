/**
 * Academic Administration System
 * Admin Fees Management Script (Phase 18.4.1)
 *
 * API contract (verified from backend):
 *   GET   /api/fees            - list with 9 supported filters
 *   GET   /api/fees/:id        - single record
 *   POST  /api/fees            - create fee invoice
 *   PUT   /api/fees/:id        - update fee record details
 *   PATCH /api/fees/:id/status - update payment / status record
 *
 * Supported GET query params:
 *   student_id, academic_year, fee_type, status, receipt_no,
 *   due_date, overdue, course_id, department_id
 *
 * Valid statuses:
 *   PENDING, PARTIAL, PAID
 *
 * Returned fields (from feeService buildFeeSelectSQL):
 *   fee_id, student_id, academic_year, fee_type, amount_due, amount_paid, balance_due,
 *   due_date, payment_date, receipt_no, status, usn, student_first_name, student_last_name,
 *   student_name, current_semester, student_status, student_email, student_phone,
 *   course_id, course_name, course_code, department_id, department_name, department_code
 */

let allFeesRecords = [];
let allStudents = [];
let feeBsModal = null;
let paymentBsModal = null;

/** Debounce helper for text inputs triggering API calls */
function debounce(fn, delay) {
    let timer;
    return function (...args) {
        clearTimeout(timer);
        timer = setTimeout(() => fn.apply(this, args), delay);
    };
}

document.addEventListener("DOMContentLoaded", async () => {
    // 1. Guard Page — requires ADMIN role
    const currentUser = await auth.guardPage(["ADMIN"]);
    if (!currentUser) return;

    // Display user email in sidebar
    const emailEl = document.getElementById("user-display-email");
    if (emailEl) emailEl.textContent = currentUser.email;

    // Initialize Bootstrap Modals
    const modalEl = document.getElementById("fee-modal");
    if (modalEl) feeBsModal = new bootstrap.Modal(modalEl);

    const payModalEl = document.getElementById("fee-payment-modal");
    if (payModalEl) paymentBsModal = new bootstrap.Modal(payModalEl);

    // Event Listeners: Row 1 filters
    document.getElementById("open-create-fee-modal-btn")?.addEventListener("click", openCreateModal);
    document.getElementById("fee-form")?.addEventListener("submit", handleFormSubmit);
    document.getElementById("fee-payment-form")?.addEventListener("submit", handlePaymentSubmit);
    document.getElementById("fee-search-input")?.addEventListener("input", applyClientSearch);

    document.getElementById("fee-student-filter")?.addEventListener("change", () => loadFees());
    document.getElementById("fee-status-filter")?.addEventListener("change", () => loadFees());
    document.getElementById("fee-type-filter")?.addEventListener("input", debounce(() => loadFees(), 500));

    // Event Listeners: Row 2 filters
    document.getElementById("fee-academic-year-filter")?.addEventListener("input", debounce(() => loadFees(), 500));
    document.getElementById("fee-course-filter")?.addEventListener("change", () => loadFees());
    document.getElementById("fee-dept-filter")?.addEventListener("change", () => loadFees());
    document.getElementById("fee-due-date-filter")?.addEventListener("change", () => loadFees());
    document.getElementById("fee-receipt-filter")?.addEventListener("input", debounce(() => loadFees(), 500));
    document.getElementById("fee-overdue-filter")?.addEventListener("change", () => loadFees());

    // Clear filters button
    document.getElementById("fee-clear-filters-btn")?.addEventListener("click", clearFilters);

    // Load dropdown master data in parallel, then load fees table
    await Promise.all([
        loadStudentsDropdown(),
        loadCoursesDropdown(),
        loadDepartmentsDropdown()
    ]);
    await loadFees();
});

/**
 * Fetch students and populate filter & form dropdowns.
 * Uses GET /api/students
 */
async function loadStudentsDropdown() {
    try {
        const res = await api.get("/students");
        if (res.ok && res.data) {
            allStudents = res.data.students || res.data.data || [];

            // Filter dropdown
            const filterSelect = document.getElementById("fee-student-filter");
            if (filterSelect) {
                filterSelect.innerHTML = '<option value="">All Students</option>';
                allStudents.forEach(s => {
                    const fullName = s.student_name || `${s.first_name || ""} ${s.last_name || ""}`.trim();
                    const label = s.usn ? `${fullName} (${s.usn})` : fullName;
                    const opt = document.createElement("option");
                    opt.value = s.student_id;
                    opt.textContent = label;
                    filterSelect.appendChild(opt);
                });
            }

            // Form dropdown
            const formSelect = document.getElementById("fee-student-input");
            if (formSelect) {
                formSelect.innerHTML = '<option value="">Select Student...</option>';
                allStudents.forEach(s => {
                    const fullName = s.student_name || `${s.first_name || ""} ${s.last_name || ""}`.trim();
                    const courseLabel = s.course_code || s.course_name ? ` — ${s.course_code || s.course_name}` : "";
                    const label = `${fullName} [${s.usn || "N/A"}]${courseLabel}`;
                    const opt = document.createElement("option");
                    opt.value = s.student_id;
                    opt.textContent = label;
                    formSelect.appendChild(opt);
                });
            }
        }
    } catch {
        console.error("Failed to load students dropdown");
    }
}

/**
 * Fetch courses and populate #fee-course-filter.
 * Uses GET /api/courses
 */
async function loadCoursesDropdown() {
    try {
        const res = await api.get("/courses");
        if (res.ok && res.data) {
            const courses = res.data.courses || res.data.data || [];
            const select = document.getElementById("fee-course-filter");
            if (!select) return;
            select.innerHTML = '<option value="">All Courses</option>';
            courses.forEach(c => {
                const label = c.course_code ? `${c.course_name} (${c.course_code})` : c.course_name;
                const opt = document.createElement("option");
                opt.value = c.course_id;
                opt.textContent = label;
                select.appendChild(opt);
            });
        }
    } catch {
        console.error("Failed to load courses filter dropdown");
    }
}

/**
 * Fetch departments and populate #fee-dept-filter.
 * Uses GET /api/departments
 */
async function loadDepartmentsDropdown() {
    try {
        const res = await api.get("/departments");
        if (res.ok && res.data) {
            const depts = res.data.departments || res.data.data || [];
            const select = document.getElementById("fee-dept-filter");
            if (!select) return;
            select.innerHTML = '<option value="">All Departments</option>';
            depts.forEach(d => {
                const label = d.department_code ? `${d.department_name} (${d.department_code})` : d.department_name;
                const opt = document.createElement("option");
                opt.value = d.department_id;
                opt.textContent = label;
                select.appendChild(opt);
            });
        }
    } catch {
        console.error("Failed to load departments filter dropdown");
    }
}

/**
 * Fetch all fee records from API using all 9 backend-supported server filters.
 */
async function loadFees() {
    showLoading("fees-table-container");
    try {
        const queryParams = new URLSearchParams();

        const studentId    = document.getElementById("fee-student-filter")?.value;
        const status       = document.getElementById("fee-status-filter")?.value;
        const feeType      = (document.getElementById("fee-type-filter")?.value || "").trim();
        const academicYear = (document.getElementById("fee-academic-year-filter")?.value || "").trim();
        const courseId     = document.getElementById("fee-course-filter")?.value;
        const deptId       = document.getElementById("fee-dept-filter")?.value;
        const dueDate      = document.getElementById("fee-due-date-filter")?.value;
        const receiptNo    = (document.getElementById("fee-receipt-filter")?.value || "").trim();
        const isOverdue    = document.getElementById("fee-overdue-filter")?.checked;

        if (studentId)    queryParams.append("student_id",    studentId);
        if (status)       queryParams.append("status",        status);
        if (feeType)      queryParams.append("fee_type",      feeType);
        if (academicYear) queryParams.append("academic_year", academicYear);
        if (courseId)     queryParams.append("course_id",     courseId);
        if (deptId)       queryParams.append("department_id", deptId);
        if (dueDate)      queryParams.append("due_date",      dueDate);
        if (receiptNo)    queryParams.append("receipt_no",    receiptNo);
        if (isOverdue)    queryParams.append("overdue",       "true");

        const queryString = queryParams.toString() ? `?${queryParams.toString()}` : "";
        const res = await api.get(`/fees${queryString}`);

        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error");
            showEmptyState("fees-table-container", "Failed to load fee records.");
            return;
        }

        allFeesRecords = res.data?.fees || res.data?.data || [];

        // Apply client-side text search on top of server filtered data
        applyClientSearch();
    } catch {
        showAlert("An unexpected error occurred while fetching fee records.", "error");
        showEmptyState("fees-table-container", "Error loading fee records.");
    }
}

/**
 * Real-time client-side text search across fetched fee records.
 * Matches: student_name, usn, fee_type, receipt_no, academic_year.
 */
function applyClientSearch() {
    const search = (document.getElementById("fee-search-input")?.value || "").trim().toLowerCase();

    const filtered = allFeesRecords.filter(f => {
        if (!search) return true;
        return (
            (f.student_name  && f.student_name.toLowerCase().includes(search))  ||
            (f.usn           && f.usn.toLowerCase().includes(search))           ||
            (f.fee_type      && f.fee_type.toLowerCase().includes(search))      ||
            (f.receipt_no    && f.receipt_no.toLowerCase().includes(search))    ||
            (f.academic_year && f.academic_year.toLowerCase().includes(search))
        );
    });

    renderFeesTable(filtered);
}

/**
 * Reset all 9 server filters and client search, then reload fees table.
 */
function clearFilters() {
    const el = id => document.getElementById(id);

    const searchInput = el("fee-search-input");        if (searchInput) searchInput.value = "";
    const studentFlt  = el("fee-student-filter");       if (studentFlt)  studentFlt.value  = "";
    const statusFlt   = el("fee-status-filter");        if (statusFlt)   statusFlt.value   = "";
    const typeFlt     = el("fee-type-filter");          if (typeFlt)     typeFlt.value     = "";
    const yearFlt     = el("fee-academic-year-filter"); if (yearFlt)     yearFlt.value     = "";
    const courseFlt   = el("fee-course-filter");        if (courseFlt)   courseFlt.value   = "";
    const deptFlt     = el("fee-dept-filter");          if (deptFlt)     deptFlt.value     = "";
    const dateFlt     = el("fee-due-date-filter");      if (dateFlt)     dateFlt.value     = "";
    const receiptFlt  = el("fee-receipt-filter");       if (receiptFlt)  receiptFlt.value  = "";
    const overdueFlt  = el("fee-overdue-filter");       if (overdueFlt)  overdueFlt.checked = false;

    loadFees();
}

/**
 * Format currency amount for display
 */
function formatCurrency(val) {
    if (val === undefined || val === null || val === "") return "—";
    const num = Number(val);
    if (isNaN(num)) return "—";
    return `₹${num.toFixed(2)}`;
}

/**
 * Render Fees Table
 */
function renderFeesTable(feesList) {
    const columns = [
        { key: "fee_id", label: "ID" },
        {
            key: "student_name",
            label: "Student",
            render: (val, row) => {
                const name = escapeHtml(val || "Unknown");
                const usn = row.usn ? `<small class="text-muted d-block">${escapeHtml(row.usn)}</small>` : "";
                return `${name}${usn}`;
            }
        },
        {
            key: "course_code",
            label: "Course",
            render: (val, row) => escapeHtml(val || row.course_name || "—")
        },
        { key: "academic_year", label: "Acad Year" },
        { key: "fee_type", label: "Fee Type" },
        { key: "amount_due", label: "Amount Due", render: (val) => formatCurrency(val) },
        { key: "amount_paid", label: "Amount Paid", render: (val) => formatCurrency(val) },
        {
            key: "balance_due",
            label: "Balance",
            render: (val) => {
                const num = Number(val);
                if (!isNaN(num) && num > 0) {
                    return `<span class="text-danger font-weight-bold">₹${num.toFixed(2)}</span>`;
                }
                return `<span class="text-success">₹0.00</span>`;
            }
        },
        { key: "due_date", label: "Due Date", render: (val) => val || "—" },
        { key: "payment_date", label: "Payment Date", render: (val) => val || "—" },
        { key: "receipt_no", label: "Receipt No", render: (val) => escapeHtml(val || "—") },
        {
            key: "status",
            label: "Status",
            render: (val) => {
                if (val === "PAID")    return setBadge("PAID",    "ACTIVE");
                if (val === "PARTIAL") return setBadge("PARTIAL", "WARNING");
                if (val === "PENDING") return setBadge("PENDING", "INACTIVE");
                return setBadge(val);
            }
        }
    ];

    const options = {
        rowActions: (row) => `
            <button type="button" class="btn btn-sm btn-outline-primary me-1 mb-1" onclick="openEditModal(${row.fee_id})" aria-label="Edit fee record for ${escapeHtml(row.student_name || "student")}${row.usn ? " (" + escapeHtml(row.usn) + ")" : ""}">
                Edit
            </button>
            <button type="button" class="btn btn-sm btn-outline-success mb-1" onclick="openPaymentModal(${row.fee_id})" aria-label="Record payment for ${escapeHtml(row.student_name || "student")}${row.usn ? " (" + escapeHtml(row.usn) + ")" : ""}">
                Record Payment
            </button>
        `
    };

    renderTable("fees-table-container", columns, feesList, options);
}

/**
 * Open Modal for Adding a Fee Invoice (Create Mode).
 */
function openCreateModal() {
    document.getElementById("fee-modal-title").textContent = "Add Fee Invoice";
    document.getElementById("fee-id-input").value = "";

    document.getElementById("fee-student-input").value = "";
    document.getElementById("fee-academic-year-input").value = "2024-25";
    document.getElementById("fee-type-input").value = "TUITION";
    document.getElementById("fee-amount-due-input").value = "";
    document.getElementById("fee-amount-paid-input").value = "";
    document.getElementById("fee-due-date-input").value = "";
    document.getElementById("fee-payment-date-input").value = "";
    document.getElementById("fee-receipt-input").value = "";
    document.getElementById("fee-status-input").value = "";
    document.getElementById("modal-alert-container").innerHTML = "";

    if (feeBsModal) feeBsModal.show();
}

/**
 * Open Modal for Editing a Fee Invoice (Edit Mode).
 */
function openEditModal(feeId) {
    const fee = allFeesRecords.find(f => f.fee_id === feeId);
    if (!fee) return;

    document.getElementById("fee-modal-title").textContent = `Edit Fee Invoice (ID: ${fee.fee_id})`;
    document.getElementById("fee-id-input").value = fee.fee_id;

    document.getElementById("fee-student-input").value       = fee.student_id || "";
    document.getElementById("fee-academic-year-input").value = fee.academic_year || "";
    document.getElementById("fee-type-input").value          = fee.fee_type || "";
    document.getElementById("fee-amount-due-input").value     = fee.amount_due !== undefined ? fee.amount_due : "";
    document.getElementById("fee-amount-paid-input").value    = fee.amount_paid !== undefined ? fee.amount_paid : "";
    document.getElementById("fee-due-date-input").value       = fee.due_date || "";
    document.getElementById("fee-payment-date-input").value   = fee.payment_date || "";
    document.getElementById("fee-receipt-input").value        = fee.receipt_no || "";
    document.getElementById("fee-status-input").value         = fee.status || "";
    document.getElementById("modal-alert-container").innerHTML = "";

    if (feeBsModal) feeBsModal.show();
}

/**
 * Handle Form Submit for Create (POST) and Edit (PUT).
 * Strictly excludes read-only/joined fields.
 */
async function handleFormSubmit(e) {
    e.preventDefault();

    const feeId        = document.getElementById("fee-id-input").value;
    const studentId    = document.getElementById("fee-student-input").value;
    const academicYear = (document.getElementById("fee-academic-year-input").value || "").trim();
    const feeType      = (document.getElementById("fee-type-input").value || "").trim();
    const amountDueRaw = document.getElementById("fee-amount-due-input").value;
    const amountPaidRaw = document.getElementById("fee-amount-paid-input").value;
    const dueDate      = document.getElementById("fee-due-date-input").value;
    const paymentDate  = document.getElementById("fee-payment-date-input").value;
    const receiptNo    = (document.getElementById("fee-receipt-input").value || "").trim();
    const status       = document.getElementById("fee-status-input").value;

    const isEdit = Boolean(feeId);
    const submitBtn = document.getElementById("fee-submit-btn");

    // Client-side validations
    if (!studentId) {
        showAlert("Please select a student.", "error", "modal-alert-container", 0);
        return;
    }

    if (!academicYear) {
        showAlert("Please enter the academic year (e.g. 2024-25).", "error", "modal-alert-container", 0);
        return;
    }

    if (!feeType) {
        showAlert("Please enter the fee type.", "error", "modal-alert-container", 0);
        return;
    }

    const amountDue = parseFloat(amountDueRaw);
    if (isNaN(amountDue) || amountDue <= 0) {
        showAlert("Amount Due must be a positive number greater than 0.", "error", "modal-alert-container", 0);
        return;
    }

    let amountPaid = 0;
    if (amountPaidRaw !== undefined && amountPaidRaw !== null && amountPaidRaw !== "") {
        amountPaid = parseFloat(amountPaidRaw);
        if (isNaN(amountPaid) || amountPaid < 0) {
            showAlert("Amount Paid must be a non-negative number.", "error", "modal-alert-container", 0);
            return;
        }
    }

    if (amountPaid > amountDue) {
        showAlert("Amount Paid cannot exceed Amount Due.", "error", "modal-alert-container", 0);
        return;
    }

    setButtonLoading(submitBtn, isEdit ? "Updating..." : "Saving...");

    try {
        const body = {
            student_id: parseInt(studentId, 10),
            academic_year: academicYear,
            fee_type: feeType,
            amount_due: amountDue,
            amount_paid: amountPaid
        };

        if (dueDate)     body.due_date = dueDate;
        if (paymentDate) body.payment_date = paymentDate;
        if (receiptNo)   body.receipt_no = receiptNo;
        if (status)      body.status = status;

        let res;
        if (isEdit) {
            res = await api.put(`/fees/${feeId}`, body);
        } else {
            res = await api.post("/fees", body);
        }

        if (!res.ok) {
            if (res.status === 409) {
                const errorMsg = api.getErrorMessage(res);
                if (errorMsg.toLowerCase().includes("receipt")) {
                    showAlert("Receipt number already exists. Please provide a unique receipt number.", "error", "modal-alert-container", 0);
                } else {
                    showAlert("A fee record already exists for this student, academic year, and fee type.", "error", "modal-alert-container", 0);
                }
            } else {
                showAlert(api.getErrorMessage(res), "error", "modal-alert-container", 0);
            }
            resetButton(submitBtn);
            return;
        }

        showAlert(
            res.data?.message || (isEdit ? "Fee record updated successfully!" : "Fee invoice created successfully!"),
            "success"
        );
        resetButton(submitBtn);

        if (feeBsModal) feeBsModal.hide();
        await loadFees();
    } catch {
        showAlert("An unexpected error occurred. Please try again.", "error", "modal-alert-container", 0);
        resetButton(submitBtn);
    }
}

/**
 * Open Modal for Record Payment / Update Status (PATCH Mode).
 */
function openPaymentModal(feeId) {
    const fee = allFeesRecords.find(f => f.fee_id === feeId);
    if (!fee) return;

    document.getElementById("fee-payment-modal-title").textContent = `Record Payment (Fee ID: ${fee.fee_id})`;
    document.getElementById("pay-fee-id-input").value = fee.fee_id;

    // Summary Card
    const studentName = fee.student_name || "Student";
    const usn = fee.usn ? ` (${fee.usn})` : "";
    document.getElementById("pay-summary-student").textContent = `${studentName}${usn}`;
    document.getElementById("pay-summary-invoice").textContent = `${fee.fee_type} [${fee.academic_year}]`;
    document.getElementById("pay-summary-due").textContent = formatCurrency(fee.amount_due);
    document.getElementById("pay-summary-balance").textContent = formatCurrency(fee.balance_due);

    // Form defaults
    document.getElementById("pay-amount-paid-input").value  = fee.amount_paid !== undefined ? fee.amount_paid : 0;
    document.getElementById("pay-payment-date-input").value = fee.payment_date || new Date().toISOString().slice(0, 10);
    document.getElementById("pay-receipt-input").value      = fee.receipt_no || "";
    document.getElementById("pay-status-input").value       = "";
    document.getElementById("payment-modal-alert-container").innerHTML = "";

    if (paymentBsModal) paymentBsModal.show();
}

/**
 * Handle Payment Form Submit (PATCH /api/fees/:id/status).
 * Sends: status, amount_paid, payment_date, receipt_no.
 */
async function handlePaymentSubmit(e) {
    e.preventDefault();

    const feeId        = document.getElementById("pay-fee-id-input").value;
    const amountPaidRaw = document.getElementById("pay-amount-paid-input").value;
    const paymentDate  = document.getElementById("pay-payment-date-input").value;
    const receiptNo    = (document.getElementById("pay-receipt-input").value || "").trim();
    const status       = document.getElementById("pay-status-input").value;

    const fee = allFeesRecords.find(f => f.fee_id === parseInt(feeId, 10));
    const submitBtn = document.getElementById("pay-submit-btn");

    if (amountPaidRaw === undefined || amountPaidRaw === null || amountPaidRaw === "") {
        showAlert("Please enter the total amount paid.", "error", "payment-modal-alert-container", 0);
        return;
    }

    const amountPaid = parseFloat(amountPaidRaw);
    if (isNaN(amountPaid) || amountPaid < 0) {
        showAlert("Amount Paid must be a non-negative number.", "error", "payment-modal-alert-container", 0);
        return;
    }

    if (fee && amountPaid > fee.amount_due) {
        showAlert(`Amount Paid (${formatCurrency(amountPaid)}) cannot exceed Amount Due (${formatCurrency(fee.amount_due)}).`, "error", "payment-modal-alert-container", 0);
        return;
    }

    setButtonLoading(submitBtn, "Updating...");

    try {
        const body = {
            amount_paid: amountPaid
        };

        if (paymentDate) body.payment_date = paymentDate;
        if (receiptNo)   body.receipt_no = receiptNo;
        if (status)      body.status = status;

        const res = await api.patch(`/fees/${feeId}/status`, body);

        if (!res.ok) {
            if (res.status === 409) {
                showAlert("Receipt number already exists. Please provide a unique receipt number.", "error", "payment-modal-alert-container", 0);
            } else {
                showAlert(api.getErrorMessage(res), "error", "payment-modal-alert-container", 0);
            }
            resetButton(submitBtn);
            return;
        }

        showAlert(
            res.data?.message || "Payment status updated successfully!",
            "success"
        );
        resetButton(submitBtn);

        if (paymentBsModal) paymentBsModal.hide();
        await loadFees();
    } catch {
        showAlert("An unexpected error occurred while updating payment status.", "error", "payment-modal-alert-container", 0);
        resetButton(submitBtn);
    }
}

/**
 * Escape special HTML characters in a string to prevent XSS.
 * @param {*} str
 * @returns {string}
 */
function escapeHtml(str) {
    if (str === null || str === undefined) return "";
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}
