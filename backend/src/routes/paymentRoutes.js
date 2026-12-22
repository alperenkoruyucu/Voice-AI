const express = require('express');
const jwt = require('jsonwebtoken');
const logger = require('../config/logger');
const { createPaymentLink, handlePaymentWebhook, paymentResult, checkPayment } = require('../controllers/paymentController');
const router = express.Router();

function requireAdmin(req, res, next) {
  const token = req.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  try {
    const user = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    if (user.role !== 'admin' || !user.email || user.email !== process.env.ADMIN_EMAIL) {
      return res.sendStatus(403);
    }
  } catch {
    return res.status(401).json({ error: 'Lütfen tekrar giriş yapın.' });
  }
  next();
}

router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.post('/create-link', requireAdmin, createPaymentLink);
router.post('/check', requireAdmin, checkPayment);
router.post('/webhook', handlePaymentWebhook);
router.get('/result/:receipt', paymentResult);
router.post('/result/:receipt', paymentResult);

// Prisma errors can contain checkout tokens and buyer details.
router.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  logger.error({ code: err.code, route: req.route?.path }, 'Payment operation failed');
  return res.status(500).json({ error: 'Ödeme işlemi tamamlanamadı. Lütfen tekrar deneyin.' });
});

module.exports = router;