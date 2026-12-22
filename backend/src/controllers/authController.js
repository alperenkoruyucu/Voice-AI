const jwt = require('jsonwebtoken');
const { adminEmail, adminPassword, jwtSecret, algorithm, expiresIn } = require('../config/auth');

function login(req, res) {
  res.set('Cache-Control', 'no-store');
  const { email, password } = req.body || {};
  if (typeof email !== 'string' || !email.trim() || typeof password !== 'string' || !password) {
    return res.status(400).json({ error: 'E-posta ve şifre gerekli.' });
  }

  if (email !== adminEmail || password !== adminPassword) {
    return res.status(401).json({ error: 'Geçersiz e-posta veya şifre.' });
  }

  const token = jwt.sign({ role: 'admin', email: adminEmail }, jwtSecret, { algorithm, expiresIn });
  return res.json({ message: 'Giriş başarılı, sisteme hoş geldiniz.', token });
}

module.exports = { login };