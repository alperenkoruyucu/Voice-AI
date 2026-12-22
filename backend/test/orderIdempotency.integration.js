const { test } = require('node:test');
const assert = require('node:assert/strict');
const integrationApp = require('./integrationApp');

test('Order confirmation retries', async t => {
  const { prisma, api, authorization } = await integrationApp(t);
  const orders = require('../src/services/orderService');
  const customer = await prisma.customer.create({
    data: { phoneNumber: '+905550000002', addresses: { create: { street: 'Test Street' } } },
    include: { addresses: true }
  });
  const item = await prisma.menuItem.create({
    data: { category: { create: { name: 'Lunch' } }, name: 'Pizza', price: 120 }
  });
  const line = { menuItemId: item.id, quantity: 2 };
  const basket = { customerId: customer.id, addressId: customer.addresses[0].id, items: [line] };

  async function post(key, input = basket) {
    const headers = { authorization, 'Content-Type': 'application/json' };
    if (key !== undefined) headers['Idempotency-Key'] = key;
    const res = await fetch(`${api}/orders`, { method: 'POST', headers, body: JSON.stringify(input) });
    assert.equal(res.headers.get('Idempotency-Replayed'), res.status === 200 ? 'true' : null);
    return { status: res.status, body: await res.json() };
  }

  await t.test('invalid or inconsistent keys and failed confirmations do not reserve keys', async () => {
    for (const key of ['', 'key,other', 'has spaces', 'x'.repeat(129)]) {
      assert.equal((await post(key)).status, 400);
    }
    assert.equal((await post('retry', { ...basket, idempotencyKey: 'different' })).status, 400);
    assert.equal((await post('retry', { ...basket, items: [] })).status, 400);
    assert.equal((await post('retry', { ...basket, addressId: basket.addressId + 1 })).status, 404);
    assert.equal(await prisma.orderConfirmation.count(), 0);
    assert.equal(await prisma.order.count(), 0);
  });

  await t.test('eight simultaneous retries commit exactly one order and one line', async () => {
    const results = await Promise.all(Array.from({ length: 8 }, () => post('retry')));
    assert.equal(results.filter(r => r.status === 201).length, 1);
    assert.equal(results.filter(r => r.status === 200).length, 7);
    for (const result of results) assert.deepEqual(result.body, results[0].body);
    assert.equal(await prisma.order.count(), 1);
    assert.equal(await prisma.orderItem.count(), 1);
    assert.equal(await prisma.orderConfirmation.count(), 1);
  });

  await t.test('a key belongs to a single customer, address and basket', async () => {
    for (const change of [
      { customerId: customer.id + 1 }, { addressId: basket.addressId + 1 },
      { items: [{ ...line, quantity: 3 }] }, { items: [{ ...line, menuItemId: item.id + 1 }] }
    ]) {
      assert.equal((await post('retry', { ...basket, ...change })).status, 409);
    }
    const before = await prisma.order.count();
    const results = await Promise.all([
      post('race'), post('race', { ...basket, items: [{ ...line, quantity: 4 }] })
    ]);
    assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
    assert.equal(await prisma.order.count(), before + 1);
  });

  await t.test('new keys and legacy requests allow intentional repeat orders', async () => {
    const results = await Promise.all([post(), post(), post('new-1'), post('new-2')]);
    assert.ok(results.every(r => r.status === 201));
    assert.equal(new Set(results.map(r => r.body.id)).size, 4);
  });

  await t.test('direct confirmation and HTTP share the original prices and current state', async () => {
    const idempotencyKey = 'call:abc.confirm-1';
    const another = { menuItemId: item.id, quantity: 1 };
    const order = await orders.createOrder({ ...basket, idempotencyKey, items: [line, another] });
    await prisma.menuItem.update({ where: { id: item.id }, data: { price: 90, isAvailable: false } });
    await prisma.order.update({
      where: { id: order.id }, data: { paymentUrl: 'https://example.org/private', status: 'PREPARING' }
    });
    const input = {
      ...basket, idempotencyKey, customerId: String(customer.id), totalAmount: 1,
      items: [another, { menuItemId: String(item.id), quantity: '2', unitPrice: 1 }]
    };
    const { status, body } = await post(undefined, input);
    assert.equal(status, 200);
    assert.equal(body.id, order.id);
    assert.equal(body.status, 'PREPARING');
    assert.equal(body.totalAmount, 360);
    assert.equal(body.items.length, 2);
    for (const field of ['paymentUrl', 'idempotencyKey', 'confirmation']) assert.equal(field in body, false);
    assert.deepEqual((await post(idempotencyKey, input)).body, body);
    assert.equal((await orders.createOrder(input)).id, order.id);
  });
});
