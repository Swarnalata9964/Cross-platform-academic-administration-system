/**
 * Academic Administration System
 * Admin Enrollment Management Script (Phase 18.3.2 / Read-Only Oversight)
 */

let allEnrollments = [];
let allStudents = [];
let allAssignments = [];

document.addEventListener("DOMContentLoaded", async () => {
    // 1. Guard Page — requires ADMIN role
    const currentUser = await auth.guardPage(["ADMIN"]);
    if (!currentUser) return;

    // Display user email in sidebar
    const emailEl = document.getElementById("user-display-email");
    if (emailEl) emailEl.textContent = currentUser.email;

    // Attach Event Listeners for Filters
    document.getElementById("enrollment-search-input")?.addEventListener("input", applyFilters);
    document.getElementById("enrollment-student-filter")?.addEventListener("change", applyFilters);
    document.getElementById("enrollment-assignment-filter")?.addEventListener("change", applyFilters);
    document.getElementById("enrollment-status-filter")?.addEventListener("change", applyFilters);

    // Initial Parallel Data Fetch for Master Dependencies & Enrollments
    await Promise.all([
        loadStudentsDropdown(),
        loadAssignmentsDropdown()
    ]);
    await loadEnrollments();
});

/**
 * Fetch students list from API and populate filter dropdown
 */
async function loadStudentsDropdown() {
    try {
        const res = await api.get("/students");
        if (res.ok && res.data) {
            allStudents = res.data.students || res.data.data || [];

            // Populate Filter dropdown
            const filterSelect = document.getElementById("enrollment-student-filter");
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
 * Fetch faculty-subject assignments list from API and populate filter dropdown
 */
async function loadAssignmentsDropdown() {
    try {
        const res = await api.get("/faculty-subjects");
        if (res.ok && res.data) {
            allAssignments = res.data.assignments || res.data.data || [];

            // Populate Filter dropdown
            const filterSelect = document.getElementById("enrollment-assignment-filter");
            if (filterSelect) {
                filterSelect.innerHTML = '<option value="">All Assignments</option>';
                allAssignments.forEach(a => {
                    const facName = a.faculty_name || `${a.faculty_first_name || ''} ${a.faculty_last_name || ''}`.trim();
                    const subLabel = a.subject_code ? `${a.subject_code} - ${a.subject_name}` : a.subject_name;
                    const opt = document.createElement("option");
                    opt.value = a.assignment_id;
                    opt.textContent = `${subLabel} (Faculty: ${facName}, Sec: ${a.section || 'N/A'}, Term: ${a.academic_year || 'N/A'})`;
                    filterSelect.appendChild(opt);
                });
            }
        }
    } catch {
        console.error("Failed to load assignment dependencies");
    }
}

/**
 * Fetch all enrollments from API (Administrative read-only oversight)
 */
async function loadEnrollments() {
    showLoading("enrollments-table-container");
    try {
        const res = await api.get("/enrollments");
        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error");
            showEmptyState("enrollments-table-container", "Failed to load enrollment records.");
            return;
        }

        allEnrollments = res.data?.enrollments || res.data?.data || [];
        applyFilters();
    } catch {
        showAlert("An unexpected error occurred while fetching enrollments.", "error");
        showEmptyState("enrollments-table-container", "Error loading enrollment data.");
    }
}

/**
 * Apply search, student, assignment, and status filters
 */
function applyFilters() {
    const search = (document.getElementById("enrollment-search-input")?.value || "").trim().toLowerCase();
    const studentId = document.getElementById("enrollment-student-filter")?.value || "";
    const assignmentId = document.getElementById("enrollment-assignment-filter")?.value || "";
    const status = document.getElementById("enrollment-status-filter")?.value || "";

    const filtered = allEnrollments.filter(e => {
        const stName = e.student_name || `${e.student_first_name || ''} ${e.student_last_name || ''}`.trim();
        const matchesSearch = !search ||
            stName.toLowerCase().includes(search) ||
            (e.student_usn && e.student_usn.toLowerCase().includes(search)) ||
            (e.subject_name && e.subject_name.toLowerCase().includes(search)) ||
            (e.subject_code && e.subject_code.toLowerCase().includes(search)) ||
            (e.faculty_name && e.faculty_name.toLowerCase().includes(search));

        const matchesStudent = !studentId || String(e.student_id) === String(studentId);
        const matchesAssignment = !assignmentId || String(e.assignment_id) === String(assignmentId);
        const matchesStatus = !status || e.status === status;

        return matchesSearch && matchesStudent && matchesAssignment && matchesStatus;
    });

    renderEnrollmentsTable(filtered);
}

/**
 * Render Enrollments Data Table (Read-Only)
 */
function renderEnrollmentsTable(enrollmentsList) {
    const columns = [
        { key: "enrollment_id", label: "ID" },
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
            render: (val, row) => row.subject_code ? `${val} (${row.subject_code})` : (val || `Subject #${row.subject_id}`)
        },
        {
            key: "faculty_name",
            label: "Faculty",
            render: (val) => val || "N/A"
        },
        { key: "academic_year", label: "Academic Year" },
        { key: "section", label: "Section" },
        { key: "enrolled_on", label: "Enrolled On" },
        {
            key: "status",
            label: "Status",
            render: (val) => setBadge(val)
        }
    ];

    renderTable("enrollments-table-container", columns, enrollmentsList);
}
