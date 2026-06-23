const db = require('../config/db');
const bcrypt = require('bcryptjs');

async function ensureColumn(table, columnName, definitionSql) {
  const rows = await db.query(`PRAGMA table_info(${table})`);
  if (!rows.some((row) => row.name === columnName)) {
    await db.execute(`ALTER TABLE ${table} ADD COLUMN ${columnName} ${definitionSql}`);
  }
}

async function bootstrapDatabase() {
  await db.execute(`CREATE TABLE IF NOT EXISTS session_plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_code TEXT NOT NULL UNIQUE,
    session_name TEXT NOT NULL,
    faculty_id INTEGER NOT NULL,
    section_id INTEGER NOT NULL,
    subject_id INTEGER NOT NULL,
    qr_validity_seconds INTEGER NOT NULL DEFAULT 45,
    geo_radius_meters INTEGER NOT NULL DEFAULT 75,
    room_latitude REAL,
    room_longitude REAL,
    room_accuracy_meters REAL,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'ended')),
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (faculty_id) REFERENCES faculty(id) ON DELETE CASCADE,
    FOREIGN KEY (section_id) REFERENCES sections(id) ON DELETE CASCADE,
    FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE
  )`);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_session_plans_faculty_status ON session_plans(faculty_id, status)`);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_session_plans_section_subject ON session_plans(section_id, subject_id)`);
  await db.execute(`CREATE UNIQUE INDEX IF NOT EXISTS idx_departments_name_unique
    ON departments(LOWER(name))`);
  await db.execute(`CREATE UNIQUE INDEX IF NOT EXISTS idx_users_faculty_name_unique
    ON users(LOWER(name))
    WHERE role = 'faculty'`);

  await db.execute(`CREATE TABLE IF NOT EXISTS system_settings (
    setting_key TEXT PRIMARY KEY,
    setting_value TEXT NOT NULL,
    updated_at TEXT DEFAULT (datetime('now'))
  )`);

  await db.execute(`CREATE TABLE IF NOT EXISTS qr_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    attendance_session_id INTEGER NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    is_revoked INTEGER NOT NULL DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (attendance_session_id) REFERENCES attendance_sessions(id) ON DELETE CASCADE
  )`);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_qr_tokens_session ON qr_tokens(attendance_session_id, expires_at)`);

  await db.execute(`CREATE TABLE IF NOT EXISTS attendance_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    attendance_session_id INTEGER NOT NULL,
    student_id INTEGER,
    action TEXT NOT NULL,
    success INTEGER NOT NULL,
    message TEXT,
    latitude REAL,
    longitude REAL,
    distance_meters REAL,
    ip_address TEXT,
    user_agent TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (attendance_session_id) REFERENCES attendance_sessions(id) ON DELETE CASCADE,
    FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE SET NULL
  )`);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_attendance_logs_session ON attendance_logs(attendance_session_id, created_at)`);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_attendance_logs_student ON attendance_logs(student_id, created_at)`);
  await db.execute(`CREATE VIEW IF NOT EXISTS faculty_subjects AS
    SELECT id, faculty_id, subject_id, section_id, created_at
      FROM faculty_subject_assignments`);
  await db.execute(`CREATE VIEW IF NOT EXISTS attendance AS
    SELECT id, attendance_session_id, student_id, status, marked_at, latitude, longitude,
           distance_meters, marked_by, source
      FROM attendance_records`);

  await db.execute(`INSERT INTO system_settings (setting_key, setting_value)
    VALUES ('default_qr_validity_seconds', '45')
    ON CONFLICT(setting_key) DO NOTHING`);
  await db.execute(`INSERT INTO system_settings (setting_key, setting_value)
    VALUES ('low_attendance_threshold', '75')
    ON CONFLICT(setting_key) DO NOTHING`);
  await db.execute(`INSERT INTO system_settings (setting_key, setting_value)
    VALUES ('notification_delay_minutes', '0')
    ON CONFLICT(setting_key) DO NOTHING`);

  await ensureColumn('attendance_sessions', 'session_name', 'TEXT');
  await ensureColumn('attendance_sessions', 'session_code', 'TEXT');
  await ensureColumn('attendance_sessions', 'template_id', 'INTEGER');
  await ensureColumn('attendance_sessions', 'geo_radius_meters', 'INTEGER');
  await ensureColumn('attendance_sessions', 'qr_validity_seconds', 'INTEGER DEFAULT 45');
  await ensureColumn('attendance_sessions', 'room_latitude', 'REAL');
  await ensureColumn('attendance_sessions', 'room_longitude', 'REAL');
  await ensureColumn('attendance_sessions', 'room_accuracy_meters', 'REAL');
  await ensureColumn('session_plans', 'assigned_faculty_names', 'TEXT');
  await ensureColumn('session_plans', 'room_latitude', 'REAL');
  await ensureColumn('session_plans', 'room_longitude', 'REAL');
  await ensureColumn('session_plans', 'room_accuracy_meters', 'REAL');
  await ensureColumn('departments', 'is_active', 'INTEGER NOT NULL DEFAULT 1');

  const legacyDomain = ['attend', 'grid.local'].join('');
  const currentDomain = 'attendsecure.local';
  const demoPasswordHash = await bcrypt.hash('AttendSecure@123', 10);
  await db.transaction(async (connection) => {
    await connection.execute(
      `UPDATE users
          SET email = REPLACE(email, ?, ?)
        WHERE email LIKE ?`,
      [legacyDomain, currentDomain, `%@${legacyDomain}`]
    );
    await connection.execute(
      `UPDATE users
          SET password_hash = ?
        WHERE email IN ('admin@attendsecure.local', 'faculty@attendsecure.local', 'student@attendsecure.local')`,
      [demoPasswordHash]
    );
    await connection.execute(
      `INSERT OR IGNORE INTO faculty_subject_assignments (faculty_id, subject_id, section_id)
       SELECT f.id, subj.id, sec.id
         FROM faculty f
         JOIN subjects subj ON subj.department_id = f.department_id
         JOIN sections sec ON sec.department_id = f.department_id`
    );
  });
}

module.exports = bootstrapDatabase;
