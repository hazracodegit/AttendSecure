require('dotenv').config();

const fs = require('fs');
const path = require('path');
const db = require('../config/db');

async function initBaseSchema() {
  const dbFileRaw = process.env.DB_FILE || 'database/attendsecure.sqlite';
  if (dbFileRaw !== ':memory:' && dbFileRaw !== 'memory') {
    const dbPath = path.resolve(process.cwd(), dbFileRaw);
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const statements = [
    `PRAGMA foreign_keys = ON`,
    `CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'faculty', 'student')),
      is_active INTEGER NOT NULL DEFAULT 1,
      last_login_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_users_role ON users(role)`,
    `CREATE INDEX IF NOT EXISTS idx_users_active_role ON users(is_active, role)`,
    `CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      employee_code TEXT NOT NULL UNIQUE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )`,
    `CREATE TABLE IF NOT EXISTS departments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS sections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      department_id INTEGER NOT NULL,
      year INTEGER NOT NULL,
      name TEXT NOT NULL,
      classroom_name TEXT NOT NULL,
      classroom_lat REAL NOT NULL,
      classroom_lng REAL NOT NULL,
      geo_radius_meters INTEGER NOT NULL DEFAULT 75,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE (department_id, year, name),
      FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sections_department_year ON sections(department_id, year)`,
    `CREATE TABLE IF NOT EXISTS subjects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      department_id INTEGER NOT NULL,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      semester INTEGER NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE (department_id, code),
      FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_subjects_department_semester ON subjects(department_id, semester)`,
    `CREATE TABLE IF NOT EXISTS faculty (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      department_id INTEGER NOT NULL,
      employee_code TEXT NOT NULL UNIQUE,
      phone TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE RESTRICT
    )`,
    `CREATE INDEX IF NOT EXISTS idx_faculty_department ON faculty(department_id)`,
    `CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      department_id INTEGER NOT NULL,
      section_id INTEGER NOT NULL,
      roll_no TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      phone TEXT,
      guardian_phone TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE RESTRICT,
      FOREIGN KEY (section_id) REFERENCES sections(id) ON DELETE RESTRICT
    )`,
    `CREATE INDEX IF NOT EXISTS idx_students_section ON students(section_id)`,
    `CREATE INDEX IF NOT EXISTS idx_students_department_section ON students(department_id, section_id)`,
    `CREATE TABLE IF NOT EXISTS faculty_subject_assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      faculty_id INTEGER NOT NULL,
      subject_id INTEGER NOT NULL,
      section_id INTEGER NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE (faculty_id, subject_id, section_id),
      FOREIGN KEY (faculty_id) REFERENCES faculty(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE,
      FOREIGN KEY (section_id) REFERENCES sections(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_assignments_faculty ON faculty_subject_assignments(faculty_id)`,
    `CREATE INDEX IF NOT EXISTS idx_assignments_section_subject ON faculty_subject_assignments(section_id, subject_id)`,
    `CREATE TABLE IF NOT EXISTS attendance_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      faculty_id INTEGER NOT NULL,
      section_id INTEGER NOT NULL,
      subject_id INTEGER NOT NULL,
      secure_token TEXT NOT NULL UNIQUE,
      qr_expires_at TEXT NOT NULL,
      qr_validity_seconds INTEGER NOT NULL DEFAULT 45,
      room_latitude REAL,
      room_longitude REAL,
      room_accuracy_meters REAL,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended')),
      session_date TEXT NOT NULL,
      started_at TEXT DEFAULT (datetime('now')),
      ended_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (faculty_id) REFERENCES faculty(id) ON DELETE RESTRICT,
      FOREIGN KEY (section_id) REFERENCES sections(id) ON DELETE RESTRICT,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE RESTRICT
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sessions_active_token ON attendance_sessions(secure_token, status, qr_expires_at)`,
    `CREATE INDEX IF NOT EXISTS idx_sessions_faculty_date ON attendance_sessions(faculty_id, session_date)`,
    `CREATE INDEX IF NOT EXISTS idx_sessions_section_subject_date ON attendance_sessions(section_id, subject_id, session_date)`,
    `CREATE TABLE IF NOT EXISTS attendance_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      attendance_session_id INTEGER NOT NULL,
      student_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'present' CHECK (status IN ('present', 'manual_present', 'absent')),
      marked_at TEXT DEFAULT (datetime('now')),
      latitude REAL,
      longitude REAL,
      distance_meters REAL,
      marked_by INTEGER,
      source TEXT NOT NULL DEFAULT 'qr' CHECK (source IN ('qr', 'manual')),
      UNIQUE (attendance_session_id, student_id),
      FOREIGN KEY (attendance_session_id) REFERENCES attendance_sessions(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
      FOREIGN KEY (marked_by) REFERENCES users(id) ON DELETE SET NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_records_student_date ON attendance_records(student_id, marked_at)`,
    `CREATE INDEX IF NOT EXISTS idx_records_session_status ON attendance_records(attendance_session_id, status)`,
    `CREATE TABLE IF NOT EXISTS geolocation_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      attendance_session_id INTEGER NOT NULL,
      student_id INTEGER,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      distance_meters REAL,
      allowed INTEGER NOT NULL,
      ip_address TEXT,
      user_agent TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (attendance_session_id) REFERENCES attendance_sessions(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE SET NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_geo_session_student ON geolocation_logs(attendance_session_id, student_id)`,
    `CREATE TABLE IF NOT EXISTS notification_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      attendance_session_id INTEGER NOT NULL,
      channel TEXT NOT NULL CHECK (channel IN ('email', 'whatsapp')),
      recipient TEXT,
      message TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'skipped')),
      provider_response TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
      FOREIGN KEY (attendance_session_id) REFERENCES attendance_sessions(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_notifications_session ON notification_logs(attendance_session_id)`,
    `CREATE INDEX IF NOT EXISTS idx_notifications_student_channel ON notification_logs(student_id, channel, created_at)`
  ];

  for (const statement of statements) {
    await db.execute(statement);
  }

  async function ensureColumn(tableName, columnName, definition) {
    const columns = await db.query(`PRAGMA table_info(${tableName})`);
    if (!columns.some((column) => column.name === columnName)) {
      await db.execute(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`);
    }
  }

  await ensureColumn('attendance_records', 'department_id', 'INTEGER');
  await ensureColumn('attendance_records', 'section_id', 'INTEGER');
  await ensureColumn('attendance_records', 'subject_id', 'INTEGER');
  await ensureColumn('attendance_records', 'session_date', 'TEXT');

  await db.execute(
    `UPDATE attendance_records
        SET department_id = COALESCE(department_id, (SELECT sec.department_id FROM attendance_sessions s JOIN sections sec ON sec.id = s.section_id WHERE s.id = attendance_records.attendance_session_id)),
            section_id = COALESCE(section_id, (SELECT s.section_id FROM attendance_sessions s WHERE s.id = attendance_records.attendance_session_id)),
            subject_id = COALESCE(subject_id, (SELECT s.subject_id FROM attendance_sessions s WHERE s.id = attendance_records.attendance_session_id)),
            session_date = COALESCE(session_date, (SELECT s.session_date FROM attendance_sessions s WHERE s.id = attendance_records.attendance_session_id))
      WHERE department_id IS NULL OR section_id IS NULL OR subject_id IS NULL OR session_date IS NULL`
  );

  if (require.main === module && dbFileRaw !== ':memory:' && dbFileRaw !== 'memory') {
    console.log(`SQLite database ready: ${path.resolve(process.cwd(), dbFileRaw)}`);
  }
}

module.exports = initBaseSchema;

if (require.main === module) {
  initBaseSchema()
    .then(() => db.pool.close())
    .catch((error) => {
      console.error(error);
      db.pool.close();
      process.exit(1);
    });
}
