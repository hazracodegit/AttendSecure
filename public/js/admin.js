const adminSocket = io();

const adminProfileView = document.getElementById('adminProfileView');
const adminProfileEdit = document.getElementById('adminProfileEdit');
const adminShowProfile = document.getElementById('adminShowProfile');
const adminEditProfile = document.getElementById('adminEditProfile');
const adminExportProfile = document.getElementById('adminExportProfile');
const adminProfileFormEl = document.getElementById('adminProfileForm');
const departmentFormEl = document.getElementById('departmentForm');
const studentFormEl = document.getElementById('studentForm');
const facultyFormEl = document.getElementById('facultyForm');
const adminSettingsFormEl = document.getElementById('adminSettingsForm');
const adminSettingsRefresh = document.getElementById('adminSettingsRefresh');
const adminStudentExportForm = document.getElementById('adminStudentExportForm');
const adminStudentCsv = document.getElementById('adminStudentCsv');
const adminStudentExcel = document.getElementById('adminStudentExcel');
const adminStudentPdf = document.getElementById('adminStudentPdf');
const adminExportDepartment = document.getElementById('adminExportDepartment');
const adminExportSection = document.getElementById('adminExportSection');
const adminExportYear = document.getElementById('adminExportYear');
const adminExportSummary = document.getElementById('adminExportSummary');
const mStudents = document.getElementById('mStudents');
const mFaculty = document.getElementById('mFaculty');
const mDepartments = document.getElementById('mDepartments');
const mSubjects = document.getElementById('mSubjects');
const mSessions = document.getElementById('mSessions');
const mTodayAttendance = document.getElementById('mTodayAttendance');
const mMonthlyAttendance = document.getElementById('mMonthlyAttendance');
const departmentRows = document.getElementById('departmentRows');
const notificationRows = document.getElementById('notificationRows');
const departmentSelect = document.getElementById('departmentSelect');
const sectionSelect = document.getElementById('sectionSelect');
const studentDepartmentSelect = studentFormEl?.querySelector('[name="department_id"]');
const adminProfile = document.getElementById('adminProfile');
const userBadge = document.getElementById('userBadge');
const manageDepartmentRows = document.getElementById('manageDepartmentRows');
const manageStudentRows = document.getElementById('manageStudentRows');
const manageFacultyRows = document.getElementById('manageFacultyRows');
const manageDepartmentSearch = document.getElementById('manageDepartmentSearch');
const manageDepartmentStatus = document.getElementById('manageDepartmentStatus');
const manageStudentSearch = document.getElementById('manageStudentSearch');
const manageStudentStatus = document.getElementById('manageStudentStatus');
const manageStudentDepartment = document.getElementById('manageStudentDepartment');
const manageStudentSection = document.getElementById('manageStudentSection');
const manageStudentYear = document.getElementById('manageStudentYear');
const manageStudentSemester = document.getElementById('manageStudentSemester');
const manageFacultySearch = document.getElementById('manageFacultySearch');
const manageFacultyStatus = document.getElementById('manageFacultyStatus');
const manageFacultyDepartment = document.getElementById('manageFacultyDepartment');
const manageDepartmentPage = document.getElementById('manageDepartmentPage');
const manageStudentPage = document.getElementById('manageStudentPage');
const manageFacultyPage = document.getElementById('manageFacultyPage');
const adminReportForm = document.getElementById('adminReportForm');
const adminReportRows = document.getElementById('adminReportRows');
const adminReportCsv = document.getElementById('adminReportCsv');
const adminReportDepartment = document.getElementById('adminReportDepartment');
const adminReportSubject = document.getElementById('adminReportSubject');
const adminReportFaculty = document.getElementById('adminReportFaculty');
const adminReportStudent = document.getElementById('adminReportStudent');
const adminAttendanceLogRows = document.getElementById('adminAttendanceLogRows');
const adminQrLogRows = document.getElementById('adminQrLogRows');
const adminLogsRefresh = document.getElementById('adminLogsRefresh');
const adminSubjectForm = document.getElementById('adminSubjectForm');
const adminSubjectDepartment = document.getElementById('adminSubjectDepartment');
const adminSubjectRows = document.getElementById('adminSubjectRows');
const adminAssignmentForm = document.getElementById('adminAssignmentForm');
const adminAssignmentFaculty = document.getElementById('adminAssignmentFaculty');
const adminAssignmentSubject = document.getElementById('adminAssignmentSubject');
const adminAssignmentSection = document.getElementById('adminAssignmentSection');
const adminAssignmentRows = document.getElementById('adminAssignmentRows');

let adminMaster = { departments: [], sections: [], subjects: [], faculty: [], students: [] };
let currentAdminProfile = {};
let currentAdminSettings = {};
let currentAdminStudents = [];
let currentAdminStudentFilters = {};
let currentAdminAssignments = [];
let departmentPager = { page: 1, pageSize: 8, total: 0 };
let studentPager = { page: 1, pageSize: 8, total: 0 };
let facultyPager = { page: 1, pageSize: 8, total: 0 };
let currentAdminReports = [];

function optionList(rows, labelFn) {
  return rows.map((row) => `<option value="${row.id}">${labelFn(row)}</option>`).join('');
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[char]));
}

function bindDepartmentOptionsFromStore(departments) {
  if (!Array.isArray(departments) || !departments.length) return;
  const activeDepartments = departments.filter((row) => Number(row.is_active ?? 1) === 1);
  const options = optionList(activeDepartments, (row) => `${row.code} - ${row.name}`);
  document.querySelectorAll('.departmentClone').forEach((select) => {
    const previous = select.value;
    select.innerHTML = options;
    if (activeDepartments.some((row) => String(row.id) === String(previous))) {
      select.value = previous;
    }
  });
  if (departmentSelect) {
    departmentSelect.innerHTML = options;
  }
}

function bindManagementFilterOptions(master) {
  const departments = master.departments || [];
  const sections = master.sections || [];
  const subjects = master.subjects || [];
  const years = [...new Set(sections.map((row) => row.year))].sort((a, b) => Number(a) - Number(b));
  const semesters = [...new Set(subjects.map((row) => row.semester))].sort((a, b) => Number(a) - Number(b));

  const departmentOptions = '<option value="">All departments</option>' + optionList(departments, (row) => `${row.code} - ${row.name}`);
  const sectionOptions = '<option value="">All sections</option>' + optionList(sections, (row) => `${row.department_name} Year ${row.year} ${row.name}`);
  const yearOptions = '<option value="">All years</option>' + years.map((year) => `<option value="${year}">Year ${year}</option>`).join('');
  const semesterOptions = '<option value="">All semesters</option>' + semesters.map((semester) => `<option value="${semester}">Semester ${semester}</option>`).join('');

  if (manageStudentDepartment) manageStudentDepartment.innerHTML = departmentOptions;
  if (manageFacultyDepartment) manageFacultyDepartment.innerHTML = departmentOptions;
  if (manageStudentSection) manageStudentSection.innerHTML = sectionOptions;
  if (manageStudentYear) manageStudentYear.innerHTML = yearOptions;
  if (manageStudentSemester) manageStudentSemester.innerHTML = semesterOptions;
  if (adminReportDepartment) adminReportDepartment.innerHTML = departmentOptions;
  if (adminReportSubject) adminReportSubject.innerHTML = '<option value="">All subjects</option>' + optionList(subjects, (row) => `${row.code} - ${row.name}`);
  if (adminReportFaculty) adminReportFaculty.innerHTML = '<option value="">All faculty</option>' + optionList(master.faculty || [], (row) => `${row.name} (${row.employee_code})`);
  if (adminReportStudent) adminReportStudent.innerHTML = '<option value="">All students</option>' + optionList(master.students || [], (row) => `${row.roll_no} - ${row.full_name}`);
  if (adminSubjectDepartment) adminSubjectDepartment.innerHTML = optionList(departments, (row) => `${row.code} - ${row.name}`);
  if (adminAssignmentFaculty) adminAssignmentFaculty.innerHTML = optionList(master.faculty || [], (row) => `${row.name} (${row.employee_code})`);
  if (adminAssignmentSubject) adminAssignmentSubject.innerHTML = optionList(subjects, (row) => `${row.code} - ${row.name} (${row.department_name})`);
  if (adminAssignmentSection) adminAssignmentSection.innerHTML = optionList(sections, (row) => `${row.department_name} Year ${row.year} ${row.name}`);
}

function renderAdminSubjects(subjects = []) {
  adminSubjectRows.innerHTML = subjects.length
    ? subjects.map((row) => `<tr>
        <td>${escapeHtml(row.code)} - ${escapeHtml(row.name)}</td>
        <td>${escapeHtml(row.department_name)}</td>
        <td>Semester ${escapeHtml(row.semester)}</td>
        <td>
          <div class="button-row">
            <button class="secondary" type="button" onclick="editSubject(${row.id})">Edit</button>
            <button class="secondary" type="button" onclick="deleteSubject(${row.id})">Delete</button>
          </div>
        </td>
      </tr>`).join('')
    : '<tr><td colspan="4">No subjects found.</td></tr>';
}

function renderAdminAssignments(assignments = []) {
  currentAdminAssignments = assignments;
  adminAssignmentRows.innerHTML = assignments.length
    ? assignments.map((row) => `<tr>
        <td>${escapeHtml(row.faculty_name)} (${escapeHtml(row.employee_code)})</td>
        <td>${escapeHtml(row.subject_code)} - ${escapeHtml(row.subject_name)}</td>
        <td>${escapeHtml(row.department_name)} Year ${escapeHtml(row.year)} ${escapeHtml(row.section_name)}</td>
        <td><button class="secondary" type="button" onclick="deleteAssignment(${row.id})">Remove</button></td>
      </tr>`).join('')
    : '<tr><td colspan="4">No faculty subject assignments found.</td></tr>';
}

async function loadAdminAssignments() {
  const { assignments } = await api('/api/admin/assignments');
  renderAdminAssignments(assignments || []);
}

function adminReportRowsForExport() {
  return [
    ['Label', 'Sessions', 'Expected Marks', 'Present', 'Absent', 'Attendance %'],
    ...currentAdminReports.map((row) => [
      row.label,
      row.total_sessions,
      row.expected_marks,
      row.present_marks,
      row.absent_marks,
      row.attendance_percentage ?? 0
    ])
  ];
}

function renderAdminReports(rows) {
  currentAdminReports = rows || [];
  adminReportRows.innerHTML = currentAdminReports.length
    ? currentAdminReports.map((row) => `<tr>
        <td>${row.label}</td>
        <td>${row.total_sessions}</td>
        <td>${row.present_marks}/${row.expected_marks}</td>
        <td>${row.absent_marks}</td>
        <td>${row.attendance_percentage ?? 0}%</td>
      </tr>`).join('')
    : '<tr><td colspan="5">No report rows found.</td></tr>';
}

function renderDepartmentAttendance(rows) {
  departmentRows.innerHTML = rows.length
    ? rows.map((row) => `<tr>
        <td>${escapeHtml(row.code)} - ${escapeHtml(row.name)}</td>
        <td>${Number(row.registered_students || 0)}</td>
        <td>${Number(row.present_today || 0)}</td>
        <td>${Number(row.absent_today || 0)}</td>
      </tr>`).join('')
    : '<tr><td colspan="4">No branch data found.</td></tr>';
}

async function loadAdminReports() {
  const params = new URLSearchParams();
  Object.entries(formJson(adminReportForm)).forEach(([key, value]) => {
    if (value) params.set(key, value);
  });
  const { reports } = await api(`/api/admin/reports?${params.toString()}`);
  renderAdminReports(reports || []);
}

async function loadAdminAuditLogs() {
  const [attendanceData, qrData] = await Promise.all([
    api('/api/admin/attendance/logs?pageSize=10'),
    api('/api/admin/qr/logs?pageSize=10')
  ]);
  adminAttendanceLogRows.innerHTML = attendanceData.items.length
    ? attendanceData.items.map((row) => `<tr>
        <td>${row.roll_no ? `${row.roll_no} - ${row.full_name}` : '-'}</td>
        <td>${row.subject_name || '-'}</td>
        <td><span class="status ${row.success ? 'present' : 'absent'}">${row.success ? 'success' : 'blocked'}</span></td>
        <td>${row.distance_meters ?? '-'}m</td>
        <td>${row.message || '-'}</td>
        <td>${formatExactDateTime(row.created_at)}</td>
      </tr>`).join('')
    : '<tr><td colspan="6">No attendance logs yet.</td></tr>';
  adminQrLogRows.innerHTML = qrData.items.length
    ? qrData.items.map((row) => `<tr>
        <td>${row.session_name || row.session_code || `Session ${row.attendance_session_id}`}</td>
        <td>${row.subject_name}</td>
        <td>${row.faculty_name}</td>
        <td>${formatExactDateTime(row.expires_at)}</td>
        <td><span class="status ${row.is_revoked ? 'skipped' : 'present'}">${row.is_revoked ? 'revoked' : 'active'}</span></td>
      </tr>`).join('')
    : '<tr><td colspan="5">No QR token audit rows yet.</td></tr>';
}

function adminStudentRowsForExport() {
  return [
    ['Department', 'Year', 'Section', 'Roll No', 'Name', 'Email', 'Phone', 'Guardian Phone'],
    ...currentAdminStudents.map((row) => [
      row.department_name,
      row.year,
      row.section_name,
      row.roll_no,
      row.full_name,
      row.email,
      row.phone || '',
      row.guardian_phone || ''
    ])
  ];
}

function renderAdminExportSummary(summary) {
  adminExportSummary.innerHTML = summary.length
    ? summary.map((row) => `<div class="insight-item"><span>${row.department_name} Year ${row.year} ${row.section_name}</span><strong>${row.total_students} students</strong></div>`).join('')
    : '<div class="empty-state">No students match the current selection.</div>';
}

async function fetchAdminStudents({ silent = false } = {}) {
  const params = new URLSearchParams();
  if (currentAdminStudentFilters.departmentId) params.set('departmentId', currentAdminStudentFilters.departmentId);
  if (currentAdminStudentFilters.sectionId) params.set('sectionId', currentAdminStudentFilters.sectionId);
  if (currentAdminStudentFilters.year) params.set('year', currentAdminStudentFilters.year);
  const { students, summary } = await api(`/api/admin/students/export?${params.toString()}`);
  currentAdminStudents = students;
  renderAdminExportSummary(summary || []);
  if (!silent) {
    setAlert(`Student export loaded successfully (${students.length} records)`, 'success');
  }
  return students;
}

function syncAdminExportFilters(master) {
  adminExportDepartment.innerHTML = '<option value="">All departments</option>' + optionList(master.departments, (row) => `${row.code} - ${row.name}`);
  adminExportSection.innerHTML = '<option value="">All sections</option>' + optionList(master.sections, (row) => `${row.department_name} Year ${row.year} ${row.name}`);
  const years = [...new Set(master.sections.map((section) => section.year))].sort();
  adminExportYear.innerHTML = '<option value="">All years</option>' + years.map((year) => `<option value="${year}">Year ${year}</option>`).join('');
}

function syncStudentSectionOptions() {
  if (!sectionSelect || !studentDepartmentSelect) return;
  const selectedDepartmentId = studentDepartmentSelect.value;
  const filteredSections = (adminMaster.sections || []).filter((section) => String(section.department_id) === String(selectedDepartmentId));
  sectionSelect.innerHTML = optionList(filteredSections, (row) => `${row.department_name} Year ${row.year} ${row.name}`);
}

function paginationText({ page, pageSize, total }) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return `Page ${page} of ${totalPages}`;
}

function pageSlice(items, page, pageSize) {
  const start = (page - 1) * pageSize;
  return items.slice(start, start + pageSize);
}

async function loadManageDepartments(page = departmentPager.page) {
  const params = new URLSearchParams({
    page: String(page),
    pageSize: String(departmentPager.pageSize)
  });
  if (manageDepartmentSearch?.value) params.set('search', manageDepartmentSearch.value.trim());
  if (manageDepartmentStatus?.value) params.set('status', manageDepartmentStatus.value);
  let data;
  try {
    data = await api(`/api/admin/manage/departments?${params.toString()}`);
  } catch (error) {
    if (String(error.message || '').toLowerCase().includes('route not found')) {
      const master = await masterDataStore.refresh('manage-departments-fallback');
      let items = master.departments || [];
      const term = (manageDepartmentSearch?.value || '').trim().toLowerCase();
      if (term) items = items.filter((row) => String(row.code || '').toLowerCase().includes(term) || String(row.name || '').toLowerCase().includes(term));
      const status = manageDepartmentStatus?.value || '';
      if (status === 'active') items = items.filter((row) => Number(row.is_active ?? 1) === 1);
      if (status === 'inactive') items = items.filter((row) => Number(row.is_active ?? 1) === 0);
      data = { items: pageSlice(items, page, departmentPager.pageSize), total: items.length, page, pageSize: departmentPager.pageSize };
    } else {
      throw error;
    }
  }
  departmentPager = { page: data.page, pageSize: data.pageSize, total: data.total };
  manageDepartmentPage.textContent = paginationText(departmentPager);
  manageDepartmentRows.innerHTML = data.items.map((row) => `
    <tr>
      <td>${row.code}</td>
      <td>${row.name}</td>
      <td><span class="status ${row.is_active ? 'present' : 'absent'}">${row.is_active ? 'active' : 'inactive'}</span></td>
      <td>
        <div class="button-row">
          <button class="secondary" type="button" onclick="editDepartment(${row.id}, '${row.code}', '${String(row.name).replace(/'/g, '&#39;')}')">Edit</button>
          <button class="secondary" type="button" onclick="toggleDepartmentStatus(${row.id}, ${row.is_active ? 0 : 1})">${row.is_active ? 'Disable' : 'Enable'}</button>
          <button class="secondary" type="button" onclick="deleteDepartment(${row.id})">Delete</button>
        </div>
      </td>
    </tr>
  `).join('') || '<tr><td colspan="4">No departments found</td></tr>';
}

async function loadManageStudents(page = studentPager.page) {
  const params = new URLSearchParams({
    page: String(page),
    pageSize: String(studentPager.pageSize)
  });
  if (manageStudentSearch?.value) params.set('search', manageStudentSearch.value.trim());
  if (manageStudentStatus?.value) params.set('status', manageStudentStatus.value);
  if (manageStudentDepartment?.value) params.set('departmentId', manageStudentDepartment.value);
  if (manageStudentSection?.value) params.set('sectionId', manageStudentSection.value);
  if (manageStudentYear?.value) params.set('year', manageStudentYear.value);
  if (manageStudentSemester?.value) params.set('semester', manageStudentSemester.value);
  let data;
  try {
    data = await api(`/api/admin/manage/students?${params.toString()}`);
  } catch (error) {
    if (String(error.message || '').toLowerCase().includes('route not found')) {
      const master = await masterDataStore.refresh('manage-students-fallback');
      let items = master.students || [];
      const term = (manageStudentSearch?.value || '').trim().toLowerCase();
      if (term) items = items.filter((row) => String(row.roll_no || '').toLowerCase().includes(term) || String(row.full_name || '').toLowerCase().includes(term) || String(row.email || '').toLowerCase().includes(term));
      data = { items: pageSlice(items, page, studentPager.pageSize).map((row) => ({ ...row, is_active: 1 })), total: items.length, page, pageSize: studentPager.pageSize };
    } else {
      throw error;
    }
  }
  studentPager = { page: data.page, pageSize: data.pageSize, total: data.total };
  manageStudentPage.textContent = paginationText(studentPager);
  manageStudentRows.innerHTML = data.items.map((row) => `
    <tr>
      <td>${row.roll_no}</td>
      <td>${row.full_name}</td>
      <td>${row.department_name}</td>
      <td>Year ${row.year} ${row.section_name}</td>
      <td><span class="status ${row.is_active ? 'present' : 'absent'}">${row.is_active ? 'active' : 'inactive'}</span></td>
      <td><button class="secondary" type="button" onclick="toggleUserStatus('student', ${row.id}, ${row.is_active ? 0 : 1})">${row.is_active ? 'Disable' : 'Enable'}</button></td>
    </tr>
  `).join('') || '<tr><td colspan="6">No students found</td></tr>';
}

async function loadManageFaculty(page = facultyPager.page) {
  const params = new URLSearchParams({
    page: String(page),
    pageSize: String(facultyPager.pageSize)
  });
  if (manageFacultySearch?.value) params.set('search', manageFacultySearch.value.trim());
  if (manageFacultyStatus?.value) params.set('status', manageFacultyStatus.value);
  if (manageFacultyDepartment?.value) params.set('departmentId', manageFacultyDepartment.value);
  let data;
  try {
    data = await api(`/api/admin/manage/faculty?${params.toString()}`);
  } catch (error) {
    if (String(error.message || '').toLowerCase().includes('route not found')) {
      const master = await masterDataStore.refresh('manage-faculty-fallback');
      let items = master.faculty || [];
      const term = (manageFacultySearch?.value || '').trim().toLowerCase();
      if (term) items = items.filter((row) => String(row.employee_code || '').toLowerCase().includes(term) || String(row.name || '').toLowerCase().includes(term) || String(row.email || '').toLowerCase().includes(term));
      data = { items: pageSlice(items, page, facultyPager.pageSize).map((row) => ({ ...row, is_active: 1 })), total: items.length, page, pageSize: facultyPager.pageSize };
    } else {
      throw error;
    }
  }
  facultyPager = { page: data.page, pageSize: data.pageSize, total: data.total };
  manageFacultyPage.textContent = paginationText(facultyPager);
  manageFacultyRows.innerHTML = data.items.map((row) => `
    <tr>
      <td>${row.employee_code}</td>
      <td>${row.name}</td>
      <td>${row.department_name}</td>
      <td><span class="status ${row.is_active ? 'present' : 'absent'}">${row.is_active ? 'active' : 'inactive'}</span></td>
      <td><button class="secondary" type="button" onclick="toggleUserStatus('faculty', ${row.id}, ${row.is_active ? 0 : 1})">${row.is_active ? 'Disable' : 'Enable'}</button></td>
    </tr>
  `).join('') || '<tr><td colspan="5">No faculty found</td></tr>';
}

async function refreshManagement() {
  await Promise.all([
    loadManageDepartments(1),
    loadManageStudents(1),
    loadManageFaculty(1)
  ]);
}

async function editDepartment(id, code, name) {
  const nextCode = window.prompt('Department code', code);
  if (nextCode === null) return;
  const nextName = window.prompt('Department name', name);
  if (nextName === null) return;
  await api(`/api/admin/manage/departments/${id}`, {
    method: 'PUT',
    body: JSON.stringify({ code: nextCode, name: nextName })
  });
  masterDataStore.refresh('department-updated').catch(() => {});
  notifyMasterDataChanged('department-updated');
  await loadAdmin(false);
  await refreshManagement();
}

async function toggleDepartmentStatus(id, isActive) {
  await api(`/api/admin/manage/departments/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ is_active: isActive })
  });
  masterDataStore.refresh('department-status-updated').catch(() => {});
  notifyMasterDataChanged('department-status-updated');
  await loadAdmin(false);
  await refreshManagement();
}

async function deleteDepartment(id) {
  if (!window.confirm('Delete this department? This is permanent if no related records exist.')) return;
  await api(`/api/admin/manage/departments/${id}`, { method: 'DELETE' });
  masterDataStore.refresh('department-deleted').catch(() => {});
  notifyMasterDataChanged('department-deleted');
  await loadAdmin(false);
  await refreshManagement();
}

async function toggleUserStatus(role, id, isActive) {
  await api(`/api/admin/manage/users/${role}/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ is_active: isActive })
  });
  notifyMasterDataChanged(`${role}-status-updated`);
  await loadAdmin(false);
  await refreshManagement();
}

async function loadAdmin(showMessage = false) {
  try {
    await requireRole('admin');
    const [summary, master, profileData, settingsData] = await Promise.all([
      api('/api/admin/summary'),
      masterDataStore.refresh('admin-load'),
      api('/api/admin/profile'),
      api('/api/admin/settings')
    ]);
    const profile = profileData.profile || {};
    currentAdminProfile = profile;
    currentAdminSettings = settingsData.settings || {};
    adminMaster = master;

    mStudents.textContent = summary.totals.students;
    mFaculty.textContent = summary.totals.faculty;
    mDepartments.textContent = summary.totals.departments;
    mSubjects.textContent = summary.totals.subjects || 0;
    mSessions.textContent = summary.totals.sessions_today;
    mTodayAttendance.textContent = summary.totals.today_attendance || 0;
    mMonthlyAttendance.textContent = `${summary.totals.monthly_attendance_percentage || 0}%`;
    renderDepartmentAttendance(summary.departments || []);
    notificationRows.innerHTML = summary.notifications.map((row) => `<tr><td>${row.channel}</td><td><span class="status ${row.status}">${row.status}</span></td><td>${row.total}</td></tr>`).join('');

    const departmentOptions = optionList(master.departments, (row) => `${row.code} - ${row.name}`);
    if (departmentSelect) departmentSelect.innerHTML = departmentOptions;
    document.querySelectorAll('.departmentClone').forEach((select) => {
      select.innerHTML = departmentOptions;
    });
    sectionSelect.innerHTML = optionList(master.sections, (row) => `${row.department_name} Year ${row.year} ${row.name}`);
    syncStudentSectionOptions();

    adminProfile.innerHTML = [
      ['Name', profile.name],
      ['Email', profile.email],
      ['Password', 'Hidden for security. Use New Password to change it.'],
      ['Employee Code', profile.employee_code || 'Not assigned'],
      ['Last Login', profile.last_login_at ? formatExactDateTime(profile.last_login_at) : 'First login'],
      ['Created', profile.created_at ? formatExactDateTime(profile.created_at) : '-']
    ].map(([label, value]) => `<div class="profile-item"><span>${label}</span><strong>${value || '-'}</strong></div>`).join('');
    if (userBadge) {
      userBadge.innerHTML = `<span class="user-email">${profile.email || 'admin'}</span>`;
    }

    adminProfileFormEl.name.value = profile.name || '';
    adminProfileFormEl.email.value = profile.email || '';
    adminProfileFormEl.employee_code.value = profile.employee_code || '';
    adminProfileFormEl.password.value = '';

    adminSettingsFormEl.default_qr_validity_seconds.value = currentAdminSettings.default_qr_validity_seconds || 45;
    adminSettingsFormEl.low_attendance_threshold.value = currentAdminSettings.low_attendance_threshold || 75;
    adminSettingsFormEl.notification_delay_minutes.value = currentAdminSettings.notification_delay_minutes || 0;

    syncAdminExportFilters(master);
    bindManagementFilterOptions(master);
    renderAdminSubjects(master.subjects || []);
    currentAdminStudentFilters = {
      departmentId: adminExportDepartment.value || '',
      sectionId: adminExportSection.value || '',
      year: adminExportYear.value || ''
    };
    adminExportSummary.innerHTML = '<div class="empty-state">Choose a department or section and preview when you need the full student export.</div>';

    if (showMessage) setAlert('Admin dashboard refreshed successfully', 'success');
    masterDataStore.refresh('admin-load').catch(() => {});
  } catch (error) {
    setAlert(error.message, 'error');
  }
}

departmentFormEl.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const payload = formJson(departmentFormEl);
    const departmentResult = await api('/api/admin/departments', {
      method: 'POST',
      body: JSON.stringify({ code: payload.code, name: payload.name })
    });
    await api('/api/admin/sections', {
      method: 'POST',
      body: JSON.stringify({
        department_id: departmentResult.departmentId,
        year: payload.year,
        name: payload.section_name,
        classroom_name: payload.classroom_name,
        classroom_lat: 0,
        classroom_lng: 0,
        geo_radius_meters: payload.geo_radius_meters
      })
    });
    departmentFormEl.reset();
    setAlert('Department and section saved successfully', 'success');
    await loadAdmin(false);
    masterDataStore.refresh('department-created').catch(() => {});
    notifyMasterDataChanged('department-created');
    loadAdminAssignments().catch(() => {});
  } catch (error) {
    setAlert(error.message, 'error');
  }
});

studentFormEl.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    await api('/api/admin/users/student', { method: 'POST', body: JSON.stringify(formJson(studentFormEl)) });
    studentFormEl.reset();
    setAlert('Student saved successfully with default password AttendSecure@123', 'success');
    await loadAdmin(false);
    masterDataStore.refresh('student-created').catch(() => {});
    notifyMasterDataChanged('student-created');
  } catch (error) {
    setAlert(error.message, 'error');
  }
});

facultyFormEl.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    await api('/api/admin/users/faculty', { method: 'POST', body: JSON.stringify(formJson(facultyFormEl)) });
    facultyFormEl.reset();
    setAlert('Faculty saved successfully with default password AttendSecure@123', 'success');
    await loadAdmin(false);
    await loadAdminAssignments();
    masterDataStore.refresh('faculty-created').catch(() => {});
    notifyMasterDataChanged('faculty-created');
  } catch (error) {
    setAlert(error.message, 'error');
  }
});

adminSubjectForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    await api('/api/admin/subjects', { method: 'POST', body: JSON.stringify(formJson(adminSubjectForm)) });
    adminSubjectForm.reset();
    setAlert('Subject saved successfully', 'success');
    await loadAdmin(false);
    await loadAdminAssignments();
    masterDataStore.refresh('subject-created').catch(() => {});
    notifyMasterDataChanged('subject-created');
  } catch (error) {
    setAlert(error.message, 'error');
  }
});

adminAssignmentForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    await api('/api/admin/assignments', { method: 'POST', body: JSON.stringify(formJson(adminAssignmentForm)) });
    setAlert('Faculty subject assignment saved successfully', 'success');
    await loadAdminAssignments();
    masterDataStore.refresh('assignment-created').catch(() => {});
    notifyMasterDataChanged('assignment-created');
  } catch (error) {
    setAlert(error.message, 'error');
  }
});

async function editSubject(id) {
  const subject = (adminMaster.subjects || []).find((row) => Number(row.id) === Number(id));
  if (!subject) return setAlert('Subject not found in current data', 'error');
  const code = window.prompt('Subject code', subject.code);
  if (code === null) return;
  const name = window.prompt('Subject name', subject.name);
  if (name === null) return;
  const semester = window.prompt('Semester', subject.semester);
  if (semester === null) return;
  await api(`/api/admin/subjects/${id}`, {
    method: 'PUT',
    body: JSON.stringify({
      department_id: subject.department_id,
      code,
      name,
      semester
    })
  });
  setAlert('Subject updated successfully', 'success');
  await loadAdmin(false);
  await loadAdminAssignments();
  masterDataStore.refresh('subject-updated').catch(() => {});
  notifyMasterDataChanged('subject-updated');
}

async function deleteSubject(id) {
  if (!window.confirm('Delete this subject? This is permanent if no attendance records depend on it.')) return;
  await api(`/api/admin/subjects/${id}`, { method: 'DELETE' });
  setAlert('Subject deleted successfully', 'success');
  await loadAdmin(false);
  await loadAdminAssignments();
  masterDataStore.refresh('subject-deleted').catch(() => {});
  notifyMasterDataChanged('subject-deleted');
}

async function deleteAssignment(id) {
  if (!window.confirm('Remove this faculty subject assignment?')) return;
  await api(`/api/admin/assignments/${id}`, { method: 'DELETE' });
  setAlert('Faculty subject assignment removed successfully', 'success');
  await loadAdminAssignments();
  masterDataStore.refresh('assignment-deleted').catch(() => {});
  notifyMasterDataChanged('assignment-deleted');
}

studentDepartmentSelect?.addEventListener('change', syncStudentSectionOptions);

adminProfileFormEl.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    await api('/api/admin/profile', { method: 'PUT', body: JSON.stringify(formJson(adminProfileFormEl)) });
    setAlert('Admin profile saved successfully', 'success');
    loadAdmin();
  } catch (error) {
    setAlert(error.message, 'error');
  }
});

adminSettingsFormEl.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify(formJson(adminSettingsFormEl)) });
    setAlert('System settings saved successfully', 'success');
    loadAdmin(false);
  } catch (error) {
    setAlert(error.message, 'error');
  }
});

adminSettingsRefresh.addEventListener('click', () => {
  loadAdmin(true);
});

adminStudentExportForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  currentAdminStudentFilters = {
    departmentId: adminExportDepartment.value || '',
    sectionId: adminExportSection.value || '',
    year: adminExportYear.value || ''
  };
  try {
    await fetchAdminStudents();
  } catch (error) {
    setAlert(error.message, 'error');
  }
});

adminExportDepartment.addEventListener('change', () => {
  currentAdminStudentFilters.departmentId = adminExportDepartment.value || '';
});
adminExportSection.addEventListener('change', () => {
  currentAdminStudentFilters.sectionId = adminExportSection.value || '';
});
adminExportYear.addEventListener('change', () => {
  currentAdminStudentFilters.year = adminExportYear.value || '';
});

adminStudentCsv.addEventListener('click', async () => {
  try {
    if (!currentAdminStudents.length) {
      await fetchAdminStudents({ silent: true });
    }
    downloadCsv('admin-students.csv', adminStudentRowsForExport());
    setAlert('Student data exported successfully as CSV', 'success');
  } catch (error) {
    setAlert(error.message, 'error');
  }
});

adminStudentExcel.addEventListener('click', async () => {
  try {
    if (!currentAdminStudents.length) {
      await fetchAdminStudents({ silent: true });
    }
    downloadExcelTable('admin-students.xls', adminStudentRowsForExport()[0], adminStudentRowsForExport().slice(1));
    setAlert('Student data exported successfully as Excel', 'success');
  } catch (error) {
    setAlert(error.message, 'error');
  }
});

adminStudentPdf.addEventListener('click', async () => {
  try {
    if (!currentAdminStudents.length) {
      await fetchAdminStudents({ silent: true });
    }
    openPrintableTable('AttendSecure Student Data Export', adminStudentRowsForExport()[0], adminStudentRowsForExport().slice(1));
    setAlert('Student data prepared for PDF printing', 'success');
  } catch (error) {
    setAlert(error.message, 'error');
  }
});

function exportAdminProfileCsv() {
  const profile = currentAdminProfile || {};
  downloadCsv('admin-profile.csv', [
    ['Field', 'Value'],
    ['Name', profile.name || ''],
    ['Email', profile.email || ''],
    ['Employee Code', profile.employee_code || ''],
    ['Last Login', profile.last_login_at ? formatExactDateTime(profile.last_login_at) : ''],
    ['Created', profile.created_at ? formatExactDateTime(profile.created_at) : '']
  ]);
  setAlert('Admin profile exported successfully', 'success');
}

function showAdminProfileView() {
  adminProfileView.classList.remove('hidden');
  adminProfileEdit.classList.add('hidden');
  setAlert('Admin profile data displayed successfully', 'success');
}

function showAdminProfileEdit() {
  adminProfileEdit.classList.remove('hidden');
  adminProfileView.classList.add('hidden');
  setAlert('Admin profile edit opened successfully', 'success');
}

adminShowProfile.addEventListener('click', showAdminProfileView);
adminEditProfile.addEventListener('click', showAdminProfileEdit);
adminExportProfile.addEventListener('click', exportAdminProfileCsv);

document.getElementById('manageDepartmentsFilter')?.addEventListener('submit', (event) => {
  event.preventDefault();
  loadManageDepartments(1).catch((error) => setAlert(error.message, 'error'));
});
document.getElementById('manageStudentsFilter')?.addEventListener('submit', (event) => {
  event.preventDefault();
  loadManageStudents(1).catch((error) => setAlert(error.message, 'error'));
});
document.getElementById('manageFacultyFilter')?.addEventListener('submit', (event) => {
  event.preventDefault();
  loadManageFaculty(1).catch((error) => setAlert(error.message, 'error'));
});
document.getElementById('manageDepartmentPrev')?.addEventListener('click', () => loadManageDepartments(Math.max(1, departmentPager.page - 1)).catch((error) => setAlert(error.message, 'error')));
document.getElementById('manageDepartmentNext')?.addEventListener('click', () => loadManageDepartments(departmentPager.page + 1).catch((error) => setAlert(error.message, 'error')));
document.getElementById('manageStudentPrev')?.addEventListener('click', () => loadManageStudents(Math.max(1, studentPager.page - 1)).catch((error) => setAlert(error.message, 'error')));
document.getElementById('manageStudentNext')?.addEventListener('click', () => loadManageStudents(studentPager.page + 1).catch((error) => setAlert(error.message, 'error')));
document.getElementById('manageFacultyPrev')?.addEventListener('click', () => loadManageFaculty(Math.max(1, facultyPager.page - 1)).catch((error) => setAlert(error.message, 'error')));
document.getElementById('manageFacultyNext')?.addEventListener('click', () => loadManageFaculty(facultyPager.page + 1).catch((error) => setAlert(error.message, 'error')));
adminReportForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  loadAdminReports()
    .then(() => setAlert('Admin report loaded successfully', 'success'))
    .catch((error) => setAlert(error.message, 'error'));
});
adminReportCsv?.addEventListener('click', () => {
  if (!currentAdminReports.length) return setAlert('No report data to export', 'error');
  downloadCsv('admin-attendance-report.csv', adminReportRowsForExport());
  setAlert('Admin report exported successfully as CSV', 'success');
});
adminLogsRefresh?.addEventListener('click', () => {
  loadAdminAuditLogs()
    .then(() => setAlert('Audit logs refreshed successfully', 'success'))
    .catch((error) => setAlert(error.message, 'error'));
});

window.editDepartment = (id, code, name) => editDepartment(id, code, name).catch((error) => setAlert(error.message, 'error'));
window.toggleDepartmentStatus = (id, isActive) => toggleDepartmentStatus(id, isActive).catch((error) => setAlert(error.message, 'error'));
window.deleteDepartment = (id) => deleteDepartment(id).catch((error) => setAlert(error.message, 'error'));
window.toggleUserStatus = (role, id, isActive) => toggleUserStatus(role, id, isActive).catch((error) => setAlert(error.message, 'error'));

loadAdmin();
refreshManagement().catch((error) => setAlert(error.message, 'error'));
loadAdminReports().catch((error) => setAlert(error.message, 'error'));
loadAdminAuditLogs().catch((error) => setAlert(error.message, 'error'));
departmentStore.subscribe((departments) => bindDepartmentOptionsFromStore(departments));
facultyStore.subscribe(() => {
  if (adminMaster?.faculty?.length) {
    bindManagementFilterOptions(adminMaster);
  }
});
adminSocket.on('connect', () => loadAdmin(false));
adminSocket.on('attendance-global-updated', () => {
  loadAdmin(false);
  loadAdminReports().catch(() => {});
  loadAdminAuditLogs().catch(() => {});
});
adminSocket.on('master-data-updated', () => {
  loadAdmin(false);
  refreshManagement().catch((error) => setAlert(error.message, 'error'));
  masterDataStore.refresh('socket-master-data-updated').catch(() => {});
  notifyMasterDataChanged('socket-master-data-updated');
});
