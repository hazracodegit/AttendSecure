let currentSessionId = null;
let currentValidity = 600;
let currentSessionPlans = [];
let currentRows = [];
let currentFacultyProfile = {};
let currentFacultyStudents = [];
let currentReports = [];
let reportFilterData = { sections: [], subjects: [], students: [] };
let facultyContext = { departments: [], sections: [], subjects: [], faculty: [], assignments: [] };
let branchSummary = { branch: null, branches: [], today: { present_students: 0, absent_students: 0 } };

const socket = io();

const facultyProfileView = document.getElementById('facultyProfileView');
const facultyProfileEdit = document.getElementById('facultyProfileEdit');
const facultyShowProfile = document.getElementById('facultyShowProfile');
const facultyEditProfile = document.getElementById('facultyEditProfile');
const facultyExportProfile = document.getElementById('facultyExportProfile');
const facultyProfileFormEl = document.getElementById('facultyProfileForm');

const sessionPlanModal = document.getElementById('sessionPlanModal');
const endSessionModal = document.getElementById('endSessionModal');
const openSessionPlan = document.getElementById('openSessionPlan');
const openSessionPlanSmall = document.getElementById('openSessionPlanSmall');
const openEndSession = document.getElementById('openEndSession');
const closeSessionPlan = document.getElementById('closeSessionPlan');
const closeEndSession = document.getElementById('closeEndSession');
const sessionPlanForm = document.getElementById('sessionPlanForm');
const qrValidityPreset = document.getElementById('qrValidityPreset');
const customValidityWrap = document.getElementById('customValidityWrap');
const customValiditySeconds = document.getElementById('customValiditySeconds');
const sessionPlanRows = document.getElementById('sessionPlanRows');
const activeSessionList = document.getElementById('activeSessionList');
const activeSessionLabel = document.getElementById('activeSessionLabel');
const currentValidityLabel = document.getElementById('currentValidityLabel');
const currentRadiusLabel = document.getElementById('currentRadiusLabel');
const currentRoomLatitude = document.getElementById('currentRoomLatitude');
const currentRoomLongitude = document.getElementById('currentRoomLongitude');
const sessionActions = [...document.querySelectorAll('.session-action')];

const reportFilterFormEl = document.getElementById('reportFilterForm');
const reportYearEl = document.getElementById('reportYear');
const reportSemesterEl = document.getElementById('reportSemester');
const reportSectionEl = document.getElementById('reportSection');
const reportSubjectEl = document.getElementById('reportSubject');
const reportStudentEl = document.getElementById('reportStudent');

const facultyStudentExportForm = document.getElementById('facultyStudentExportForm');
const facultyStudentSection = document.getElementById('facultyStudentSection');
const facultyStudentYear = document.getElementById('facultyStudentYear');
const facultyStudentSemester = document.getElementById('facultyStudentSemester');
const facultyStudentCsv = document.getElementById('facultyStudentCsv');
const facultyStudentExcel = document.getElementById('facultyStudentExcel');
const facultyStudentPdf = document.getElementById('facultyStudentPdf');
const facultyStudentSummary = document.getElementById('facultyStudentSummary');
const branchName = document.getElementById('branchName');
const branchRegisteredStudents = document.getElementById('branchRegisteredStudents');
const branchPresentStudents = document.getElementById('branchPresentStudents');
const branchAbsentStudents = document.getElementById('branchAbsentStudents');
const branchAnalyticsChart = document.getElementById('branchAnalyticsChart');
const branchAnalyticsRows = document.getElementById('branchAnalyticsRows');
const sessionDepartment = document.getElementById('sessionDepartment');
const sessionSection = document.getElementById('sessionSection');
const sessionSubject = document.getElementById('sessionSubject');
const assignedFacultySelect = document.getElementById('assignedFacultySelect');
const captureRoomLocation = document.getElementById('captureRoomLocation');
const useSectionLocation = document.getElementById('useSectionLocation');
const sessionRoomLatitude = document.getElementById('sessionRoomLatitude');
const sessionRoomLongitude = document.getElementById('sessionRoomLongitude');
const sessionRoomAccuracy = document.getElementById('sessionRoomAccuracy');
const facultyProfile = document.getElementById('facultyProfile');
const facultyProfileActiveSessionLabel = document.getElementById('facultyProfileActiveSessionLabel');
const reportRows = document.getElementById('reportRows');
const qrBox = document.getElementById('qrBox');
const scanUrl = document.getElementById('scanUrl');
const studentRows = document.getElementById('studentRows');
const totalStudents = document.getElementById('totalStudents');
const presentStudents = document.getElementById('presentStudents');
const attendancePercent = document.getElementById('attendancePercent');
const assignedClasses = document.getElementById('assignedClasses');

function openSessionModal() {
  masterDataStore.refresh('session-modal-open')
    .then((data) => {
      facultyContext = { ...facultyContext, ...data };
      renderSessionContext(facultyContext);
    })
    .catch(() => {});
  sessionPlanModal.classList.remove('hidden');
}

function closeSessionModal() {
  sessionPlanModal.classList.add('hidden');
}

function openEndSessionModal() {
  endSessionModal.classList.remove('hidden');
  reloadActiveSessions();
}

function closeEndSessionModal() {
  endSessionModal.classList.add('hidden');
}

function getPresetValidity() {
  return qrValidityPreset.value === 'custom' ? customValiditySeconds.value : qrValidityPreset.value;
}

function getSelectedDepartmentId() {
  return sessionDepartment.value || facultyContext.departments[0]?.id || '';
}

function getSelectedSection() {
  return facultyContext.sections.find((section) => String(section.id) === String(sessionSection.value));
}

function getSessionSubjectName() {
  return String(sessionSubject.value || '').trim();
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

function updateRoomSummary() {
  currentRoomLatitude.textContent = sessionRoomLatitude.value || 'Not captured';
  currentRoomLongitude.textContent = sessionRoomLongitude.value || 'Not captured';
}

function syncActiveSessionLabels() {
  const label = currentSessionId ? `Session #${currentSessionId}` : 'No active session selected';
  activeSessionLabel.textContent = label;
  facultyProfileActiveSessionLabel.textContent = label;
  sessionActions.forEach((button) => {
    button.classList.toggle('hidden', !currentSessionId);
  });
}

function fillSectionLocation(section) {
  if (!section) return;
  sessionRoomLatitude.value = section.classroom_lat ?? '';
  sessionRoomLongitude.value = section.classroom_lng ?? '';
  sessionRoomAccuracy.value = '';
  currentRadiusLabel.textContent = `${section.geo_radius_meters || 75} meters`;
  updateRoomSummary();
}

function renderSessionContext(context) {
  facultyContext = context || facultyContext;
  const departments = facultyContext.departments || [];
  const sections = facultyContext.sections || [];
  const faculty = facultyContext.faculty || [];
  const departmentId = getSelectedDepartmentId() || departments[0]?.id || '';

  sessionDepartment.innerHTML = departments.length
    ? departments.map((department) => `<option value="${department.id}">${department.code} - ${department.name}</option>`).join('')
    : '<option value="">No departments available</option>';
  if (departmentId) sessionDepartment.value = String(departmentId);

  const departmentSections = sections.filter((section) => String(section.department_id) === String(departmentId));
  sessionSection.innerHTML = departmentSections.length
    ? departmentSections.map((section) => (
        `<option value="${section.id}">${section.department_name} Year ${section.year} ${section.section_name}</option>`
      )).join('')
    : '<option value="">No sections available</option>';

  assignedFacultySelect.innerHTML = faculty.length
    ? faculty.map((member) => `<option value="${member.name}">${member.name} (${member.employee_code})</option>`).join('')
    : '<option value="">No faculty available</option>';

  if (sessionSection.value) {
    const currentSection = getSelectedSection();
    if (currentSection) fillSectionLocation(currentSection);
  } else if (departmentSections.length) {
    sessionSection.value = String(departmentSections[0].id);
    fillSectionLocation(departmentSections[0]);
  } else {
    updateRoomSummary();
  }
}

function renderBranchAnalytics(branchData) {
  const branches = Array.isArray(branchData.branches) ? branchData.branches : [];
  const maxRegistered = Math.max(1, ...branches.map((row) => Number(row.registered_students || 0)));
  const currentDepartmentId = branchData.branch?.id ? String(branchData.branch.id) : '';

  branchAnalyticsChart.innerHTML = branches.length
    ? branches.map((row) => {
        const registered = Number(row.registered_students || 0);
        const present = Number(row.present_students || 0);
        const absent = Number(row.absent_students || 0);
        const attendance = registered ? Math.round((present / registered) * 100) : 0;
        const width = Math.max(4, Math.round((registered / maxRegistered) * 100));
        const highlight = String(row.id) === currentDepartmentId ? 'font-weight:800;color:var(--brand)' : '';
        return `<div class="mini-bar">
          <span style="${highlight}">
            ${escapeHtml(row.code ? `${row.code} - ` : '')}${escapeHtml(row.department_name)}
            <small style="float:right">${attendance}%</small>
          </span>
          <div class="mini-bar-track">
            <div class="mini-bar-fill" style="--width:${width}%"></div>
          </div>
          <small class="muted">${registered} registered, ${present} present, ${absent} absent</small>
        </div>`;
      }).join('')
    : '<div class="empty-state">No branch data found.</div>';

  branchAnalyticsRows.innerHTML = branches.length
    ? branches.map((row) => {
        const registered = Number(row.registered_students || 0);
        const present = Number(row.present_students || 0);
        const absent = Number(row.absent_students || 0);
        const attendance = registered ? Math.round((present / registered) * 100) : 0;
        const isCurrent = String(row.id) === currentDepartmentId;
        return `<tr>
          <td>${isCurrent ? 'Current: ' : ''}${escapeHtml(row.code ? `${row.code} - ` : '')}${escapeHtml(row.department_name)}</td>
          <td>${registered}</td>
          <td>${present}</td>
          <td>${absent}</td>
          <td>${attendance}%</td>
        </tr>`;
      }).join('')
    : '<tr><td colspan="5">No branch data found.</td></tr>';
}

function refreshSectionSubjectOptions() {
  const departmentId = getSelectedDepartmentId();
  const departments = facultyContext.departments || [];
  const sections = (facultyContext.sections || []).filter((section) => String(section.department_id) === String(departmentId));
  sessionSection.innerHTML = sections.length
    ? sections.map((section) => `<option value="${section.id}">${section.department_name} Year ${section.year} ${section.section_name}</option>`).join('')
    : '<option value="">No sections available</option>';
  if (sections.length) {
    sessionSection.value = String(sections[0].id);
    fillSectionLocation(sections[0]);
  } else {
    sessionRoomLatitude.value = '';
    sessionRoomLongitude.value = '';
    sessionRoomAccuracy.value = '';
    updateRoomSummary();
  }
  if (!departments.some((department) => String(department.id) === String(departmentId)) && departments.length) {
    sessionDepartment.value = String(departments[0].id);
  }
}

function sessionPlanRowsForExport() {
  return [
    ['Session', 'Department / Section', 'Faculty Names', 'Session ID', 'QR Seconds', 'Radius', 'Room Lat', 'Room Lng', 'Status'],
    ...currentSessionPlans.map((plan) => [
      plan.session_name,
      `${plan.department_name} Year ${plan.year} ${plan.section_name}`,
      plan.assigned_faculty_names || '',
      plan.session_code,
      plan.qr_validity_seconds,
      `${plan.geo_radius_meters}m`,
      plan.room_latitude || '',
      plan.room_longitude || '',
      plan.status
    ])
  ];
}

function facultyStudentRowsForExport() {
  return [
    ['Department', 'Year', 'Section', 'Roll No', 'Name', 'Email', 'Phone', 'Guardian Phone'],
    ...currentFacultyStudents.map((row) => [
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

function renderSessionPlans(plans) {
  currentSessionPlans = plans;
  if (!plans.length) {
    sessionPlanRows.innerHTML = '<tr><td colspan="8">No saved session plans yet. Create one to start attendance faster.</td></tr>';
    return;
  }
  sessionPlanRows.innerHTML = plans.map((plan) => {
    const active = plan.active_session_id ? 'Active' : plan.status;
    const actionLabel = plan.active_session_id ? 'Open Active' : 'Start Session';
    const facultyNames = plan.assigned_faculty_names || 'Not added';
    return `<tr>
      <td>${plan.session_name}<div class="muted">${plan.session_code}</div></td>
      <td>${plan.department_name} Year ${plan.year} ${plan.section_name}</td>
      <td>${facultyNames}</td>
      <td>${plan.qr_validity_seconds}s</td>
      <td>${plan.geo_radius_meters}m</td>
      <td>${plan.room_latitude ?? '—'}<div class="muted">${plan.room_longitude ?? '—'}</div></td>
      <td><span class="status ${active === 'Active' ? 'present' : 'skipped'}">${active}</span></td>
      <td>
        <div class="button-row">
          <button class="secondary" type="button" onclick="startSessionPlan(${plan.id})">${actionLabel}</button>
          <button class="secondary" type="button" onclick="deleteSessionPlan(${plan.id})">Delete</button>
        </div>
      </td>
    </tr>`;
  }).join('');
}

function renderActiveSessionList(sessions) {
  if (!sessions.length) {
    activeSessionList.innerHTML = '<div class="empty-state">No active sessions right now.</div>';
    return;
  }
  activeSessionList.innerHTML = sessions.map((session) => `
    <div class="insight-item">
      <span>
        ${session.session_name}
        <small>Session ID: ${session.session_code}</small>
        <small>Department: ${session.department_name}</small>
        <small>Year / Section: Year ${session.year} ${session.section_name}</small>
        <small>Subject: ${session.subject_name}</small>
        <small>QR Limit: ${session.qr_validity_seconds}s</small>
        <small>Geo Radius: ${session.geo_radius_meters}m</small>
        <small>Room: ${session.room_latitude ?? '-'}, ${session.room_longitude ?? '-'}</small>
        <small>Started: ${formatExactDateTime(session.started_at)}</small>
      </span>
      <strong><button class="secondary" type="button" onclick="endSelectedSession(${session.session_id})">End</button></strong>
    </div>
  `).join('');
}

async function showSessionQr(sessionId) {
  const data = await api(`/api/faculty/sessions/${sessionId}/qr`);
  renderQr(data);
}

function showCurrentQr() {
  if (!currentSessionId) {
    setAlert('No active session selected', 'error');
    return;
  }
  if (!currentRoomLatitude.textContent || currentRoomLatitude.textContent === 'Not captured') {
    setAlert('Capture the room location before displaying the QR code', 'error');
    return;
  }
  showSessionQr(currentSessionId)
    .then(() => setAlert('QR displayed successfully', 'success'))
    .catch((error) => setAlert(error.message, 'error'));
}

async function loadFaculty(showMessage = false) {
  try {
    await requireRole('faculty');
    const [contextData, assignmentsData, branchData, { reports }, profileData, filterData, plansData, settingsData] = await Promise.all([
      masterDataStore.refresh('faculty-load'),
      api('/api/faculty/assignments'),
      api('/api/faculty/branch-summary'),
      api('/api/faculty/reports'),
      api('/api/faculty/profile'),
      api('/api/faculty/report-filters'),
      api('/api/faculty/session-plans'),
      api('/api/faculty/settings')
    ]);

    const profile = profileData.profile || {};
    currentFacultyProfile = profile;
    reportFilterData = filterData;
    currentReports = reports;
    branchSummary = branchData || branchSummary;
    const facultySettings = settingsData.settings || {};
    facultyContext = { ...(contextData || facultyContext), assignments: assignmentsData.assignments || [] };
    renderSessionContext(facultyContext);

    fillReportFilters(filterData);
    renderReports(reports);
    renderSessionPlans(plansData.plans || []);

    facultyProfile.innerHTML = [
      ['Name', profile.name],
      ['Email', profile.email],
      ['Password', 'Hidden for security. Use New Password to change it.'],
      ['Employee Code', profile.employee_code],
      ['Department', profile.department_name],
      ['Phone', profile.phone || 'Not added'],
      ['Last Login', profile.last_login_at ? formatExactDateTime(profile.last_login_at) : 'First login']
    ].map(([label, value]) => `<div class="profile-item"><span>${label}</span><strong>${value || '-'}</strong></div>`).join('');
    facultyProfileFormEl.name.value = profile.name || '';
    facultyProfileFormEl.email.value = profile.email || '';
    facultyProfileFormEl.employee_code.value = profile.employee_code || '';
    facultyProfileFormEl.phone.value = profile.phone || '';
    facultyProfileFormEl.password.value = '';
    assignedClasses.textContent = profile.assigned_classes || 0;
    syncActiveSessionLabels();
    const branch = branchSummary.branch || {};
    branchName.textContent = branch.code && branch.department_name
      ? `${branch.code} - ${branch.department_name}`
      : (branch.department_name || profile.department_name || '-');
    branchRegisteredStudents.textContent = branch.registered_students || 0;
    branchPresentStudents.textContent = branchSummary.today?.present_students || 0;
    branchAbsentStudents.textContent = branchSummary.today?.absent_students || 0;
    renderBranchAnalytics(branchSummary);

    const exportSections = filterData.sections || [];
    facultyStudentSection.innerHTML = '<option value="">All department sections</option>' + exportSections.map((item) => (
      `<option value="${item.id}">${item.section_name} (${item.department_name})</option>`
    )).join('');
    const years = [...new Set(filterData.sections.map((section) => section.year))].sort();
    facultyStudentYear.innerHTML = '<option value="">All years</option>' + years.map((year) => `<option value="${year}">Year ${year}</option>`).join('');
    const semesters = [...new Set(filterData.subjects.map((subject) => subject.semester))].sort();
    facultyStudentSemester.innerHTML = '<option value="">All semesters</option>' + semesters.map((semester) => `<option value="${semester}">Semester ${semester}</option>`).join('');
    facultyStudentSummary.innerHTML = '<div class="empty-state">Preview assigned students using the filters, then export the current selection.</div>';

    if (facultySettings.default_qr_validity_seconds) {
      const defaultValidity = String(facultySettings.default_qr_validity_seconds);
      const matchPreset = ['600'].includes(defaultValidity) ? defaultValidity : 'custom';
      qrValidityPreset.value = matchPreset;
      customValiditySeconds.value = defaultValidity;
      customValidityWrap.classList.toggle('hidden', matchPreset !== 'custom');
      currentValidity = Number(defaultValidity);
      currentValidityLabel.textContent = `${Math.round(currentValidity / 60)} minutes`;
    }

    if (!currentSessionId) {
      const activePlan = (plansData.plans || []).find((plan) => plan.active_session_id);
      if (activePlan) {
        currentSessionId = activePlan.active_session_id;
        currentValidity = activePlan.qr_validity_seconds || currentValidity;
        currentRadiusLabel.textContent = `${activePlan.geo_radius_meters || 75} meters`;
        currentValidityLabel.textContent = `${Math.round(currentValidity / 60)} minutes`;
        syncActiveSessionLabels();
        currentRoomLatitude.textContent = activePlan.room_latitude || 'Not captured';
        currentRoomLongitude.textContent = activePlan.room_longitude || 'Not captured';
        qrBox.textContent = 'QR is ready. Click View QR or Generate QR to display it.';
        scanUrl.textContent = 'QR hidden until you request it.';
      }
    }

    if (showMessage) setAlert('Faculty dashboard refreshed successfully', 'success');
  } catch (error) {
    setAlert(error.message, 'error');
  }
}

function fillReportFilters(data) {
  const years = [...new Set(data.sections.map((section) => section.year))].sort();
  const semesters = [...new Set(data.subjects.map((subject) => subject.semester))].sort();
  reportYearEl.innerHTML = '<option value="">All years</option>' + years.map((year) => `<option value="${year}">Year ${year}</option>`).join('');
  reportSemesterEl.innerHTML = '<option value="">All semesters</option>' + semesters.map((semester) => `<option value="${semester}">Semester ${semester}</option>`).join('');
  reportSectionEl.innerHTML = '<option value="">All department sections</option>' + data.sections.map((section) => (
    `<option value="${section.id}">${section.department_name} Year ${section.year} ${section.section_name}</option>`
  )).join('');
  reportSubjectEl.innerHTML = '<option value="">All subjects</option>' + data.subjects.map((subject) => (
    `<option value="${subject.id}">${subject.code} - ${subject.name}</option>`
  )).join('');
  reportStudentEl.innerHTML = '<option value="">All students</option>' + data.students.map((student) => (
    `<option value="${student.id}">${student.roll_no} - ${student.full_name}</option>`
  )).join('');
}

function renderReports(reports) {
  currentReports = reports;
  reportRows.innerHTML = reports.map((row) => (
    `<tr><td>${formatExactDate(row.session_date)}</td><td>${row.subject_name}</td><td>${row.semester}</td><td>Year ${row.year} ${row.section_name}</td><td>${row.present_students}/${row.total_students}</td><td>${percent(row.present_students, row.total_students)}</td></tr>`
  )).join('') || '<tr><td colspan="6">No reports found for selected filters.</td></tr>';
}

function reportRowsForExport() {
  return [
    ['Date', 'Subject', 'Semester', 'Section', 'Present', 'Percent'],
    ...currentReports.map((row) => [
      row.session_date,
      row.subject_name,
      row.semester,
      `Year ${row.year} ${row.section_name}`,
      `${row.present_students}/${row.total_students}`,
      percent(row.present_students, row.total_students)
    ])
  ];
}

function renderQr(data) {
  currentSessionId = data.sessionId || currentSessionId;
  currentValidity = data.validitySeconds || currentValidity;
  qrBox.innerHTML = `<img alt="AttendSecure QR" src="${data.qrDataUrl}">`;
  scanUrl.textContent = data.scanUrl;
  syncActiveSessionLabels();
  currentValidityLabel.textContent = `${Math.round(currentValidity / 60)} minutes`;
}

async function startSessionPlan(planId) {
  try {
    const data = await api(`/api/faculty/session-plans/${planId}/start`, { method: 'POST' });
    currentSessionId = data.sessionId;
    currentValidity = data.validitySeconds || currentValidity;
    currentRadiusLabel.textContent = `${data.plan?.geo_radius_meters || 75} meters`;
    currentValidityLabel.textContent = `${Math.round((data.validitySeconds || currentValidity) / 60)} minutes`;
    syncActiveSessionLabels();
    currentRoomLatitude.textContent = data.plan?.room_latitude || 'Not captured';
    currentRoomLongitude.textContent = data.plan?.room_longitude || 'Not captured';
    qrBox.textContent = 'QR is ready. Click View QR or Generate QR to display it.';
    scanUrl.textContent = 'QR hidden until you request it.';
    socket.emit('join-session', currentSessionId);
    setAlert(`Session plan started successfully. QR expires in ${Math.round(data.validitySeconds / 60)} minutes.`, 'success');
    reloadSessionPlans();
    refreshStatus(false);
  } catch (error) {
    setAlert(error.message, 'error');
  }
}

async function reloadSessionPlans() {
  try {
    const { plans } = await api('/api/faculty/session-plans');
    renderSessionPlans(plans || []);
    setAlert('Saved sessions loaded successfully', 'success');
  } catch (error) {
    setAlert(error.message, 'error');
  }
}

async function reloadActiveSessions() {
  try {
    const { sessions } = await api('/api/faculty/active-sessions');
    renderActiveSessionList(sessions || []);
  } catch (error) {
    setAlert(error.message, 'error');
  }
}

sessionPlanForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const validitySeconds = getPresetValidity();
    const assignedFacultyNames = [...assignedFacultySelect.selectedOptions].map((option) => option.value).join(', ');
    const sectionId = sessionSection.value;
    const subjectName = getSessionSubjectName();
    const roomLatitude = sessionRoomLatitude.value;
    const roomLongitude = sessionRoomLongitude.value;
    const roomAccuracy = sessionRoomAccuracy.value;
    if (!subjectName) {
      return setAlert('Enter a subject name before saving the session plan', 'error');
    }
    if (!roomLatitude || !roomLongitude) {
      return setAlert('Capture the room location before saving the session plan', 'error');
    }
    const data = await api('/api/faculty/session-plans', {
      method: 'POST',
      body: JSON.stringify({
        session_name: sessionPlanForm.session_name.value,
        session_code: sessionPlanForm.session_code.value,
        sectionId,
        subjectName,
        validitySeconds,
        geo_radius_meters: sessionPlanForm.geo_radius_meters.value,
        assigned_faculty_names: assignedFacultyNames,
        room_latitude: roomLatitude,
        room_longitude: roomLongitude,
        room_accuracy_meters: roomAccuracy
      })
    });
    setAlert(`Session plan saved successfully (${data.planId}).`, 'success');
    closeSessionModal();
    reloadSessionPlans();
  } catch (error) {
    setAlert(error.message, 'error');
  }
});

openSessionPlan?.addEventListener('click', openSessionModal);
openSessionPlanSmall?.addEventListener('click', openSessionModal);
openEndSession?.addEventListener('click', openEndSessionModal);
closeSessionPlan?.addEventListener('click', closeSessionModal);
closeEndSession?.addEventListener('click', closeEndSessionModal);
sessionPlanModal?.addEventListener('click', (event) => {
  if (event.target === sessionPlanModal) closeSessionModal();
});
endSessionModal?.addEventListener('click', (event) => {
  if (event.target === endSessionModal) closeEndSessionModal();
});
qrValidityPreset.addEventListener('change', () => {
  customValidityWrap.classList.toggle('hidden', qrValidityPreset.value !== 'custom');
});

sessionDepartment?.addEventListener('change', () => {
  refreshSectionSubjectOptions();
});

sessionSection?.addEventListener('change', () => {
  const section = getSelectedSection();
  if (section) fillSectionLocation(section);
});

captureRoomLocation?.addEventListener('click', () => {
  if (!navigator.geolocation) {
    setAlert('Geolocation is not supported on this device', 'error');
    return;
  }
  setAlert('Fetching exact room coordinates...');
  navigator.geolocation.getCurrentPosition((position) => {
    sessionRoomLatitude.value = position.coords.latitude.toFixed(7);
    sessionRoomLongitude.value = position.coords.longitude.toFixed(7);
    sessionRoomAccuracy.value = Math.round(position.coords.accuracy || 0);
    updateRoomSummary();
    setAlert(`Room location captured with ${Math.round(position.coords.accuracy || 0)}m accuracy`, 'success');
  }, () => {
    setAlert('Location permission denied. Please allow location access.', 'error');
  }, {
    enableHighAccuracy: true,
    timeout: 15000,
    maximumAge: 0
  });
});

useSectionLocation?.addEventListener('click', () => {
  const section = getSelectedSection();
  if (!section) {
    setAlert('Select a department section first', 'error');
    return;
  }
  fillSectionLocation(section);
  setAlert('Section coordinates loaded successfully', 'success');
});

async function refreshQr() {
  if (!currentSessionId) return setAlert('Start a session first', 'error');
  if (!currentRoomLatitude.textContent || currentRoomLatitude.textContent === 'Not captured') {
    return setAlert('Capture the room location before refreshing the QR code', 'error');
  }
  try {
    const data = await api(`/api/faculty/sessions/${currentSessionId}/refresh-qr`, {
      method: 'POST',
      body: JSON.stringify({ validitySeconds: currentValidity })
    });
    renderQr(data);
    setAlert('QR token refreshed and saved successfully', 'success');
  } catch (error) {
    setAlert(error.message, 'error');
  }
}

async function deleteSessionPlan(planId) {
  try {
    await api(`/api/faculty/session-plans/${planId}`, { method: 'DELETE' });
    setAlert('Session plan deleted successfully', 'success');
    reloadSessionPlans();
  } catch (error) {
    setAlert(error.message, 'error');
  }
}

async function endSelectedSession(sessionId) {
  try {
    const result = await api(`/api/faculty/sessions/${sessionId}/end`, { method: 'POST' });
    setAlert(`Session ended and saved successfully. Absence notifications logged for ${result.absentCount} students.`, 'success');
    currentSessionId = null;
    syncActiveSessionLabels();
    closeEndSessionModal();
    loadFaculty();
  } catch (error) {
    setAlert(error.message, 'error');
  }
}

async function refreshStatus(showMessage = false) {
  if (!currentSessionId) {
    if (showMessage) {
      setAlert('No active session selected to refresh', 'error');
    }
    return;
  }
  try {
    const { session, students } = await api(`/api/faculty/sessions/${currentSessionId}/status`);
    currentRows = students;
    totalStudents.textContent = session.total_students;
    presentStudents.textContent = session.present_students;
    attendancePercent.textContent = percent(session.present_students, session.total_students);
    studentRows.innerHTML = students.map((student) => (
      `<tr>
        <td>${student.roll_no}</td>
        <td>${student.full_name}</td>
        <td><span class="status ${student.status === 'absent' ? 'absent' : 'present'}">${student.status}</span></td>
        <td>${student.marked_at ? formatExactDateTime(student.marked_at) : '-'}</td>
        <td><button class="secondary" type="button" onclick="markManual(${student.id})">Mark Present</button></td>
      </tr>`
    )).join('');
    if (showMessage) setAlert('Live attendance status refreshed successfully', 'success');
  } catch (error) {
    setAlert(error.message, 'error');
  }
}

async function markManual(studentId) {
  try {
    await api(`/api/faculty/sessions/${currentSessionId}/manual`, {
      method: 'POST',
      body: JSON.stringify({ studentId, status: 'manual_present' })
    });
    setAlert('Manual attendance saved successfully', 'success');
    refreshStatus(false);
  } catch (error) {
    setAlert(error.message, 'error');
  }
}

function exportCurrentCsv() {
  if (!currentRows.length) return setAlert('No session data to export', 'error');
  downloadCsv('attendance-session.csv', [
    ['Roll No', 'Name', 'Status', 'Marked At'],
    ...currentRows.map((row) => [row.roll_no, row.full_name, row.status, row.marked_at || ''])
  ]);
  setAlert('Attendance CSV exported successfully', 'success');
}

function exportReportsCsv() {
  if (!currentReports.length) return setAlert('No report data to export', 'error');
  downloadCsv('faculty-reports.csv', reportRowsForExport());
  setAlert('Reports exported successfully as CSV', 'success');
}

function exportReportsExcel() {
  if (!currentReports.length) return setAlert('No report data to export', 'error');
  const rows = reportRowsForExport();
  downloadExcelTable('faculty-reports.xls', rows[0], rows.slice(1));
  setAlert('Reports exported successfully as Excel', 'success');
}

function exportReportsPdf() {
  if (!currentReports.length) return setAlert('No report data to export', 'error');
  const rows = reportRowsForExport();
  openPrintableTable('AttendSecure Report Export', rows[0], rows.slice(1));
  setAlert('Reports prepared for PDF printing', 'success');
}

function exportFacultyProfileCsv() {
  const profile = currentFacultyProfile || {};
  downloadCsv('faculty-profile.csv', [
    ['Field', 'Value'],
    ['Name', profile.name || ''],
    ['Email', profile.email || ''],
    ['Employee Code', profile.employee_code || ''],
    ['Department', profile.department_name || ''],
    ['Phone', profile.phone || ''],
    ['Last Login', profile.last_login_at ? formatExactDateTime(profile.last_login_at) : '']
  ]);
  setAlert('Faculty profile exported successfully', 'success');
}

function exportFacultyStudentsCsv() {
  if (!currentFacultyStudents.length) return setAlert('No student data to export', 'error');
  downloadCsv('faculty-students.csv', facultyStudentRowsForExport());
  setAlert('Student data exported successfully as CSV', 'success');
}

function exportFacultyStudentsExcel() {
  if (!currentFacultyStudents.length) return setAlert('No student data to export', 'error');
  const rows = facultyStudentRowsForExport();
  downloadExcelTable('faculty-students.xls', rows[0], rows.slice(1));
  setAlert('Student data exported successfully as Excel', 'success');
}

function exportFacultyStudentsPdf() {
  if (!currentFacultyStudents.length) return setAlert('No student data to export', 'error');
  const rows = facultyStudentRowsForExport();
  openPrintableTable('AttendSecure Student Export', rows[0], rows.slice(1));
  setAlert('Student data prepared for PDF printing', 'success');
}

async function previewFacultyStudents() {
  const params = new URLSearchParams();
  if (facultyStudentSection.value) params.set('sectionId', facultyStudentSection.value);
  if (facultyStudentYear.value) params.set('year', facultyStudentYear.value);
  if (facultyStudentSemester.value) params.set('semester', facultyStudentSemester.value);
  const { students, summary } = await api(`/api/faculty/students/export?${params.toString()}`);
  currentFacultyStudents = students || [];
  facultyStudentSummary.innerHTML = (summary || []).length
    ? summary.map((row) => `<div class="insight-item"><span>${row.department_name} Year ${row.year} ${row.section_name}</span><strong>${row.total_students} students</strong></div>`).join('')
    : '<div class="empty-state">No students found for this selection.</div>';
  setAlert(`Student preview loaded successfully (${currentFacultyStudents.length} records)`, 'success');
}

function showFacultyProfileView() {
  facultyProfileView.classList.remove('hidden');
  facultyProfileEdit.classList.add('hidden');
  setAlert('Faculty profile data displayed successfully', 'success');
}

function showFacultyProfileEdit() {
  facultyProfileEdit.classList.remove('hidden');
  facultyProfileView.classList.add('hidden');
  setAlert('Faculty profile edit opened successfully', 'success');
}

facultyShowProfile?.addEventListener('click', showFacultyProfileView);
facultyEditProfile?.addEventListener('click', showFacultyProfileEdit);
facultyExportProfile?.addEventListener('click', exportFacultyProfileCsv);

facultyProfileFormEl?.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    await api('/api/faculty/profile', { method: 'PUT', body: JSON.stringify(formJson(facultyProfileFormEl)) });
    setAlert('Faculty profile saved successfully', 'success');
    loadFaculty();
  } catch (error) {
    setAlert(error.message, 'error');
  }
});

reportFilterFormEl.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const filters = new URLSearchParams();
    Object.entries(formJson(reportFilterFormEl)).forEach(([key, value]) => {
      if (value) filters.set(key, value);
    });
    const { reports } = await api(`/api/faculty/reports?${filters.toString()}`);
    renderReports(reports);
    setAlert('Report filters saved successfully', 'success');
  } catch (error) {
    setAlert(error.message, 'error');
  }
});

function clearReportFilters() {
  reportFilterFormEl.reset();
  api('/api/faculty/reports')
    .then(({ reports }) => {
      renderReports(reports);
      setAlert('Report filters cleared successfully', 'success');
    })
    .catch((error) => setAlert(error.message, 'error'));
}

facultyStudentExportForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    await previewFacultyStudents();
  } catch (error) {
    setAlert(error.message, 'error');
  }
});

facultyStudentCsv.addEventListener('click', exportFacultyStudentsCsv);
facultyStudentExcel.addEventListener('click', exportFacultyStudentsExcel);
facultyStudentPdf.addEventListener('click', exportFacultyStudentsPdf);

window.startSessionPlan = startSessionPlan;
window.refreshQr = refreshQr;
window.refreshStatus = refreshStatus;
window.markManual = markManual;
window.exportCurrentCsv = exportCurrentCsv;
window.exportReportsCsv = exportReportsCsv;
window.exportReportsExcel = exportReportsExcel;
window.exportReportsPdf = exportReportsPdf;
window.clearReportFilters = clearReportFilters;
window.reloadSessionPlans = reloadSessionPlans;
window.reloadActiveSessions = reloadActiveSessions;
window.showCurrentQr = showCurrentQr;
window.deleteSessionPlan = deleteSessionPlan;
window.endSelectedSession = endSelectedSession;

loadFaculty();
onMasterDataChanged(() => loadFaculty(false));
socket.on('attendance-updated', () => refreshStatus(false));
socket.on('attendance-global-updated', () => loadFaculty());
socket.on('master-data-updated', () => {
  masterDataStore.refresh('socket-master-data-updated').catch(() => {});
  loadFaculty(false);
});
