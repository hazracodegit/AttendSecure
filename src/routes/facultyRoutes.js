const express = require('express');
const bcrypt = require('bcryptjs');
const os = require('os');
const db = require('../../config/db');
const { requireAuth } = require('../middleware/auth');
const { createSecureToken, hashToken, createQrDataUrl } = require('../services/qrService');
const { getMasterData } = require('../services/masterDataService');
const { finalizeSession } = require('../services/sessionLifecycleService');

const router = express.Router();
router.use(requireAuth('faculty'));

async function getFacultyId(userId) {
  const rows = await db.query('SELECT id FROM faculty WHERE user_id = :userId', { userId });
  if (!rows.length) {
    throw Object.assign(new Error('Faculty profile not found'), { status: 404 });
  }
  return rows[0].id;
}

function normalizeValidity(value, fallback = 600) {
  return Math.min(600, Math.max(60, Number(value || fallback)));
}

function getLanHost(fallbackHost) {
  const interfaces = os.networkInterfaces();
  const port = fallbackHost.includes(':') ? fallbackHost.split(':').pop() : (process.env.PORT || 3000);
  const candidates = Object.entries(interfaces)
    .flatMap(([name, rows]) => (rows || []).map((row) => ({ name, ...row })))
    .filter((row) => row.family === 'IPv4' && !row.internal && !row.address.startsWith('169.254.'))
    .sort((left, right) => {
      const leftPreferred = /wi-?fi|wireless|ethernet/i.test(left.name) ? 0 : 1;
      const rightPreferred = /wi-?fi|wireless|ethernet/i.test(right.name) ? 0 : 1;
      return leftPreferred - rightPreferred;
    });
  if (process.env.PUBLIC_QR_HOST) {
    const publicHost = process.env.PUBLIC_QR_HOST.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
    return publicHost.includes(':') ? publicHost : `${publicHost}:${port}`;
  }
  if (candidates.length) {
    return `${candidates[0].address}:${port}`;
  }
  return fallbackHost;
}

function buildScanUrl(req, token) {
  const configuredUrl = process.env.APP_URL || '';
  const configuredHost = configuredUrl ? new URL(configuredUrl).host : '';
  const requestHost = req.get('host') || `localhost:${process.env.PORT || 3000}`;
  const publicQrUrl = process.env.PUBLIC_QR_HOST && /^https?:\/\//i.test(process.env.PUBLIC_QR_HOST)
    ? new URL(process.env.PUBLIC_QR_HOST)
    : null;
  const host = /^(localhost|127\.0\.0\.1|\[::1\])(?::|$)/.test(configuredHost || requestHost)
    ? getLanHost(requestHost)
    : (configuredHost || requestHost);
  const protocol = publicQrUrl
    ? publicQrUrl.protocol.replace(':', '')
    : configuredUrl && !/localhost|127\.0\.0\.1|\[::1\]/.test(configuredHost)
    ? new URL(configuredUrl).protocol.replace(':', '')
    : (req.get('x-forwarded-proto') || req.protocol || 'http');
  const appUrl = `${protocol}://${host}`;
  const scanUrl = `${appUrl}/scan.html?token=${encodeURIComponent(token)}`;
  console.log(`QR scan URL: ${scanUrl}`);
  return scanUrl;
}

async function createSessionArtifact(req, sessionId) {
  const rows = await db.query(
    `SELECT id, secure_token, qr_validity_seconds, qr_expires_at
       FROM attendance_sessions
      WHERE id = :sessionId`,
    { sessionId }
  );
  if (!rows.length) {
    return null;
  }
  const session = rows[0];
  const scanUrl = buildScanUrl(req, session.secure_token);
  const qrDataUrl = await createQrDataUrl(scanUrl);
  return {
    sessionId: session.id,
    token: session.secure_token,
    scanUrl,
    qrDataUrl,
    validitySeconds: session.qr_validity_seconds,
    expiresAt: session.qr_expires_at
  };
}

async function auditQrToken(connection, sessionId, token, expiresAt) {
  await connection.execute(
    `UPDATE qr_tokens SET is_revoked = 1 WHERE attendance_session_id = ? AND is_revoked = 0`,
    [sessionId]
  );
  await connection.execute(
    `INSERT INTO qr_tokens (attendance_session_id, token_hash, expires_at)
     VALUES (?, ?, ?)`,
    [sessionId, hashToken(token), expiresAt]
  );
}

function normalizeSubjectName(value) {
  return String(value || '').trim().replace(/\s+/g, ' ');
}

function slugifySubjectCode(value) {
  const slug = normalizeSubjectName(value)
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 12);
  return slug || 'SUBJ';
}

async function resolveSubjectForSection(connection, sectionId, subjectName) {
  const sectionRows = await connection.execute(
    `SELECT department_id, year
       FROM sections
      WHERE id = ?`,
    [sectionId]
  );
  if (!sectionRows[0].length) {
    throw Object.assign(new Error('Section not found'), { status: 404 });
  }
  const section = sectionRows[0][0];
  const safeName = normalizeSubjectName(subjectName);
  if (!safeName) {
    throw Object.assign(new Error('Subject name is required'), { status: 400 });
  }

  const existingRows = await connection.execute(
    `SELECT id, code, name, semester
       FROM subjects
      WHERE department_id = ?
        AND LOWER(name) = LOWER(?)`,
    [section.department_id, safeName]
  );
  if (existingRows[0].length) {
    return existingRows[0][0];
  }

  let baseCode = slugifySubjectCode(safeName);
  let code = baseCode;
  let suffix = 1;
  while (true) {
    const conflictRows = await connection.execute(
      `SELECT id, code, name, semester
         FROM subjects
        WHERE department_id = ?
          AND LOWER(code) = LOWER(?)`,
      [section.department_id, code]
    );
    if (!conflictRows[0].length) {
      break;
    }
    suffix += 1;
    code = `${baseCode}-${suffix}`;
  }

  const semester = Number(section.year) || 1;
  const result = await connection.execute(
    `INSERT INTO subjects (department_id, code, name, semester)
     VALUES (?, ?, ?, ?)`,
    [section.department_id, code, safeName, semester]
  );
  return { id: result[0].insertId, code, name: safeName, semester };
}

router.get('/profile', async (req, res, next) => {
  try {
    const facultyId = await getFacultyId(req.session.user.id);
    const rows = await db.query(
      `SELECT u.name, u.email, u.role, u.last_login_at, f.employee_code, f.phone,
              d.name AS department_name, COUNT(a.id) AS assigned_classes
         FROM faculty f
         JOIN users u ON u.id = f.user_id
         JOIN departments d ON d.id = f.department_id
         LEFT JOIN faculty_subject_assignments a ON a.faculty_id = f.id
        WHERE f.id = :facultyId
        GROUP BY u.name, u.email, u.role, u.last_login_at, f.employee_code, f.phone, d.name`,
      { facultyId }
    );
    res.json({ profile: rows[0] });
  } catch (error) {
    next(error);
  }
});

router.put('/profile', async (req, res, next) => {
  try {
    const facultyId = await getFacultyId(req.session.user.id);
    const { name, email, employee_code, phone, password } = req.body;
    await db.transaction(async (connection) => {
      await connection.execute('UPDATE users SET name = ?, email = ? WHERE id = ?', [
        name,
        email,
        req.session.user.id
      ]);
      await connection.execute('UPDATE faculty SET employee_code = ?, phone = ? WHERE id = ?', [
        employee_code,
        phone || null,
        facultyId
      ]);
      if (password) {
        const passwordHash = await bcrypt.hash(password, 10);
        await connection.execute('UPDATE users SET password_hash = ? WHERE id = ?', [
          passwordHash,
          req.session.user.id
        ]);
      }
    });
    req.session.user.name = name;
    req.session.user.email = email;
    res.json({ message: 'Profile updated' });
  } catch (error) {
    next(error);
  }
});

router.get('/assignments', async (req, res, next) => {
  try {
    const facultyId = await getFacultyId(req.session.user.id);
    const assignments = await db.query(
      `SELECT a.id, d.name AS department_name, sec.id AS section_id, sec.year, sec.name AS section_name,
              subj.id AS subject_id, subj.code AS subject_code, subj.name AS subject_name, subj.semester
         FROM faculty_subject_assignments a
         JOIN sections sec ON sec.id = a.section_id
         JOIN departments d ON d.id = sec.department_id
         JOIN subjects subj ON subj.id = a.subject_id
        WHERE a.faculty_id = :facultyId
        ORDER BY d.name, sec.year, sec.name, subj.name`,
      { facultyId }
    );
    res.json({ assignments });
  } catch (error) {
    next(error);
  }
});

router.get('/faculty-directory', async (req, res, next) => {
  try {
    const { faculty } = await getMasterData({ activeOnly: true, includeStudents: false });
    res.json({ faculty });
  } catch (error) {
    next(error);
  }
});

router.get('/session-context', async (req, res, next) => {
  try {
    const facultyId = await getFacultyId(req.session.user.id);
    const [masterData, assignments] = await Promise.all([
      getMasterData({ activeOnly: true, includeStudents: false }),
      db.query(
        `SELECT a.id, d.name AS department_name, sec.id AS section_id, sec.year, sec.name AS section_name,
                subj.id AS subject_id, subj.code AS subject_code, subj.name AS subject_name, subj.semester
           FROM faculty_subject_assignments a
           JOIN sections sec ON sec.id = a.section_id
           JOIN departments d ON d.id = sec.department_id
           JOIN subjects subj ON subj.id = a.subject_id
          WHERE a.faculty_id = :facultyId
          ORDER BY d.name, sec.year, sec.name, subj.name`,
        { facultyId }
      )
    ]);
    res.json({ ...masterData, assignments });
  } catch (error) {
    next(error);
  }
});

router.get('/settings', async (req, res, next) => {
  try {
    const rows = await db.query('SELECT setting_key, setting_value FROM system_settings ORDER BY setting_key');
    const settings = Object.fromEntries(rows.map((row) => [row.setting_key, row.setting_value]));
    res.json({ settings });
  } catch (error) {
    next(error);
  }
});

router.get('/session-plans', async (req, res, next) => {
  try {
    const facultyId = await getFacultyId(req.session.user.id);
    const plans = await db.query(
      `SELECT p.id, p.session_code, p.session_name, p.status, p.qr_validity_seconds, p.geo_radius_meters,
              p.assigned_faculty_names, p.room_latitude, p.room_longitude, p.room_accuracy_meters,
              p.created_at, p.updated_at,
              sec.id AS section_id, sec.year, sec.name AS section_name,
              subj.id AS subject_id, subj.code AS subject_code, subj.name AS subject_name, subj.semester,
              d.name AS department_name,
              s.id AS active_session_id,
              s.qr_expires_at AS active_qr_expires_at
         FROM session_plans p
         JOIN sections sec ON sec.id = p.section_id
         JOIN subjects subj ON subj.id = p.subject_id
         JOIN departments d ON d.id = sec.department_id
         LEFT JOIN attendance_sessions s ON s.template_id = p.id AND s.status = 'active'
        WHERE p.faculty_id = :facultyId
        ORDER BY COALESCE(s.started_at, p.updated_at) DESC, p.created_at DESC`,
      { facultyId }
    );
    res.json({ plans });
  } catch (error) {
    next(error);
  }
});

router.get('/active-sessions', async (req, res, next) => {
  try {
    const facultyId = await getFacultyId(req.session.user.id);
    const rows = await db.query(
      `SELECT s.id AS session_id, s.session_name, s.session_code, s.qr_validity_seconds, s.geo_radius_meters,
              s.room_latitude, s.room_longitude, s.room_accuracy_meters,
              s.started_at, s.qr_expires_at, p.id AS plan_id, p.assigned_faculty_names,
              d.name AS department_name, sec.year, sec.name AS section_name, subj.name AS subject_name
         FROM attendance_sessions s
         LEFT JOIN session_plans p ON p.id = s.template_id
         JOIN sections sec ON sec.id = s.section_id
         JOIN departments d ON d.id = sec.department_id
         JOIN subjects subj ON subj.id = s.subject_id
        WHERE s.faculty_id = :facultyId AND s.status = 'active'
        ORDER BY s.started_at DESC`,
      { facultyId }
    );
    res.json({ sessions: rows });
  } catch (error) {
    next(error);
  }
});

router.post('/session-plans', async (req, res, next) => {
  try {
    const facultyId = await getFacultyId(req.session.user.id);
    const { session_name, session_code, sectionId, subjectName, validitySeconds, geo_radius_meters,
      assigned_faculty_names, room_latitude, room_longitude, room_accuracy_meters } = req.body;
    const safeValidity = normalizeValidity(validitySeconds);
    const safeRadius = Math.max(10, Number(geo_radius_meters || 75));
    const rows = await db.transaction(async (connection) => {
      if (!sectionId) {
        throw Object.assign(new Error('Select a department section before saving the session plan'), { status: 400 });
      }
      const sectionRows = await connection.execute(
        `SELECT department_id, classroom_lat, classroom_lng, geo_radius_meters
           FROM sections
          WHERE id = ?`,
        [sectionId]
      );
      const sectionRoom = sectionRows[0][0] || {};

      let subject;
      if (!subjectName) {
        throw Object.assign(new Error('Subject name is required'), { status: 400 });
      }
      subject = await resolveSubjectForSection(connection, sectionId, subjectName);

      const safeRoomLat = Number(sectionRoom.classroom_lat ?? room_latitude);
      const safeRoomLng = Number(sectionRoom.classroom_lng ?? room_longitude);
      const safeRoomAccuracy = room_accuracy_meters === undefined || room_accuracy_meters === null || room_accuracy_meters === ''
        ? null
        : Number(room_accuracy_meters);
      if (!Number.isFinite(safeRoomLat) || !Number.isFinite(safeRoomLng)) {
        throw Object.assign(new Error('Capture the room location before saving the session plan'), { status: 400 });
      }

      await connection.execute(
        `INSERT INTO session_plans
          (session_code, session_name, faculty_id, section_id, subject_id, qr_validity_seconds, geo_radius_meters,
           room_latitude, room_longitude, room_accuracy_meters, assigned_faculty_names, status)
         VALUES (:session_code, :session_name, :facultyId, :sectionId, :subjectId, :safeValidity, :safeRadius,
           :safeRoomLat, :safeRoomLng, :safeRoomAccuracy, :assigned_faculty_names, 'draft')
         ON CONFLICT(session_code) DO UPDATE SET
           session_name = excluded.session_name,
           section_id = excluded.section_id,
           subject_id = excluded.subject_id,
           qr_validity_seconds = excluded.qr_validity_seconds,
           geo_radius_meters = excluded.geo_radius_meters,
           room_latitude = excluded.room_latitude,
           room_longitude = excluded.room_longitude,
           room_accuracy_meters = excluded.room_accuracy_meters,
           assigned_faculty_names = excluded.assigned_faculty_names,
           faculty_id = excluded.faculty_id,
           status = 'draft',
           updated_at = datetime('now')`,
        {
          session_code,
          session_name,
          facultyId,
          sectionId,
          subjectId: subject.id,
          safeValidity,
          safeRadius,
          safeRoomLat,
          safeRoomLng,
          safeRoomAccuracy,
          assigned_faculty_names: assigned_faculty_names || ''
        }
      );

      const savedRows = await connection.execute(
        'SELECT id FROM session_plans WHERE session_code = :session_code AND faculty_id = :facultyId',
        { session_code, facultyId }
      );
      return savedRows[0];
    });

    res.status(201).json({ message: 'Session plan saved', planId: rows[0]?.id });
  } catch (error) {
    next(error);
  }
});

router.delete('/session-plans/:id', async (req, res, next) => {
  try {
    const facultyId = await getFacultyId(req.session.user.id);
    const planRows = await db.query(
      `SELECT p.id, p.status, s.id AS active_session_id
         FROM session_plans p
         LEFT JOIN attendance_sessions s ON s.template_id = p.id AND s.status = 'active'
        WHERE p.id = :planId AND p.faculty_id = :facultyId`,
      { planId: req.params.id, facultyId }
    );
    if (!planRows.length) {
      return res.status(404).json({ message: 'Session plan not found' });
    }
    if (planRows[0].active_session_id) {
      return res.status(409).json({ message: 'End the active session before deleting it' });
    }
    await db.query('DELETE FROM session_plans WHERE id = :planId AND faculty_id = :facultyId', {
      planId: req.params.id,
      facultyId
    });
    res.json({ message: 'Session plan deleted' });
  } catch (error) {
    next(error);
  }
});

router.post('/session-plans/:id/start', async (req, res, next) => {
  try {
    const facultyId = await getFacultyId(req.session.user.id);
    const planRows = await db.query(
      `SELECT * FROM session_plans WHERE id = :planId AND faculty_id = :facultyId`,
      { planId: req.params.id, facultyId }
    );
    if (!planRows.length) {
      return res.status(404).json({ message: 'Session plan not found' });
    }
    const plan = planRows[0];
    const roomRows = await db.query(
      `SELECT classroom_lat, classroom_lng
         FROM sections
        WHERE id = :sectionId`,
      { sectionId: plan.section_id }
    );
    const roomFallback = roomRows[0] || {};
    const roomLatitude = plan.room_latitude ?? roomFallback.classroom_lat;
    const roomLongitude = plan.room_longitude ?? roomFallback.classroom_lng;
    const activeRows = await db.query(
      `SELECT id FROM attendance_sessions
        WHERE template_id = :planId AND faculty_id = :facultyId AND status = 'active'
        ORDER BY started_at DESC LIMIT 1`,
      { planId: plan.id, facultyId }
    );
    let sessionId = activeRows[0]?.id;
    if (!sessionId) {
      const token = createSecureToken();
      const result = await db.query(
      `INSERT INTO attendance_sessions
          (faculty_id, section_id, subject_id, secure_token, qr_expires_at, qr_validity_seconds, session_date,
           session_name, session_code, template_id, geo_radius_meters, room_latitude, room_longitude, room_accuracy_meters, status)
         VALUES (:facultyId, :sectionId, :subjectId, :token,
           DATE_ADD(UTC_TIMESTAMP(), INTERVAL :safeValidity SECOND), :safeValidity, CURRENT_DATE,
           :sessionName, :sessionCode, :templateId, :safeRadius, :roomLatitude, :roomLongitude, :roomAccuracy, 'active')`,
        {
          facultyId,
          sectionId: plan.section_id,
          subjectId: plan.subject_id,
          token,
          safeValidity: normalizeValidity(plan.qr_validity_seconds),
          sessionName: plan.session_name,
          sessionCode: plan.session_code,
          templateId: plan.id,
          safeRadius: Math.max(10, Number(plan.geo_radius_meters || 75)),
          roomLatitude,
          roomLongitude,
          roomAccuracy: plan.room_accuracy_meters
        }
      );
      sessionId = result.insertId;
      const expiresRows = await db.query(
        'SELECT qr_expires_at FROM attendance_sessions WHERE id = :sessionId',
        { sessionId }
      );
      await auditQrToken(db, sessionId, token, expiresRows[0]?.qr_expires_at);
    }

    await db.query(
      `UPDATE session_plans SET status = 'active', updated_at = datetime('now') WHERE id = :planId`,
      { planId: plan.id }
    );
    const artifact = await createSessionArtifact(req, sessionId);
    req.app.get('emitAttendanceUpdate')(sessionId);
    res.status(201).json({ ...artifact, planId: plan.id, plan: { ...plan, status: 'active' } });
  } catch (error) {
    next(error);
  }
});

router.get('/report-filters', async (req, res, next) => {
  try {
    const facultyId = await getFacultyId(req.session.user.id);
    const facultyRows = await db.query(
      'SELECT department_id FROM faculty WHERE id = :facultyId',
      { facultyId }
    );
    if (!facultyRows.length) {
      return res.status(404).json({ message: 'Faculty department not found' });
    }
    const departmentId = facultyRows[0].department_id;
    const [sections, subjects, students] = await Promise.all([
      db.query(
        `SELECT sec.id, d.code AS department_code, d.name AS department_name, sec.year, sec.name AS section_name
           FROM sections sec
           JOIN departments d ON d.id = sec.department_id
          WHERE sec.department_id = :departmentId
          ORDER BY d.name, sec.year, sec.name`,
        { departmentId }
      ),
      db.query(
        `SELECT subj.id, subj.code, subj.name, subj.semester, d.name AS department_name
           FROM subjects subj
           JOIN departments d ON d.id = subj.department_id
          WHERE subj.department_id = :departmentId
          ORDER BY subj.semester, subj.name`,
        { departmentId }
      ),
      db.query(
        `SELECT st.id, st.roll_no, st.full_name, st.department_id, st.section_id, sec.year, sec.name AS section_name
           FROM students st
           JOIN sections sec ON sec.id = st.section_id
          WHERE st.department_id = :departmentId
          ORDER BY st.roll_no`,
        { departmentId }
      )
    ]);
    res.json({ sections, subjects, students });
  } catch (error) {
    next(error);
  }
});

router.get('/students/export', async (req, res, next) => {
  try {
    const facultyId = await getFacultyId(req.session.user.id);
    const facultyRows = await db.query(
      'SELECT department_id FROM faculty WHERE id = :facultyId',
      { facultyId }
    );
    if (!facultyRows.length) {
      return res.status(404).json({ message: 'Faculty department not found' });
    }
    const departmentId = facultyRows[0].department_id;
    const params = { facultyId, departmentId };
    const filters = [
      'st.department_id = :departmentId'
    ];
    if (req.query.sectionId) {
      filters.push('st.section_id = :sectionId');
      params.sectionId = req.query.sectionId;
    }
    if (req.query.year) {
      filters.push('sec.year = :year');
      params.year = req.query.year;
    }
    if (req.query.semester) {
      filters.push(`EXISTS (
        SELECT 1
          FROM subjects subj2
         WHERE subj2.department_id = :departmentId
           AND subj2.semester = :semester
       )`);
      params.semester = req.query.semester;
    }
    const where = `WHERE ${filters.join(' AND ')}`;
    const students = await db.query(
      `SELECT st.id, st.roll_no, st.full_name, u.email, st.phone, st.guardian_phone,
              d.name AS department_name, sec.year, sec.name AS section_name
         FROM students st
         JOIN users u ON u.id = st.user_id
         JOIN departments d ON d.id = st.department_id
         JOIN sections sec ON sec.id = st.section_id
         ${where}
        GROUP BY st.id
        ORDER BY d.name, sec.year, sec.name, st.roll_no`,
      params
    );
    const summary = await db.query(
      `SELECT d.name AS department_name, sec.year, sec.name AS section_name, COUNT(*) AS total_students
         FROM students st
         JOIN departments d ON d.id = st.department_id
         JOIN sections sec ON sec.id = st.section_id
         ${where}
        GROUP BY d.name, sec.year, sec.name
        ORDER BY d.name, sec.year, sec.name`,
      params
    );
    res.json({ students, summary });
  } catch (error) {
    next(error);
  }
});

router.post('/sessions', async (req, res, next) => {
  try {
    const facultyId = await getFacultyId(req.session.user.id);
    const { sectionId, subjectName, validitySeconds, sessionName, sessionCode, geo_radius_meters, room_latitude, room_longitude, room_accuracy_meters } = req.body;
    const safeValidity = normalizeValidity(validitySeconds);
    const token = createSecureToken();

    const sessionId = await db.transaction(async (connection) => {
      if (!sectionId) {
        throw Object.assign(new Error('Select a department section before creating the session'), { status: 400 });
      }
      const sectionRows = await connection.execute(
        `SELECT department_id, classroom_lat, classroom_lng
           FROM sections
          WHERE id = ?`,
        [sectionId]
      );
      const sectionRoom = sectionRows[0][0] || {};

      let subject;
      if (!subjectName) {
        throw Object.assign(new Error('Subject name is required'), { status: 400 });
      }
      subject = await resolveSubjectForSection(connection, sectionId, subjectName);
      const roomLatitude = sectionRoom.classroom_lat ?? room_latitude;
      const roomLongitude = sectionRoom.classroom_lng ?? room_longitude;

      const result = await connection.execute(
        `INSERT INTO attendance_sessions
          (faculty_id, section_id, subject_id, secure_token, qr_expires_at, qr_validity_seconds, session_date,
           session_name, session_code, geo_radius_meters, room_latitude, room_longitude, room_accuracy_meters, status)
         VALUES (:facultyId, :sectionId, :subjectId, :token, DATE_ADD(UTC_TIMESTAMP(), INTERVAL :safeValidity SECOND), :safeValidity, CURRENT_DATE,
           :sessionName, :sessionCode, :geoRadius, :roomLatitude, :roomLongitude, :roomAccuracy, 'active')`,
        {
          facultyId,
          sectionId,
          subjectId: subject.id,
          token,
          safeValidity,
          sessionName: sessionName || 'Live Session',
          sessionCode: sessionCode || token.slice(0, 10),
          geoRadius: Math.max(10, Number(geo_radius_meters || 75)),
          roomLatitude,
          roomLongitude,
          roomAccuracy: room_accuracy_meters ?? null
        }
      );

      const sessionId = result[0].insertId;
      const expiresRows = await connection.execute(
        'SELECT qr_expires_at FROM attendance_sessions WHERE id = :sessionId',
        { sessionId }
      );
      await auditQrToken(connection, sessionId, token, expiresRows[0]?.[0]?.qr_expires_at || expiresRows[0]?.qr_expires_at);
      return sessionId;
    });
    const scanUrl = buildScanUrl(req, token);
    const qrDataUrl = await createQrDataUrl(scanUrl);

    res.status(201).json({ sessionId, token, scanUrl, qrDataUrl, validitySeconds: safeValidity });
  } catch (error) {
    next(error);
  }
});

router.get('/sessions/:id/qr', async (req, res, next) => {
  try {
    const facultyId = await getFacultyId(req.session.user.id);
    const rows = await db.query(
      `SELECT id, secure_token, qr_validity_seconds, qr_expires_at, room_latitude, room_longitude
         FROM attendance_sessions
        WHERE id = :sessionId AND faculty_id = :facultyId AND status = 'active'`,
      { sessionId: req.params.id, facultyId }
    );
    if (!rows.length) {
      return res.status(404).json({ message: 'Active session not found' });
    }
    if (rows[0].room_latitude === null || rows[0].room_longitude === null || rows[0].room_latitude === undefined || rows[0].room_longitude === undefined) {
      return res.status(409).json({ message: 'Capture the room location before displaying the QR code' });
    }
    const scanUrl = buildScanUrl(req, rows[0].secure_token);
    const qrDataUrl = await createQrDataUrl(scanUrl);
    res.json({
      sessionId: rows[0].id,
      token: rows[0].secure_token,
      scanUrl,
      qrDataUrl,
      validitySeconds: rows[0].qr_validity_seconds,
      expiresAt: rows[0].qr_expires_at
    });
  } catch (error) {
    next(error);
  }
});

router.post('/sessions/:id/refresh-qr', async (req, res, next) => {
  try {
    const facultyId = await getFacultyId(req.session.user.id);
    const sessionId = req.params.id;
    const token = createSecureToken();
    const validitySeconds = Math.min(600, Math.max(60, Number(req.body.validitySeconds || 600)));

    const result = await db.query(
      `UPDATE attendance_sessions
          SET secure_token = :token,
              qr_validity_seconds = :validitySeconds,
              qr_expires_at = DATE_ADD(UTC_TIMESTAMP(), INTERVAL :validitySeconds SECOND)
        WHERE id = :sessionId AND faculty_id = :facultyId AND status = 'active'`,
      { token, validitySeconds, sessionId, facultyId }
    );
    if (!result.affectedRows) {
      return res.status(404).json({ message: 'Active session not found' });
    }

    const roomRows = await db.query(
      `SELECT room_latitude, room_longitude
         FROM attendance_sessions
        WHERE id = :sessionId AND faculty_id = :facultyId AND status = 'active'`,
      { sessionId, facultyId }
    );
    if (!roomRows.length || roomRows[0].room_latitude === null || roomRows[0].room_longitude === null) {
      return res.status(409).json({ message: 'Capture the room location before refreshing the QR code' });
    }
    const expiresRows = await db.query(
      'SELECT qr_expires_at FROM attendance_sessions WHERE id = :sessionId',
      { sessionId }
    );
    await auditQrToken(db, sessionId, token, expiresRows[0]?.qr_expires_at);

    const scanUrl = buildScanUrl(req, token);
    const qrDataUrl = await createQrDataUrl(scanUrl);
    res.json({ token, scanUrl, qrDataUrl, validitySeconds });
  } catch (error) {
    next(error);
  }
});

router.get('/sessions/:id/status', async (req, res, next) => {
  try {
    const facultyId = await getFacultyId(req.session.user.id);
    const sessionRows = await db.query(
      `SELECT s.id, s.status, sec.id AS section_id, subj.name AS subject_name,
              COUNT(st.id) AS total_students,
              SUM(CASE WHEN ar.status IN ('present', 'manual_present') THEN 1 ELSE 0 END) AS present_students
         FROM attendance_sessions s
         JOIN subjects subj ON subj.id = s.subject_id
         JOIN sections sec ON sec.id = s.section_id
         JOIN students st ON st.section_id = sec.id
         LEFT JOIN attendance_records ar ON ar.attendance_session_id = s.id AND ar.student_id = st.id
        WHERE s.id = :sessionId AND s.faculty_id = :facultyId
        GROUP BY s.id, s.status, sec.id, subj.name`,
      { sessionId: req.params.id, facultyId }
    );
    if (!sessionRows.length) {
      return res.status(404).json({ message: 'Session not found' });
    }

    const students = await db.query(
      `SELECT st.id, st.roll_no, st.full_name, COALESCE(ar.status, 'absent') AS status, ar.marked_at
         FROM attendance_sessions s
         JOIN students st ON st.section_id = s.section_id
         LEFT JOIN attendance_records ar ON ar.attendance_session_id = s.id AND ar.student_id = st.id
        WHERE s.id = :sessionId
        ORDER BY st.roll_no`,
      { sessionId: req.params.id }
    );
    res.json({ session: sessionRows[0], students });
  } catch (error) {
    next(error);
  }
});

router.post('/sessions/:id/manual', async (req, res, next) => {
  try {
    const facultyId = await getFacultyId(req.session.user.id);
    const { studentId, status } = req.body;
    const sessionRows = await db.query(
      `SELECT s.id, s.section_id, s.subject_id, s.session_date, sec.department_id
         FROM attendance_sessions s
         JOIN sections sec ON sec.id = s.section_id
        WHERE s.id = :sessionId AND s.faculty_id = :facultyId`,
      { sessionId: req.params.id, facultyId }
    );
    if (!sessionRows.length) {
      return res.status(404).json({ message: 'Session not found' });
    }
    const session = sessionRows[0];

    await db.query(
      `INSERT INTO attendance_records (attendance_session_id, student_id, status, marked_by, source, department_id, section_id, subject_id, session_date)
       VALUES (:sessionId, :studentId, :status, :markedBy, 'manual', :departmentId, :sectionId, :subjectId, :sessionDate)
       ON CONFLICT(attendance_session_id, student_id)
       DO UPDATE SET status = excluded.status, marked_by = excluded.marked_by, source = 'manual',
                     department_id = excluded.department_id,
                     section_id = excluded.section_id,
                     subject_id = excluded.subject_id,
                     session_date = excluded.session_date`,
      {
        sessionId: req.params.id,
        studentId,
        status: status || 'manual_present',
        markedBy: req.session.user.id,
        departmentId: session.department_id,
        sectionId: session.section_id,
        subjectId: session.subject_id,
        sessionDate: session.session_date
      }
    );
    req.app.get('emitAttendanceUpdate')(req.params.id);
    res.json({ message: 'Attendance updated' });
  } catch (error) {
    next(error);
  }
});

router.post('/sessions/:id/end', async (req, res, next) => {
  try {
    const facultyId = await getFacultyId(req.session.user.id);
    const sessionRows = await db.query(
      `SELECT id
         FROM attendance_sessions
        WHERE id = :sessionId AND faculty_id = :facultyId AND status = 'active'`,
      { sessionId: req.params.id, facultyId }
    );
    if (!sessionRows.length) {
      return res.status(404).json({ message: 'Active session not found' });
    }
    const closed = await finalizeSession(req.params.id);
    if (!closed) {
      return res.status(404).json({ message: 'Active session not found' });
    }
    req.app.get('emitAttendanceUpdate')(req.params.id);
    res.json({ message: 'Session ended', absentCount: closed.absentCount, lowAttendanceCount: closed.lowAttendanceCount });
  } catch (error) {
    next(error);
  }
});

router.get('/reports', async (req, res, next) => {
  try {
    const facultyId = await getFacultyId(req.session.user.id);
    const filters = [];
    const params = { facultyId };
    if (req.query.date) {
      filters.push('s.session_date = :date');
      params.date = req.query.date;
    }
    if (req.query.year) {
      filters.push('sec.year = :year');
      params.year = req.query.year;
    }
    if (req.query.semester) {
      filters.push('subj.semester = :semester');
      params.semester = req.query.semester;
    }
    if (req.query.sectionId) {
      filters.push('sec.id = :sectionId');
      params.sectionId = req.query.sectionId;
    }
    if (req.query.subjectId) {
      filters.push('subj.id = :subjectId');
      params.subjectId = req.query.subjectId;
    }
    if (req.query.studentId) {
      filters.push('st.id = :studentId');
      params.studentId = req.query.studentId;
    }
    const filterSql = filters.length ? ` AND ${filters.join(' AND ')}` : '';
    const rows = await db.query(
      `SELECT s.id, s.session_date, subj.name AS subject_name, subj.semester,
              sec.year, sec.name AS section_name,
              COUNT(DISTINCT st.id) AS total_students,
              COUNT(DISTINCT CASE WHEN ar.status IN ('present', 'manual_present') THEN st.id END) AS present_students
         FROM attendance_sessions s
         JOIN subjects subj ON subj.id = s.subject_id
         JOIN sections sec ON sec.id = s.section_id
         JOIN students st ON st.section_id = sec.id
         LEFT JOIN attendance_records ar ON ar.attendance_session_id = s.id AND ar.student_id = st.id
        WHERE s.faculty_id = :facultyId ${filterSql}
        GROUP BY s.id, s.session_date, subj.name, subj.semester, sec.year, sec.name
        ORDER BY s.started_at DESC
        LIMIT 100`,
      params
    );
    res.json({ reports: rows });
  } catch (error) {
    next(error);
  }
});

router.get('/branch-summary', async (req, res, next) => {
  try {
    const facultyId = await getFacultyId(req.session.user.id);
    const facultyRows = await db.query('SELECT department_id FROM faculty WHERE id = :facultyId', { facultyId });
    if (!facultyRows.length) {
      return res.status(404).json({ message: 'Faculty department not found' });
    }
    const departmentId = facultyRows[0].department_id;
    const [branchInfo] = await db.query(
      `SELECT d.id, d.code, d.name AS department_name, COUNT(DISTINCT st.id) AS registered_students
         FROM departments d
         LEFT JOIN students st ON st.department_id = d.id
        WHERE d.id = :departmentId
        GROUP BY d.id, d.code, d.name`,
      { departmentId }
    );
    const branches = await db.query(
      `SELECT d.id, d.code, d.name AS department_name,
              COUNT(DISTINCT st.id) AS registered_students,
              COUNT(DISTINCT CASE WHEN s.session_date = CURRENT_DATE AND s.status = 'ended' AND ar.status IN ('present', 'manual_present') THEN ar.student_id END) AS present_students,
              COUNT(DISTINCT CASE WHEN s.session_date = CURRENT_DATE AND s.status = 'ended' AND ar.status = 'absent' THEN ar.student_id END) AS absent_students
         FROM departments d
         LEFT JOIN students st ON st.department_id = d.id
         LEFT JOIN attendance_sessions s ON s.section_id IN (SELECT sec.id FROM sections sec WHERE sec.department_id = d.id)
         LEFT JOIN attendance_records ar ON ar.attendance_session_id = s.id
        GROUP BY d.id, d.code, d.name
        ORDER BY d.name`
    );
    const [todayStats] = await db.query(
      `SELECT
          COUNT(DISTINCT st.id) AS total_students,
          COUNT(DISTINCT CASE WHEN ar.status IN ('present', 'manual_present') THEN ar.student_id END) AS present_students,
          COUNT(DISTINCT CASE WHEN ar.status = 'absent' THEN ar.student_id END) AS absent_students
         FROM students st
         LEFT JOIN attendance_records ar ON ar.student_id = st.id
         LEFT JOIN attendance_sessions s ON s.id = ar.attendance_session_id
          AND s.session_date = CURRENT_DATE
          AND s.status = 'ended'
        WHERE st.department_id = :departmentId`,
      { departmentId }
    );
    res.json({
      branch: branchInfo || null,
      branches,
      today: {
        present_students: Number(todayStats?.present_students || 0),
        absent_students: Number(todayStats?.absent_students || 0)
      }
    });
  } catch (error) {
    next(error);
  }
});

router.get('/analytics/anomalies', async (req, res, next) => {
  try {
    const facultyId = await getFacultyId(req.session.user.id);
    const lookbackDays = Math.min(60, Math.max(1, Number(req.query.lookbackDays || 30)));
    const distanceThresholdMeters = Math.min(1000, Math.max(50, Number(req.query.distanceThresholdMeters || 150)));

    const summaryRows = await db.query(
      `SELECT
          COUNT(gl.id) AS total_attempts,
          SUM(CASE WHEN gl.allowed = 0 THEN 1 ELSE 0 END) AS blocked_attempts,
          SUM(CASE WHEN gl.distance_meters >= :distanceThresholdMeters THEN 1 ELSE 0 END) AS far_distance_attempts
         FROM geolocation_logs gl
         JOIN attendance_sessions s ON s.id = gl.attendance_session_id
        WHERE s.faculty_id = :facultyId
          AND datetime(gl.created_at) >= datetime('now', '-' || :lookbackDays || ' days')`,
      { facultyId, lookbackDays, distanceThresholdMeters }
    );

    const topStudents = await db.query(
      `SELECT st.id AS student_id, st.roll_no, st.full_name,
              COUNT(gl.id) AS total_attempts,
              SUM(CASE WHEN gl.allowed = 0 THEN 1 ELSE 0 END) AS blocked_attempts,
              ROUND(MAX(COALESCE(gl.distance_meters, 0)), 2) AS max_distance_meters
         FROM geolocation_logs gl
         JOIN attendance_sessions s ON s.id = gl.attendance_session_id
         JOIN students st ON st.id = gl.student_id
        WHERE s.faculty_id = :facultyId
          AND datetime(gl.created_at) >= datetime('now', '-' || :lookbackDays || ' days')
        GROUP BY st.id, st.roll_no, st.full_name
        HAVING blocked_attempts > 0 OR max_distance_meters >= :distanceThresholdMeters
        ORDER BY blocked_attempts DESC, max_distance_meters DESC, total_attempts DESC
        LIMIT 20`,
      { facultyId, lookbackDays, distanceThresholdMeters }
    );

    res.json({
      lookbackDays,
      distanceThresholdMeters,
      summary: summaryRows[0] || {
        total_attempts: 0,
        blocked_attempts: 0,
        far_distance_attempts: 0
      },
      flaggedStudents: topStudents
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
