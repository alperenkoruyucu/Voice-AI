const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const jwt = require('jsonwebtoken');

const email = 'admin@example.org';
const password = randomUUID();
const secret = randomUUID();
let server;
let base;

before(async () => {
  Object.assign(process.env, {
    ADMIN_EMAIL: email, ADMIN_PASSWORD: password, JWT_SECRET: secret,
    IYZICO_URI: 'https://sandbox-api.iyzipay.com', IYZICO_API_KEY: 'test', IYZICO_SECRET_KEY: 'test',
    IYZICO_CALLBACK_URL: 'https://example.org/callback', PAYMENT_RESULT_URL: 'https://example.org/result'
  });
  // Exercise the actual route mounts without opening a database connection.
  require.cache[require.resolve('../src/config/prisma')] = { exports: {
    customer: { findMany: async () => [] },
    menuCategory: { findMany: async () => [] },
    order: { findUnique: async () => null }
  } };
  server = require('../src/app').listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}/api`;
});

after(() => server?.close());

function login(body) {
  return fetch(`${base}/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
}

test('login rejects missing fields and incorrect credentials without issuing a token', async () => {
  for (const [body, status] of [[{}, 400], [{ email, password: 'incorrect' }, 401]]) {
    const response = await login(body);
    assert.equal(response.status, status);
    assert.equal((await response.json()).token, undefined);
  }
});

test('login issues a one-day admin session accepted by the management routes', async () => {
  const response = await login({ email, password });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const { token } = await response.json();
  const claims = jwt.verify(token, secret, { algorithms: ['HS256'] });
  assert.equal(claims.exp - claims.iat, 86400);
  assert.equal(claims.role, 'admin');
  assert.equal(claims.email, email);
  const headers = { authorization: `Bearer ${token}` };
  for (const route of ['/customers', '/menu']) {
    const result = await fetch(base + route, { headers });
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), []);
  }
  assert.equal((await fetch(`${base}/orders/1`, { headers })).status, 404);
});

test('all management endpoints require a bearer token before controller validation', async () => {
  const routes = [
    'GET /customers', 'POST /customers', 'GET /customers/1', 'PUT /customers/1',
    'POST /customers/1/addresses', 'PUT /customers/1/addresses/2', 'DELETE /customers/1/addresses/2',
    'GET /menu', 'GET /menu/items/1', 'POST /menu/items', 'PUT /menu/items/1', 'DELETE /menu/items/1',
    'GET /orders', 'POST /orders', 'GET /orders/stats', 'GET /orders/1', 'PATCH /orders/1/status',
    'POST /payments/create-link', 'POST /payments/check'
  ];
  for (const route of routes) {
    const [method, path] = route.split(' ');
    const response = await fetch(base + path, { method });
    assert.equal(response.status, 401, route);
    assert.equal(response.headers.get('www-authenticate'), 'Bearer');
  }
});

test('invalid sessions return 401 and signed non-admin identities return 403', async () => {
  const admin = { email, role: 'admin' };
  const cases = [
    ['invalid', 401],
    [jwt.sign(admin, secret, { expiresIn: -1 }), 401],
    [jwt.sign(admin, secret), 401],
    [jwt.sign(admin, randomUUID(), { expiresIn: '1h' }), 401],
    [jwt.sign({ ...admin, role: 'customer' }, secret, { expiresIn: '1h' }), 403],
    [jwt.sign({ ...admin, email: 'another@example.org' }, secret, { expiresIn: '1h' }), 403]
  ];
  for (const [token, status] of cases) {
    const response = await fetch(`${base}/menu`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(response.status, status);
  }
});

test('health, checkout callback and receipt lookups do not require an admin session', async () => {
  assert.equal((await fetch(`${base}/health`)).status, 200);
  for (const [method, path] of [
    ['POST', '/payments/webhook'], ['GET', '/payments/result/invalid'], ['POST', '/payments/result/invalid']
  ]) {
    const response = await fetch(base + path, { method });
    assert.equal(response.status, 400, path);
  }
});
