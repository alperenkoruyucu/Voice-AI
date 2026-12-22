const { test } = require('node:test');
const assert = require('node:assert/strict');

Object.assign(process.env, {
  IYZICO_API_KEY: 'test', IYZICO_SECRET_KEY: 'test',
  IYZICO_URI: 'https://sandbox-api.iyzipay.com',
  IYZICO_CALLBACK_URL: 'https://example.org/callback',
  PAYMENT_RESULT_URL: 'https://example.org/result',
  IYZICO_SANDBOX_EMAIL: 'test@example.org', IYZICO_SANDBOX_IDENTITY_NUMBER: '11111111111'
});
const { paymentOutcome } = require('../src/services/paymentSettlement');
const { buildCheckout } = require('../src/services/iyzico');

const order = { id: 9, totalAmount: 0.1 + 0.2 };
const result = {
  status: 'success', paymentStatus: 'SUCCESS', fraudStatus: 1, currency: 'TRY',
  token: 'correct', basketId: '9', paidPrice: '0.30', price: 0.3
};
const outcome = changes => paymentOutcome({ ...result, ...changes }, { transactionId: 'correct' }, order);

test('only a verified TRY charge settles the order', () => {
  assert.equal(outcome({}), 'SUCCESS');
  for (const change of [
    { token: 'other' }, { basketId: '8' }, { basketId: undefined }, { currency: 'USD' },
    { paidPrice: '0.29' }, { paidPrice: 0.301 }, { price: 0.31 }, { paidPrice: null },
    { status: 'failure' }, { paymentStatus: undefined }, { fraudStatus: 0 }, { fraudStatus: undefined }
  ]) assert.equal(outcome(change), 'PENDING', JSON.stringify(change));
});

test('explicit declines are final; lookup failures are not', () => {
  assert.equal(outcome({ paymentStatus: 'FAILURE' }), 'FAILED');
  assert.equal(outcome({ fraudStatus: -1 }), 'FAILED');
  assert.equal(paymentOutcome({ status: 'failure', errorGroup: 'NOT_SUFFICIENT_FUNDS' }, {}, order), 'FAILED');
  assert.equal(paymentOutcome({ status: 'failure' }, {}, order), 'PENDING');
  assert.equal(paymentOutcome(null, {}, order), 'PENDING');
});

test('checkout uses server prices, configured callback and sandbox-only buyer defaults', () => {
  const input = {
    ...order, customer: { id: 1 }, address: { city: 'İstanbul' },
    items: [0.1, 0.2].map((subtotal, menuItemId) => ({ subtotal, menuItemId, menuItem: { name: 'Test' } }))
  };
  const checkout = buildCheckout(input, '127.0.0.1');
  assert.equal(checkout.price, '0.30');
  assert.equal(checkout.callbackUrl, process.env.IYZICO_CALLBACK_URL);
  assert.equal(checkout.buyer.email, process.env.IYZICO_SANDBOX_EMAIL);
  assert.deepEqual(checkout.basketItems.map(item => item.price), ['0.10', '0.20']);
  assert.ok(buildCheckout({ ...input, totalAmount: 0.4 }, '127.0.0.1').error);
});
