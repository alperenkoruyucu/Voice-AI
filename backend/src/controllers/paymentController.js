const { z } = require('zod');
const prisma = require('../config/prisma');
const logger = require('../config/logger');
const iyzico = require('../services/iyzico');
const { settle } = require('../services/paymentSettlement');

const orderId = z.union([z.number(), z.string().regex(/^\d+$/)])
  .pipe(z.coerce.number().int().positive().max(2147483647));

async function createPaymentLink(req, res) {
  const id = orderId.safeParse(req.body?.orderId);
  if (!id.success) return res.status(400).json({ error: 'Geçersiz sipariş numarası.' });
  const order = await prisma.order.findUnique({
    where: { id: id.data },
    include: {
      items: { include: { menuItem: true } },
      customer: true,
      address: true,
      payments: { where: { provider: 'IYZICO' }, orderBy: { id: 'desc' }, take: 1 }
    }
  });
  if (!order) return res.status(404).json({ error: 'Sipariş bulunamadı.' });
  if (order.status !== 'RECEIVED' || ['PAID', 'REFUNDED'].includes(order.paymentStatus)) {
    return res.status(409).json({ error: 'Bu sipariş için ödeme alınamaz.' });
  }
  const latest = order.payments[0];
  if (latest?.status === 'PENDING' && latest.transactionId) {
    if (order.paymentUrl && order.paymentExpiresAt > new Date()) {
      return res.json({
        paymentUrl: order.paymentUrl, token: latest.transactionId, expiresAt: order.paymentExpiresAt
      });
    }
    // A browser may have closed after payment but before the callback.
    const previous = await settle(prisma, latest);
    if (previous !== 'NO_PAYMENT') {
      return res.status(409).json({ error: 'Önceki işlemin ödeme durumunu kontrol edin.' });
    }
  }

  const payload = iyzico.buildCheckout(order, req.ip, req.body.identityNumber);
  if (payload.error) return res.status(422).json(payload);
  let link;
  try {
    link = await iyzico.initialize(payload);
  } catch {
    logger.warn({ orderId: order.id }, 'iyzico checkout initialization failed');
    return res.status(502).json({ error: 'Ödeme sayfası oluşturulamadı. Lütfen tekrar deneyin.' });
  }

  // Publish only if no concurrent callback, cancellation or link creation won the race.
  try {
    await prisma.order.update({
      where: {
        id: order.id, status: 'RECEIVED', paymentStatus: order.paymentStatus,
        paymentUrl: order.paymentUrl, totalAmount: order.totalAmount
      },
      data: {
        paymentUrl: link.paymentUrl,
        paymentExpiresAt: link.expiresAt,
        paymentStatus: 'PENDING',
        payments: {
          create: { provider: 'IYZICO', transactionId: link.token, expiresAt: link.expiresAt }
        }
      }
    });
  } catch (error) {
    if (error.code !== 'P2025') throw error;
    return res.status(409).json({ error: 'Sipariş değişti. Detayları yenileyin.' });
  }
  return res.json(link);
}

async function handlePaymentWebhook(req, res) {
  const token = req.body?.token;
  if (!iyzico.validToken(token)) return res.status(400).json({ error: 'Geçersiz ödeme tokenı.' });
  const payment = await prisma.paymentTransaction.findUnique({
    where: { provider_transactionId: { provider: 'IYZICO', transactionId: token } }
  });
  if (!payment) return res.status(404).json({ error: 'İşlem kaydı bulunamadı.' });
  await settle(prisma, payment);
  const redirect = new URL(iyzico.resultUrl);
  redirect.searchParams.set('receipt', payment.receiptId);
  return res.redirect(303, redirect.href);
}

async function paymentResult(req, res) {
  const id = z.uuid().safeParse(req.params.receipt);
  if (!id.success) return res.sendStatus(400);
  const where = { receiptId: id.data, provider: 'IYZICO', transactionId: { not: null } };
  if (req.method === 'POST') {
    const payment = await prisma.paymentTransaction.findUnique({ where });
    if (!payment) return res.sendStatus(404);
    await settle(prisma, payment);
  }
  const payment = await prisma.paymentTransaction.findUnique({
    where, select: { status: true, order: { select: { status: true, paymentStatus: true } } }
  });
  if (!payment) return res.sendStatus(404);
  const review = payment.status === 'SUCCESS' &&
    (payment.order.status === 'CANCELLED' || payment.order.paymentStatus === 'REFUNDED');
  return res.json({ status: review ? 'REVIEW' : payment.status });
}

async function checkPayment(req, res) {
  const id = orderId.safeParse(req.body?.orderId);
  if (!id.success) return res.sendStatus(400);
  const payment = await prisma.paymentTransaction.findFirst({
    where: { orderId: id.data, provider: 'IYZICO', transactionId: { not: null } },
    orderBy: { id: 'desc' }
  });
  if (!payment) return res.status(404).json({ error: 'İşlem kaydı bulunamadı.' });
  await settle(prisma, payment);
  return res.sendStatus(204);
}

module.exports = { createPaymentLink, handlePaymentWebhook, paymentResult, checkPayment };
