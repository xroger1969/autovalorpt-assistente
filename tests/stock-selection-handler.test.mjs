import test from 'node:test';
import assert from 'node:assert/strict';
import { createStockSelectionHandler } from '../lib/stock-selection-handler.js';
import stockRoute from '../api/stock.js';

const origin = 'https://autovalorpt-assistente.vercel.app';
const decision = { revision: 'a'.repeat(64), mode: 'choose', selectedIds: ['ID8ABCDE'] };
function response() {
  return { headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; } };
}

test('a saved catalogue choice starts the shared channel sync once, after commit', async () => {
  const calls = [];
  const review = { revision: decision.revision, pending: [], defaultIds: [] };
  const source = { review: async () => { calls.push('review'); return review; },
    decide: async body => { calls.push(body); return { valid: true, expectedCount: 3 }; } };
  const jobId = 'c70a21ad-5baa-4181-9948-484e47d5d138';
  let accepted = true, startError = false;
  const work = [];
  const executions = [];
  const job = {
    async start() {
      calls.push('sync');
      if (startError) throw Error('offline');
      return { accepted, jobId, result: { status: 'running', jobId } };
    },
    async execute(id, { budgetMs }) {
      calls.push('background');
      executions.push({ id, budgetMs });
    },
  };
  const handle = createStockSelectionHandler({ authorizeAdmin: req => req.admin, source, job,
    waitUntil: promise => work.push(promise) });
  const invoke = async (settings = {}) => {
    const res = response();
    await handle({ headers: {}, method: 'GET', admin: true, ...settings }, res);
    return res;
  };
  const post = { method: 'POST', headers: { origin, host: new URL(origin).host }, body: decision };
  const anon = response();
  await stockRoute({ method: 'GET', query: { integration: 'stock-selection' }, headers: {} }, anon);
  assert.equal(anon.code, 401);
  assert.equal((await invoke({ admin: false })).code, 401);
  assert.equal((await invoke({ ...post, headers: {} })).code, 403);
  assert.equal((await invoke({ ...post, headers: { origin: 'https://elsewhere.invalid', host: new URL(origin).host } })).code, 403);
  assert.equal((await invoke({ ...post, body: { mode: 'all' } })).code, 400);
  assert.deepEqual(calls, []);
  const displayed = await invoke();
  assert.deepEqual(displayed.body, { ok: true, review });
  assert.match(displayed.headers['Cache-Control'], /no-store/);
  const result = await invoke(post);
  assert.deepEqual(result.body, { ok: true, total: 3, sync: { status: 'running', jobId } });
  assert.deepEqual(calls, ['review', decision, 'sync', 'background']);
  source.decide = async () => ({ valid: false, reason: 'stock_selection_stale' });
  assert.equal((await invoke(post)).code, 409);
  assert.equal(calls.filter(x => x === 'sync').length, 1);
  source.decide = async () => ({ valid: true, expectedCount: 3 });
  accepted = false;
  const busy = await invoke(post);
  assert.deepEqual(busy.body, { ok: true, total: 3, sync: { status: 'busy', jobId } });
  startError = true;
  const retry = await invoke(post);
  assert.deepEqual(retry.body, { ok: true, total: 3, sync: { status: 'unverified' } });
  assert.equal(work.length, 1);
  await Promise.all(work);
  assert.equal(executions[0].id, jobId);
  assert.ok(executions[0].budgetMs >= 120000 && executions[0].budgetMs <= 270000);
});
