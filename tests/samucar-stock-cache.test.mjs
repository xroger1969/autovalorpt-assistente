import test from 'node:test';
import assert from 'node:assert/strict';
import { createSamucarStockCache } from '../lib/samucar-stock-cache.js';
import { createMorningFlowHandler } from '../lib/morning-flow-handler.js';
import { memoryBlob } from './helpers/memory-blob.mjs';
import { createStockOwnerEdits, STOCK_OWNER_EDITS_PATH } from '../lib/stock-owner-edits.js';

const ORIGIN = 'https://autovalorpt-assistente.vercel.app';
const image = 'https://www.samucar.pt/api/images/migrated/421045219/1.jpg';
const vehicle = {
  id: 'SAM00000000000000000000000421045219', title: 'Porsche Cayenne S E-Hybrid', brand: 'Porsche',
  year: 2017, mileage: 170000, price: 35990, fuel: 'Híbrido-Gasolina',
  image, images: [image], url: 'https://www.samucar.pt/viaturas/porsche-cayenne-s-e-hybrid-045219',
};

test('manual and cached Samucar refreshes retain edits until a confirmed source withdrawal', async () => {
  const blob = memoryBlob(); const options = { env: { VERCEL_ENV: 'production' }, storage: blob.storage };
  let live = [vehicle];
  const cache = createSamucarStockCache({ ...options, readSource: async () => live });
  const edits = createStockOwnerEdits(options);
  await cache.refresh();
  const review = await edits.review([vehicle]);
  await edits.save([vehicle], { action: 'save', id: vehicle.id, revision: review.revision, changes: { price: 34900, availability: 'hidden' } });
  await cache.refresh();
  live = [{ ...vehicle, price: 35700 }];
  await cache.refresh({ force: true });
  assert.equal((await edits.review((await cache.latest()).items)).items[0].effective.price, 34900);
  live = [];
  await cache.refresh({ force: true });
  assert.equal(JSON.parse(blob.records.get(STOCK_OWNER_EDITS_PATH).text).entries[vehicle.id], undefined);
  live = [vehicle];
  await cache.refresh({ force: true });
  assert.equal((await edits.project((await cache.latest()).items)).items[0].price, vehicle.price);
});

test('a valid refresh writes a private snapshot, with a single bounded refresh per minute', async () => {
  const blob = memoryBlob();
  let now = Date.parse('2026-11-29T08:00:00Z');
  let requests = 0;
  let items = [vehicle];
  const cache = createSamucarStockCache({
    env: { VERCEL_ENV: 'production' }, storage: blob.storage, now: () => now,
    readSource: async () => { requests++; return items; },
  });
  assert.equal(await cache.latest(), null);
  assert.deepEqual(await cache.refresh(), { status: 'refreshed', count: 1, checkedAt: '2026-11-29T08:00:00.000Z' });
  const before = await cache.latest();
  assert.deepEqual(before.items, [vehicle]);
  assert.equal((await cache.refresh()).status, 'recently_checked');
  assert.equal(requests, 1);
  now += 60000;
  items = [{ ...vehicle, price: 35790 }];
  assert.equal((await cache.refresh()).status, 'refreshed');
  assert.notEqual((await cache.latest()).revision, before.revision);
  const writes = blob.calls.filter(entry => entry.method === 'put');
  assert.equal(writes.length, 2);
  assert.equal(writes[0].options.access, 'private');
  assert.equal(writes[0].options.allowOverwrite, false);
  assert.equal(writes[1].options.ifMatch, 'etag-1');
});

test('an unavailable or invalid source preserves the latest complete list', async () => {
  const blob = memoryBlob();
  let now = Date.parse('2026-11-29T08:00:00Z');
  const options = { env: { VERCEL_ENV: 'production' }, storage: blob.storage, now: () => now };
  const cache = createSamucarStockCache({ ...options, readSource: async () => [vehicle] });
  await cache.refresh();
  const good = await cache.latest();
  now += 60000;
  for (const readSource of [async () => { throw new Error('upstream unavailable'); }, async () => [vehicle, vehicle]]) {
    const next = createSamucarStockCache({ ...options, readSource });
    await assert.rejects(next.refresh());
    assert.deepEqual(await next.latest(), good);
  }
  const verifiedEmpty = createSamucarStockCache({ ...options, readSource: async () => [] });
  assert.equal((await verifiedEmpty.refresh()).count, 0);
  assert.deepEqual((await verifiedEmpty.latest()).items, []);
});

test('explicit manual force refresh reads a changed source within the same minute and preserves the old snapshot on failure', async () => {
  const blob = memoryBlob(); let requests = 0; let current = [vehicle];
  let failed = false;
  const cache = createSamucarStockCache({ env: { VERCEL_ENV: 'production' }, storage: blob.storage,
    now: () => Date.parse('2026-12-04T10:15:00Z'),
    readSource: async () => { requests++; if (failed) throw Error('unavailable'); return current; } });
  await cache.refresh(); current = [];
  assert.equal((await cache.refresh()).status, 'recently_checked'); assert.equal(requests, 1);
  assert.equal((await cache.refresh({ force: true })).count, 0); assert.equal(requests, 2);
  assert.deepEqual((await cache.latest()).items, []);
  failed = true;
  await assert.rejects(cache.refresh({ force: true }));
  assert.deepEqual((await cache.latest()).items, []);
});

test('two simultaneous refreshes commit once and do not overwrite each other', async () => {
  const blob = memoryBlob();
  const cache = createSamucarStockCache({
    env: { VERCEL_ENV: 'production' }, storage: blob.storage, readSource: async () => [vehicle],
  });
  const results = await Promise.all([cache.refresh(), cache.refresh()]);
  assert.deepEqual(results.map(item => item.status).sort(), ['already_refreshed', 'refreshed']);
  assert.deepEqual((await cache.latest()).items, [vehicle]);
});

test('the morning cycle refreshes Samucar independently and direct refresh requires an authorized POST', async () => {
  let refreshes = 0;
  const pending = [];
  const handler = createMorningFlowHandler({
    env: { CRON_SECRET: 'synthetic-cron-secret-used-for-testing' },
    authorizeAdmin: req => req.admin,
    flow: { start: async () => ({ ok: true, status: 'queued' }) },
    waitUntil: work => pending.push(work), reportSamucar() {},
    refreshSamucar: async () => { refreshes++; return { status: 'refreshed', count: 1 }; },
  });
  async function request(action, method, headers = {}, admin = false) {
    const res = {
      setHeader() {}, status(code) { this.code = code; return this; },
      json(body) { this.body = body; },
    };
    await handler({ query: { action }, method, headers, admin }, res);
    return res;
  }
  const authorization = 'Bearer synthetic-cron-secret-used-for-testing';
  assert.equal((await request('refresh-samucar', 'POST')).code, 401);
  assert.equal((await request('refresh-samucar', 'GET', { authorization })).code, 403);
  assert.equal((await request('refresh-samucar', 'POST', { origin: 'https://example.com' }, true)).code, 403);
  assert.equal((await request('start', 'GET', { authorization })).code, 200);
  await Promise.all(pending);
  assert.equal(refreshes, 1);
  assert.equal((await request('manual-start', 'POST', { origin: ORIGIN, host: new URL(ORIGIN).host }, true)).code, 200);
  await Promise.all(pending);
  assert.equal(refreshes, 2);
  assert.deepEqual((await request('refresh-samucar', 'POST', { authorization })).body, { ok: true, status: 'refreshed', count: 1 });
});
