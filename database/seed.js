require('dotenv').config();

const bcrypt = require('bcryptjs');
const db = require('../config/db');

async function seed(options = {}) {
  const { closeDb = true } = options;
  const passwordHash = await bcrypt.hash('AttendSecure@123', 10);

  await db.transaction(async (connection) => {
    const users = [
      ['System Admin', 'admin@attendsecure.local', 'admin'],
      ['Dr. Meera Rao', 'faculty@attendsecure.local', 'faculty'],
      ['Arjun Kumar', 'student@attendsecure.local', 'student']
    ];

    for (const user of users) {
      await connection.execute(
        `INSERT INTO users (name, email, password_hash, role)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(email) DO UPDATE SET name = excluded.name, password_hash = excluded.password_hash`,
        [user[0], user[1], passwordHash, user[2]]
      );
    }

    await connection.execute(
      `INSERT INTO departments (code, name)
       VALUES ('CSE', 'Computer Science and Engineering')
       ON CONFLICT(code) DO UPDATE SET name = excluded.name`
    );

    const [[department]] = await connection.execute('SELECT id FROM departments WHERE code = ?', ['CSE']);

    await connection.execute(
      `INSERT INTO sections
        (department_id, year, name, classroom_name, classroom_lat, classroom_lng, geo_radius_meters)
       VALUES (?, 3, 'A', 'CSE Block Room 301', 12.9716000, 77.5946000, 100)
       ON CONFLICT(department_id, year, name)
       DO UPDATE SET classroom_name = excluded.classroom_name, geo_radius_meters = excluded.geo_radius_meters`,
      [department.id]
    );

    await connection.execute(
      `INSERT INTO subjects (department_id, code, name, semester)
       VALUES (?, 'DBMS', 'Database Management Systems', 5)
       ON CONFLICT(department_id, code) DO UPDATE SET name = excluded.name`,
      [department.id]
    );

    const [[adminUser]] = await connection.execute('SELECT id FROM users WHERE email = ?', ['admin@attendsecure.local']);
    const [[facultyUser]] = await connection.execute('SELECT id FROM users WHERE email = ?', ['faculty@attendsecure.local']);
    const [[studentUser]] = await connection.execute('SELECT id FROM users WHERE email = ?', ['student@attendsecure.local']);
    const [[section]] = await connection.execute(
      'SELECT id FROM sections WHERE department_id = ? AND year = 3 AND name = ?',
      [department.id, 'A']
    );
    const [[subject]] = await connection.execute('SELECT id FROM subjects WHERE department_id = ? AND code = ?', [
      department.id,
      'DBMS'
    ]);

    await connection.execute(
      `INSERT INTO admins (user_id, employee_code)
       VALUES (?, 'ADM001')
       ON CONFLICT(user_id) DO UPDATE SET employee_code = excluded.employee_code`,
      [adminUser.id]
    );
    await connection.execute(
      `INSERT INTO faculty (user_id, department_id, employee_code, phone)
       VALUES (?, ?, 'FAC001', '+919999999991')
       ON CONFLICT(user_id) DO UPDATE SET phone = excluded.phone`,
      [facultyUser.id, department.id]
    );
    await connection.execute(
      `INSERT INTO students (user_id, department_id, section_id, roll_no, full_name, phone, guardian_phone)
       VALUES (?, ?, ?, 'CSE3A001', 'Arjun Kumar', '+919999999992', '+919999999993')
       ON CONFLICT(user_id) DO UPDATE SET full_name = excluded.full_name, phone = excluded.phone`,
      [studentUser.id, department.id, section.id]
    );

    const [[faculty]] = await connection.execute('SELECT id FROM faculty WHERE employee_code = ?', ['FAC001']);
    await connection.execute(
      `INSERT INTO faculty_subject_assignments (faculty_id, subject_id, section_id)
       VALUES (?, ?, ?)
       ON CONFLICT(faculty_id, subject_id, section_id) DO NOTHING`,
      [faculty.id, subject.id, section.id]
    );
  });

  if (closeDb) {
    db.pool.close();
  }
  console.log('AttendSecure demo data seeded. Password: AttendSecure@123');
}

module.exports = seed;

if (require.main === module) {
  seed().catch(async (error) => {
    console.error(error);
    db.pool.close();
    process.exit(1);
  });
}
