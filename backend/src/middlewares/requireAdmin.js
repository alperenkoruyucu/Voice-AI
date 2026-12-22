const jwt = require('jsonwebtoken');
const { adminEmail, jwtSecret, algorithm, expiresIn } = require('../config/auth');

function unauthorized(res) {
  return res.set('WWW-Authenticate', 'Bearer').status(401).json({
    error: 'Lütfen tekrar giriş yapın.'
  });
}

function requireAdmin(req, res, next) {
  res.set('Cache-Control', 'no-store');
  const token = req.get('authorization')?.match(/^Bearer +(\S+)$/i)?.[1];
  if (!token) return unauthorized(res);

  let user;
  try {
    user = jwt.verify(token, jwtSecret, { algorithms: [algorithm], maxAge: expiresIn });
  } catch {
    return unauthorized(res);
  }
  if (!Number.isFinite(user.exp)) return unauthorized(res);
  if (user.role !== 'admin' || user.email !== adminEmail) {
    return res.status(403).json({ error: 'Bu işlem için yönetici yetkisi gerekiyor.' });
  }
  req.user = { email: user.email, role: user.role };
  next();
}

module.exports = requireAdmin;
