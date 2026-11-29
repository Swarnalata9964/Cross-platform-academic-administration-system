/**
 * Academic Administration System
 * Admin Attendance Management Script (Phase 18.3.3 / Read-Only Oversight)
 */

let allAttendanceRecords = [];
let allEnrollments = [];
let allStudents = [];

document.addEventListener("DOMContentLoaded", async () => {
    // 1. Guard Page — requires ADMIN role
    const currentUser = await auth.guardPage(["ADMIN"]);
    if (!currentUser) return;

    // Display user email in sidebar
    const emailEl = document.getElementById("user-display-email");
    if (emailEl) emailEl.textContent = currentUser.email;

    // Attach Event Listeners for Filters
    document.getElementById("attendance-search-input")?.addEventListener("input", applyFilters);
    document.getElementById("attendance-enrollment-filter")?.addEventListener("change", applyFilters);
    document.getElementById("attendance-student-filter")?.addEventListener("change", applyFilters);
    document.getElementById("attendance-status-filter")?.addEventListener("change", applyFilters);
    document.getElementById("attendance-date-filter")?.addEventListener("change", applyFilters);

    // Initial Parallel Fetch for Dependencies
    await Promise.all([
        loadEnrollmentsDropdown(),
        loadStudentsDropdown()
    ]);

    await loadAttendance();
});

/**
 * Fetch enrollments list from API and populate filter dropdown
 */
async function loadEnrollmentsDropdown() {
    try {
        const res = await api.get("/enrollments");
        if (res.ok && res.data) {
            allEnrollments = res.data.enrollments || res.data.data || [];

            // Populate Filter dropdown
            const filterSelect = document.getElementById("attendance-enrollment-filter");
            if (filterSelect) {
                filterSelect.innerHTML = '<option value="">All Enrollments</option>';
                allEnrollments.forEach(e => {
                    const stName = e.student_name || `${e.student_first_name || ''} ${e.student_last_name || ''}`.trim();
                    const subLabel = e.subject_code ? `${e.subject_code}` : (e.subject_name || `Subject #${e.assignment_id}`);
                    const opt = document.createElement("option");
                    opt.value = e.enrollment_id;
                    opt.textContent = `${stName} (${e.student_usn || 'No USN'}) - ${subLabel}`;
                    filterSelect.appendChild(opt);
                });
            }
        }
    } catch {
        console.error("Failed to load enrollment dependencies");
    }
}

/**
 * Fetch students list from API and populate filter dropdown
 */
async function loadStudentsDropdown() {
    try {
        const res = await api.get("/students");
        if (res.ok && res.data) {
            allStudents = res.data.students || res.data.data || [];

            // Populate Filter dropdown
            const filterSelect = document.getElementById("attendance-student-filter");
            if (filterSelect) {
                filterSelect.innerHTML = '<option value="">All Students</option>';
                allStudents.forEach(s => {
                    const fullName = s.first_name ? `${s.first_name} ${s.last_name || ''}`.trim() : `Student #${s.student_id}`;
                    const opt = document.createElement("option");
                    opt.value = s.student_id;
                    opt.textContent = s.usn ? `${s.usn} - ${fullName}` : fullName;
                    filterSelect.appendChild(opt);
                });
            }
        }
    } catch {
        console.error("Failed to load student dependencies");
    }
}

/**
 * Fetch all attendance records from API (Administrative read-only oversight)
 */
async function loadAttendance() {
    showLoading("attendance-table-container");
    try {
        const res = await api.get("/attendance");
        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error");
            showEmptyState("attendance-table-container", "Failed to load attendance records.");
            return;
        }

        allAttendanceRecords = res.data?.attendance || res.data?.data || [];
        applyFilters();
    } catch {
        showAlert("An unexpected error occurred while fetching attendance.", "error");
        showEmptyState("attendance-table-container", "Error loading attendance data.");
    }
}

/**
 * Apply search, enrollment, student, status, and date filters
 */
function applyFilters() {
    const search = (document.getElementById("attendance-search-input")?.value || "").trim().toLowerCase();
    const enrollmentId = document.getElementById("attendance-enrollment-filter")?.value || "";
    const studentId = document.getElementById("attendance-student-filter")?.value || "";
    const status = document.getElementById("attendance-status-filter")?.value || "";
    const date = document.getElementById("attendance-date-filter")?.value || "";

    const filtered = allAttendanceRecords.filter(a => {
        const stName = a.student_name || `${a.student_first_name || ''} ${a.student_last_name || ''}`.trim();
        const matchesSearch = !search ||
            stName.toLowerCase().includes(search) ||
            (a.student_usn && a.student_usn.toLowerCase().includes(search)) ||
            (a.subject_name && a.subject_name.toLowerCase().includes(search)) ||
            (a.subject_code && a.subject_code.toLowerCase().includes(search)) ||
            (a.remarks && a.remarks.toLowerCase().includes(search));

        const matchesEnrollment = !enrollmentId || String(a.enrollment_id) === String(enrollmentId);
        const matchesStudent = !studentId || String(a.student_id) === String(studentId);
        const matchesStatus = !status || a.status === status;
        const matchesDate = !date || a.attendance_date === date;

        return matchesSearch && matchesEnrollment && matchesStudent && matchesStatus && matchesDate;
    });

    renderAttendanceTable(filtered);
}

/**
 * Render Attendance Data Table (Read-Only)
 */
function renderAttendanceTable(attendanceList) {
    const columns = [
        { key: "attendance_id", label: "ID" },
        {
            key: "student_name",
            label: "Student",
            render: (val, row) => {
                const name = val || `${row.student_first_name || ''} ${row.student_last_name || ''}`.trim() || `Student #${row.student_id}`;
                return row.student_usn ? `${name} (${row.student_usn})` : name;
            }
        },
        {
            key: "subject_name",
            label: "Subject",
            render: (val, row) => row.subject_code ? `${val} (${row.subject_code})` : (val || `Subject #${row.subject_id || ''}`)
        },
        { key: "section", label: "Section", render: (val) => val || "—" },
        { key: "attendance_date", label: "Attendance Date" },
        {
            key: "status",
            label: "Status",
            render: (val) => {
                if (val === "PRESENT") return '<span class="ams-badge ams-badge-active">PRESENT</span>';
                if (val === "ABSENT") return '<span class="ams-badge ams-badge-inactive">ABSENT</span>';
                if (val === "LATE") return '<span class="badge bg-warning text-dark">LATE</span>';
                return setBadge(val);
            }
        },
        { key: "remarks", label: "Remarks", render: (val) => val ? val : '<span class="text-muted">—</span>' }
    ];

    renderTable("attendance-table-container", columns, attendanceList);
}
