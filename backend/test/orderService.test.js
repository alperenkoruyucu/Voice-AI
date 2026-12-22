const { test } = require('node:test');
const assert = require('node:assert/strict');

const prisma = { address: {}, menuItem: {}, order: {} };
require.cache[require.resolve('../src/config/prisma')] = { exports: prisma };
const orders = require('../src/services/orderService');

test('direct quotes and confirmations reject malformed inputs before accessing the database', async () => {
  const line = { menuItemId: 1, quantity: 1 };
  for (const items of [
    [], Array(101).fill(line), [null], [{ ...line, menuItemId: '1pizza' }],
    ...[0, -1, 1.2, '1.5', '1x', 1000, true, [1]].map(quantity => [{ ...line, quantity }])
  ]) {
    await assert.rejects(orders.quoteOrder(items), { name: 'ZodError' });
    await assert.rejects(orders.createOrder({ customerId: 1, addressId: 1, items }), { name: 'ZodError' });
  }
});

test('a quote is read-only, preserves duplicate lines and uses database prices', async () => {
  prisma.menuItem.findMany = async ({ where }) => {
    assert.deepEqual(where, { id: { in: [2, 1] }, isAvailable: true });
    return [{ id: 1, price: 12 }, { id: 2, price: 25 }];
  };
  const quote = await orders.quoteOrder([
    { menuItemId: 2, quantity: 1, unitPrice: 0 },
    { menuItemId: 1, quantity: 2 },
    { menuItemId: 2, quantity: 3 }
  ]);
  assert.equal(quote.totalAmount, 124);
  assert.deepEqual(quote.items.map(line => line.subtotal), [25, 24, 75]);
});

test('confirmation reprices the basket and rejects items that became unavailable', async () => {
  const items = [{ menuItemId: 1, quantity: 2 }];
  prisma.address.findFirst = async () => ({ id: 3 });
  prisma.menuItem.findMany = async () => [{ id: 1, price: 10 }];
  const quote = await orders.quoteOrder(items);
  const input = { customerId: 2, addressId: 3, ...quote };
  prisma.menuItem.findMany = async () => [{ id: 1, price: 15 }];
  prisma.order.create = async ({ data }) => data;
  const order = await orders.createOrder(input);
  assert.equal(order.totalAmount, 30);
  assert.equal(order.items.create[0].unitPrice, 15);
  prisma.menuItem.findMany = async () => [];
  await assert.rejects(orders.createOrder(input), { name: 'ServiceError', code: 'INVALID_INPUT' });
});

test('order transitions detect a concurrent change without depending on Express', async () => {
  prisma.order.findUnique = async () => ({ status: 'RECEIVED' });
  prisma.order.update = async ({ where }) => {
    assert.deepEqual(where, { id: 5, status: 'RECEIVED' });
    throw Object.assign(new Error('Order changed'), { code: 'P2025' });
  };
  await assert.rejects(orders.updateOrderStatus(5, 'preparing'), { name: 'ServiceError', code: 'CONFLICT' });
});
