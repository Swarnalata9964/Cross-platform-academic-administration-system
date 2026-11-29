/**
 * Faculty Bulk Results — frontend/js/faculty/results.js
 *
 * Implements bulk result submission via POST /api/results/bulk.
 * Resubmission via PUT /api/results/resubmit/:id.
 * Submission history from GET /api/results/submissions.
 * Individual result entry (old modal) is REMOVED from the primary workflow.
 */

'use strict';

// ─── State ────────────────────────────────────────────────────────────────────
const state = {
    facultyId: null,
    currentUser: null,
    assignments: [],
    examinations: [],
    enrollments: [],
    submissions: [],
    currentExam: null,       // { exam_id, assignment_id, max_marks, exam_type, exam_date }
    marksData: {},            // { enrollment_id: { marks, grade, is_absent, remarks } }
    activeSubmissionId: null, // for resubmit flow
    activeSubmissionItems: [],
    editMode: false,          // false = new, true = resubmit
};

// ─── DOM Helpers ──────────────────────────────────────────────────────────────
function el(id) { return document.getElementById(id); }

function showAlert(msg, type = 'danger') {
    const container = el('alert-container');
    if (!container) return;
    container.innerHTML = `<div class="alert alert-${type} alert-dismissible fade show" role="alert">
        ${escapeHtml(msg)}
        <button type="button" class="btn-close" data-bs-dismiss="alert" aria-label="Close"></button>
    </div>`;
}

function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function formatDate(str) {
    if (!str) return '—';
    const d = new Date(str);
    if (isNaN(d.getTime())) return str;
    return d.toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: '2-digit' });
}

/**
 * Authoritative Grade Calculation Scale per Institutional Policy:
 * - O  (Outstanding): Marks >= 90%
 * - A+ (Excellent):   Marks 80% to 89%
 * - A  (Very Good):   Marks 70% to 79%
 * - B+ (Good):        Marks 60% to 69%
 * - B  (Above Avg):   Marks 55% to 59%
 * - C  (Pass):        Marks 50% to 54%
 * - F  (Fail):        Marks < 50%
 * - F  (Absent):      When isAbsent is true
 */
function calculateGrade(marks, maxMarks, isAbsent = false) {
    if (isAbsent) return 'F';
    if (marks === '' || marks === null || marks === undefined || isNaN(marks)) return '';
    const m = parseFloat(marks);
    if (m < 0) return '';
    const max = parseFloat(maxMarks);
    if (!max || isNaN(max) || max <= 0) return '';
    
    // Calculate percentage (scale to 100)
    const pct = (m / max) * 100;
    
    if (pct >= 90) return 'O';
    if (pct >= 80) return 'A+';
    if (pct >= 70) return 'A';
    if (pct >= 60) return 'B+';
    if (pct >= 55) return 'B';
    if (pct >= 50) return 'C';
    return 'F';
}

function formatDateTime(str) {
    if (!str) return '—';
    const d = new Date(str);
    if (isNaN(d.getTime())) return str;
    return d.toLocaleString('en-IN', { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function statusBadge(status) {
    const map = {
        PENDING_APPROVAL: { cls: 'status-badge-pending', label: '⏳ Pending Approval' },
        APPROVED:         { cls: 'status-badge-approved', label: '✅ Approved' },
        REJECTED:         { cls: 'status-badge-rejected', label: '❌ Rejected' },
    };
    const s = map[status] || { cls: 'bg-secondary text-white', label: escapeHtml(status) };
    return `<span class="badge px-2 py-1 ${s.cls}">${s.label}</span>`;
}

// ─── Init ─────────────────────────────────────────────────────────────────────
async function init() {
    try {
        state.currentUser = await auth.guardPage(['FACULTY']);
        if (!state.currentUser) return;

        const emailEl = el('user-display-email');
        if (emailEl) emailEl.textContent = state.currentUser.email || 'Faculty Member';

        await resolveFacultyId();
        await Promise.all([loadAssignments(), loadSubmissions()]);
        bindEvents();
    } catch (err) {
        showAlert('Failed to initialise: ' + (err.message || err));
    }
}

async function resolveFacultyId() {
    const res = await api.get('/faculty');
    if (!res.ok) throw new Error('Could not load faculty profiles.');
    const profiles = res.data && res.data.faculty;
    if (!Array.isArray(profiles)) throw new Error('Unexpected faculty response.');
    const profile = profiles.find(f => f.user_id === state.currentUser.user_id);
    if (!profile) throw new Error('No faculty profile linked to your account.');
    state.facultyId = profile.faculty_id;
}

// ─── Load Assignments ─────────────────────────────────────────────────────────
async function loadAssignments() {
    const sel = el('res-assignment-select');
    sel.innerHTML = '<option value="">— Loading… —</option>';

    const res = await api.get('/faculty-subjects?faculty_id=' + state.facultyId);
    if (!res.ok) {
        showAlert('Could not load subject assignments.');
        sel.innerHTML = '<option value="">— Select Subject —</option>';
        return;
    }
    state.assignments = res.data.assignments || [];
    sel.innerHTML = '<option value="">— Select Subject —</option>';
    state.assignments.forEach(a => {
        const opt = document.createElement('option');
        opt.value = a.assignment_id;
        opt.textContent = `${a.subject_code} — ${a.subject_name} (${a.academic_year}, Sec ${a.section})`;
        sel.appendChild(opt);
    });
}

// ─── Load Examinations for selected assignment ────────────────────────────────
async function loadExaminations(assignmentId) {
    const examSel = el('res-exam-select');
    examSel.innerHTML = '<option value="">— Loading exams… —</option>';
    examSel.disabled = true;
    el('load-marks-btn').disabled = true;

    if (!assignmentId) {
        examSel.innerHTML = '<option value="">— Select Subject First —</option>';
        return;
    }

    const res = await api.get('/examinations?assignment_id=' + assignmentId);
    if (!res.ok) {
        showAlert('Could not load examinations.');
        examSel.innerHTML = '<option value="">— No exams found —</option>';
        return;
    }
    state.examinations = res.data.examinations || [];
    examSel.innerHTML = '<option value="">— Select Examination —</option>';
    state.examinations.forEach(e => {
        const opt = document.createElement('option');
        opt.value = e.exam_id;
        opt.textContent = `${e.exam_type} — ${formatDate(e.exam_date)} (Max: ${e.max_marks})`;
        examSel.appendChild(opt);
    });
    examSel.disabled = false;
}

// ─── Load Submissions (history) ───────────────────────────────────────────────
async function loadSubmissions() {
    el('submissions-history-container').innerHTML =
        '<div class="p-4 text-muted text-center">Loading submissions…</div>';

    try {
        const res = await api.get('/results/submissions');
        if (!res.ok) {
            el('submissions-history-container').innerHTML =
                '<div class="p-4 text-danger text-center">Could not load submission history.</div>';
            updateStatCards();
            return;
        }
        state.submissions = res.data.submissions || [];
        updateStatCards();
        renderSubmissionsHistory();
    } catch (err) {
        console.error("loadSubmissions error:", err);
        updateStatCards();
    }
}

function updateStatCards() {
    const subs = state.submissions;
    el('stat-total-count').textContent = subs.length;
    el('stat-pending-count').textContent = subs.filter(s => s.status === 'PENDING_APPROVAL').length;
    el('stat-approved-count').textContent = subs.filter(s => s.status === 'APPROVED').length;
    el('stat-rejected-count').textContent = subs.filter(s => s.status === 'REJECTED').length;
    const subjects = new Set(subs.map(s => s.subject_code).filter(Boolean));
    el('stat-subjects-count').textContent = subjects.size;
    el('history-count-badge').textContent = subs.length + ' submissions';
}

function renderSubmissionsHistory() {
    const container = el('submissions-history-container');
    if (!state.submissions.length) {
        container.innerHTML = '<div class="p-4 text-muted text-center">No result submissions yet.</div>';
        return;
    }

    const rows = state.submissions.map((s, idx) => {
        const resubmitBtn = s.status === 'REJECTED'
            ? `<button class="btn btn-sm btn-warning ms-1" data-action="resubmit" data-id="${s.submission_id}" aria-label="Resubmit submission ${s.submission_id}">🔄 Resubmit</button>`
            : '';
        return `<tr class="sub-row" data-id="${s.submission_id}" tabindex="0" aria-label="View submission ${s.submission_id}">
            <td>${idx + 1}</td>
            <td>${escapeHtml(s.subject_code || '—')} — ${escapeHtml(s.subject_name || '—')}</td>
            <td>${escapeHtml(s.exam_type || '—')} (${formatDate(s.exam_date)})</td>
            <td>${formatDateTime(s.submitted_at)}</td>
            <td>${s.student_count != null ? s.student_count : '—'}</td>
            <td>${statusBadge(s.status)}</td>
            <td>
                <button class="btn btn-sm btn-outline-secondary" data-action="view" data-id="${s.submission_id}" aria-label="View submission ${s.submission_id}">👁 View</button>
                ${resubmitBtn}
            </td>
        </tr>`;
    }).join('');

    container.innerHTML = `<div class="table-responsive">
        <table class="table table-hover table-sm mb-0">
            <thead class="table-light">
                <tr>
                    <th>#</th><th>Subject</th><th>Exam</th>
                    <th>Submitted At</th><th>Students</th><th>Status</th><th>Actions</th>
                </tr>
            </thead>
            <tbody>${rows}</tbody>
        </table>
    </div>`;

    // Bind action buttons
    container.querySelectorAll('[data-action]').forEach(btn => {
        btn.addEventListener('click', e => {
            e.stopPropagation();
            const id = btn.dataset.id;
            if (btn.dataset.action === 'view') openSubmissionDetail(id, false);
            else if (btn.dataset.action === 'resubmit') openSubmissionDetail(id, true);
        });
    });
}

// ─── Open Submission Detail ───────────────────────────────────────────────────
async function openSubmissionDetail(submissionId, forResubmit) {
    el('detail-panel').style.display = 'block';
    el('detail-tbody').innerHTML = '<tr><td colspan="7" class="text-center text-muted">Loading…</td></tr>';
    el('resubmit-area').classList.add('d-none');
    el('detail-rejection-banner').classList.add('d-none');
    el('detail-status-banner').classList.add('d-none');

    const sub = state.submissions.find(s => String(s.submission_id) === String(submissionId));
    if (sub) {
        el('detail-panel-title').textContent =
            `📋 Submission — ${sub.subject_code || ''} ${sub.exam_type || ''} (${formatDate(sub.exam_date)})`;
    }

    const res = await api.get('/results/submissions/' + submissionId);
    if (!res.ok) {
        el('detail-tbody').innerHTML = '<tr><td colspan="7" class="text-danger text-center">Could not load submission details.</td></tr>';
        return;
    }
    const detail = res.data.submission;
    state.activeSubmissionId = submissionId;
    state.activeSubmissionItems = detail.items || [];

    // Status banner
    const statusBannerEl = el('detail-status-banner');
    statusBannerEl.classList.remove('d-none');
    if (detail.status === 'REJECTED') {
        const rejEl = el('detail-rejection-banner');
        rejEl.classList.remove('d-none');
        rejEl.innerHTML = `<strong>❌ Rejected</strong> — ${escapeHtml(detail.rejection_reason || 'No reason provided.')}`;
        statusBannerEl.classList.add('d-none');
    } else if (detail.status === 'PENDING_APPROVAL') {
        statusBannerEl.className = 'alert alert-warning';
        statusBannerEl.innerHTML = '<strong>⏳ Pending Approval</strong> — Awaiting Admin review.';
    } else if (detail.status === 'APPROVED') {
        statusBannerEl.className = 'alert alert-success';
        statusBannerEl.innerHTML = '<strong>✅ Approved</strong> — Results published to students.';
    }

    // Read-only table
    el('detail-tbody').innerHTML = (detail.items || []).map((item, i) =>
        `<tr>
            <td>${i + 1}</td>
            <td>${escapeHtml(item.student_name || (item.student_first_name + ' ' + item.student_last_name))}</td>
            <td><code>${escapeHtml(item.usn || item.student_usn || '—')}</code></td>
            <td>${item.is_absent ? '—' : (item.marks != null ? item.marks : '—')}</td>
            <td>${escapeHtml(item.grade || '—')}</td>
            <td>${item.is_absent ? '<span class="badge bg-danger">Yes</span>' : '<span class="badge bg-secondary">No</span>'}</td>
            <td>${escapeHtml(item.remarks || '—')}</td>
        </tr>`
    ).join('') || '<tr><td colspan="7" class="text-muted text-center">No items.</td></tr>';

    // Show resubmit area if requested and status is REJECTED
    if (forResubmit && detail.status === 'REJECTED') {
        el('resubmit-area').classList.remove('d-none');
        const maxM = sub ? sub.max_marks : null;
        el('resubmit-max-marks-label').textContent = maxM != null ? `(max: ${maxM})` : '';
        renderResubmitTable(detail.items || [], maxM);
    }

    el('detail-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderResubmitTable(items, maxMarks) {
    const tbody = el('resubmit-tbody');
    tbody.innerHTML = '';

    items.forEach((item, idx) => {
        const eid = item.enrollment_id;
        const name = escapeHtml(item.student_name || (item.student_first_name + ' ' + item.student_last_name));
        const usn = escapeHtml(item.usn || item.student_usn || '—');
        const prevMarks = item.is_absent ? '' : (item.marks != null ? item.marks : '');
        const prevGrade = item.is_absent ? 'F' : (item.grade || (prevMarks !== '' ? calculateGrade(prevMarks, maxMarks) : ''));
        const prevAbsent = item.is_absent ? 'checked' : '';
        const prevRemarks = item.remarks || '';

        const tr = document.createElement('tr');
        tr.dataset.enrollmentId = eid;
        tr.innerHTML = `
            <td>${idx + 1}</td>
            <td>${name}</td>
            <td><code>${usn}</code></td>
            <td><input type="number" class="form-control form-control-sm marks-input resubmit-marks" data-eid="${eid}"
                value="${escapeHtml(String(prevMarks))}" min="0" max="${maxMarks != null ? maxMarks : 9999}" step="0.01"
                placeholder="0.00" aria-label="Marks for ${name}"></td>
            <td><input type="text" class="form-control form-control-sm grade-input resubmit-grade" data-eid="${eid}"
                value="${escapeHtml(prevGrade)}" maxlength="5" readonly aria-label="Grade for ${name}"></td>
            <td class="text-center"><input type="checkbox" class="form-check-input absent-check resubmit-absent" data-eid="${eid}"
                ${prevAbsent} aria-label="Mark ${name} absent"></td>
            <td><input type="text" class="form-control form-control-sm resubmit-remarks" data-eid="${eid}"
                value="${escapeHtml(prevRemarks)}" maxlength="255" placeholder="Optional"></td>`;
        tbody.appendChild(tr);

        // Bind events for automatic grade calculation & absent handling
        const absentChk = tr.querySelector('.resubmit-absent');
        const marksInp = tr.querySelector('.resubmit-marks');
        const gradeInp = tr.querySelector('.resubmit-grade');

        function updateResubmitRowGrade() {
            if (absentChk.checked) {
                marksInp.disabled = true;
                marksInp.value = '';
                gradeInp.value = 'F';
            } else {
                marksInp.disabled = false;
                const m = marksInp.value.trim();
                gradeInp.value = m !== '' ? calculateGrade(m, maxMarks, false) : '';
            }
        }

        absentChk.addEventListener('change', updateResubmitRowGrade);
        marksInp.addEventListener('input', updateResubmitRowGrade);

        if (item.is_absent) {
            marksInp.disabled = true;
        }
    });
}

function collectResubmitItems(maxMarks) {
    const rows = el('resubmit-tbody').querySelectorAll('tr');
    const items = [];
    let error = null;

    rows.forEach(tr => {
        const eid = parseInt(tr.dataset.enrollmentId, 10);
        const marksInp = tr.querySelector('.resubmit-marks');
        const gradeInp = tr.querySelector('.resubmit-grade');
        const absentChk = tr.querySelector('.resubmit-absent');
        const remarksInp = tr.querySelector('.resubmit-remarks');

        const isAbsent = absentChk.checked;
        const grade = gradeInp.value.trim();
        const remarks = remarksInp.value.trim();

        if (!grade) { error = error || 'Grade is required for all students.'; }

        let marks = null;
        if (!isAbsent) {
            const rawMarks = marksInp.value.trim();
            if (rawMarks === '') { error = error || 'Marks are required for non-absent students.'; }
            else {
                marks = parseFloat(rawMarks);
                if (isNaN(marks) || marks < 0) { error = error || 'Marks must be a non-negative number.'; }
                else if (maxMarks != null && marks > parseFloat(maxMarks)) {
                    error = error || `Marks cannot exceed maximum (${maxMarks}).`;
                }
            }
        }

        items.push({ enrollment_id: eid, marks, grade, is_absent: isAbsent, remarks: remarks || undefined });
    });

    return { items, error };
}

// ─── Load Marks Entry Panel ───────────────────────────────────────────────────
async function loadMarksEntry() {
    const assignmentId = el('res-assignment-select').value;
    const examId = el('res-exam-select').value;

    if (!assignmentId || !examId) {
        showAlert('Please select both a subject and an examination.');
        return;
    }

    state.currentExam = state.examinations.find(e => String(e.exam_id) === String(examId)) || null;
    const maxMarks = state.currentExam ? state.currentExam.max_marks : null;

    el('submit-panel').style.display = 'block';
    el('marks-tbody').innerHTML = '<tr><td colspan="7" class="text-center text-muted">Loading students…</td></tr>';
    el('submit-panel-title').textContent = state.currentExam
        ? `📝 Enter Marks — ${state.currentExam.exam_type} (${formatDate(state.currentExam.exam_date)})`
        : '📝 Enter Marks';
    el('submit-panel-info').textContent = maxMarks != null ? `Max marks: ${maxMarks}` : '';
    el('max-marks-label').textContent = maxMarks != null ? `(max: ${maxMarks})` : '';
    el('marks-validation-msg').textContent = '';

    const res = await api.get('/enrollments?assignment_id=' + assignmentId + '&status=ACTIVE');
    if (!res.ok) {
        showAlert('Could not load enrolled students: ' + ((res.data && res.data.message) || res.status));
        el('submit-panel').style.display = 'none';
        return;
    }

    state.enrollments = res.data.enrollments || [];
    if (!state.enrollments.length) {
        el('marks-tbody').innerHTML = '<tr><td colspan="7" class="text-muted text-center">No active students enrolled.</td></tr>';
        return;
    }

    state.marksData = {};
    renderMarksTable(maxMarks);
    el('submit-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderMarksTable(maxMarks) {
    const tbody = el('marks-tbody');
    tbody.innerHTML = '';

    state.enrollments.forEach((enr, idx) => {
        const eid = enr.enrollment_id;
        const name = escapeHtml(enr.student_name || (enr.student_first_name + ' ' + enr.student_last_name));
        const usn = escapeHtml(enr.student_usn || '—');

        const tr = document.createElement('tr');
        tr.dataset.enrollmentId = eid;
        tr.innerHTML = `
            <td>${idx + 1}</td>
            <td>${name}</td>
            <td><code>${usn}</code></td>
            <td><input type="number" class="form-control form-control-sm marks-input entry-marks" data-eid="${eid}"
                min="0" max="${maxMarks != null ? maxMarks : 9999}" step="0.01" placeholder="0.00"
                aria-label="Marks for ${name}"></td>
            <td><input type="text" class="form-control form-control-sm grade-input entry-grade" data-eid="${eid}"
                maxlength="5" placeholder="—" readonly aria-label="Grade for ${name}"></td>
            <td class="text-center"><input type="checkbox" class="form-check-input absent-check entry-absent" data-eid="${eid}"
                aria-label="Mark ${name} absent"></td>
            <td><input type="text" class="form-control form-control-sm entry-remarks" data-eid="${eid}"
                maxlength="255" placeholder="Optional"></td>`;
        tbody.appendChild(tr);

        // Bind events for automatic grade calculation & absent handling
        const absentChk = tr.querySelector('.entry-absent');
        const marksInp = tr.querySelector('.entry-marks');
        const gradeInp = tr.querySelector('.entry-grade');

        function updateRowGrade() {
            if (absentChk.checked) {
                marksInp.disabled = true;
                marksInp.value = '';
                gradeInp.value = 'F';
            } else {
                marksInp.disabled = false;
                const m = marksInp.value.trim();
                gradeInp.value = m !== '' ? calculateGrade(m, maxMarks, false) : '';
            }
        }

        absentChk.addEventListener('change', updateRowGrade);
        marksInp.addEventListener('input', updateRowGrade);
    });
}

function collectMarksItems(maxMarks) {
    const rows = el('marks-tbody').querySelectorAll('tr');
    const items = [];
    let error = null;

    rows.forEach(tr => {
        const eid = parseInt(tr.dataset.enrollmentId, 10);
        const marksInp = tr.querySelector('.entry-marks');
        const gradeInp = tr.querySelector('.entry-grade');
        const absentChk = tr.querySelector('.entry-absent');
        const remarksInp = tr.querySelector('.entry-remarks');

        const isAbsent = absentChk.checked;
        const grade = gradeInp.value.trim();
        const remarks = remarksInp.value.trim();

        if (!grade) { error = error || 'Grade is required for all students (even if absent).'; }

        let marks = null;
        if (!isAbsent) {
            const rawMarks = marksInp.value.trim();
            if (rawMarks === '') { error = error || 'Marks are required for non-absent students.'; }
            else {
                marks = parseFloat(rawMarks);
                if (isNaN(marks) || marks < 0) { error = error || 'Marks must be a non-negative number.'; }
                else if (maxMarks != null && marks > parseFloat(maxMarks)) {
                    error = error || `Marks cannot exceed maximum (${maxMarks}).`;
                }
            }
        }

        items.push({ enrollment_id: eid, marks, grade, is_absent: isAbsent, remarks: remarks || undefined });
    });

    return { items, error };
}

// ─── Submit Bulk Results ──────────────────────────────────────────────────────
async function handleBulkSubmit() {
    const examId = el('res-exam-select').value;
    if (!examId || !state.currentExam) {
        showAlert('No examination selected.');
        return;
    }

    const maxMarks = state.currentExam.max_marks;
    const { items, error } = collectMarksItems(maxMarks);
    if (error) {
        el('marks-validation-msg').textContent = error;
        return;
    }
    el('marks-validation-msg').textContent = '';

    const btn = el('submit-results-btn');
    btn.disabled = true;
    btn.textContent = '⏳ Submitting…';

    const res = await api.post('/results/bulk', {
        exam_id: parseInt(examId, 10),
        items,
    });

    btn.textContent = '📤 Submit Results for Approval';
    btn.disabled = false;

    if (res.ok) {
        showAlert('Results submitted successfully! Status: PENDING_APPROVAL.', 'success');
        el('submit-panel').style.display = 'none';
        state.marksData = {};
        await loadSubmissions();
    } else if (res.status === 409) {
        showAlert(
            'A pending submission already exists for this examination. ' +
            'View it in the history below and wait for Admin review, or resubmit after rejection.',
            'warning'
        );
    } else {
        showAlert('Submission failed: ' + ((res.data && res.data.message) || res.status));
    }
}

// ─── Resubmit ─────────────────────────────────────────────────────────────────
async function handleResubmit() {
    const sub = state.submissions.find(s => String(s.submission_id) === String(state.activeSubmissionId));
    const maxMarks = sub ? sub.max_marks : null;

    const { items, error } = collectResubmitItems(maxMarks);
    if (error) {
        el('resubmit-validation-msg').textContent = error;
        return;
    }
    el('resubmit-validation-msg').textContent = '';

    const btn = el('confirm-resubmit-btn');
    btn.disabled = true;
    btn.textContent = '⏳ Submitting…';

    const res = await api.put('/results/resubmit/' + state.activeSubmissionId, { items });

    btn.textContent = '🔄 Confirm Resubmission';
    btn.disabled = false;

    if (res.ok) {
        showAlert('Resubmission successful! New status: PENDING_APPROVAL.', 'success');
        el('detail-panel').style.display = 'none';
        state.activeSubmissionId = null;
        state.activeSubmissionItems = [];
        await loadSubmissions();
    } else {
        showAlert('Resubmission failed: ' + ((res.data && res.data.message) || res.status));
    }
}

// ─── Event Bindings ───────────────────────────────────────────────────────────
function bindEvents() {
    el('res-assignment-select').addEventListener('change', async e => {
        const aid = e.target.value;
        el('submit-panel').style.display = 'none';
        hideDetail();
        if (aid) {
            await loadExaminations(aid);
        } else {
            el('res-exam-select').innerHTML = '<option value="">— Select Subject First —</option>';
            el('res-exam-select').disabled = true;
            el('load-marks-btn').disabled = true;
        }
    });

    el('res-exam-select').addEventListener('change', e => {
        el('load-marks-btn').disabled = !e.target.value;
        el('submit-panel').style.display = 'none';
    });

    el('load-marks-btn').addEventListener('click', () => {
        loadMarksEntry();
    });

    el('submit-results-btn').addEventListener('click', () => {
        handleBulkSubmit();
    });

    el('confirm-resubmit-btn').addEventListener('click', () => {
        handleResubmit();
    });

    el('close-detail-btn').addEventListener('click', () => {
        hideDetail();
    });
}

function hideDetail() {
    el('detail-panel').style.display = 'none';
    state.activeSubmissionId = null;
    state.activeSubmissionItems = [];
}

// ─── Boot ─────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', init);
