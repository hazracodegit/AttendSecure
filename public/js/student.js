const studentSocket = io();
const studentProfileView = document.getElementById('studentProfileView');
const studentProfileEdit = document.getElementById('studentProfileEdit');
const studentShowProfile = document.getElementById('studentShowProfile');
const studentEditProfile = document.getElementById('studentEditProfile');
const studentExportProfile = document.getElementById('studentExportProfile');
const studentDonut = document.getElementById('studentDonut');
const studentBars = document.getElementById('studentBars');
const studentProfileFormEl = document.getElementById('studentProfileForm');
const studentProfileForm = studentProfileFormEl;
const studentInsights = document.getElementById('studentInsights');
const percentageRows = document.getElementById('percentageRows');
const dailyRows = document.getElementById('dailyRows');
const historyRows = document.getElementById('historyRows');
const studentProfile = document.getElementById('studentProfile');
const geoProfile = document.getElementById('geoProfile');
const totalSessions = document.getElementById('totalSessions');
const presentSessions = document.getElementById('presentSessions');
const absentSessions = document.getElementById('absentSessions');
const overallPercentage = document.getElementById('overallPercentage');
let currentStudentProfile = {};

async function loadStudent(showMessage = false) {
  try {
    await requireRole('student');
    masterDataStore.refresh('student-load').catch(() => {});
    const data = await api('/api/student/dashboard');
    const totals = data.totals || {};
    const total = Number(totals.total_sessions || 0);
    const present = Number(totals.present_sessions || 0);
    const absent = Number(totals.absent_sessions || 0);
    const overall = Number(totals.overall_percentage || 0);

    totalSessions.textContent = total;
    presentSessions.textContent = present;
    absentSessions.textContent = absent;
    overallPercentage.textContent = `${overall}%`;

    percentageRows.innerHTML = data.percentages.map((row) => {
      const value = Number(row.percentage || 0);
      const low = value < data.threshold;
      return `<tr>
        <td>${row.subject_name}</td>
        <td>${row.attended_sessions}</td>
        <td>${row.total_sessions}</td>
        <td><div class="progress"><div style="width:${Math.min(100, value)}%"></div></div>${value}%</td>
        <td>${low ? `<span class="status absent">Shortage</span>` : `<span class="status present">Good</span>`}</td>
      </tr>`;
    }).join('');

    dailyRows.innerHTML = data.dailyStatus.map((row) => {
      const dayAbsent = Number(row.absent_sessions || 0);
      return `<tr>
        <td>${formatExactDate(row.session_date)}</td>
        <td>${row.present_sessions}</td>
        <td>${row.absent_sessions}</td>
        <td><span class="status ${dayAbsent ? 'absent' : 'present'}">${dayAbsent ? 'Absent recorded' : 'All present'}</span></td>
      </tr>`;
    }).join('');

    historyRows.innerHTML = data.history.map((row) => (
      `<tr>
        <td>${formatExactDate(row.session_date)}</td>
        <td>${row.subject_name}</td>
        <td><span class="status ${row.status === 'absent' ? 'absent' : row.status === 'pending' ? 'skipped' : 'present'}">${row.status}</span></td>
        <td>${row.marked_at ? formatExactDateTime(row.marked_at) : '-'}</td>
      </tr>`
    )).join('');

    const shortageSubjects = data.percentages.filter((row) => Number(row.percentage || 0) < data.threshold).length;
    const subjectBars = (data.percentages || []).slice(0, 4).map((row) => {
      const value = Math.max(0, Math.min(100, Number(row.percentage || 0)));
      return `<div class="mini-bar"><span>${row.subject_name}</span><div class="mini-bar-track"><div class="mini-bar-fill" style="--width:${value}%"></div></div></div>`;
    }).join('');
    studentBars.innerHTML = subjectBars || '<div class="muted">No subject data yet</div>';
    studentDonut.style.setProperty('--fill', `${Math.max(0, Math.min(100, overall))}%`);
    studentInsights.innerHTML = [
      ['Current Attendance', `${overall}%`],
      ['Required Minimum', `${data.threshold}%`],
      ['Shortage Subjects', shortageSubjects],
      ['Last Updated', new Date().toLocaleTimeString()]
    ].map(([label, value]) => `<div class="insight-item"><span>${label}</span><strong>${value}</strong></div>`).join('');

    const profile = data.profile || {};
    currentStudentProfile = profile;
    studentProfile.innerHTML = [
      ['Name', profile.full_name],
      ['Roll No', profile.roll_no],
      ['Email', profile.email],
      ['Password', 'Hidden for security. Use New Password to change it.'],
      ['Department', profile.department_name],
      ['Year / Section', `Year ${profile.year || '-'} ${profile.section_name || ''}`],
      ['Phone', profile.phone || 'Not added'],
      ['Guardian Phone', profile.guardian_phone || 'Not added']
    ].map(([label, value]) => `<div class="profile-item"><span>${label}</span><strong>${value || '-'}</strong></div>`).join('');
    studentProfileForm.full_name.value = profile.full_name || '';
    studentProfileForm.email.value = profile.email || '';
    studentProfileForm.phone.value = profile.phone || '';
    studentProfileForm.guardian_phone.value = profile.guardian_phone || '';
    studentProfileForm.password.value = '';

    geoProfile.innerHTML = [
      ['Classroom', profile.classroom_name],
      ['Allowed Radius', `${profile.geo_radius_meters || 0} meters`],
      ['Last Login', profile.last_login_at ? formatExactDateTime(profile.last_login_at) : 'First login'],
      ['Guardian Phone', profile.guardian_phone || 'Not added']
    ].map(([label, value]) => `<div class="profile-item"><span>${label}</span><strong>${value || '-'}</strong></div>`).join('');
    if (showMessage) setAlert('Student dashboard refreshed successfully', 'success');
  } catch (error) {
    setAlert(error.message, 'error');
  }
}

studentProfileFormEl?.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    await api('/api/student/profile', { method: 'PUT', body: JSON.stringify(formJson(studentProfileFormEl)) });
    setAlert('Student profile saved successfully', 'success');
    loadStudent();
  } catch (error) {
    setAlert(error.message, 'error');
  }
});

function exportStudentProfileCsv() {
  downloadCsv('student-profile.csv', [
    ['Field', 'Value'],
    ['Name', currentStudentProfile.full_name || ''],
    ['Roll No', currentStudentProfile.roll_no || ''],
    ['Email', currentStudentProfile.email || ''],
    ['Phone', currentStudentProfile.phone || ''],
    ['Guardian Phone', currentStudentProfile.guardian_phone || ''],
    ['Department', currentStudentProfile.department_name || '']
  ]);
  setAlert('Student profile exported successfully', 'success');
}

function showStudentProfileView() {
  studentProfileView.classList.remove('hidden');
  studentProfileEdit.classList.add('hidden');
  setAlert('Student profile data displayed successfully', 'success');
}

function showStudentProfileEdit() {
  studentProfileEdit.classList.remove('hidden');
  studentProfileView.classList.add('hidden');
  setAlert('Student profile edit opened successfully', 'success');
}

studentShowProfile?.addEventListener('click', showStudentProfileView);
studentEditProfile?.addEventListener('click', showStudentProfileEdit);
studentExportProfile?.addEventListener('click', exportStudentProfileCsv);

loadStudent();
setInterval(() => loadStudent(false), 20000);
studentSocket.on('master-data-updated', () => {
  masterDataStore.refresh('student-socket-master-data-updated').catch(() => {});
  loadStudent(false);
});
studentSocket.on('attendance-global-updated', () => loadStudent(false));
