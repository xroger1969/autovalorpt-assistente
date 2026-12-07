import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createCatalogSyncJob } from '../lib/catalog-sync-job.js';
import { createCatalogSyncHandler } from '../lib/catalog-sync-handler.js';
import { createPreparedCatalogSource, syncCatalogStock } from '../lib/catalog-photo-source.js';
import { catalogueVehicles } from '../lib/catalogue-app-feed.js';
import { stockFeedRow } from '../lib/stock-source.js';
import stockHandler from '../api/stock.js';
import { memoryBlob } from './helpers/memory-blob.mjs';
import { stockEditPhotoUrl } from '../lib/stock-edit-photo-url.js';
import { whatsappPhotoUrl } from '../lib/whatsapp-catalog-photo-url.js';

const origin = 'https://autovalorpt-assistente.vercel.app';
const baseline = Date.parse('2026-12-04T10:15:00Z');
function row(id, title, fuel = 'Elétrico') {
  const image = `https://ireland.apollo.olxcdn.com/v1/files/${id}/image`;
  return stockFeedRow({ id, title, fuel, brand: title.split(' ')[0], year: 2020, mileage: 10000,
    price: '20000.00 EUR', image, photos: [image], link: `https://www.standvirtual.com/carros/anuncio/car-${id}.html` });
}
const rows = [row('ID8Q1pLS', 'Renault Zoe'), row('ID8Q1myC', 'Tesla Model 3'), row('ID8hybr01', 'Peugeot 3008', 'Híbrido-Gasolina')];
const app = (items, now = baseline) => ({ ok: true, updatedAt: new Date(now).toISOString(),
  revision: createHash('sha256').update(JSON.stringify(items)).digest('hex'), total: items.length, items: catalogueVehicles(items) });
function fixture() {
  const memory = memoryBlob(); const calls = []; let time = baseline;
  const stock = { committed: [...rows], live: [...rows] };
  const services = {
    async readApp() { calls.push('app'); return app(stock.committed, time); },
    async syncSource(input) { calls.push(['source', input.force]); stock.committed = [...stock.live];
      return { valid: true, sourceCount: stock.committed.length, items: stock.committed, checkedAt: new Date(time).toISOString() }; },
    async syncSite(snapshot) { calls.push(['site', snapshot.total]); return { status: 'synced', confirmed: true, count: snapshot.total, electricFirst: true }; },
    async runCatalog() { calls.push('catalog'); return { status: 'catalog_matches', catalogConfirmed: true, expectedCount: stock.committed.length, actualCount: stock.committed.length }; },
    async checkCatalog() { calls.push('check'); return { status: 'import_pending', catalogConfirmed: false }; },
  };
  const options = { env: { VERCEL_ENV: 'production' }, storage: memory.storage, now: () => time, runtimeNow: () => time, services, report() {} };
  const job = createCatalogSyncJob(options);
  async function run() { const start = await job.start(); if (start.accepted) await job.execute(start.jobId); return job.status(); }
  return { job, options, services, stock, memory, calls, run, advance: ms => { time += ms; } };
}

test('stock-only coordinator accepts structured manual text and photos without decoding them as raw CSV facts', async () => {
  const f = fixture();
  const vehicle = { ...catalogueVehicles(rows)[0], price: 17990, mileage: 23000,
    description: 'Descrição manual sem o formato técnico da origem.' };
  vehicle.image = stockEditPhotoUrl(vehicle.id, 'a'.repeat(64));
  vehicle.images = [vehicle.image];
  const square = whatsappPhotoUrl(vehicle.id, vehicle.image);
  const editedRow = { ...stockFeedRow({ ...vehicle, image: square, price: '17990.00 EUR', link: vehicle.url, photos: [square] }), description: vehicle.description };
  f.services.syncSource = async () => ({ valid: true, sourceCount: 1, items: [editedRow], vehicles: [vehicle],
    expectedImages: { [vehicle.id]: square }, expectedAdditionalImages: { [vehicle.id]: [] } });
  f.services.readApp = async () => ({ ok: true, updatedAt: new Date(baseline).toISOString(), revision: 'a'.repeat(64), total: 1,
    items: [vehicle], ownerHidden: [] });
  const state = await f.run();
  assert.equal(state.status, 'finished'); assert.equal(state.app.count, 1);
  assert.equal(state.app.confirmed, true); assert.equal(state.site.confirmed, true);
  assert.equal([...f.memory.records.keys()].some(path => /instagram|morning-flow/.test(path)), false);
});

test('every completed manual request refreshes live inventory again, so a same-day withdrawal disappears immediately', async () => {
  const f = fixture();
  const first = await f.run();
  assert.equal(first.status, 'finished');
  f.stock.live = rows.slice(1); f.advance(1000);
  const second = await f.run();
  assert.notEqual(second.jobId, first.jobId);
  assert.equal(second.status, 'finished');
  assert.equal(second.source.beforeCount, 3); assert.equal(second.source.afterCount, 2);
  assert.deepEqual(second.source.removed, [{ id: 'ID8Q1pLS', title: 'Renault Zoe' }]);
  assert.deepEqual(second.source.added, []);
  assert.equal(second.app.count, 2); assert.equal(second.app.electric, 1); assert.equal(second.app.hybrid, 1);
  assert.equal(second.app.electricFirst, true); assert.equal(second.app.deviceConfirmed, false);
  assert.deepEqual(f.calls.filter(Array.isArray), [['source', true], ['site', 3], ['source', true], ['site', 2]]);
  assert.equal(f.calls.filter(value => value === 'catalog').length, 2);
  assert.equal([...f.memory.records.keys()].some(path => /morning|instagram/.test(path)), false);
});

test('a withdrawn Zoe and the real Samucar gallery format synchronize together without treating Samucar photos as Standvirtual photos', async () => {
  const f = fixture();
  const image = 'https://www.samucar.pt/api/images/migrated/421045219/1.jpg';
  const side = 'https://www.samucar.pt/api/images/migrated/421045219/2.jpg';
  const hybrid = { id: 'SAM00000000000000000000000421045219', title: 'Porsche Cayenne S E-Hybrid', brand: 'Porsche',
    year: 2017, mileage: 170000, price: 35990, fuel: 'Híbrido-Gasolina', image, images: [image, side],
    url: 'https://www.samucar.pt/viaturas/porsche-cayenne-s-e-hybrid-045219' };
  const samucarRow = stockFeedRow({ ...hybrid, price: '35990.00 EUR', link: hybrid.url, photos: hybrid.images });
  f.stock.committed = rows.slice(0, 2);
  f.stock.live = rows.slice(1, 2);
  const seen = [];
  f.services.readApp = async () => {
    const items = catalogueVehicles(f.stock.committed, [hybrid]); seen.push(items);
    return { ok: true, updatedAt: new Date(baseline).toISOString(), total: items.length, items,
      revision: createHash('sha256').update(JSON.stringify(items)).digest('hex') };
  };
  f.services.syncSource = async () => {
    f.stock.committed = [...f.stock.live];
    const items = [...f.stock.committed, samucarRow];
    return { valid: true, sourceCount: items.length, items,
      expectedImages: Object.fromEntries(items.map(item => [item.id, item.image_link])),
      expectedAdditionalImages: Object.fromEntries(items.map(item => [item.id, item.id === hybrid.id ? [side] : []])) };
  };
  f.services.runCatalog = async () => ({ status: 'catalog_matches', catalogConfirmed: true, expectedCount: 2, actualCount: 2 });
  const state = await f.run();
  assert.equal(state.status, 'finished');
  assert.deepEqual(state.source.removed, [{ id: 'ID8Q1pLS', title: 'Renault Zoe' }]);
  assert.equal(state.source.beforeCount, 3); assert.equal(state.source.afterCount, 2);
  assert.equal(state.app.electric, 1); assert.equal(state.app.hybrid, 1);
  assert.deepEqual(seen.at(-1).find(item => item.id === hybrid.id).images, [image, side]);
});

test('simultaneous taps and duplicate background deliveries perform one source read and one import', async () => {
  const f = fixture();
  const starts = await Promise.all([f.job.start(), f.job.start(), f.job.start()]);
  assert.equal(starts.filter(value => value.accepted).length, 1);
  const id = starts.find(value => value.accepted).jobId;
  await Promise.all([f.job.execute(id), f.job.execute(id)]);
  assert.equal(f.calls.filter(value => Array.isArray(value) && value[0] === 'source').length, 1);
  assert.equal(f.calls.filter(value => value === 'catalog').length, 1);
  assert.equal((await f.job.status()).status, 'finished');
});

test('status requests never refresh inventory or issue a destination write', async () => {
  const f = fixture(); assert.equal((await f.job.status()).status, 'idle');
  await f.job.start(); await f.job.status(); await f.job.status();
  assert.deepEqual(f.calls, []);
});

test('failed or partial sources block destination changes without treating missing cars as withdrawn', async () => {
  const f = fixture();
  f.services.syncSource = async () => ({ valid: false, reason: 'source_incomplete_inventory', checkedAt: new Date(baseline).toISOString() });
  const state = await f.run();
  assert.equal(state.status, 'failed'); assert.equal(state.source.confirmed, false);
  assert.equal(state.source.reason, 'source_incomplete_inventory');
  assert.equal(state.source.removed, undefined);
  assert.deepEqual(f.stock.committed, rows); assert.deepEqual(f.calls, ['app']);
});

test('a portal failure does not stop Meta and remains partial until another explicit request succeeds', async () => {
  const f = fixture(); const working = f.services.syncSite;
  f.services.syncSite = async () => { throw Object.assign(new Error('secret must not escape'), { code: 'site_sync_not_configured' }); };
  const failed = await f.run();
  assert.equal(failed.status, 'partial'); assert.equal(failed.app.confirmed, true);
  assert.equal(failed.site.reason, 'site_sync_not_configured'); assert.equal(failed.catalog.confirmed, true);
  assert.equal(JSON.stringify(failed).includes('secret must not escape'), false);
  f.services.syncSite = working;
  assert.equal((await f.run()).status, 'finished');
});

test('a pending or failed Meta import never claims full synchronization, while the app and portal can complete', async () => {
  const f = fixture();
  f.services.runCatalog = async () => ({ status: 'import_requested', catalogConfirmed: false, expectedCount: 3 });
  const state = await f.run();
  assert.equal(state.status, 'partial'); assert.equal(state.app.confirmed, true); assert.equal(state.site.confirmed, true);
  assert.equal(state.catalog.status, 'import_pending'); assert.equal(state.catalog.catalogConfirmed, false);
  assert.ok(f.calls.includes('check'));
});

test('the app must match all freshly verified vehicle data before a portal import is allowed', async () => {
  const f = fixture(); let reads = 0;
  f.services.readApp = async () => { const payload = app(rows); if (++reads > 1) payload.items[0].price = 1; return payload; };
  const state = await f.run();
  assert.equal(state.status, 'partial'); assert.equal(state.app.reason, 'app_snapshot_changed');
  assert.equal(state.site.status, 'unverified'); assert.equal(state.catalog.confirmed, true);
  assert.equal(f.calls.some(value => Array.isArray(value) && value[0] === 'site'), false);
});

test('a missing old app snapshot can be bootstrapped, but a malformed new one is never confirmed', async () => {
  const f = fixture(); let reads = 0;
  f.services.readApp = async () => { if (!reads++) throw Error('missing'); return app(rows); };
  const state = await f.run();
  assert.equal(state.status, 'finished'); assert.equal(state.source.beforeCount, null);
  assert.deepEqual(state.source.removed, []);
  const g = fixture();
  g.services.readApp = async () => ({ ...app(rows), items: app(rows).items.map((item, index) => index ? item : { id: item.id }) });
  const broken = await g.run();
  assert.equal(broken.status, 'partial'); assert.equal(broken.app.confirmed, false); assert.equal(broken.site.confirmed, false);
});

test('an interrupted lease becomes visibly partial and can be retried without an old job replacing it', async () => {
  const f = fixture(); const old = await f.job.start();
  f.advance(330001);
  assert.equal((await f.job.status()).status, 'partial');
  const next = await f.job.start(); assert.equal(next.accepted, true); assert.notEqual(next.jobId, old.jobId);
  await f.job.execute(old.jobId); assert.deepEqual(f.calls, []);
  await f.job.execute(next.jobId); assert.equal((await f.job.status()).status, 'finished');
});

test('a concurrent stock update during the Meta import invalidates the earlier app and portal confirmations', async () => {
  const f = fixture();
  f.services.runCatalog = async () => {
    f.stock.committed = rows.slice(1);
    return { status: 'catalog_matches', catalogConfirmed: true, expectedCount: 2, actualCount: 2 };
  };
  const state = await f.run();
  assert.equal(state.status, 'partial'); assert.equal(state.app.confirmed, false); assert.equal(state.site.confirmed, false);
  assert.equal(state.app.reason, 'source_changed_during_sync');
  assert.equal(state.catalog.confirmed, true);
});

test('data synchronization does not hide a destination whose electric-first order is unconfirmed', async () => {
  const f = fixture();
  f.services.syncSite = async () => ({ status: 'synced', confirmed: true, electricFirst: false });
  const state = await f.run();
  assert.equal(state.status, 'partial'); assert.equal(state.site.confirmed, true); assert.equal(state.site.electricFirst, false);
});

test('exhausting the invocation budget does not start a new Meta mutation or claim complete synchronization', async () => {
  const f = fixture();
  f.services.syncSite = async () => { f.advance(250000); return { status: 'synced', confirmed: true, electricFirst: true }; };
  const state = await f.run();
  assert.equal(state.status, 'partial'); assert.equal(state.catalog.status, 'deferred');
  assert.equal(state.catalog.reason, 'sync_budget_exhausted'); assert.equal(f.calls.includes('catalog'), false);
  assert.equal(f.calls.includes('check'), false);
});

test('preview never starts work and provider fields or credentials are not persisted in channel summaries', async () => {
  const f = fixture(); f.options.env.VERCEL_ENV = 'preview';
  assert.equal((await f.job.start()).accepted, false); assert.deepEqual(f.calls, []);
  f.options.env.VERCEL_ENV = 'production';
  f.services.syncSite = async () => ({ status: 'synced', confirmed: true, access_token: 'do-not-copy' });
  f.services.runCatalog = async () => ({ status: 'catalog_matches', catalogConfirmed: true, access_token: 'do-not-copy' });
  await f.run();
  assert.equal(JSON.stringify([...f.memory.records.values()]).includes('do-not-copy'), false);
});

function response() {
  return { code: 200, headers: {}, setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
}

test('manual synchronization requires authenticated same-origin POST; status stays read-only and no-store', async () => {
  const calls = []; const background = [];
  const handler = createCatalogSyncHandler({ authorizeAdmin: req => req.admin === true, report() {}, waitUntil: work => background.push(work),
    job: { status: async () => { calls.push('status'); return { ok: true, status: 'idle' }; },
      start: async () => { calls.push('start'); return { accepted: true, jobId: 'test', result: { ok: true, status: 'running' } }; },
      execute: async () => { calls.push('execute'); } } });
  async function request(action, extra = {}) {
    const res = response(); await handler({ method: 'GET', query: { action }, headers: {}, ...extra }, res); return res;
  }
  assert.equal((await request('start')).code, 401);
  assert.equal((await request('start', { admin: true })).code, 403);
  assert.equal((await request('start', { admin: true, method: 'POST' })).code, 403);
  assert.equal((await request('start', { admin: true, method: 'POST', headers: { origin: 'https://evil.example', host: new URL(origin).host } })).code, 403);
  assert.deepEqual(calls, []);
  assert.equal((await request('status', { admin: true })).code, 200); assert.deepEqual(calls, ['status']);
  const result = await request('start', { admin: true, method: 'POST', headers: { origin, host: new URL(origin).host } });
  assert.equal(result.code, 202); await Promise.all(background);
  assert.deepEqual(calls, ['status', 'start', 'execute']); assert.match(result.headers['Cache-Control'], /no-store/);
  const unauthorized = response();
  await stockHandler({ method: 'POST', query: { integration: 'catalog-sync', action: 'start' }, headers: {} }, unauthorized);
  assert.equal(unauthorized.code, 401);
});

test('full sync mode is explicit; propagation of a local removal never requests restoration', async () => {
  const f = fixture();
  const calls = [];
  const original = f.services.syncSource;
  f.services.syncSource = async input => { calls.push(input.fullImport === true); return original(input); };
  let start = await f.job.start();
  await f.job.execute(start.jobId);
  start = await f.job.start({ fullImport:true });
  await f.job.execute(start.jobId);
  assert.deepEqual(calls, [false,true]);
  assert.equal((await f.job.status()).status, 'finished');
});
test('full synchronization uses the same admin and origin checks and passes explicit mode', async () => {
  const calls = [];
  const handler = createCatalogSyncHandler({ authorizeAdmin: req => req.admin === true, report() {}, waitUntil: () => {},
    job: { start: async mode => { calls.push(mode); return {accepted:false,result:{ok:true,status:'running'}}; } } });
  const req = {method:'POST',query:{action:'start-full'},headers:{origin,host:new URL(origin).host}};
  let res = response(); await handler(req,res); assert.equal(res.code,401);
  res = response(); await handler({...req,admin:true,headers:{}},res); assert.equal(res.code,403);
  res = response(); await handler({...req,admin:true},res); assert.equal(res.code,200);
  assert.deepEqual(calls,[{fullImport:true}]);
});

test('full import restores local removals only after both source refreshes are validated; normal propagation does not restore', async () => {
  const calls = [];
  let valid = true;
  const stockSource = {
    sync: async input => { calls.push(['sync',input.fullImport === true]); return {valid:true}; },
    audit: async () => { calls.push('audit'); return {valid,items:[],sources:[]}; }
  };
  const whatsappSource = {
    refreshSamucar: async () => { calls.push('samucar'); },
    snapshot: async () => { calls.push('snapshot'); return {items:[],vehicles:[],expectedImages:{},expectedAdditionalImages:{},feedUrl:'feed',feedHash:'hash'}; }
  };
  const prepared = createPreparedCatalogSource({ stockSource, whatsappSource, ownerEdits:{restoreAllAvailability:async()=>{calls.push('restore');}} });
  await syncCatalogStock(stockSource,prepared,{force:true,fullImport:true});
  assert.deepEqual(calls,[['sync',true],'samucar','audit','restore','snapshot']);
  calls.length=0; valid=false;
  await syncCatalogStock(stockSource,prepared,{force:true,fullImport:true});
  assert.deepEqual(calls,[['sync',true],'samucar','audit']);
  calls.length=0; valid=true;
  await syncCatalogStock(stockSource,prepared,{force:true});
  assert.deepEqual(calls,[['sync',false],'samucar','audit','snapshot']);
});
