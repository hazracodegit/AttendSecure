require('dotenv').config();

const path = require('path');
const os = require('os');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { createServer } = require('http');
const { Server } = require('socket.io');

const db = require('./config/db');
const initBaseSchema = require('./database/init');
const bootstrapDatabase = require('./database/bootstrap');
const seedDemoData = require('./database/seed');
const { processExpiredSessions } = require('./src/services/sessionLifecycleService');
const authRoutes = require('./src/routes/authRoutes');
const adminRoutes = require('./src/routes/adminRoutes');
const facultyRoutes = require('./src/routes/facultyRoutes');
const studentRoutes = require('./src/routes/studentRoutes');
const publicRoutes = require('./src/routes/publicRoutes');

const app = express();
const server = createServer(app);
const io = new Server(server);
const isProduction = process.env.NODE_ENV === 'production';
const appStartedAt = new Date().toISOString();

app.set('io', io);
app.set('emitAttendanceUpdate', emitAttendanceUpdate);
app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'same-site' }
  })
);
app.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 600,
    standardHeaders: true,
    legacyHeaders: false
  })
);
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use((req, res, next) => {
  const started = Date.now();
  res.on('finish', () => {
    const latencyMs = Date.now() - started;
    const line = `${new Date().toISOString()} ${req.method} ${req.originalUrl} ${res.statusCode} ${latencyMs}ms ${req.ip}`;
    if (res.statusCode >= 500) {
      console.error(line);
    } else {
      console.log(line);
    }
  });
  next();
});

app.use(
  session({
    key: 'attendsecure.sid',
    secret: process.env.SESSION_SECRET || 'attendsecure-dev-secret-change-me',
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: isProduction,
      sameSite: 'lax',
      maxAge: 1000 * 60 * 60 * 8
    }
  })
);

app.use((req, res, next) => {
  res.locals.user = req.session.user || null;
  next();
});

io.on('connection', (socket) => {
  socket.on('join-session', (sessionId) => {
    socket.join(`session:${sessionId}`);
  });
});

function emitAttendanceUpdate(sessionId) {
  io.to(`session:${sessionId}`).emit('attendance-updated');
  io.emit('attendance-global-updated', { sessionId });
}

async function sweepExpiredSessions() {
  try {
    const closedSessions = await processExpiredSessions();
    for (const session of closedSessions) {
      emitAttendanceUpdate(session.sessionId);
    }
    if (closedSessions.length) {
      io.emit('master-data-updated');
    }
  } catch (error) {
    console.error('Expired session sweep failed', error);
  }
}

app.use('/', publicRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/faculty', facultyRoutes);
app.use('/api/student', studentRoutes);
app.get('/health', async (req, res) => {
  try {
    await db.query('SELECT 1 AS ok');
    res.json({
      status: 'ok',
      app: process.env.APP_NAME || 'AttendSecure',
      environment: process.env.NODE_ENV || 'development',
      startedAt: appStartedAt,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    res.status(503).json({
      status: 'degraded',
      message: 'Database unavailable',
      timestamp: new Date().toISOString()
    });
  }
});

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) {
    return next();
  }
  if (req.accepts('html')) {
    return res.sendFile(path.join(__dirname, 'public', 'index.html'));
  }
  next();
});

app.use((req, res) => {
  res.status(404).json({ message: 'Route not found' });
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({
    message: err.message || 'Internal server error'
  });
});

const port = process.env.PORT || 3000;

function getLanUrls() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((row) => row && row.family === 'IPv4' && !row.internal && !row.address.startsWith('169.254.'))
    .map((row) => `http://${row.address}:${port}`);
}

(async () => {
  if (isProduction && (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.includes('change-me'))) {
    console.warn('WARNING: SESSION_SECRET is not set to a strong value for production.');
  }
  await initBaseSchema();
  await bootstrapDatabase();
  const rows = await db.query('SELECT COUNT(*) AS count FROM users');
  if (!rows[0] || Number(rows[0].count) === 0) {
    await seedDemoData({ closeDb: false });
  }
  setInterval(sweepExpiredSessions, 60 * 1000);
  sweepExpiredSessions();
  server.listen(port, '0.0.0.0', () => {
    console.log(`${process.env.APP_NAME || 'AttendSecure'} running on http://localhost:${port}`);
    const lanUrls = getLanUrls();
    if (lanUrls.length) {
      console.log(`Mobile/LAN access: ${lanUrls.join(', ')}`);
    }
  });
})();
