const express = require('express');
const requireAdmin = require('../middlewares/requireAdmin');
const logger = require('../config/logger');
const ServiceError = require('../services/serviceError');
const { createPaymentLink, handlePaymentWebhook, paymentResult, checkPayment } = require('../controllers/paymentController');
const router = express.Router();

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
  if (res.headersSent || err instanceof ServiceError) return next(err);
  logger.error({ code: err.code, route: req.route?.path }, 'Payment operation failed');
  return res.status(500).json({ error: 'Ödeme işlemi tamamlanamadı. Lütfen tekrar deneyin.' });
});

module.exports = router;