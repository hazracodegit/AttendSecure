const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../../config/db');
const { requireAuth } = require('../middleware/auth');
const { getMasterData } = require('../services/masterDataService');

const router = express.Router();
router.use(requireAuth('admin'));

function emitMasterDataUpdate(req) {
  req.app.get('io').emit('master-data-updated');
}

function toInt(value) {
  const parsed = Number(value);
  return Number.isInteger(parsed) ? parsed : null;
}

function normalizeText(value) {
  return String(value || '').trim();
}

function mapDbError(error) {
  if (!error || !error.message) return null;
  const msg = String(error.message);
  if (msg.includes('departments.code') || msg.includes('departments.name')) {
    return 'Department code or name already exists';
  }
  if (msg.includes('idx_departments_name_unique')) {
    return 'Department name already exists';
  }
  if (msg.includes('idx_users_faculty_name_unique')) {
    return 'Faculty name already exists';
  }
  if (msg.includes('students.roll_no')) {
    return 'Student roll number already exists';
  }
  if (msg.includes('users.email')) {
    return 'Email already exists';
  }
  if (msg.includes('faculty.employee_code')) {
    return 'Faculty employee code already exists';
  }
  return null;
}

function parsePaging(query) {
  const page = Math.max(1, Number(query.page || 1));
  const pageSize = Math.min(100, Math.max(1, Number(query.pageSize || 10)));
  const offset = (page - 1) * pageSize;
  return { page, pageSize, offset };
}

async function syncAssignmentsForDepartment(connection, departmentId) {
  await connection.execute(
    `INSERT OR IGNORE INTO faculty_subject_assignments (faculty_id, subject_id, section_id)
     SELECT f.id, subj.id, sec.id
       FROM faculty f
       JOIN subjects subj ON subj.department_id = f.department_id
       JOIN sections sec ON sec.department_id = f.department_id
      WHERE f.department_id = ?`,
    [departmentId]
  );
}

router.get('/profile', async (req, res, next) => {
  try {
    const rows = await db.query(
      `SELECT u.name, u.email, u.role, u.last_login_at, u.created_at, a.employee_code
         FROM users u
         LEFT JOIN admins a ON a.user_id = u.id
        WHERE u.id = :userId`,
      { userId: req.session.user.id }
    );
    res.json({ profile: rows[0] });
  } catch (error) {
    next(error);
  }
});

router.put('/profile', async (req, res, next) => {
  try {
    const { name, email, employee_code, password } = req.body;
    await db.transaction(async (connection) => {
      await connection.execute('UPDATE users SET name = ?, email = ? WHERE id = ?', [
        name,
        email,
        req.session.user.id
      ]);
      await connection.execute('UPDATE admins SET employee_code = ? WHERE user_id = ?', [
        employee_code || null,
        req.session.user.id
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

router.get('/summary', async (req, res, next) => {
  try {
    const [totals, departments, notifications] = await Promise.all([
      db.query(`SELECT
        (SELECT COUNT(*) FROM students) AS students,
        (SELECT COUNT(*) FROM faculty) AS faculty,
        (SELECT COUNT(*) FROM departments) AS departments,
        (SELECT COUNT(*) FROM subjects) AS subjects,
        (SELECT COUNT(*) FROM attendance_sessions WHERE session_date = CURRENT_DATE) AS sessions_today,
        (SELECT COUNT(*) FROM attendance_records ar JOIN attendance_sessions s ON s.id = ar.attendance_session_id WHERE s.session_date = CURRENT_DATE AND s.status = 'ended' AND ar.status IN ('present', 'manual_present')) AS today_attendance,
        (SELECT ROUND(
           SUM(CASE WHEN ar.status IN ('present', 'manual_present') THEN 1 ELSE 0 END) * 100.0
           / NULLIF(SUM(CASE WHEN ar.status IN ('present', 'manual_present', 'absent') THEN 1 ELSE 0 END), 0), 2)
           FROM attendance_records ar
           JOIN attendance_sessions s ON s.id = ar.attendance_session_id
          WHERE strftime('%Y-%m', s.session_date) = strftime('%Y-%m', 'now')
            AND s.status = 'ended') AS monthly_attendance_percentage`),
      db.query(`SELECT d.id, d.code, d.name, COUNT(DISTINCT st.id) AS registered_students,
        COUNT(DISTINCT CASE WHEN s.session_date = CURRENT_DATE AND s.status = 'ended' AND ar.status IN ('present', 'manual_present') THEN ar.student_id END) AS present_today,
        COUNT(DISTINCT CASE WHEN s.session_date = CURRENT_DATE AND s.status = 'ended' AND ar.status = 'absent' THEN ar.student_id END) AS absent_today
        FROM departments d
        LEFT JOIN sections sec ON sec.department_id = d.id
        LEFT JOIN students st ON st.department_id = d.id
        LEFT JOIN attendance_sessions s ON s.section_id = sec.id
        LEFT JOIN attendance_records ar ON ar.attendance_session_id = s.id
        GROUP BY d.id, d.code, d.name
        ORDER BY d.name`),
      db.query(`SELECT channel, status, COUNT(*) AS total
        FROM notification_logs
        GROUP BY channel, status`)
    ]);

    res.json({ totals: totals[0], departments, notifications });
  } catch (error) {
    next(error);
  }
});

router.get('/reports', async (req, res, next) => {
  try {
    const type = normalizeText(req.query.type || 'daily');
    const params = {};
    const filters = [];
    if (req.query.date) {
      filters.push('s.session_date = :date');
      params.date = req.query.date;
    }
    if (req.query.month) {
      filters.push("strftime('%Y-%m', s.session_date) = :month");
      params.month = req.query.month;
    }
    if (req.query.departmentId) {
      filters.push('d.id = :departmentId');
      params.departmentId = req.query.departmentId;
    }
    if (req.query.subjectId) {
      filters.push('subj.id = :subjectId');
      params.subjectId = req.query.subjectId;
    }
    if (req.query.facultyId) {
      filters.push('f.id = :facultyId');
      params.facultyId = req.query.facultyId;
    }
    if (req.query.studentId) {
      filters.push('st.id = :studentId');
      params.studentId = req.query.studentId;
    }
    const whereSql = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const groupBy = {
      department: 'd.id, d.name',
      subject: 'subj.id, subj.name, subj.code',
      faculty: 'f.id, u.name, f.employee_code',
      student: 'st.id, st.full_name, st.roll_no',
      monthly: "strftime('%Y-%m', s.session_date)",
      daily: 's.session_date'
    }[type] || 's.session_date';
    const labelSql = {
      department: 'd.name',
      subject: "subj.code || ' - ' || subj.name",
      faculty: "u.name || ' (' || f.employee_code || ')'",
      student: "st.roll_no || ' - ' || st.full_name",
      monthly: "strftime('%Y-%m', s.session_date)",
      daily: 's.session_date'
    }[type] || 's.session_date';

    const rows = await db.query(
      `SELECT ${labelSql} AS label,
              COUNT(DISTINCT s.id) AS total_sessions,
              COUNT(st.id) AS expected_marks,
              COUNT(ar.id) AS present_marks,
              COUNT(st.id) - COUNT(ar.id) AS absent_marks,
              ROUND((COUNT(ar.id) * 100.0) / NULLIF(COUNT(st.id), 0), 2) AS attendance_percentage
         FROM attendance_sessions s
         JOIN sections sec ON sec.id = s.section_id
         JOIN departments d ON d.id = sec.department_id
         JOIN subjects subj ON subj.id = s.subject_id
         JOIN faculty f ON f.id = s.faculty_id
         JOIN users u ON u.id = f.user_id
         JOIN students st ON st.section_id = s.section_id
         LEFT JOIN attendance_records ar ON ar.attendance_session_id = s.id AND ar.student_id = st.id
         ${whereSql}
        GROUP BY ${groupBy}
        ORDER BY label DESC
        LIMIT 250`,
      params
    );
    res.json({ type, reports: rows });
  } catch (error) {
    next(error);
  }
});

router.get('/attendance/logs', async (req, res, next) => {
  try {
    const { page, pageSize, offset } = parsePaging(req.query);
    const params = { limit: pageSize, offset };
    const filters = [];
    if (req.query.success !== undefined && req.query.success !== '') {
      filters.push('al.success = :success');
      params.success = Number(req.query.success) ? 1 : 0;
    }
    if (req.query.sessionId) {
      filters.push('al.attendance_session_id = :sessionId');
      params.sessionId = req.query.sessionId;
    }
    const whereSql = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const logs = await db.query(
      `SELECT al.id, al.action, al.success, al.message, al.latitude, al.longitude,
              ROUND(al.distance_meters, 2) AS distance_meters, al.ip_address, al.user_agent, al.created_at,
              st.roll_no, st.full_name, subj.name AS subject_name, s.session_name
         FROM attendance_logs al
         JOIN attendance_sessions s ON s.id = al.attendance_session_id
         JOIN subjects subj ON subj.id = s.subject_id
         LEFT JOIN students st ON st.id = al.student_id
         ${whereSql}
        ORDER BY al.created_at DESC
        LIMIT :limit OFFSET :offset`,
      params
    );
    const countRows = await db.query(
      `SELECT COUNT(*) AS total
         FROM attendance_logs al
         ${whereSql}`,
      Object.fromEntries(Object.entries(params).filter(([key]) => !['limit', 'offset'].includes(key)))
    );
    res.json({ items: logs, total: Number(countRows[0]?.total || 0), page, pageSize });
  } catch (error) {
    next(error);
  }
});

router.get('/qr/logs', async (req, res, next) => {
  try {
    const { page, pageSize, offset } = parsePaging(req.query);
    const rows = await db.query(
      `SELECT qt.id, qt.attendance_session_id, qt.token_hash, qt.expires_at, qt.is_revoked, qt.created_at,
              s.session_name, s.session_code, subj.name AS subject_name, u.name AS faculty_name
         FROM qr_tokens qt
         JOIN attendance_sessions s ON s.id = qt.attendance_session_id
         JOIN subjects subj ON subj.id = s.subject_id
         JOIN faculty f ON f.id = s.faculty_id
         JOIN users u ON u.id = f.user_id
        ORDER BY qt.created_at DESC
        LIMIT :limit OFFSET :offset`,
      { limit: pageSize, offset }
    );
    const countRows = await db.query('SELECT COUNT(*) AS total FROM qr_tokens');
    res.json({ items: rows, total: Number(countRows[0]?.total || 0), page, pageSize });
  } catch (error) {
    next(error);
  }
});

router.get('/master-data', async (req, res, next) => {
  try {
    res.json(await getMasterData({ activeOnly: false, includeStudents: true }));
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

router.put('/settings', async (req, res, next) => {
  try {
    const entries = Object.entries({
      default_qr_validity_seconds: req.body.default_qr_validity_seconds,
      low_attendance_threshold: req.body.low_attendance_threshold,
      notification_delay_minutes: req.body.notification_delay_minutes
    }).filter(([, value]) => value !== undefined && value !== null && value !== '');
    await db.transaction(async (connection) => {
      for (const [setting_key, setting_value] of entries) {
        await connection.execute(
          `INSERT INTO system_settings (setting_key, setting_value, updated_at)
           VALUES (?, ?, datetime('now'))
           ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_at = datetime('now')`,
          [setting_key, String(setting_value)]
        );
      }
    });
    res.json({ message: 'System settings saved' });
  } catch (error) {
    next(error);
  }
});

router.get('/students/export', async (req, res, next) => {
  try {
    const params = {};
    const filters = [];
    if (req.query.departmentId) {
      filters.push('st.department_id = :departmentId');
      params.departmentId = req.query.departmentId;
    }
    if (req.query.sectionId) {
      filters.push('st.section_id = :sectionId');
      params.sectionId = req.query.sectionId;
    }
    if (req.query.year) {
      filters.push('sec.year = :year');
      params.year = req.query.year;
    }
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const rows = await db.query(
      `SELECT st.id, st.roll_no, st.full_name, u.email, st.phone, st.guardian_phone,
              d.name AS department_name, sec.year, sec.name AS section_name
         FROM students st
         JOIN users u ON u.id = st.user_id
         JOIN departments d ON d.id = st.department_id
         JOIN sections sec ON sec.id = st.section_id
         ${where}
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
    res.json({ students: rows, summary });
  } catch (error) {
    next(error);
  }
});

router.post('/departments', async (req, res, next) => {
  try {
    const code = normalizeText(req.body.code).toUpperCase();
    const name = normalizeText(req.body.name);
    if (!code || !name) {
      return res.status(400).json({ message: 'Department code and name are required' });
    }
    const existing = await db.query(
      'SELECT id FROM departments WHERE LOWER(code) = LOWER(:code) OR LOWER(name) = LOWER(:name)',
      { code, name }
    );
    if (existing.length) {
      return res.status(409).json({ message: 'Department code or name already exists' });
    }
    const result = await db.query('INSERT INTO departments (code, name) VALUES (:code, :name)', { code, name });
    emitMasterDataUpdate(req);
    res.status(201).json({ message: 'Department created', departmentId: result.insertId });
  } catch (error) {
    const message = mapDbError(error);
    if (message) return res.status(409).json({ message });
    next(error);
  }
});

router.post('/sections', async (req, res, next) => {
  try {
    const payload = req.body;
    await db.transaction(async (connection) => {
      await connection.execute(
        `INSERT INTO sections (department_id, year, name, classroom_name, classroom_lat, classroom_lng, geo_radius_meters)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          payload.department_id,
          payload.year,
          payload.name,
          payload.classroom_name,
          payload.classroom_lat,
          payload.classroom_lng,
          payload.geo_radius_meters
        ]
      );
      await syncAssignmentsForDepartment(connection, payload.department_id);
    });
    emitMasterDataUpdate(req);
    res.status(201).json({ message: 'Section created' });
  } catch (error) {
    next(error);
  }
});

router.put('/sections/:id/geofence', async (req, res, next) => {
  try {
    const { classroom_lat, classroom_lng, geo_radius_meters } = req.body;
    const result = await db.query(
      `UPDATE sections
          SET classroom_lat = :classroom_lat,
              classroom_lng = :classroom_lng,
              geo_radius_meters = :geo_radius_meters
        WHERE id = :id`,
      { classroom_lat, classroom_lng, geo_radius_meters, id: req.params.id }
    );
    if (!result.affectedRows) return res.status(404).json({ message: 'Section not found' });
    res.json({ message: 'Geo-fence updated' });
  } catch (error) {
    next(error);
  }
});

router.post('/subjects', async (req, res, next) => {
  try {
    const { department_id, code, name, semester } = req.body;
    await db.transaction(async (connection) => {
      await connection.execute(
        `INSERT INTO subjects (department_id, code, name, semester)
         VALUES (?, ?, ?, ?)`,
        [department_id, code, name, semester]
      );
      await syncAssignmentsForDepartment(connection, department_id);
    });
    emitMasterDataUpdate(req);
    res.status(201).json({ message: 'Subject created' });
  } catch (error) {
    next(error);
  }
});

router.put('/subjects/:id', async (req, res, next) => {
  try {
    const { department_id, code, name, semester } = req.body;
    const result = await db.query(
      `UPDATE subjects
          SET department_id = :department_id,
              code = :code,
              name = :name,
              semester = :semester
        WHERE id = :id`,
      { department_id, code: normalizeText(code).toUpperCase(), name: normalizeText(name), semester, id: req.params.id }
    );
    if (!result.affectedRows) return res.status(404).json({ message: 'Subject not found' });
    emitMasterDataUpdate(req);
    res.json({ message: 'Subject updated' });
  } catch (error) {
    next(error);
  }
});

router.delete('/subjects/:id', async (req, res, next) => {
  try {
    const result = await db.query('DELETE FROM subjects WHERE id = :id', { id: req.params.id });
    if (!result.affectedRows) return res.status(404).json({ message: 'Subject not found' });
    emitMasterDataUpdate(req);
    res.json({ message: 'Subject deleted' });
  } catch (error) {
    if (String(error.message || '').includes('FOREIGN KEY')) {
      return res.status(409).json({ message: 'Cannot delete subject with related attendance sessions.' });
    }
    next(error);
  }
});

router.post('/assignments', async (req, res, next) => {
  try {
    const { faculty_id, subject_id, section_id } = req.body;
    await db.query(
      `INSERT INTO faculty_subject_assignments (faculty_id, subject_id, section_id)
       VALUES (:faculty_id, :subject_id, :section_id)
       ON CONFLICT(faculty_id, subject_id, section_id) DO NOTHING`,
      { faculty_id, subject_id, section_id }
    );
    emitMasterDataUpdate(req);
    res.status(201).json({ message: 'Faculty assigned' });
  } catch (error) {
    next(error);
  }
});

router.get('/assignments', async (req, res, next) => {
  try {
    const rows = await db.query(
      `SELECT a.id, u.name AS faculty_name, f.employee_code,
              subj.code AS subject_code, subj.name AS subject_name,
              d.name AS department_name, sec.year, sec.name AS section_name
         FROM faculty_subject_assignments a
         JOIN faculty f ON f.id = a.faculty_id
         JOIN users u ON u.id = f.user_id
         JOIN subjects subj ON subj.id = a.subject_id
         JOIN sections sec ON sec.id = a.section_id
         JOIN departments d ON d.id = sec.department_id
        ORDER BY u.name, d.name, sec.year, sec.name, subj.name`
    );
    res.json({ assignments: rows });
  } catch (error) {
    next(error);
  }
});

router.delete('/assignments/:id', async (req, res, next) => {
  try {
    const result = await db.query('DELETE FROM faculty_subject_assignments WHERE id = :id', { id: req.params.id });
    if (!result.affectedRows) return res.status(404).json({ message: 'Assignment not found' });
    emitMasterDataUpdate(req);
    res.json({ message: 'Faculty assignment removed' });
  } catch (error) {
    next(error);
  }
});

router.post('/users/:role', async (req, res, next) => {
  try {
    const { role } = req.params;
    const { name, email, password, department_id, section_id, roll_no, employee_code, phone } = req.body;
    const safeName = normalizeText(name);
    const safeEmail = normalizeText(email).toLowerCase();
    const safeDepartmentId = toInt(department_id);
    const safeSectionId = toInt(section_id);
    const safeRollNo = normalizeText(roll_no);
    const safeEmployeeCode = normalizeText(employee_code);
    if (!['student', 'faculty'].includes(role)) {
      return res.status(400).json({ message: 'Unsupported role' });
    }
    if (!safeName || !safeEmail || !safeDepartmentId) {
      return res.status(400).json({ message: 'Name, email, and department are required' });
    }
    if (role === 'student' && (!safeSectionId || !safeRollNo)) {
      return res.status(400).json({ message: 'Student roll number and section are required' });
    }
    if (role === 'faculty' && !safeEmployeeCode) {
      return res.status(400).json({ message: 'Faculty employee code is required' });
    }
    if (role === 'faculty') {
      const duplicateFaculty = await db.query(
        `SELECT f.id
           FROM faculty f
           JOIN users u ON u.id = f.user_id
          WHERE LOWER(u.name) = LOWER(:name)`,
        { name: safeName }
      );
      if (duplicateFaculty.length) {
        return res.status(409).json({ message: 'Faculty name already exists' });
      }
    }
    const passwordHash = await bcrypt.hash(password || 'AttendSecure@123', 10);

    await db.transaction(async (connection) => {
      const [userResult] = await connection.execute(
        'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
        [safeName, safeEmail, passwordHash, role]
      );
      if (role === 'student') {
        await connection.execute(
          `INSERT INTO students (user_id, department_id, section_id, roll_no, full_name, phone)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [userResult.insertId, safeDepartmentId, safeSectionId, safeRollNo, safeName, phone || null]
        );
      } else {
        await connection.execute(
          `INSERT INTO faculty (user_id, department_id, employee_code, phone)
           VALUES (?, ?, ?, ?)`,
          [userResult.insertId, safeDepartmentId, safeEmployeeCode, phone || null]
        );
        await syncAssignmentsForDepartment(connection, safeDepartmentId);
      }
    });

    emitMasterDataUpdate(req);
    res.status(201).json({ message: `${role} created` });
  } catch (error) {
    const message = mapDbError(error);
    if (message) return res.status(409).json({ message });
    next(error);
  }
});

router.put('/users/:role/:id', async (req, res, next) => {
  try {
    const { role, id } = req.params;
    const { name, email, department_id, section_id, roll_no, employee_code, phone } = req.body;
    if (!['student', 'faculty'].includes(role)) {
      return res.status(400).json({ message: 'Unsupported role' });
    }

    await db.transaction(async (connection) => {
      const table = role === 'student' ? 'students' : 'faculty';
      const [[profile]] = await connection.execute(`SELECT user_id FROM ${table} WHERE id = ?`, [id]);
      if (!profile) {
        throw Object.assign(new Error(`${role} not found`), { status: 404 });
      }
      await connection.execute('UPDATE users SET name = ?, email = ? WHERE id = ?', [name, email, profile.user_id]);
      if (role === 'student') {
        await connection.execute(
          `UPDATE students
              SET department_id = ?, section_id = ?, roll_no = ?, full_name = ?, phone = ?
            WHERE id = ?`,
          [department_id, section_id, roll_no, name, phone || null, id]
        );
      } else {
        const [[duplicateFaculty]] = await connection.execute(
          `SELECT f.id
             FROM faculty f
             JOIN users u ON u.id = f.user_id
            WHERE LOWER(u.name) = LOWER(?) AND f.id <> ?`,
          [name, id]
        );
        if (duplicateFaculty) {
          throw Object.assign(new Error('Faculty name already exists'), { status: 409 });
        }
        const [[existingFaculty]] = await connection.execute(
          'SELECT department_id FROM faculty WHERE id = ?',
          [id]
        );
        await connection.execute(
          `UPDATE faculty
              SET department_id = ?, employee_code = ?, phone = ?
            WHERE id = ?`,
          [department_id, employee_code, phone || null, id]
        );
        await connection.execute('DELETE FROM faculty_subject_assignments WHERE faculty_id = ?', [id]);
        await syncAssignmentsForDepartment(connection, department_id);
        if (existingFaculty && existingFaculty.department_id && Number(existingFaculty.department_id) !== Number(department_id)) {
          await syncAssignmentsForDepartment(connection, existingFaculty.department_id);
        }
      }
    });

    emitMasterDataUpdate(req);
    res.json({ message: `${role} updated` });
  } catch (error) {
    next(error);
  }
});

router.delete('/users/:role/:id', async (req, res, next) => {
  try {
    const { role, id } = req.params;
    if (!['student', 'faculty'].includes(role)) {
      return res.status(400).json({ message: 'Unsupported role' });
    }
    const table = role === 'student' ? 'students' : 'faculty';
    const rows = await db.query(`SELECT user_id FROM ${table} WHERE id = :id`, { id });
    if (!rows.length) {
      return res.status(404).json({ message: `${role} not found` });
    }
    await db.query('DELETE FROM users WHERE id = :userId', { userId: rows[0].user_id });
    emitMasterDataUpdate(req);
    res.json({ message: `${role} deleted` });
  } catch (error) {
    next(error);
  }
});

router.post('/reset-password', async (req, res, next) => {
  try {
    const { userId, password } = req.body;
    const passwordHash = await bcrypt.hash(password, 10);
    await db.query('UPDATE users SET password_hash = :passwordHash WHERE id = :userId', { passwordHash, userId });
    res.json({ message: 'Password reset successful' });
  } catch (error) {
    next(error);
  }
});

router.get('/manage/departments', async (req, res, next) => {
  try {
    const { page, pageSize, offset } = parsePaging(req.query);
    const search = normalizeText(req.query.search);
    const status = normalizeText(req.query.status);
    const countParams = {};
    const params = { limit: pageSize, offset };
    const where = [];
    if (search) {
      where.push('(LOWER(code) LIKE LOWER(:search) OR LOWER(name) LIKE LOWER(:search))');
      params.search = `%${search}%`;
      countParams.search = `%${search}%`;
    }
    if (status === 'active') where.push('is_active = 1');
    if (status === 'inactive') where.push('is_active = 0');
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = await db.query(
      `SELECT id, code, name, is_active, created_at
         FROM departments
         ${whereSql}
        ORDER BY name
        LIMIT :limit OFFSET :offset`,
      params
    );
    const countRows = await db.query(`SELECT COUNT(*) AS total FROM departments ${whereSql}`, countParams);
    res.json({ items: rows, total: Number(countRows[0]?.total || 0), page, pageSize });
  } catch (error) {
    next(error);
  }
});

router.put('/manage/departments/:id', async (req, res, next) => {
  try {
    const code = normalizeText(req.body.code).toUpperCase();
    const name = normalizeText(req.body.name);
    if (!code || !name) return res.status(400).json({ message: 'Department code and name are required' });
    const result = await db.query(
      `UPDATE departments SET code = :code, name = :name WHERE id = :id`,
      { code, name, id: req.params.id }
    );
    if (!result.affectedRows) return res.status(404).json({ message: 'Department not found' });
    emitMasterDataUpdate(req);
    res.json({ message: 'Department updated' });
  } catch (error) {
    const message = mapDbError(error);
    if (message) return res.status(409).json({ message });
    next(error);
  }
});

router.patch('/manage/departments/:id/status', async (req, res, next) => {
  try {
    const isActive = Number(req.body.is_active) ? 1 : 0;
    const result = await db.query(
      `UPDATE departments SET is_active = :isActive WHERE id = :id`,
      { isActive, id: req.params.id }
    );
    if (!result.affectedRows) return res.status(404).json({ message: 'Department not found' });
    emitMasterDataUpdate(req);
    res.json({ message: `Department ${isActive ? 'enabled' : 'disabled'}` });
  } catch (error) {
    next(error);
  }
});

router.delete('/manage/departments/:id', async (req, res, next) => {
  try {
    const result = await db.query(`DELETE FROM departments WHERE id = :id`, { id: req.params.id });
    if (!result.affectedRows) return res.status(404).json({ message: 'Department not found' });
    emitMasterDataUpdate(req);
    res.json({ message: 'Department deleted' });
  } catch (error) {
    if (String(error.message || '').includes('FOREIGN KEY')) {
      return res.status(409).json({ message: 'Cannot delete department with related records. Disable it instead.' });
    }
    next(error);
  }
});

router.get('/manage/students', async (req, res, next) => {
  try {
    const { page, pageSize, offset } = parsePaging(req.query);
    const search = normalizeText(req.query.search);
    const status = normalizeText(req.query.status);
    const filterParams = {};
    const params = { limit: pageSize, offset };
    const where = [];
    if (search) {
      where.push('(LOWER(st.full_name) LIKE LOWER(:search) OR LOWER(st.roll_no) LIKE LOWER(:search) OR LOWER(u.email) LIKE LOWER(:search))');
      filterParams.search = `%${search}%`;
    }
    if (status === 'active') where.push('u.is_active = 1');
    if (status === 'inactive') where.push('u.is_active = 0');
    if (req.query.departmentId) {
      where.push('st.department_id = :departmentId');
      filterParams.departmentId = req.query.departmentId;
    }
    if (req.query.sectionId) {
      where.push('st.section_id = :sectionId');
      filterParams.sectionId = req.query.sectionId;
    }
    if (req.query.year) {
      where.push('sec.year = :year');
      filterParams.year = req.query.year;
    }
    if (req.query.semester) {
      where.push(`EXISTS (
        SELECT 1
          FROM faculty_subject_assignments fa
          JOIN subjects subj ON subj.id = fa.subject_id
         WHERE fa.section_id = st.section_id
           AND subj.semester = :semester
      )`);
      filterParams.semester = req.query.semester;
    }
    Object.assign(params, filterParams);
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const items = await db.query(
      `SELECT st.id, st.full_name, st.roll_no, u.email, u.is_active, d.name AS department_name, sec.name AS section_name, sec.year
         FROM students st
         JOIN users u ON u.id = st.user_id
         JOIN departments d ON d.id = st.department_id
         JOIN sections sec ON sec.id = st.section_id
         ${whereSql}
        ORDER BY st.roll_no
        LIMIT :limit OFFSET :offset`,
      params
    );
    const totalRows = await db.query(
      `SELECT COUNT(*) AS total
         FROM students st
         JOIN users u ON u.id = st.user_id
         JOIN sections sec ON sec.id = st.section_id
         ${whereSql}`,
      filterParams
    );
    res.json({ items, total: Number(totalRows[0]?.total || 0), page, pageSize });
  } catch (error) {
    next(error);
  }
});

router.get('/manage/faculty', async (req, res, next) => {
  try {
    const { page, pageSize, offset } = parsePaging(req.query);
    const search = normalizeText(req.query.search);
    const status = normalizeText(req.query.status);
    const filterParams = {};
    const params = { limit: pageSize, offset };
    const where = [];
    if (search) {
      where.push('(LOWER(u.name) LIKE LOWER(:search) OR LOWER(f.employee_code) LIKE LOWER(:search) OR LOWER(u.email) LIKE LOWER(:search))');
      filterParams.search = `%${search}%`;
    }
    if (status === 'active') where.push('u.is_active = 1');
    if (status === 'inactive') where.push('u.is_active = 0');
    if (req.query.departmentId) {
      where.push('f.department_id = :departmentId');
      filterParams.departmentId = req.query.departmentId;
    }
    Object.assign(params, filterParams);
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const items = await db.query(
      `SELECT f.id, u.name, f.employee_code, u.email, u.is_active, d.name AS department_name
         FROM faculty f
         JOIN users u ON u.id = f.user_id
         JOIN departments d ON d.id = f.department_id
         ${whereSql}
        ORDER BY u.name
        LIMIT :limit OFFSET :offset`,
      params
    );
    const totalRows = await db.query(
      `SELECT COUNT(*) AS total
         FROM faculty f
         JOIN users u ON u.id = f.user_id
         ${whereSql}`,
      filterParams
    );
    res.json({ items, total: Number(totalRows[0]?.total || 0), page, pageSize });
  } catch (error) {
    next(error);
  }
});

router.patch('/manage/users/:role/:id/status', async (req, res, next) => {
  try {
    const role = normalizeText(req.params.role);
    const isActive = Number(req.body.is_active) ? 1 : 0;
    if (!['student', 'faculty'].includes(role)) return res.status(400).json({ message: 'Unsupported role' });
    const table = role === 'student' ? 'students' : 'faculty';
    const rows = await db.query(`SELECT user_id FROM ${table} WHERE id = :id`, { id: req.params.id });
    if (!rows.length) return res.status(404).json({ message: `${role} not found` });
    await db.query(`UPDATE users SET is_active = :isActive WHERE id = :userId`, { isActive, userId: rows[0].user_id });
    emitMasterDataUpdate(req);
    res.json({ message: `${role} ${isActive ? 'enabled' : 'disabled'}` });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
