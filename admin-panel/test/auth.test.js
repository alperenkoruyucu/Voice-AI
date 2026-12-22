import { test } from 'node:test';
import assert from 'node:assert/strict';
import api, { logout } from '../src/utils/axios.js';

function session(t) {
  const storage = new Map([['token', 'test-session']]);
  const replace = t.mock.fn();
  globalThis.localStorage = {
    getItem: key => storage.get(key) ?? null,
    removeItem: key => storage.delete(key),
  };
  globalThis.window = { location: { replace } };
  t.after(() => {
    delete globalThis.localStorage;
    delete globalThis.window;
  });
  return { storage, replace };
}

test('an expired admin session redirects to login and removes the token', async t => {
  const { storage, replace } = session(t);
  await assert.rejects(api.get('/orders', {
    adapter: async config => {
      assert.equal(config.headers.Authorization, 'Bearer test-session');
      throw Object.assign(new Error('expired'), { config, response: { status: 401 } });
    },
  }), /expired/);
  assert.equal(storage.has('token'), false);
  assert.deepEqual(replace.mock.calls[0].arguments, ['/login']);
});

test('a late unauthorized response cannot sign out a newer session', async t => {
  const { storage, replace } = session(t);
  await assert.rejects(api.get('/orders', {
    adapter: async config => {
      storage.set('token', 'new-session');
      throw Object.assign(new Error('expired'), { config, response: { status: 401 } });
    },
  }), /expired/);
  assert.equal(storage.get('token'), 'new-session');
  assert.equal(replace.mock.callCount(), 0);
});

test('manual logout clears the session and returns to login', t => {
  const { storage, replace } = session(t);
  logout();
  assert.equal(storage.has('token'), false);
  assert.deepEqual(replace.mock.calls[0].arguments, ['/login']);
});
