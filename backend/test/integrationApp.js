const assert = require('node:assert/strict');
const { readdir, readFile } = require('node:fs/promises');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { Client } = require('pg');
const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');

// Each integration test file runs in a separate Node process with its own schema.
async function integrationApp(t) {
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Local PostgreSQL only');
  const schema = `voice_test_${randomUUID().replaceAll('-', '')}`;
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
  const server = require('../src/app').listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const api = `http://127.0.0.1:${server.address().port}/api`;
  const login = await fetch(`${api}/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD })
  });
  assert.equal(login.status, 200);
  const authorization = `Bearer ${(await login.json()).token}`;
  return { db, prisma, api, authorization };
}

module.exports = integrationApp;
