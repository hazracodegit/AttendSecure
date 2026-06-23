const { verify } = require('../services/jwtService');

function userFromBearer(req) {
  const header = String(req.headers.authorization || '');
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const payload = verify(match[1]);
  if (!payload || !payload.id || !payload.role) return null;
  return {
    id: payload.id,
    name: payload.name,
    email: payload.email,
    role: payload.role
  };
}

function requireAuth(role) {
  return (req, res, next) => {
    const user = req.session.user || userFromBearer(req);
    if (!user) {
      return res.status(401).json({ message: 'Login required' });
    }
    if (role && user.role !== role) {
      return res.status(403).json({ message: 'Access denied' });
    }
    req.authUser = user;
    if (!req.session.user) {
      req.session.user = user;
    }
    next();
  };
}

module.exports = {
  requireAuth
};
