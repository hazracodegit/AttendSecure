const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../../config/db');
const { requireAuth } = require('../middleware/auth');
const { distanceMeters, isWithinRadius } = require('../services/locationService');

const router = express.Router();
router.use(requireAuth('student'));

async function getStudent(userId) {
  const rows = await db.query('SELECT * FROM students WHERE user_id = :userId', { userId });
  if (!rows.length) {
    throw Object.assign(new Error('Student profile not found'), { status: 404 });
  }
  return rows[0];
}

function parseDbUtc(value) {
  if (!value) return 0;
  if (value instanceof Date) return value.getTime();
  const text = String(value).trim();
  const isoText = text.includes('T') ? text : text.replace(' ', 'T');
  return new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(isoText) ? isoText : `${isoText}Z`).getTime();
}

async function writeAttendanceLog(connection, req, sessionId, studentId, payload) {
  await connection.execute(
    `INSERT INTO attendance_logs
      (attendance_session_id, student_id, action, success, message, latitude, longitude, distance_meters, ip_address, user_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      sessionId,
      studentId || null,
      payload.action || 'mark_attendance',
      payload.success ? 1 : 0,
      payload.message || null,
      payload.latitude ?? null,
      payload.longitude ?? null,
      payload.distance_meters ?? null,
      req.ip,
      String(req.headers['user-agent'] || '').slice(0, 255)
    ]
  );
}

router.post('/mark-attendance', async (req, res, next) => {
  try {
    const student = await getStudent(req.session.user.id);
    const { token, latitude, longitude } = req.body;
    const sessionRows = await db.query(
      `SELECT s.*, sec.classroom_lat, sec.classroom_lng, sec.geo_radius_meters
         FROM attendance_sessions s
         JOIN sections sec ON sec.id = s.section_id
        WHERE s.secure_token = :token AND s.status = 'active'`,
      { token }
    );

    if (!sessionRows.length) {
      return res.status(404).json({ message: 'Attendance session is invalid or ended' });
    }

    const session = sessionRows[0];
    const sessionMeta = await db.query(
      `SELECT s.id, s.section_id, s.subject_id, s.session_date, sec.department_id
         FROM attendance_sessions s
         JOIN sections sec ON sec.id = s.section_id
        WHERE s.id = :sessionId`,
      { sessionId: session.id }
    );
    const meta = sessionMeta[0] || session;
    const roomLatitude = session.room_latitude ?? session.classroom_lat;
    const roomLongitude = session.room_longitude ?? session.classroom_lng;
    const roomRadius = session.geo_radius_meters || 75;
    if (parseDbUtc(session.qr_expires_at) < Date.now()) {
      await writeAttendanceLog(db, req, session.id, student.id, {
        success: false,
        message: 'QR code expired'
      });
      return res.status(410).json({ message: 'QR code expired. Please scan the latest QR.' });
    }
    if (Number(session.section_id) !== Number(student.section_id)) {
      await writeAttendanceLog(db, req, session.id, student.id, {
        success: false,
        message: 'QR is not for student section'
      });
      return res.status(403).json({ message: 'This QR is not for your section' });
    }

    const studentLat = Number(latitude);
    const studentLng = Number(longitude);
    const roomLat = Number(roomLatitude);
    const roomLng = Number(roomLongitude);
    if (!Number.isFinite(studentLat) || !Number.isFinite(studentLng)) {
      await writeAttendanceLog(db, req, session.id, student.id, {
        success: false,
        message: 'Student location missing'
      });
      return res.status(400).json({ message: 'Student location is required for QR attendance' });
    }
    if (!Number.isFinite(roomLat) || !Number.isFinite(roomLng)) {
      await writeAttendanceLog(db, req, session.id, student.id, {
        success: false,
        message: 'Faculty room location missing'
      });
      return res.status(409).json({ message: 'Faculty room location is not available for this session' });
    }
    const meters = distanceMeters(
      roomLat,
      roomLng,
      studentLat,
      studentLng
    );
    const allowed = isWithinRadius(
      roomLat,
      roomLng,
      studentLat,
      studentLng,
      Number(roomRadius)
    );
    const duplicates = await db.query(
      `SELECT id FROM attendance_records
        WHERE attendance_session_id = :sessionId AND student_id = :studentId`,
      { sessionId: session.id, studentId: student.id }
    );
    if (duplicates.length) {
      await writeAttendanceLog(db, req, session.id, student.id, {
        success: false,
        message: 'Duplicate attendance attempt',
        latitude: studentLat,
        longitude: studentLng,
        distance_meters: meters
      });
      return res.status(409).json({ message: 'Attendance already marked for this session' });
    }

    await db.transaction(async (connection) => {
      await connection.execute(
        `INSERT INTO geolocation_logs
          (attendance_session_id, student_id, latitude, longitude, distance_meters, allowed, ip_address, user_agent)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          session.id,
          student.id,
          studentLat,
          studentLng,
          meters,
          allowed,
          req.ip,
          String(req.headers['user-agent'] || '').slice(0, 255)
        ]
      );

      if (!allowed) {
        await writeAttendanceLog(connection, req, session.id, student.id, {
          success: false,
          message: 'Outside classroom radius',
          latitude: studentLat,
          longitude: studentLng,
          distance_meters: meters
        });
        return;
      }

      await connection.execute(
        `INSERT INTO attendance_records
          (attendance_session_id, student_id, status, latitude, longitude, distance_meters, marked_by, source, department_id, section_id, subject_id, session_date)
         VALUES (?, ?, 'present', ?, ?, ?, ?, 'qr', ?, ?, ?, ?)`,
        [session.id, student.id, studentLat, studentLng, meters, req.session.user.id, meta.department_id, meta.section_id, meta.subject_id, meta.session_date]
      );
      await writeAttendanceLog(connection, req, session.id, student.id, {
        success: true,
        message: 'Attendance marked',
        latitude: studentLat,
        longitude: studentLng,
        distance_meters: meters
      });
    });

    if (!allowed) {
      return res.status(403).json({
        message: `Outside classroom radius. Distance: ${Math.round(meters)}m`,
        distanceMeters: meters
      });
    }

    req.app.get('emitAttendanceUpdate')(session.id);
    res.status(201).json({ message: 'Attendance marked successfully', distanceMeters: meters });
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT') {
      return res.status(409).json({ message: 'Attendance already marked for this session' });
    }
    next(error);
  }
});

router.get('/dashboard', async (req, res, next) => {
  try {
    const student = await getStudent(req.session.user.id);
    const [profileRows, history, percentages, totals, dailyStatus] = await Promise.all([
      db.query(
        `SELECT st.roll_no, st.full_name, st.phone, st.guardian_phone, u.email, u.last_login_at,
                d.name AS department_name, sec.year, sec.name AS section_name,
                sec.classroom_name, sec.geo_radius_meters
           FROM students st
           JOIN users u ON u.id = st.user_id
           JOIN departments d ON d.id = st.department_id
           JOIN sections sec ON sec.id = st.section_id
          WHERE st.id = :studentId`,
        { studentId: student.id }
      ),
      db.query(
        `SELECT s.session_date, s.started_at, subj.name AS subject_name,
                COALESCE(ar.status, CASE WHEN s.status = 'active' THEN 'pending' ELSE 'absent' END) AS status,
                ar.marked_at, s.status AS session_status
           FROM attendance_sessions s
           JOIN subjects subj ON subj.id = s.subject_id
           LEFT JOIN attendance_records ar ON ar.attendance_session_id = s.id AND ar.student_id = :studentId
          WHERE s.section_id = :sectionId
          ORDER BY s.started_at DESC
          LIMIT 80`,
        { studentId: student.id, sectionId: student.section_id }
      ),
      db.query(
        `SELECT subj.name AS subject_name,
                SUM(CASE WHEN s.status = 'ended' THEN 1 ELSE 0 END) AS total_sessions,
                SUM(CASE WHEN s.status = 'ended' AND ar.status IN ('present', 'manual_present') THEN 1 ELSE 0 END) AS attended_sessions,
                ROUND((SUM(CASE WHEN s.status = 'ended' AND ar.status IN ('present', 'manual_present') THEN 1 ELSE 0 END) / NULLIF(SUM(CASE WHEN s.status = 'ended' THEN 1 ELSE 0 END), 0)) * 100, 2) AS percentage
           FROM attendance_sessions s
           JOIN subjects subj ON subj.id = s.subject_id
           LEFT JOIN attendance_records ar ON ar.attendance_session_id = s.id AND ar.student_id = :studentId
          WHERE s.section_id = :sectionId
          GROUP BY subj.id, subj.name
          ORDER BY subj.name`,
        { studentId: student.id, sectionId: student.section_id }
      ),
      db.query(
        `SELECT SUM(CASE WHEN s.status = 'ended' THEN 1 ELSE 0 END) AS total_sessions,
                SUM(CASE WHEN s.status = 'ended' AND ar.status IN ('present', 'manual_present') THEN 1 ELSE 0 END) AS present_sessions,
                SUM(CASE WHEN s.status = 'ended' AND COALESCE(ar.status, 'absent') = 'absent' THEN 1 ELSE 0 END) AS absent_sessions,
                ROUND((SUM(CASE WHEN s.status = 'ended' AND ar.status IN ('present', 'manual_present') THEN 1 ELSE 0 END) / NULLIF(SUM(CASE WHEN s.status = 'ended' THEN 1 ELSE 0 END), 0)) * 100, 2) AS overall_percentage
           FROM attendance_sessions s
           LEFT JOIN attendance_records ar ON ar.attendance_session_id = s.id AND ar.student_id = :studentId
          WHERE s.section_id = :sectionId`,
        { studentId: student.id, sectionId: student.section_id }
      ),
      db.query(
        `SELECT s.session_date,
                SUM(CASE WHEN s.status = 'ended' THEN 1 ELSE 0 END) AS total_sessions,
                SUM(CASE WHEN s.status = 'ended' AND ar.status IN ('present', 'manual_present') THEN 1 ELSE 0 END) AS present_sessions,
                SUM(CASE WHEN s.status = 'ended' AND COALESCE(ar.status, 'absent') = 'absent' THEN 1 ELSE 0 END) AS absent_sessions
           FROM attendance_sessions s
           LEFT JOIN attendance_records ar ON ar.attendance_session_id = s.id AND ar.student_id = :studentId
          WHERE s.section_id = :sectionId
          GROUP BY s.session_date
          ORDER BY s.session_date DESC
          LIMIT 14`,
        { studentId: student.id, sectionId: student.section_id }
      )
    ]);

    res.json({
      student,
      profile: profileRows[0],
      history,
      percentages,
      totals: totals[0],
      dailyStatus,
      threshold: Number(process.env.LOW_ATTENDANCE_THRESHOLD || 75)
    });
  } catch (error) {
    next(error);
  }
});

router.put('/profile', async (req, res, next) => {
  try {
    const student = await getStudent(req.session.user.id);
    const { full_name, email, phone, guardian_phone, password } = req.body;
    await db.transaction(async (connection) => {
      await connection.execute('UPDATE users SET name = ?, email = ? WHERE id = ?', [
        full_name,
        email,
        req.session.user.id
      ]);
      await connection.execute(
        'UPDATE students SET full_name = ?, phone = ?, guardian_phone = ? WHERE id = ?',
        [full_name, phone || null, guardian_phone || null, student.id]
      );
      if (password) {
        const passwordHash = await bcrypt.hash(password, 10);
        await connection.execute('UPDATE users SET password_hash = ? WHERE id = ?', [
          passwordHash,
          req.session.user.id
        ]);
      }
    });
    req.session.user.name = full_name;
    req.session.user.email = email;
    res.json({ message: 'Profile updated' });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
