const db = require('../../config/db');

function activeWhere(alias = '') {
  const prefix = alias ? `${alias}.` : '';
  return `COALESCE(${prefix}is_active, 1) = 1`;
}

async function getMasterData(options = {}) {
  const { activeOnly = true, includeStudents = true } = options;
  const departmentWhere = activeOnly ? `WHERE ${activeWhere()}` : '';
  const userWhere = activeOnly ? 'WHERE u.is_active = 1' : '';

  const [departments, sections, subjects, faculty, students] = await Promise.all([
    db.query(
      `SELECT id, code, name, COALESCE(is_active, 1) AS is_active, created_at
         FROM departments
         ${departmentWhere}
        ORDER BY name`
    ),
    db.query(
      `SELECT sec.id, sec.department_id, d.code AS department_code, d.name AS department_name,
              sec.year, sec.name, sec.name AS section_name, sec.classroom_name,
              sec.classroom_lat, sec.classroom_lng, sec.geo_radius_meters, sec.created_at
         FROM sections sec
         JOIN departments d ON d.id = sec.department_id
        ${activeOnly ? `WHERE ${activeWhere('d')}` : ''}
        ORDER BY d.name, sec.year, sec.name`
    ),
    db.query(
      `SELECT subj.id, subj.department_id, d.name AS department_name,
              subj.code, subj.name, subj.semester, subj.created_at
         FROM subjects subj
         JOIN departments d ON d.id = subj.department_id
        ${activeOnly ? `WHERE ${activeWhere('d')}` : ''}
        ORDER BY d.name, subj.semester, subj.name`
    ),
    db.query(
      `SELECT f.id, f.user_id, f.department_id, f.employee_code, f.phone,
              u.name, u.email, u.is_active, d.name AS department_name
         FROM faculty f
         JOIN users u ON u.id = f.user_id
         JOIN departments d ON d.id = f.department_id
         ${userWhere ? `${userWhere} AND ${activeWhere('d')}` : ''}
        ORDER BY u.name`
    ),
    includeStudents
      ? db.query(
          `SELECT st.id, st.user_id, st.department_id, st.section_id, st.roll_no, st.full_name,
                  u.email, u.is_active, d.name AS department_name, sec.year, sec.name AS section_name
             FROM students st
             JOIN users u ON u.id = st.user_id
             JOIN departments d ON d.id = st.department_id
             JOIN sections sec ON sec.id = st.section_id
             ${userWhere ? `${userWhere} AND ${activeWhere('d')}` : ''}
            ORDER BY st.roll_no`
        )
      : Promise.resolve([])
  ]);

  return { departments, sections, subjects, faculty, students };
}

module.exports = {
  getMasterData
};
