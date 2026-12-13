import test from 'node:test';
import assert from 'node:assert/strict';
import { createStockSelectionHandler } from '../lib/stock-selection-handler.js';
import stockRoute from '../api/stock.js';

const origin = 'https://autovalorpt-assistente.vercel.app';
const decision = { revision: 'a'.repeat(64), mode: 'choose', selectedIds: ['ID8ABCDE'] };
const jobId = 'c5d021e0-8cfe-4fd8-8584-6cdc2c8a9b70';
const post = { method: 'POST', headers: { origin, host: new URL(origin).host }, body: decision };
function response() {
  return { headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; } };
}
function fixture() {
  const calls = [], background = [], reports = [];
  const review = { revision: decision.revision, pending: [], defaultIds: [] };
  let now = 100000;
  const source = {
    review: async () => { calls.push('review'); return review; },
    decide: async body => { calls.push(body); return { valid: true, expectedCount: 3 }; },
  };
  const samucar = {
    reviewElectric: async () => { calls.push('samucar-review'); return { revision: decision.revision, pending: [], approvedCount: 0 }; },
    selectElectric: async body => { calls.push(body); return { id: body.id, status: 'approved' }; },
  };
  const job = {
    status: async () => { calls.push('sync-status'); return { status: 'idle' }; },
    start: async input => { calls.push({ start: input }); return { accepted: true, jobId, result: { status: 'running' } }; },
    execute: async id => { calls.push({ execute: id }); },
  };
  const handle = createStockSelectionHandler({ authorizeAdmin: req => req.admin, source, samucar, job,
    runtimeNow: () => now, waitUntil: promise => background.push(promise), report: entry => reports.push(entry) });
  const invoke = async (settings = {}) => {
    const res = response();
    await handle({ headers: {}, method: 'GET', admin: true, ...settings }, res);
    return res;
  };
  return { calls, background, reports, review, source, samucar, job, invoke, advance: ms => { now += ms; } };
}

test('a Samucar website fallback choice confirms exactly one reviewed vehicle and uses the ordinary downstream job', async () => {
  const f = fixture(), query = { source: 'samucar-website' };
  const body = { id: 'SAM' + '1'.repeat(32), revision: decision.revision, photosConfirmed: true, distinctFrom: ['ID8Q1eRP'] };
  assert.equal((await f.invoke({ query, admin: false })).code, 401);
  assert.equal((await f.invoke({ ...post, query, body, headers: {} })).code, 403);
  assert.equal((await f.invoke({ ...post, query, body: decision })).code, 400);
  assert.equal((await f.invoke({ ...post, query, body: { ...body, photosConfirmed: false } })).code, 400);
  assert.deepEqual(f.calls, []);
  const listing = await f.invoke({ query });
  assert.equal(listing.code, 200); assert.deepEqual(listing.body.review.pending, []);
  assert.deepEqual(f.calls, ['samucar-review']);
  const approved = await f.invoke({ ...post, query, body });
  assert.equal(approved.code, 200); assert.equal(approved.body.id, body.id);
  assert.equal(approved.body.sync.status, 'queued');
  assert.deepEqual(f.calls, ['samucar-review','sync-status',body,{start: undefined},{execute: jobId}]);
  const stale = fixture();
  stale.samucar.selectElectric = async () => { throw Object.assign(new Error(), {code: 'samucar_selection_stale'}); };
  assert.equal((await stale.invoke({ ...post, query, body })).code, 409);
  assert.equal(stale.background.length, 0);
});

test('catalogue choices are private and reading a review neither starts nor inspects a sync job', async () => {
  const f = fixture();
  const anon = response();
  await stockRoute({ method: 'GET', query: { integration: 'stock-selection' }, headers: {} }, anon);
  assert.equal(anon.code, 401);
  assert.equal((await f.invoke({ admin: false })).code, 401);
  assert.equal((await f.invoke({ ...post, headers: {} })).code, 403);
  assert.equal((await f.invoke({ ...post, headers: { origin: 'https://elsewhere.invalid', host: new URL(origin).host } })).code, 403);
  assert.equal((await f.invoke({ ...post, body: { mode: 'all' } })).code, 400);
  assert.deepEqual(f.calls, []);
  const displayed = await f.invoke();
  assert.deepEqual(displayed.body, { ok: true, review: f.review });
  assert.match(displayed.headers['Cache-Control'], /no-store/);
  assert.deepEqual(f.calls, ['review']);
  assert.equal(f.background.length, 0);
});

test('a committed choice queues the shared stock job without restoring old exclusions or claiming destinations are already synced', async () => {
  const f = fixture();
  const result = await f.invoke(post);
  assert.equal(result.code, 200);
  assert.deepEqual(result.body, { ok: true, total: 3, sync: { status: 'queued', jobId },
    whatsapp: { status: 'check_deferred' } });
  assert.deepEqual(f.calls, ['sync-status', decision, { start: undefined }, { execute: jobId }]);
  assert.equal(f.background.length, 1);
  await Promise.all(f.background);

  const all = fixture();
  const allDecision = { revision: decision.revision, mode: 'all' };
  assert.equal((await all.invoke({ ...post, body: allDecision })).body.sync.status, 'queued');
  assert.deepEqual(all.calls[1], allDecision);
  assert.deepEqual(all.calls[2], { start: undefined });
});

test('a running sync or stale source choice cannot change the selection and start another import', async () => {
  const busy = fixture();
  busy.job.status = async () => ({ status: 'running' });
  const blocked = await busy.invoke(post);
  assert.equal(blocked.code, 409);
  assert.equal(blocked.body.error, 'stock_sync_in_progress');
  assert.deepEqual(busy.calls, []);
  assert.equal(busy.background.length, 0);

  const stale = fixture();
  stale.source.decide = async () => ({ valid: false, reason: 'stock_selection_stale' });
  assert.equal((await stale.invoke(post)).code, 409);
  assert.deepEqual(stale.calls, ['sync-status']);
  assert.equal(stale.background.length, 0);
});

test('a failed sync queue preserves the committed choice and reports its destinations as pending', async () => {
  const f = fixture();
  f.job.start = async () => { throw Error('private storage detail'); };
  const result = await f.invoke(post);
  assert.equal(result.code, 200);
  assert.deepEqual(result.body, { ok: true, total: 3,
    sync: { status: 'pending', reason: 'sync_start_unconfirmed' }, whatsapp: { status: 'check_deferred' } });
  assert.equal(f.background.length, 0);
  assert.doesNotMatch(JSON.stringify(result.body), /private storage detail/);

  const raced = fixture();
  raced.job.start = async () => ({ accepted: false, result: { status: 'running' } });
  assert.deepEqual((await raced.invoke(post)).body.sync, { status: 'pending', reason: 'sync_in_progress' });
  assert.equal(raced.background.length, 0);
});

test('a slow source commit leaves an honest pending result rather than starting a job beyond the request budget', async () => {
  const f = fixture();
  f.source.decide = async body => { f.calls.push(body); f.advance(250000); return { valid: true, expectedCount: 3 }; };
  const result = await f.invoke(post);
  assert.equal(result.body.ok, true);
  assert.deepEqual(result.body.sync, { status: 'pending', reason: 'sync_budget_exhausted' });
  assert.deepEqual(f.calls, ['sync-status', decision]);
  assert.equal(f.background.length, 0);
});

test('background failures are caught and logged without exposing provider or credential text', async () => {
  const f = fixture();
  f.job.execute = async () => { throw Error('provider private credential'); };
  assert.equal((await f.invoke(post)).body.sync.status, 'queued');
  await Promise.all(f.background);
  assert.deepEqual(f.reports, [{ reason: 'selection_sync_interrupted' }]);
});
