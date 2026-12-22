const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readdir, readFile } = require('node:fs/promises');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { Client } = require('pg');
const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const Resource = require('iyzipay/lib/IyzipayResource');

test('Checkout Form HTTP and PostgreSQL integration', async t => {
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Local PostgreSQL only');
  const schema = `checkout_${randomUUID().replaceAll('-', '')}`;
  const db = new Client({ connectionString: url.href });
  await db.connect();
  t.after(async () => {
    await db.query('ROLLBACK');
    await db.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await db.end();
  });
  await db.query(`CREATE SCHEMA "${schema}"; SET search_path TO "${schema}"`);
  const root = 'prisma/migrations';
  for (const folder of (await readdir(root)).filter(name => /^\d+_/.test(name)).sort()) {
    await db.query(await readFile(`${root}/${folder}/migration.sql`, 'utf8'));
  }

  url.searchParams.set('options', `-c search_path=${schema}`);
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.href }, { schema }) });
  t.after(() => prisma.$disconnect());
  assert.equal((await prisma.$queryRaw`SELECT current_schema() AS name`)[0].name, schema);
  require.cache[require.resolve('../src/config/prisma')] = { exports: prisma };
  Object.assign(process.env, {
    ADMIN_EMAIL: 'admin@example.org', ADMIN_PASSWORD: randomUUID(), JWT_SECRET: randomUUID(),
    IYZICO_URI: 'https://sandbox-api.iyzipay.com', IYZICO_API_KEY: 'test', IYZICO_SECRET_KEY: 'test',
    IYZICO_CALLBACK_URL: 'https://example.org/webhook', PAYMENT_RESULT_URL: 'https://example.org/result',
    IYZICO_SANDBOX_IDENTITY_NUMBER: '11111111111', IYZICO_SANDBOX_EMAIL: 'test@example.org'
  });
  const outcomes = new Map();
  t.mock.method(Resource.prototype, 'create', (payload, cb) => {
    const token = randomUUID();
    outcomes.set(token, {
      token, status: 'success', paymentStatus: 'SUCCESS', fraudStatus: 1,
      basketId: payload.basketId, currency: 'TRY', paidPrice: payload.paidPrice
    });
    cb(null, { status: 'success', token, paymentPageUrl: `https://example.org/${token}` });
  });
  const lookup = t.mock.method(Resource.prototype, 'retrieve', ({ token }, cb) => {
    const result = outcomes.get(token);
    setImmediate(() => result ? cb(null, result) : cb(new Error('timeout')));
  });

  const app = require('../src/app');
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const api = `http://127.0.0.1:${server.address().port}/api`;
  const login = await fetch(`${api}/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD })
  });
  assert.equal(login.status, 200);
  const authorization = `Bearer ${(await login.json()).token}`;
  const base = `${api}/payments`;
  const create = orderId => fetch(`${base}/create-link`, {
    method: 'POST', headers: { authorization, 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderId })
  });
  const callback = token => fetch(`${base}/webhook`, {
    method: 'POST', body: new URLSearchParams({ token }), redirect: 'manual'
  });
  const customer = await prisma.customer.create({ data: { phoneNumber: '123' } });
  const address = await prisma.address.create({ data: { customerId: customer.id, city: 'İstanbul', street: 'Test' } });
  const item = await prisma.menuItem.create({
    data: { name: 'Test', price: 12, category: { create: { name: 'Test' } } }
  });
  async function start() {
    const { id } = await prisma.order.create({
      data: {
        customerId: customer.id, addressId: address.id, totalAmount: 12,
        items: { create: { menuItemId: item.id, quantity: 1, unitPrice: 12, subtotal: 12 } }
      }
    });
    const res = await create(id);
    assert.equal(res.status, 200);
    const { token } = await res.json();
    return { id, token, read: () => prisma.order.findUnique({ where: { id }, include: { payments: true } }) };
  }

  await t.test('validates admin, order IDs and callback input', async () => {
    assert.equal((await fetch(`${base}/create-link`, { method: 'POST' })).status, 401);
    assert.equal((await create('1foo')).status, 400);
    assert.equal((await callback('')).status, 400);
    assert.equal((await callback('unknown')).status, 404);
  });
  await t.test('reuses the link and handles concurrent and replayed form callbacks', async () => {
    const { id, token, read } = await start();
    assert.equal((await (await create(id)).json()).token, token);
    const responses = await Promise.all([callback(token), callback(token)]);
    for (const res of responses) assert.equal(res.status, 303);
    const location = responses[0].headers.get('location');
    assert.equal(location, responses[1].headers.get('location'));
    assert.ok(!location.includes(token));
    const receipt = new URL(location).searchParams.get('receipt');
    assert.deepEqual(await (await fetch(`${base}/result/${receipt}`)).json(), { status: 'SUCCESS' });
    const order = await read();
    assert.equal(order.status, 'PREPARING');
    assert.equal(order.paymentStatus, 'PAID');
    assert.equal(order.paymentUrl, null);
    assert.equal(order.payments.length, 1);
    const calls = lookup.mock.callCount();
    await callback(token);
    assert.equal(lookup.mock.callCount(), calls);
    assert.equal((await create(id)).status, 409);
  });
  await t.test('a network error remains retryable from the public receipt', async () => {
    const { token, read } = await start();
    const result = outcomes.get(token);
    outcomes.delete(token);
    const redirect = await callback(token);
    const receipt = new URL(redirect.headers.get('location')).searchParams.get('receipt');
    assert.equal((await read()).payments[0].status, 'PENDING');
    outcomes.set(token, result);
    const res = await fetch(`${base}/result/${receipt}`, { method: 'POST' });
    assert.deepEqual(await res.json(), { status: 'SUCCESS' });
  });
  await t.test('late payment does not reopen a cancelled order', async () => {
    const { id, token, read } = await start();
    await prisma.order.update({ where: { id }, data: { status: 'CANCELLED' } });
    await callback(token);
    const order = await read();
    assert.equal(order.status, 'CANCELLED');
    assert.equal(order.paymentStatus, 'PAID');
    assert.equal((await create(id)).status, 409);
  });
  await t.test('checks an expired link before issuing another after a lost callback', async () => {
    const { id, token, read } = await start();
    await prisma.order.update({ where: { id }, data: { paymentExpiresAt: new Date(0) } });
    const result = outcomes.get(token);
    outcomes.delete(token);
    assert.equal((await create(id)).status, 409);
    outcomes.set(token, result);
    assert.equal((await create(id)).status, 409);
    const order = await read();
    assert.equal(order.paymentStatus, 'PAID');
    assert.equal(order.payments.length, 1);
  });
  await t.test('a stale decline cannot invalidate a newer checkout', async () => {
    const { id, token, read } = await start();
    await prisma.order.update({ where: { id }, data: { paymentExpiresAt: new Date(0) } });
    outcomes.set(token, { status: 'failure', errorCode: '5122' });
    const replacement = await (await create(id)).json();
    outcomes.get(token).paymentStatus = 'FAILURE';
    await callback(token);
    assert.equal((await read()).paymentUrl, replacement.paymentUrl);
    outcomes.get(replacement.token).paymentStatus = 'FAILURE';
    await callback(replacement.token);
    assert.equal((await read()).paymentStatus, 'FAILED');
    assert.equal((await create(id)).status, 200);
    assert.equal((await read()).paymentStatus, 'PENDING');
  });
  await t.test('database errors return 500 and roll back both writes', async () => {
    const { id, token, read } = await start();
    await db.query(`ALTER TABLE orders ADD CONSTRAINT fail_update CHECK (id <> ${id} OR payment_status <> 'PAID')`);
    assert.equal((await callback(token)).status, 500);
    const order = await read();
    assert.equal(order.paymentStatus, 'PENDING');
    assert.equal(order.payments[0].status, 'PENDING');
  });
});
