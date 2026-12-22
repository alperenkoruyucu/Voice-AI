import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasPendingCheckout, watchPayments } from '../src/utils/paymentRefresh.js';

function setup(t, refresh) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  globalThis.document = new EventTarget();
  const stop = watchPayments(refresh);
  t.after(() => {
    stop();
    delete globalThis.document;
  });
  return {
    stop,
    tick: ms => t.mock.timers.tick(ms),
    hide(hidden) {
      document.hidden = hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    },
  };
}

test('only orders with pending checkouts require polling', () => {
  const order = { paymentStatus: 'PENDING', paymentExpiresAt: '2026-12-22T09:00:00Z' };
  assert.equal(hasPendingCheckout(order), true);
  assert.equal(hasPendingCheckout({ ...order, paymentExpiresAt: null }), false);
  for (const paymentStatus of ['FAILED', 'PAID', 'REFUNDED']) {
    assert.equal(hasPendingCheckout({ ...order, paymentStatus }), false);
  }
});

test('waits five seconds, pauses in background and refreshes immediately on return', async t => {
  const refresh = t.mock.fn();
  const { tick, hide, stop } = setup(t, refresh);
  tick(4999);
  assert.equal(refresh.mock.callCount(), 0);
  tick(1);
  await Promise.resolve();
  assert.equal(refresh.mock.callCount(), 1);
  hide(true);
  tick(60000);
  assert.equal(refresh.mock.callCount(), 1);
  hide(false);
  assert.equal(refresh.mock.callCount(), 2);
  await Promise.resolve();
  stop();
  hide(false);
  tick(10000);
  assert.equal(refresh.mock.callCount(), 2);
});

test('never overlaps requests and aborts in-flight work on cleanup', async t => {
  const request = Promise.withResolvers();
  const refresh = t.mock.fn(() => request.promise);
  const { tick, hide, stop } = setup(t, refresh);
  tick(5000);
  hide(true);
  hide(false);
  tick(30000);
  assert.equal(refresh.mock.callCount(), 1);
  stop();
  assert.equal(refresh.mock.calls[0].arguments[0].aborted, true);
  request.resolve();
  await Promise.resolve();
  tick(5000);
  assert.equal(refresh.mock.callCount(), 1);
});

test('retries after a temporary read failure', async t => {
  t.mock.method(console, 'warn', () => {});
  const refresh = t.mock.fn();
  refresh.mock.mockImplementationOnce(() => Promise.reject(new Error('offline')));
  const { tick } = setup(t, refresh);
  tick(5000);
  await Promise.resolve();
  tick(5000);
  assert.equal(refresh.mock.callCount(), 2);
});
