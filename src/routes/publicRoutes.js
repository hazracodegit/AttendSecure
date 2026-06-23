const path = require('path');
const express = require('express');
const db = require('../../config/db');
const { verify } = require('../services/jwtService');
const { getMasterData } = require('../services/masterDataService');

const router = express.Router();
const publicDir = path.join(__dirname, '../../public');

function sendPublicPage(fileName) {
  return (req, res) => {
    res.sendFile(path.join(publicDir, fileName));
  };
}

router.get('/', sendPublicPage('index.html'));
router.get('/login', sendPublicPage('index.html'));
router.get('/admin', sendPublicPage('admin.html'));
router.get('/faculty', sendPublicPage('faculty.html'));
router.get('/student', sendPublicPage('student.html'));
router.get('/scan', sendPublicPage('scan.html'));

router.get('/api/meta/departments', async (req, res, next) => {
  try {
    const rows = await db.query(
      `SELECT id, code, name, is_active
         FROM departments
        WHERE COALESCE(is_active, 1) = 1
        ORDER BY name`
    );
    res.json({ departments: rows });
  } catch (error) {
    next(error);
  }
});

function currentUser(req) {
  if (req.session.user) return req.session.user;
  const header = String(req.headers.authorization || '');
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? verify(match[1]) : null;
}

router.get('/api/meta/master-data', async (req, res, next) => {
  try {
    const user = currentUser(req);
    const data = await getMasterData({
      activeOnly: user?.role !== 'admin',
      includeStudents: Boolean(user && user.role === 'admin')
    });
    res.json(data);
  } catch (error) {
    next(error);
  }
});

module.exports = router;
