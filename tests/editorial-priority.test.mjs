import test from 'node:test';
import assert from 'node:assert/strict';
import { createInstagramEditorial } from '../lib/instagram-editorial.js';
import { createInstagramEditorialHandler } from '../lib/instagram-editorial-handler.js';
import { feedEditorialPlan } from '../lib/editorial-simulator.js';
import { memoryBlob } from './helpers/memory-blob.mjs';

const env = {
  VERCEL_ENV: 'production', INSTAGRAM_EDITORIAL_ENABLED: 'true', INSTAGRAM_USER_ID: '12345678',
  INSTAGRAM_ACCESS_TOKEN: 'mock', INSTAGRAM_PUBLIC_BASE_URL: 'https://autovalorpt-assistente.vercel.app',
  ADMIN_SESSION_SECRET: 'a'.repeat(48),
};
const path = 'instagram/editorial/v1/production/state.json';
function fixture({ enabled = false, time = '2026-12-13T19:35:00Z', state = {} } = {}) {
  const blob = memoryBlob();
  blob.records.set(path, { text: JSON.stringify({
    version: 1, accountId: env.INSTAGRAM_USER_ID, username: 'autovalorpt', loginMode: 'instagram',
    enabled, items: {}, ...state
  }), etag: 'initial' });
  const disallowed = () => { throw new Error('priority must not publish, call AI, or write Meta'); };
  const editor = createInstagramEditorial({ env, storage: blob.storage, now: () => Date.parse(time),
    tokenManager: { status: async () => ({ expired: false }), resolve: disallowed },
    fetchImpl: disallowed, prepareElectricEdition: disallowed });
  return { editor, blob };
}

test('manual priority persists, appears first as next preview, and keeps routine paused', async () => {
  const { editor, blob } = fixture();
  const chosen = feedEditorialPlan('2026-12-15');
  assert.equal(chosen.format, 'IMAGE');
  const saved = await editor.setPriority({ date: chosen.date, id: chosen.id });
  assert.equal(saved.ok, true);
  assert.equal(saved.priority.date, chosen.date);
  const calendar = await editor.calendar();
  assert.equal(calendar.enabled, false);
  assert.equal(calendar.priority.date, chosen.date);
  assert.equal(calendar.items.length, 7);
  assert.equal(calendar.items[2].id, chosen.id);
  const state = await editor.status();
  assert.equal(state.enabled, false);
  assert.equal(state.nextPost.id, chosen.id);
  assert.equal(state.extra.nextPost.title, chosen.title);
  assert.ok(blob.calls.every(call => ['get','put'].includes(call.method)));
  assert.equal(blob.calls.filter(call => call.method === 'put').length, 1);
});

test('manual review shows selected real artwork, never publishes or prepares AI', async () => {
  const { editor } = fixture();
  const chosen = feedEditorialPlan('2026-12-15');
  await editor.setPriority({ date: chosen.date, id: chosen.id });
  const response = await editor.extraPreview('b'.repeat(64));
  assert.equal(response.mode, 'publish');
  assert.equal(response.post.extra, true);
  assert.equal(response.post.sourceDate, chosen.date);
  assert.equal(response.post.date, '2026-12-13');
  assert.equal(response.post.title, chosen.title);
  assert.equal(response.post.caption, chosen.caption);
  assert.equal(response.post.slideCount, 1);
  assert.match(response.post.fingerprint, /^[a-f0-9]{64}$/);
  const url = new URL(response.post.images[0]);
  assert.equal(url.searchParams.get('date'), chosen.date);
  assert.equal(url.searchParams.get('extra'), null);
});

test('priority rejects automatic mode, out-of-window editions, wrong IDs, and published extras', async () => {
  const chosen = feedEditorialPlan('2026-12-15');
  const automatic = fixture({ enabled: true });
  await assert.rejects(automatic.editor.setPriority({ date: chosen.date, id: chosen.id }), /editorial_priority_requires_pause/);
  const paused = fixture();
  await assert.rejects(paused.editor.setPriority({ date: '2027-01-20', id: chosen.id }), /editorial_priority_invalid/);
  await assert.rejects(paused.editor.setPriority({ date: chosen.date, id: chosen.id + '-other' }), /editorial_priority_invalid/);
  const published = fixture({ state: { extraItems: { '2026-12-13': { status: 'published' } } } });
  await assert.rejects(published.editor.setPriority({ date: chosen.date, id: chosen.id }), /editorial_extra_already_published/);
});

test('priority API accepts only same-origin authenticated POST and validates the selected edition', async () => {
  const saved = [];
  const handle = createInstagramEditorialHandler({ env, authorizeAdmin: req => req.admin === true,
    publisher: { setPriority(value) { saved.push(value); return { ok: true, priority: value }; } }, report() {} });
  async function send({ method = 'POST', admin = true, headers = {}, body } = {}) {
    const res = { code: 0, setHeader() {}, status(code) { this.code = code; return this; },
      json(result) { this.body = result; return this; } };
    await handle({ method, admin, headers, body, query: { action: 'priority' } }, res);
    return res;
  }
  const value = { date: '2026-12-15', id: feedEditorialPlan('2026-12-15').id };
  assert.equal((await send({ admin: false, body: value })).code, 401);
  assert.equal((await send({ method: 'GET' })).code, 403);
  assert.equal((await send({ headers: { origin: 'https://evil.example', host: 'autovalorpt-assistente.vercel.app' }, body: value })).code, 403);
  assert.equal((await send({ headers: { origin: 'https://autovalorpt-assistente.vercel.app', host: 'autovalorpt-assistente.vercel.app' }, body: { date: 123, id: 'x' } })).code, 400);
  const approved = await send({ headers: { origin: 'https://autovalorpt-assistente.vercel.app', host: 'autovalorpt-assistente.vercel.app' }, body: value });
  assert.equal(approved.code, 200);
  assert.deepEqual(saved, [value]);
});

test('a previously chosen and published edition is labelled published instead of offered again', async () => {
  const chosen = feedEditorialPlan('2026-12-15');
  const { editor } = fixture({ state: {
    publishedEarly: { [chosen.date]: { id: chosen.id, publishedOn: '2026-12-13' } }
  } });
  const calendar = await editor.calendar();
  assert.equal(calendar.items.find(item => item.date === chosen.date)?.status, 'published');
  await assert.rejects(editor.setPriority({ date: chosen.date, id: chosen.id }), /editorial_priority_invalid/);
});
