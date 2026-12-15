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
function fixture(initialTime = baseline) {
  const memory = memoryBlob(); const calls = []; let time = initialTime;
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

test('completed job telemetry records the visible site count separately from withheld source ads', async () => {
  const f = fixture();
  f.services.syncSite = async () => ({ status: 'synced', confirmed: true, count: 2, moderatedCount: 1, electricFirst: true });
  const reports = [];
  const job = createCatalogSyncJob({ ...f.options, report: entry => reports.push(entry) });
  const { jobId } = await job.start();
  await job.execute(jobId);
  assert.equal(reports.length, 1);
  const [entry] = reports;
  assert.equal(entry.status, 'finished');
  assert.equal(entry.sourceCount, 3);
  assert.equal(entry.siteVisibleCount, 2);
  assert.equal(entry.siteWithheldCount, 1);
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

test('scheduled ticks refresh stock hourly, skip confirmed destinations in between, and preserve manual on-demand refresh', async () => {
  const f = fixture();
  let started = await f.job.start({ scheduled: true });
  await f.job.execute(started.jobId);
  const first = await f.job.status();
  f.calls.length = 0;
  f.advance(15 * 60_000);
  assert.equal((await f.job.start({ scheduled: true })).accepted, false);
  assert.deepEqual(f.calls, []);
  f.advance(45 * 60_000);
  started = await f.job.start({ scheduled: true });
  assert.equal(started.accepted, true);
  await f.job.execute(started.jobId);
  assert.notEqual((await f.job.status()).jobId, first.jobId);
  assert.equal(f.calls.filter(call => Array.isArray(call) && call[0] === 'source').length, 1);
  f.advance(1000);
  assert.equal((await f.job.start()).accepted, true);
});

test('cron jitter from 08:00:39 to 08:15:20 and 09:00:20 does not skip recovery or hourly refresh or duplicate work', async () => {
  const f = fixture(Date.parse('2026-12-11T08:00:39Z'));
  f.services.runCatalog = async () => { f.calls.push('catalog'); return { status: 'import_requested', catalogConfirmed: false }; };
  const first = await f.job.start({ scheduled: true });
  await f.job.execute(first.jobId);
  assert.equal((await f.job.status()).status, 'partial');
  f.advance(14 * 60_000 + 41_000); f.calls.length = 0;
  const recoveries = await Promise.all([f.job.start({ scheduled: true }), f.job.start({ scheduled: true })]);
  assert.equal(recoveries.filter(value => value.accepted).length, 1);
  const recovery = recoveries.find(value => value.accepted);
  await Promise.all([f.job.execute(recovery.jobId), f.job.execute(recovery.jobId)]);
  assert.deepEqual(f.calls, ['app', 'check', 'app']);
  assert.equal((await f.job.start({ scheduled: true })).accepted, false);
  f.advance(45 * 60_000); f.calls.length = 0;
  const refreshes = await Promise.all([f.job.start({ scheduled: true }), f.job.start({ scheduled: true })]);
  assert.equal(refreshes.filter(value => value.accepted).length, 1);
  const hourly = refreshes.find(value => value.accepted);
  await Promise.all([f.job.execute(hourly.jobId), f.job.execute(hourly.jobId)]);
  assert.equal(f.calls.filter(call => Array.isArray(call) && call[0] === 'source').length, 1);
  assert.equal(f.calls.filter(call => call === 'catalog').length, 1);
  assert.equal((await f.job.start({ scheduled: true })).accepted, false);
});

test('sync diagnostics log only safe destination reasons and bounded photo counts', async () => {
  const f = fixture(); const reports = [];
  f.services.syncSite = async () => ({ status: 'unverified', confirmed: false, electricFirst: true,
    reason: 'photos_review_pending', photoReviewPending: 18, noPhotoCount: 1,
    access_token: 'private-provider-token', detail: 'private-provider-message' });
  f.services.runCatalog = async () => ({ status: 'check_failed', catalogConfirmed: false,
    reason: 'private-token https://untrusted.example', detail: 'private-provider-message' });
  f.services.checkCatalog = undefined;
  const job = createCatalogSyncJob({ ...f.options, report: entry => reports.push(entry) });
  const started = await job.start();
  await job.execute(started.jobId);
  assert.equal(reports.length, 1);
  assert.equal(reports[0].siteReason, 'photos_review_pending');
  assert.equal(reports[0].catalogReason, 'sync_unavailable');
  assert.equal(reports[0].photoReviewPending, 18);
  assert.equal(reports[0].noPhotoCount, 1);
  assert.equal(JSON.stringify(reports).includes('private-'), false);
  f.services.syncSite = async () => ({ status: 'unverified', confirmed: false,
    photoReviewPending: 200001, noPhotoCount: -1 });
  const next = await job.start();
  await job.execute(next.jobId);
  assert.equal(reports[1].photoReviewPending, undefined);
  assert.equal(reports[1].noPhotoCount, undefined);
});

test('scheduled recovery confirms a pending Meta import without refreshing stock, repeating site sync or posting another import', async () => {
  const f = fixture();
  f.services.runCatalog = async () => { f.calls.push('catalog'); return { status: 'import_requested', catalogConfirmed: false }; };
  assert.equal((await f.run()).status, 'partial');
  assert.equal((await f.job.start({ scheduled: true })).accepted, false);
  f.calls.length = 0; f.advance(15 * 60_000);
  f.services.checkCatalog = async () => { f.calls.push('check'); return { status: 'catalog_matches', catalogConfirmed: true }; };
  const starts = await Promise.all([f.job.start({ scheduled: true }), f.job.start({ scheduled: true })]);
  assert.equal(starts.filter(value => value.accepted).length, 1);
  await f.job.execute(starts.find(value => value.accepted).jobId);
  assert.equal((await f.job.status()).status, 'finished');
  assert.deepEqual(f.calls, ['app', 'check', 'app']);
  assert.equal([...f.memory.records.keys()].some(path => /instagram|morning-flow/.test(path)), false);
});

test('scheduled site recovery preserves a confirmed catalogue and does not postpone the next hourly stock refresh', async () => {
  const f = fixture(); const working = f.services.syncSite;
  f.services.syncSite = async () => ({ status: 'unverified', confirmed: false, electricFirst: true, reason: 'photos_review_pending', photoReviewPending: 6 });
  assert.equal((await f.run()).status, 'partial');
  f.advance(15 * 60_000); f.calls.length = 0; f.services.syncSite = working;
  const retry = await f.job.start({ scheduled: true });
  await f.job.execute(retry.jobId);
  assert.equal((await f.job.status()).status, 'finished');
  assert.deepEqual(f.calls, ['app', ['site', 3], 'app']);
  f.advance(45 * 60_000); f.calls.length = 0;
  const hourly = await f.job.start({ scheduled: true });
  assert.equal(hourly.accepted, true);
  await f.job.execute(hourly.jobId);
  assert.equal(f.calls.filter(call => Array.isArray(call) && call[0] === 'source').length, 1);
});

test('a catalogue deferred before import gets a fresh destination budget without repeating successful source or site work', async () => {
  const f = fixture();
  f.services.syncSite = async () => { f.advance(250000); return { status: 'synced', confirmed: true, electricFirst: true }; };
  assert.equal((await f.run()).catalog.status, 'deferred');
  f.advance(15 * 60_000); f.calls.length = 0;
  const recovery = await f.job.start({ scheduled: true });
  await f.job.execute(recovery.jobId);
  assert.equal((await f.job.status()).status, 'finished');
  assert.deepEqual(f.calls, ['app', 'catalog', 'app']);
});

test('destination recovery refuses a changed app revision before any destination action', async () => {
  const f = fixture();
  f.services.runCatalog = async () => ({ status: 'import_pending', catalogConfirmed: false });
  await f.run(); f.advance(15 * 60_000); f.calls.length = 0;
  f.stock.committed = rows.slice(1);
  const recovery = await f.job.start({ scheduled: true });
  await f.job.execute(recovery.jobId);
  const state = await f.job.status();
  assert.equal(state.status, 'partial');
  assert.equal(state.reason, 'source_changed_during_sync');
  assert.equal(state.app.confirmed, false); assert.equal(state.site.confirmed, false);
  assert.deepEqual(f.calls, ['app']);
});

test('scheduled synchronization never requests restoration of locally hidden stock and preview cannot start it', async () => {
  const f = fixture(); const seen = []; const original = f.services.syncSource;
  f.services.syncSource = async input => { seen.push(input.fullImport); return original(input); };
  const started = await f.job.start({ scheduled: true, fullImport: true });
  await f.job.execute(started.jobId);
  assert.deepEqual(seen, [undefined]);
  f.options.env.VERCEL_ENV = 'preview';
  assert.equal((await f.job.start({ scheduled: true })).accepted, false);
});

test('a scheduled source job lost before execution retries after its expired lease on the next tick', async () => {
  const f = fixture();
  const lost = await f.job.start({ scheduled: true });
  f.advance(330001);
  assert.equal((await f.job.start({ scheduled: true })).accepted, false);
  f.advance(15 * 60_000 - 330001);
  const next = await f.job.start({ scheduled: true });
  assert.equal(next.accepted, true);
  await f.job.execute(lost.jobId);
  assert.deepEqual(f.calls, []);
  await f.job.execute(next.jobId);
  assert.equal((await f.job.status()).status, 'finished');
  assert.equal(f.calls.filter(call => Array.isArray(call) && call[0] === 'source').length, 1);
});

test('a transient source failure retries on the next tick without repeated source reads between ticks', async () => {
  const f = fixture(); const working = f.services.syncSource;
  f.services.syncSource = async () => ({ valid: false, reason: 'source_timeout' });
  assert.equal((await f.run()).status, 'failed');
  f.services.syncSource = working;
  f.advance(10 * 60_000);
  assert.equal((await f.job.start({ scheduled: true })).accepted, false);
  f.advance(5 * 60_000);
  const next = await f.job.start({ scheduled: true });
  assert.equal(next.accepted, true);
  await f.job.execute(next.jobId);
  assert.equal((await f.job.status()).status, 'finished');
});

test('scheduled endpoint requires the server credential and does not weaken session or CSRF protection for manual work', async () => {
  const calls = []; const background = [];
  const secret = 'synthetic-only-catalog-cron-secret-0000';
  const handler = createCatalogSyncHandler({ env: { VERCEL_ENV: 'production', CRON_SECRET: secret }, now: () => baseline,
    authorizeAdmin: req => req.admin === true, report() {}, waitUntil: work => background.push(work),
    job: { start: async mode => { calls.push(mode); return { accepted: true, jobId: 'test', result: { ok: true, status: 'running' } }; },
      execute: async () => { calls.push('execute'); } } });
  async function invoke(action, extra = {}) {
    const res = response(); await handler({ method: 'GET', query: { action }, headers: {}, ...extra }, res); return res;
  }
  assert.equal((await invoke('scheduled')).code, 401);
  assert.equal((await invoke('scheduled', { admin: true })).code, 401);
  assert.equal((await invoke('scheduled', { headers: { authorization: `Bearer ${'x'.repeat(secret.length)}` } })).code, 401);
  const headers = { authorization: `Bearer ${secret}` };
  assert.equal((await invoke('start-full', { headers })).code, 401);
  assert.equal((await invoke('start', { admin: true, method: 'POST', headers })).code, 403);
  assert.deepEqual(calls, []);
  const result = await invoke('scheduled', { headers });
  assert.equal(result.code, 202); await Promise.all(background);
  assert.deepEqual(calls, [{ scheduled: true }, 'execute']);
  assert.match(result.headers['Cache-Control'], /no-store/);
  assert.equal(JSON.stringify(result.body).includes(secret), false);
});

test('automatic stock work follows 08:00–20:00 Lisbon and other ticks only monitor saved stock in both seasons', async () => {
  const secret = 'synthetic-only-catalog-cron-secret-0000';
  for (const [iso, expected] of [
    ['2026-12-11T07:00:00Z', false], ['2026-12-11T08:00:00Z', true],
    ['2026-12-11T20:00:00Z', true], ['2026-12-11T20:15:00Z', false],
    ['2026-07-11T07:00:00Z', true], ['2026-07-11T19:00:00Z', true],
    ['2026-07-11T19:15:00Z', false],
  ]) {
    const modes = [];
    const handler = createCatalogSyncHandler({ env: { VERCEL_ENV: 'production', CRON_SECRET: secret }, now: () => Date.parse(iso),
      report() {}, job: { start: async mode => { modes.push(mode); return { accepted: false, result: { ok: true, status: 'idle' } }; } } });
    const res = response();
    await handler({ method: 'GET', query: { action: 'scheduled' }, headers: { authorization: `Bearer ${secret}` } }, res);
    assert.equal(res.code, 200);
    assert.deepEqual(modes, [{ scheduled: true, ...(!expected ? { monitorOnly: true } : {}) }], iso);
  }
});

test('current synchronization history distinguishes automatic and manual runs and retains automatic proof beyond its limit', async () => {
  const f = fixture();
  const automatic = await f.job.start({ scheduled: true });
  assert.equal(automatic.result.trigger, 'scheduled');
  assert.equal(automatic.result.lastScheduled.status, 'running');
  assert.deepEqual(automatic.result.history, []);
  await f.job.execute(automatic.jobId);
  const first = await f.job.status();
  assert.equal(first.lastScheduled.jobId, automatic.jobId);
  assert.equal(first.lastScheduled.status, 'finished');
  assert.equal(first.lastSuccess.jobId, automatic.jobId);
  assert.equal(first.sourceStartedAt, new Date(baseline).toISOString());
  for (let index = 0; index < 22; index++) { f.advance(1000); await f.run(); }
  const latest = await f.job.status();
  assert.equal(latest.trigger, 'manual');
  assert.equal(latest.history.length, 20);
  assert.equal(new Set(latest.history.map(row => row.jobId)).size, 20);
  assert.equal(latest.history[0].jobId, latest.jobId);
  assert.equal(latest.lastScheduled.jobId, automatic.jobId);
  assert.equal(latest.lastScheduled.trigger, 'scheduled');
  assert.equal(latest.lastScheduled.status, 'finished');
  assert.equal(latest.lastSuccess.jobId, latest.jobId);
  assert.equal(latest.history.every((row, index, list) => !index || Date.parse(list[index - 1].updatedAt) >= Date.parse(row.updatedAt)), true);
  assert.equal(latest.history.every(row => row.sourceCount === 3 && row.app.confirmed && row.site.confirmed && row.catalog.confirmed), true);
  assert.deepEqual([...f.memory.records.keys()], ['catalog-sync/v1/production/latest.json']);
});

test('partial and failed attempts remain visible without overwriting the last successful synchronization', async () => {
  const f = fixture(); const reports = [];
  const job = createCatalogSyncJob({ ...f.options, report: value => reports.push(value) });
  const successful = await job.start({ scheduled: true });
  await job.execute(successful.jobId);
  f.advance(1000);
  f.services.syncSite = async () => ({ status: 'unverified', confirmed: false, reason: 'photos_review_pending', photoReviewPending: 2 });
  const partial = await job.start();
  await job.execute(partial.jobId);
  f.advance(1000);
  f.services.syncSource = async () => ({ valid: false, reason: 'source_timeout' });
  const failed = await job.start();
  await job.execute(failed.jobId);
  const state = await job.status();
  assert.deepEqual(state.history.map(row => row.status), ['failed', 'partial', 'finished']);
  assert.equal(state.history[0].source.confirmed, false);
  assert.equal(state.history[0].reason, 'source_timeout');
  assert.equal(state.history[1].site.reason, 'photos_review_pending');
  assert.equal(state.history[1].site.photoReviewPending, 2);
  assert.equal(state.history[1].catalog.confirmed, true);
  assert.equal(state.lastSuccess.jobId, successful.jobId);
  assert.equal(state.lastScheduled.jobId, successful.jobId);
  assert.equal(reports.at(-1).status, 'failed');
  assert.equal(reports.at(-1).reason, 'source_timeout');
  assert.equal(reports.at(-1).trigger, 'manual');
});

test('old records keep an unknown trigger and status reads neither rewrite nor invent historical automatic runs', async () => {
  const f = fixture(); await f.run();
  const path = 'catalog-sync/v1/production/latest.json';
  const record = f.memory.records.get(path);
  const old = JSON.parse(record.text);
  for (const key of ['trigger', 'history', 'lastScheduled', 'lastSuccess', 'sourceStartedAt']) delete old[key];
  record.text = JSON.stringify(old);
  const puts = f.memory.calls.filter(call => call.method === 'put').length;
  const first = await f.job.status();
  await f.job.status();
  assert.equal(first.trigger, 'unknown');
  assert.equal(first.sourceStartedAt, null);
  assert.equal(first.history.length, 1);
  assert.equal(first.history[0].trigger, 'unknown');
  assert.equal(first.lastScheduled, null);
  assert.equal(first.lastSuccess.jobId, old.jobId);
  assert.equal(f.memory.records.get(path).text, JSON.stringify(old));
  assert.equal(f.memory.calls.filter(call => call.method === 'put').length, puts);
  f.advance(1000); const next = await f.run();
  assert.equal(next.history[1].trigger, 'unknown');
  assert.equal(next.lastScheduled, null);
});

test('expired or duplicate deliveries are represented once and an abandoned automatic attempt stays visible after a manual retry', async () => {
  const f = fixture();
  const abandoned = await f.job.start({ scheduled: true });
  f.advance(330001);
  const puts = f.memory.calls.filter(call => call.method === 'put').length;
  const stale = await f.job.status();
  assert.equal(stale.lastScheduled.status, 'partial');
  assert.equal(stale.history[0].reason, 'sync_interrupted');
  assert.equal(stale.lastSuccess, null);
  assert.equal(f.memory.calls.filter(call => call.method === 'put').length, puts);
  const next = await f.job.start();
  await Promise.all([f.job.execute(abandoned.jobId), f.job.execute(next.jobId), f.job.execute(next.jobId)]);
  const state = await f.job.status();
  assert.equal(state.history.length, 2);
  assert.deepEqual(state.history.map(row => row.jobId), [next.jobId, abandoned.jobId]);
  assert.equal(state.lastScheduled.jobId, abandoned.jobId);
  assert.equal(state.lastScheduled.status, 'partial');
  assert.equal(state.lastScheduled.reason, 'sync_interrupted');
  assert.equal(state.lastSuccess.jobId, next.jobId);
});

test('history summaries are bounded and discard provider payloads, untrusted fields and unsafe diagnostic text', async () => {
  const f = fixture(); await f.run();
  const path = 'catalog-sync/v1/production/latest.json';
  const record = f.memory.records.get(path); const stored = JSON.parse(record.text);
  const base = stored.history[0];
  const unsafe = { ...base, jobId: '00000000-0000-0000-0000-000000000001', trigger: 'provider-private-token',
    status: 'partial', reason: 'https://provider.example/private-token', access_token: 'provider-private-token',
    source: { status: 'failed', confirmed: false, access_token: 'provider-private-token', reason: 'provider private token' },
    app: { status: 'failed', confirmed: false, count: -1, detail: 'provider-private-token' },
    site: { status: 'failed', confirmed: false, noPhotoCount: 5001, photoReviewPending: 200001, detail: 'provider-private-token' },
    catalog: { status: 'failed', confirmed: false, catalogConfirmed: false, expectedCount: -1, error: 'provider private token' } };
  stored.history = [unsafe, ...Array.from({ length: 45 }, (_, index) => ({ ...base,
    jobId: `00000000-0000-0000-0000-${String(index + 2).padStart(12, '0')}` }))];
  stored.lastScheduled = { ...unsafe, trigger: 'scheduled' }; stored.lastSuccess = unsafe;
  record.text = JSON.stringify(stored);
  const state = await f.job.status();
  const telemetry = { history: state.history, lastScheduled: state.lastScheduled, lastSuccess: state.lastSuccess };
  assert.equal(state.history.length, 20);
  assert.equal(JSON.stringify(telemetry).includes('private-token'), false);
  assert.equal(JSON.stringify(telemetry).includes('provider private'), false);
  assert.equal(state.lastScheduled.source.reason, 'sync_unavailable');
  assert.equal(state.lastScheduled.app.count, undefined);
  assert.equal(state.lastScheduled.site.noPhotoCount, undefined);
  assert.equal(state.lastScheduled.site.photoReviewPending, undefined);
  assert.equal(state.lastScheduled.catalog.expectedCount, undefined);
  assert.equal(state.lastSuccess.status, 'finished');
});

test('night monitoring follows a pending review from saved stock without a source/site read or an import', async () => {
  const f = fixture();
  f.services.runCatalog = async () => ({ status: 'import_requested', catalogConfirmed: false });
  const before = await f.run();
  f.advance(12 * 60 * 60_000); f.calls.length = 0;
  f.services.monitorCatalog = async () => { f.calls.push('monitor'); return {
    status: 'catalog_matches', catalogConfirmed: true, catalogDataConfirmed: true,
    imagesVerified: true, checkedAt: new Date(baseline + 12 * 60 * 60_000).toISOString(),
    comparisonBasis: 'saved_snapshot', sourceCheckedAt: before.source.checkedAt,
    reviewDetails: [{ id: rows[0].id, title: 'Renault Zoe', status: 'approved', reason: 'whatsapp_approved' }],
  }; };
  const runs = await Promise.all([f.job.start({ scheduled: true, monitorOnly: true }), f.job.start({ scheduled: true, monitorOnly: true })]);
  assert.equal(runs.filter(run => run.accepted).length, 1);
  const run = runs.find(run => run.accepted);
  await Promise.all([f.job.execute(run.jobId), f.job.execute(run.jobId)]);
  const after = await f.job.status();
  assert.equal(after.status, 'finished');
  assert.equal(after.source.checkedAt, before.source.checkedAt);
  assert.equal(after.catalog.comparisonBasis, 'saved_snapshot');
  assert.equal(after.catalog.sourceCheckedAt, before.source.checkedAt);
  assert.equal(after.catalog.reviewDetails[0].status, 'approved');
  assert.deepEqual(f.calls, ['app', 'monitor', 'app']);
  f.advance(15 * 60_000);
  assert.equal((await f.job.start({ scheduled: true, monitorOnly: true })).accepted, false);
});

test('night monitoring never falls back to expensive checks or starts source work without a valid prior snapshot', async () => {
  const f = fixture();
  assert.equal((await f.job.start({ scheduled: true, monitorOnly: true })).accepted, false);
  assert.deepEqual(f.calls, []);
  f.services.runCatalog = async () => ({ status: 'import_requested', catalogConfirmed: false });
  await f.run(); f.advance(12 * 60 * 60_000); f.calls.length = 0;
  const run = await f.job.start({ scheduled: true, monitorOnly: true });
  await f.job.execute(run.jobId);
  assert.equal((await f.job.status()).catalog.reason, 'catalog_monitor_unavailable');
  assert.deepEqual(f.calls, ['app', 'app']);
});

test('automatic recovery uses the lightweight monitor and safely repairs a real mismatch on the next daytime tick', async () => {
  const f = fixture();
  f.services.runCatalog = async () => ({ status: 'import_requested', catalogConfirmed: false });
  await f.run(); f.advance(15 * 60_000); f.calls.length = 0;
  f.services.monitorCatalog = async () => { f.calls.push('monitor'); return { status: 'catalog_mismatch', catalogConfirmed: false }; };
  let run = await f.job.start({ scheduled: true });
  await f.job.execute(run.jobId);
  assert.deepEqual(f.calls, ['app', 'monitor', 'app']);
  f.advance(15 * 60_000); f.calls.length = 0;
  f.services.runCatalog = async () => { f.calls.push('catalog'); return { status: 'catalog_matches', catalogConfirmed: true }; };
  run = await f.job.start({ scheduled: true });
  await f.job.execute(run.jobId);
  assert.deepEqual(f.calls, ['app', 'catalog', 'app']);
  assert.equal((await f.job.status()).status, 'finished');
});

test('provider rejection and unavailable review states stay distinct through the coordinator without becoming approvals', async () => {
  const f = fixture();
  f.options.env.CRON_SECRET = 'synthetic-only-catalog-cron-secret-0000';
  f.services.runCatalog = async () => ({ status: 'products_rejected', catalogConfirmed: false, catalogDataConfirmed: true,
    imagesVerified: true, expectedCount: 3, actualCount: 3,
    pendingReviewIds: [rows[0].id], rejectedIds: [rows[1].id], notPublishedIds: [],
    reviewDetails: [
      { id: rows[0].id, title: 'Renault Zoe', status: 'no_review', reason: 'whatsapp_no_review' },
      { id: rows[1].id, title: 'Tesla Model 3', status: 'rejected', reason: 'whatsapp_rejected' },
    ],
  });
  f.services.checkCatalog = undefined;
  const result = await f.run();
  assert.equal(result.status, 'partial');
  assert.equal(result.catalog.catalogDataConfirmed, true);
  assert.equal(result.catalog.catalogConfirmed, false);
  assert.equal(result.catalog.reviewDetails[0].status, 'no_review');
  assert.equal(result.catalog.reviewDetails[1].status, 'rejected');
  assert.equal(result.catalog.monitoring.active, true);
  assert.equal(result.catalog.monitoring.actionRequired, true);
  assert.deepEqual(result.catalog.rejectedIds, [rows[1].id]);
});

test('changed commercial revision starts a normal synchronization at the next daytime tick', async()=>{
  const f=fixture();
  assert.equal((await f.run()).status,'finished');
  f.advance(15*60_000);
  f.services.hasCatalogueChange=async()=>false;
  assert.equal((await f.job.start({scheduled:true})).accepted,false);
  f.services.hasCatalogueChange=async()=>true;
  const next=await f.job.start({scheduled:true});
  assert.equal(next.accepted,true);
  await f.job.execute(next.jobId);
  assert.equal((await f.job.status()).status,'finished');
});
