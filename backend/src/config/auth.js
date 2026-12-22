function required(key) {
  const value = process.env[key];
  if (!value?.trim()) throw new Error(`${key} must be configured`);
  return value;
}

module.exports = {
  adminEmail: required('ADMIN_EMAIL'),
  adminPassword: required('ADMIN_PASSWORD'),
  jwtSecret: required('JWT_SECRET'),
  algorithm: 'HS256',
  expiresIn: '1d'
};
