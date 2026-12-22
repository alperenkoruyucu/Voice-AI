const prisma = require('../config/prisma');
const logger = require('../config/logger');
const iyzico = require('./iyzico');
const { settle } = require('./paymentSettlement');
const ServiceError = require('./serviceError');

async function createPaymentLink({ orderId, ip, identityNumber }) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      items: { include: { menuItem: true } },
      customer: true,
      address: true,
      payments: { where: { provider: 'IYZICO' }, orderBy: { id: 'desc' }, take: 1 }
    }
  });
  if (!order) throw new ServiceError('NOT_FOUND', 'Sipariş bulunamadı.');
  if (order.status !== 'RECEIVED' || ['PAID', 'REFUNDED'].includes(order.paymentStatus)) {
    throw new ServiceError('CONFLICT', 'Bu sipariş için ödeme alınamaz.');
  }
  const latest = order.payments[0];
  if (latest?.status === 'PENDING' && latest.transactionId) {
    if (order.paymentUrl && order.paymentExpiresAt > new Date()) {
      return { paymentUrl: order.paymentUrl, token: latest.transactionId, expiresAt: order.paymentExpiresAt };
    }
    // A browser may have closed after payment but before the callback.
    const previous = await settle(prisma, latest);
    if (previous !== 'NO_PAYMENT') {
      throw new ServiceError('CONFLICT', 'Önceki işlemin ödeme durumunu kontrol edin.');
    }
  }

  const payload = iyzico.buildCheckout(order, ip, identityNumber);
  if (payload.error) {
    throw new ServiceError('CHECKOUT_INPUT', payload.error, { requiresIdentity: payload.requiresIdentity });
  }
  let link;
  try {
    link = await iyzico.initialize(payload);
  } catch {
    logger.warn({ orderId }, 'iyzico checkout initialization failed');
    throw new ServiceError('PROVIDER_UNAVAILABLE', 'Ödeme sayfası oluşturulamadı. Lütfen tekrar deneyin.');
  }

  // Publish only if no concurrent callback, cancellation or link creation won the race.
  try {
    await prisma.order.update({
      where: {
        id: orderId, status: 'RECEIVED', paymentStatus: order.paymentStatus,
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
  } catch (err) {
    if (err.code !== 'P2025') throw err;
    throw new ServiceError('CONFLICT', 'Sipariş değişti. Detayları yenileyin.');
  }
  return link;
}

async function settleCheckout(token) {
  const payment = await prisma.paymentTransaction.findUnique({
    where: { provider_transactionId: { provider: 'IYZICO', transactionId: token } }
  });
  if (!payment) throw new ServiceError('NOT_FOUND', 'İşlem kaydı bulunamadı.');
  await settle(prisma, payment);
  return payment.receiptId;
}

async function getPaymentResult(receiptId, refresh = false) {
  const where = { receiptId, provider: 'IYZICO', transactionId: { not: null } };
  if (refresh) {
    const payment = await prisma.paymentTransaction.findUnique({ where });
    if (!payment) return null;
    await settle(prisma, payment);
  }
  const payment = await prisma.paymentTransaction.findUnique({
    where, select: { status: true, order: { select: { status: true, paymentStatus: true } } }
  });
  if (!payment) return null;
  const review = payment.status === 'SUCCESS' &&
    (payment.order.status === 'CANCELLED' || payment.order.paymentStatus === 'REFUNDED');
  return { status: review ? 'REVIEW' : payment.status };
}

async function checkPayment(orderId) {
  const payment = await prisma.paymentTransaction.findFirst({
    where: { orderId, provider: 'IYZICO', transactionId: { not: null } },
    orderBy: { id: 'desc' }
  });
  if (!payment) throw new ServiceError('NOT_FOUND', 'İşlem kaydı bulunamadı.');
  await settle(prisma, payment);
}

module.exports = { createPaymentLink, settleCheckout, getPaymentResult, checkPayment };
