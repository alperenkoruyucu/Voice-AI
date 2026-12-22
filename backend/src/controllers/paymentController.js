const { z } = require('zod');
const iyzico = require('../services/iyzico');
const payments = require('../services/paymentService');

const orderId = z.union([z.number(), z.string().regex(/^\d+$/)])
  .pipe(z.coerce.number().int().positive().max(2147483647));

async function createPaymentLink(req, res) {
  const id = orderId.safeParse(req.body?.orderId);
  if (!id.success) return res.status(400).json({ error: 'Geçersiz sipariş numarası.' });
  const link = await payments.createPaymentLink({
    orderId: id.data, ip: req.ip, identityNumber: req.body.identityNumber
  });
  return res.json(link);
}

async function handlePaymentWebhook(req, res) {
  const token = req.body?.token;
  if (!iyzico.validToken(token)) return res.status(400).json({ error: 'Geçersiz ödeme tokenı.' });
  const receipt = await payments.settleCheckout(token);
  const redirect = new URL(iyzico.resultUrl);
  redirect.searchParams.set('receipt', receipt);
  return res.redirect(303, redirect.href);
}

async function paymentResult(req, res) {
  const id = z.uuid().safeParse(req.params.receipt);
  if (!id.success) return res.sendStatus(400);
  const result = await payments.getPaymentResult(id.data, req.method === 'POST');
  return result ? res.json(result) : res.sendStatus(404);
}

async function checkPayment(req, res) {
  const id = orderId.safeParse(req.body?.orderId);
  if (!id.success) return res.sendStatus(400);
  await payments.checkPayment(id.data);
  return res.sendStatus(204);
}

module.exports = { createPaymentLink, handlePaymentWebhook, paymentResult, checkPayment };
