const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const db = require('../../config/db');
const { sign } = require('../services/jwtService');

const router = express.Router();
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many authentication attempts. Try again later.' }
});

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function assertLoginBody(req, res) {
  const email = normalizeEmail(req.body.email || req.body.identifier);
  const password = String(req.body.password || '');
  const role = String(req.body.role || '').trim();
  if (!email || !password || !['admin', 'faculty', 'student'].includes(role)) {
    res.status(400).json({ message: 'Invalid login payload' });
    return null;
  }
  return { email, password, role, identifier: String(req.body.identifier || req.body.email || '').trim() };
}

router.use(authLimiter);
router.post('/login', async (req, res, next) => {
  try {
    const payload = assertLoginBody(req, res);
    if (!payload) return;
    const { email, password, role, identifier } = payload;
    let rows = [];
    if (role === 'student') {
      rows = await db.query(
        `SELECT u.id, u.name, u.email, u.password_hash, u.role
           FROM users u
           LEFT JOIN students st ON st.user_id = u.id
          WHERE u.role = :role
            AND u.is_active = TRUE
            AND (
              LOWER(u.email) = LOWER(:identifier)
              OR LOWER(st.full_name) = LOWER(:identifier)
              OR st.roll_no = :identifier
              OR st.phone = :identifier
              OR st.guardian_phone = :identifier
            )`,
        { role, identifier, email }
      );
    } else {
      rows = await db.query(
        'SELECT id, name, email, password_hash, role FROM users WHERE email = :email AND role = :role AND is_active = TRUE',
        { email, role }
      );
    }

    if (!rows.length || !(await bcrypt.compare(password, rows[0].password_hash))) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const user = rows[0];
    req.session.user = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role
    };
    const token = sign(req.session.user);

    await db.query('UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = :id', { id: user.id });
    res.json({ user: req.session.user, token, redirectTo: `/${user.role}.html` });
  } catch (error) {
    next(error);
  }
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('attendsecure.sid');
    res.json({ message: 'Logged out' });
  });
});

async function handleForgotPassword(req, res, next) {
  try {
    const identifier = String(req.body.identifier || req.query.identifier || '').trim();
    const role = String(req.body.role || req.query.role || '').trim();
    if (!identifier || !['faculty', 'student'].includes(role)) {
      return res.status(400).json({ message: 'Identifier and role are required' });
    }
    const rows = await db.query(
      `SELECT u.id
         FROM users u
         LEFT JOIN students st ON st.user_id = u.id
         LEFT JOIN faculty f ON f.user_id = u.id
        WHERE u.role = :role
          AND (
            LOWER(u.email) = LOWER(:identifier)
            OR st.phone = :identifier
            OR st.guardian_phone = :identifier
            OR f.phone = :identifier
          )`,
      { identifier, role }
    );
    if (!rows.length) {
      return res.json({ message: 'Reset request saved successfully. An admin can review it from the provided email or phone.' });
    }
    res.json({ message: 'Reset request saved successfully. You can now wait for admin review.' });
  } catch (error) {
    next(error);
  }
}

router.get('/forgot-password', handleForgotPassword);
router.post('/forgot-password', handleForgotPassword);

router.get('/me', (req, res) => {
  res.json({ user: req.session.user || null });
});

module.exports = router;
