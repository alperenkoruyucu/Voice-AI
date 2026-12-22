const logger = require('../config/logger');
const iyzico = require('./iyzico');

// Only unambiguous card declines; technical/bank timeouts need another lookup.
const declines = new Set([
  'DO_NOT_HONOUR', 'NOT_SUFFICIENT_FUNDS', 'EXPIRED_CARD', 'INVALID_CVC2',
  'CARD_NOT_PERMITTED', 'FRAUD_SUSPECT', 'LOST_CARD', 'STOLEN_CARD', 'PICKUP_CARD'
]);

function matchesAmount(value, total) {
  return ['number', 'string'].includes(typeof value) &&
    /^\d+(\.\d+)?$/.test(String(value)) &&
    Number(value) === Number(total.toFixed(2)) && Number(value) > 0;
}

function paymentOutcome(result, payment, order) {
  if (!result || (result.token != null && result.token !== payment.transactionId) ||
      (result.basketId != null && String(result.basketId) !== String(order.id)) ||
      (result.currency != null && result.currency !== 'TRY')) return 'PENDING';

  // An API failure alone is not evidence that the bank declined the charge.
  if (['FAILURE', 'FAILED'].includes(result.paymentStatus) || result.fraudStatus === -1 ||
      (result.status === 'failure' && declines.has(result.errorGroup))) {
    return 'FAILED';
  }
  if (result.status === 'success' && result.paymentStatus === 'SUCCESS' &&
      result.fraudStatus === 1 && result.currency === 'TRY' &&
      String(result.basketId) === String(order.id) &&
      matchesAmount(result.paidPrice, order.totalAmount) &&
      (result.price == null || matchesAmount(result.price, order.totalAmount))) {
    return 'SUCCESS';
  }
  return 'PENDING';
}

async function settle(prisma, payment) {
  if (payment.status !== 'PENDING') return;
  let result;
  try {
    result = await iyzico.retrieve(payment.transactionId);
  } catch {
    logger.warn({ paymentId: payment.id }, 'iyzico lookup unavailable');
    return;
  }

  // CF returns 5122 for a token with no payment. It can still be paid until expiry.
  if (result?.status === 'failure' && String(result.errorCode) === '5122' &&
      !result.paymentStatus && (!result.token || result.token === payment.transactionId)) {
    return 'NO_PAYMENT';
  }

  await prisma.$transaction(async tx => {
    // Serialize different attempts for the same order, without locking during the network call.
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${payment.orderId} FOR UPDATE`;
    const order = await tx.order.findUniqueOrThrow({
      where: { id: payment.orderId },
      include: { payments: { where: { provider: 'IYZICO' }, orderBy: { id: 'desc' }, take: 1 } }
    });
    const status = paymentOutcome(result, payment, order);
    if (status === 'PENDING') {
      logger.warn({ paymentId: payment.id }, 'iyzico result requires verification');
      return;
    }
    const claimed = await tx.paymentTransaction.updateMany({
      where: { id: payment.id, status: 'PENDING' },
      data: { status }
    });
    if (!claimed.count) return;

    // An older decline must never invalidate a replacement link or a settled payment.
    if (['PAID', 'REFUNDED'].includes(order.paymentStatus)) {
      if (status === 'SUCCESS') logger.warn({ paymentId: payment.id }, 'Additional charge requires review');
      return;
    }
    if (status === 'FAILED' && order.payments[0]?.id !== payment.id) return;
    const paid = status === 'SUCCESS';
    await tx.order.update({
      where: { id: order.id },
      data: {
        paymentStatus: paid ? 'PAID' : 'FAILED',
        ...(paid && order.status === 'RECEIVED' && { status: 'PREPARING' }),
        paymentUrl: null,
        paymentExpiresAt: null
      }
    });
    if (paid && order.status === 'CANCELLED') {
      logger.warn({ paymentId: payment.id }, 'Charge on cancelled order requires refund review');
    }
  });
}

module.exports = { paymentOutcome, settle };
