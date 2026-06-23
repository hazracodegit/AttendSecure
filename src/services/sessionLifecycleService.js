const db = require('../../config/db');
const { sendAbsenceNotifications, sendLowAttendanceAlerts } = require('./notificationService');

async function ensureAbsentAttendanceRecords(sessionId) {
  const sessionRows = await db.query(
    `SELECT s.id, s.section_id, s.subject_id, s.session_date, sec.department_id
       FROM attendance_sessions s
       JOIN sections sec ON sec.id = s.section_id
      WHERE s.id = :sessionId`,
    { sessionId }
  );

  if (!sessionRows.length) {
    throw new Error('Attendance session not found');
  }

  const session = sessionRows[0];
  const students = await db.query(
    `SELECT st.id
       FROM students st
      WHERE st.section_id = :sectionId`,
    { sectionId: session.section_id }
  );
  const existingRows = await db.query(
    `SELECT student_id
       FROM attendance_records
      WHERE attendance_session_id = :sessionId`,
    { sessionId }
  );
  const existing = new Set(existingRows.map((row) => String(row.student_id)));

  await db.transaction(async (connection) => {
    for (const student of students) {
      if (existing.has(String(student.id))) continue;
      await connection.execute(
        `INSERT INTO attendance_records
          (attendance_session_id, student_id, status, marked_by, source, department_id, section_id, subject_id, session_date)
         VALUES (:sessionId, :studentId, 'absent', NULL, 'manual', :departmentId, :sectionId, :subjectId, :sessionDate)`,
        {
          sessionId,
          studentId: student.id,
          departmentId: session.department_id,
          sectionId: session.section_id,
          subjectId: session.subject_id,
          sessionDate: session.session_date
        }
      );
    }
  });

  return session;
}

async function finalizeSession(sessionId) {
  const session = await ensureAbsentAttendanceRecords(sessionId);

  const result = await db.query(
    `UPDATE attendance_sessions
        SET status = 'ended',
            ended_at = CURRENT_TIMESTAMP
      WHERE id = :sessionId
        AND status = 'active'`,
    { sessionId }
  );

  if (!result.affectedRows) {
    return null;
  }

  await db.query(
    `UPDATE session_plans
        SET status = 'draft',
            updated_at = CURRENT_TIMESTAMP
      WHERE id = (SELECT template_id FROM attendance_sessions WHERE id = :sessionId)`,
    { sessionId }
  );

  const absentCount = await sendAbsenceNotifications(sessionId);
  const lowAttendanceCount = await sendLowAttendanceAlerts(sessionId);

  return {
    sessionId,
    sectionId: session.section_id,
    absentCount,
    lowAttendanceCount
  };
}

async function processExpiredSessions() {
  const sessions = await db.query(
    `SELECT id
       FROM attendance_sessions
      WHERE status = 'active'
        AND qr_expires_at <= CURRENT_TIMESTAMP`
  );

  const results = [];
  for (const session of sessions) {
    const closed = await finalizeSession(session.id);
    if (closed) {
      results.push(closed);
    }
  }

  return results;
}

module.exports = {
  ensureAbsentAttendanceRecords,
  finalizeSession,
  processExpiredSessions
};
