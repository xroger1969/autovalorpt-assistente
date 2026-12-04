import test from 'node:test';
import assert from 'node:assert/strict';
import { createManagementAccess } from '../app/management-access.js';
import { stockManagementPath } from '../app/catalogue-core.js';

test('management links address only the protected editor and the exact supported vehicle ID', () => {
  assert.equal(stockManagementPath(), '/stock-editar.html');
  for (const id of ['ID8Q1n7N', 'SAM' + 'a'.repeat(32)]) {
    assert.equal(stockManagementPath(id), '/stock-editar.html?id=' + id);
  }
  for (const id of ['https://evil.example', 'ID8Q1n7N&access=private', '../admin', 'ID8Q1n7N#secret', '']) {
    assert.throws(() => stockManagementPath(id));
  }
});

test('an edit shortcut requires a fresh authenticated same-origin response and is cleared on loss of access', async () => {
  const states = [], requests = [];
  let session = { ok: true, authenticated: true };
  const access = createManagementAccess({ onChange: state => states.push(state),
    fetchImpl: async (url, init) => { requests.push({ url, init }); return Response.json(session); } });
  await access.refresh();
  assert.equal(states.at(-1), true);
  assert.equal(requests[0].url, '/api/admin-session');
  assert.equal(requests[0].init.credentials, 'same-origin');
  assert.equal(requests[0].init.cache, 'no-store');
  assert.equal(requests[0].init.redirect, 'error');
  assert.deepEqual(Object.keys(requests[0].init.headers), ['Accept']);
  session = { ok: true, authenticated: false };
  await access.refresh();
  assert.equal(states.at(-1), false);
  access.clear();
  assert.equal(states.at(-1), false);
});

test('a late authenticated response cannot restore an edit shortcut after leaving the page or a newer logout result', async () => {
  const pending = [], states = [];
  const access = createManagementAccess({ onChange: state => states.push(state),
    fetchImpl: () => new Promise(resolve => pending.push(resolve)) });
  const old = access.refresh();
  access.clear();
  const current = access.refresh();
  pending[1](Response.json({ ok: true, authenticated: false }));
  await current;
  pending[0](Response.json({ ok: true, authenticated: true }));
  await old;
  assert.equal(states.at(-1), false);
  assert.ok(!states.includes(true));
});

test('errors and malformed session replies never expose an authenticated edit shortcut', async () => {
  for (const result of [Response.json({ authenticated: true }), Response.json({ ok: true, authenticated: 'true' }),
    Response.json({ ok: true, authenticated: true }, { status: 401 }), null]) {
    const states = [];
    const access = createManagementAccess({ onChange: state => states.push(state), fetchImpl: async () => {
      if (!result) throw new Error('offline');
      return result;
    } });
    await access.refresh();
    assert.equal(states.at(-1), false);
    assert.ok(!states.includes(true));
  }
});
