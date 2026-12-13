import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { samucarSelection } from '../lib/samucar-stock-selection.js';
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
  const blob = memoryBlob(); let now = Date.parse('2026-12-13T11:00:00Z');
  const options = { env: { VERCEL_ENV: 'production' }, readCommittedPrimary: async () => [], storage: blob.storage, now:() => now };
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
  await assert.rejects(cache.refresh({force:true}),{code:'samucar_stock_drop_unconfirmed'});
  assert.ok(JSON.parse(blob.records.get(STOCK_OWNER_EDITS_PATH).text).entries[vehicle.id]);
  now += 60_000;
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
    env: { VERCEL_ENV: 'production' }, readCommittedPrimary: async () => [], storage: blob.storage, now: () => now,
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
  const options = { env: { VERCEL_ENV: 'production' }, readCommittedPrimary: async () => [], storage: blob.storage, now: () => now };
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
  await assert.rejects(verifiedEmpty.refresh(),{code:'samucar_stock_drop_unconfirmed'});
  assert.deepEqual(await verifiedEmpty.latest(),good);
  now += 60_000;
  assert.equal((await verifiedEmpty.refresh()).count, 0);
  assert.deepEqual((await verifiedEmpty.latest()).items, []);
});

test('explicit manual force refresh reads a changed source within the same minute and preserves the old snapshot on failure', async () => {
  const blob = memoryBlob(); let requests = 0; let current = [vehicle];
  let failed = false; let now = Date.parse('2026-12-04T10:15:00Z');
  const cache = createSamucarStockCache({ env: { VERCEL_ENV: 'production' }, readCommittedPrimary: async () => [], storage: blob.storage,
    now: () => now,
    readSource: async () => { requests++; if (failed) throw Error('unavailable'); return current; } });
  await cache.refresh(); current = [];
  assert.equal((await cache.refresh()).status, 'recently_checked'); assert.equal(requests, 1);
  await assert.rejects(cache.refresh({force:true}),{code:'samucar_stock_drop_unconfirmed'});
  assert.deepEqual((await cache.latest()).items,[vehicle]);
  now += 60_000;
  assert.equal((await cache.refresh({ force: true })).count, 0); assert.equal(requests, 3);
  assert.deepEqual((await cache.latest()).items, []);
  failed = true;
  await assert.rejects(cache.refresh({ force: true }));
  assert.deepEqual((await cache.latest()).items, []);
});

test('two simultaneous refreshes commit once and do not overwrite each other', async () => {
  const blob = memoryBlob();
  const cache = createSamucarStockCache({
    env: { VERCEL_ENV: 'production' }, readCommittedPrimary: async () => [], storage: blob.storage, readSource: async () => [vehicle],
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

function selectionFixture() {
  const blob = memoryBlob();
  const liveCar = { ...vehicle, id:'SAM'+'a'.repeat(32), title:'Peugeot e2008 Allure', brand:'Peugeot', fuel:'Elétrico',
    year:2022, url:'https://www.samucar.pt/viaturas/peugeot-e2008-aaaaaa' };
  const duplicate = { id:'ID8other1', title:'Peugeot e-2008 Allure Pack', brand:'Peugeot', fuel:'Eléctrico', year:2022,
    mileage:84000, price:24990, sources:['autovalorpt'], url:'https://www.standvirtual.com/carros/anuncio/peugeot-ID8other1.html' };
  const data = { live:[liveCar,vehicle], primary:[], now:Date.parse('2026-12-13T11:00:00Z') };
  const cache = createSamucarStockCache({ env:{VERCEL_ENV:'production'},storage:blob.storage,
    now:() => data.now, readSource:async () => data.live,readCommittedPrimary:async () => data.primary, readLivePrimary:async () => data.primary });
  return {blob,cache,data,liveCar,duplicate};
}

test('the private queue binds one approval to its exact gallery and the current primary-account candidates', async () => {
  const {cache,data,liveCar,duplicate} = selectionFixture();
  data.primary = [duplicate];
  await cache.refresh();
  assert.deepEqual((await cache.latest()).items,[vehicle]);
  let review = await cache.reviewElectric();
  assert.deepEqual(review.pending.map(item => item.id),[liveCar.id]);
  assert.deepEqual(review.pending[0].possibleDuplicates,[duplicate]);
  assert.equal((await cache.latest()).reviewHeld,undefined,'never-approved EV IDs stay private');
  const command = {id:liveCar.id, revision:review.revision, photosConfirmed:true,distinctFrom:[duplicate.id]};
  await assert.rejects(cache.selectElectric({...command,photosConfirmed:false}),{code:'samucar_selection_invalid'});
  await assert.rejects(cache.selectElectric({...command,distinctFrom:[]}),{code:'samucar_selection_invalid'});
  data.live[0] = {...liveCar,price:23990};
  await assert.rejects(cache.selectElectric(command),{code:'samucar_selection_stale'});
  review = await cache.reviewElectric();
  await cache.selectElectric({...command,revision:review.revision});
  assert.equal((await cache.latest()).items[0].price,23990);
  assert.deepEqual((await cache.reviewElectric()).pending,[]);
  data.live[0] = {...liveCar,price:22990,mileage:157000};
  await cache.refresh({force:true});
  assert.equal((await cache.latest()).items[0].price,22990);
  data.primary = [duplicate,{...duplicate,id:'ID8other2',url:duplicate.url.replace('ID8other1','ID8other2'),sources:['samucar']}];
  assert.deepEqual((await cache.latest()).items,[vehicle]);
  assert.deepEqual((await cache.reviewElectric()).pending[0].possibleDuplicates.map(item => item.id),['ID8other1','ID8other2']);
  data.primary=[duplicate]; data.live[0]={...liveCar,images:[liveCar.image,liveCar.image.replace('1.jpg','2.jpg')]};
  await cache.refresh({force:true});
  assert.deepEqual((await cache.latest()).items,[vehicle]);
});

test('a later primary arrival pauses a site-first advert, and withdrawal requires individual approval on return', async () => {
  const {cache,data,liveCar,duplicate} = selectionFixture();
  await cache.refresh();
  const {revision} = await cache.reviewElectric();
  await cache.selectElectric({id:liveCar.id,revision,photosConfirmed:true,distinctFrom:[]});
  assert.deepEqual((await cache.latest()).items,[liveCar,vehicle]);
  data.primary=[duplicate];
  assert.deepEqual((await cache.latest()).items,[vehicle]);
  assert.deepEqual((await cache.latest({fallbackPrimary:[duplicate]})).items,[vehicle]);
  assert.deepEqual((await cache.latest({fallbackPrimary:null})).items,[]);
  assert.deepEqual((await cache.latest()).reviewHeld.map(row => row.id),[liveCar.id]);
  data.live=[vehicle];
  await assert.rejects(cache.refresh({force:true}),{code:'samucar_stock_drop_unconfirmed'});
  assert.deepEqual((await cache.latest()).reviewHeld.map(row => row.id),[liveCar.id]);
  data.now += 60_000;
  await cache.refresh({force:true});
  assert.equal((await cache.latest()).reviewHeld,undefined);
  data.primary=[]; data.live=[liveCar,vehicle]; await cache.refresh({force:true});
  assert.deepEqual((await cache.latest()).items,[vehicle]);
  assert.deepEqual((await cache.reviewElectric()).pending.map(item=>item.id),[liveCar.id]);
});

test('new ambiguous hybrids join the same queue and concurrent individual decisions cannot overwrite each other', async () => {
  const {cache,data,liveCar,duplicate} = selectionFixture();
  const primary = {...duplicate,title:vehicle.title,year:vehicle.year,brand:vehicle.brand,fuel:'Híbrido Plug-In'};
  data.primary=[primary]; await cache.refresh();
  const review = await cache.reviewElectric();
  assert.deepEqual(review.pending.map(item=>item.id),[liveCar.id,vehicle.id]);
  assert.deepEqual((await cache.latest()).items,[]);
  const commands = [{id:vehicle.id,distinctFrom:[primary.id]},{id:liveCar.id,distinctFrom:[]}];
  const results = await Promise.allSettled(commands.map(command=>cache.selectElectric({
    ...command,revision:review.revision,photosConfirmed:true })));
  assert.equal(results.filter(result=>result.status==='fulfilled').length,1);
  assert.ok(results.some(result=>result.reason?.code==='samucar_selection_stale'));
  assert.equal((await cache.latest()).items.length,1);
  assert.equal((await cache.reviewElectric()).pending.length,1);
});

test('a changing or recovered supplier drop does not confirm removal against the last good stock', async () => {
  const {cache,data,liveCar,duplicate} = selectionFixture();
  const another = {...liveCar, id:'SAM'+'b'.repeat(32),url:'https://www.samucar.pt/viaturas/peugeot-bbbbbb'};
  data.live = [vehicle,liveCar,another];
  await cache.refresh();
  data.live=[liveCar,another];
  await assert.rejects(cache.refresh({force:true}),{code:'samucar_stock_drop_unconfirmed'});
  await assert.rejects(cache.reviewElectric(),{code:'samucar_stock_drop_unconfirmed'});
  assert.deepEqual((await cache.latest()).items,[vehicle]);
  data.now += 60_000;
  data.live=[vehicle]; // a different group has now disappeared
  await assert.rejects(cache.refresh({force:true}),{code:'samucar_stock_drop_unconfirmed'});
  data.live=[vehicle,liveCar,another]; data.primary=[duplicate];
  await cache.refresh({force:true});
  assert.equal((await cache.reviewElectric()).pending.length,2);
  assert.deepEqual((await cache.latest()).items,[vehicle]);
});

test('Volkswagen ID3, ID.3 and ID 3 listings return the same site fallback to review', async () => {
  const {cache,data,liveCar,duplicate} = selectionFixture();
  const id3 = {...liveCar,brand:'Volkswagen',title:'Volkswagen ID3 Life'};
  data.live=[id3]; await cache.refresh();
  await cache.selectElectric({id:id3.id,revision:(await cache.reviewElectric()).revision,photosConfirmed:true,distinctFrom:[]});
  for (const title of ['Volkswagen ID.3 Pro','Volkswagen ID 3 Pro','Volkswagen ID3 Pro']) {
    data.primary=[{...duplicate,brand:'Volkswagen',title}];
    assert.deepEqual((await cache.latest()).items,[]);
    assert.equal((await cache.reviewElectric()).pending[0].possibleDuplicates[0].id,duplicate.id);
  }
  data.primary = [{...duplicate,brand:'Volkswagen',title:'Volkswagen ID.4 Pro'}];
  assert.deepEqual((await cache.latest()).items,[id3]);
});

test('an old drop observation cannot confirm a sell-out on the next visit', async () => {
  const {cache,data} = selectionFixture();
  await cache.refresh();
  data.live = [];
  await assert.rejects(cache.refresh({force:true}),{code:'samucar_stock_drop_unconfirmed'});
  data.now += 25 * 60 * 60_000;
  await assert.rejects(cache.refresh({force:true}),{code:'samucar_stock_drop_unconfirmed'});
  assert.deepEqual((await cache.latest()).items,[vehicle]);
  data.now += 60_000;
  assert.equal((await cache.refresh({force:true})).count,0);
});

test('a missing primary inventory retains only already published v1 hybrid identities until comparison is complete', async () => {
  const blob = memoryBlob();
  const path = 'samucar-stock/v1/production/latest.json';
  const checkedAt = '2026-12-13T10:00:00.000Z';
  const hashItems = rows => createHash('sha256').update(JSON.stringify(rows)).digest('hex');
  const legacy = { version: 1, items: [vehicle], revision: hashItems([vehicle]), checkedAt };
  blob.records.set(path, { etag: 'legacy', text: JSON.stringify(legacy) });
  const added = { ...vehicle, id:'SAM'+'b'.repeat(32), url:'https://www.samucar.pt/viaturas/porsche-cayenne-bbbbbb' };
  const changed = { ...vehicle, price:31990, mileage:177000 };
  let primary = null, live = [vehicle, added];
  const options = { env:{ VERCEL_ENV:'production' }, storage:blob.storage, readSource:async () => live,
    readCommittedPrimary:async () => primary };
  const cache = createSamucarStockCache(options);
  assert.deepEqual(samucarSelection([added], {}, null).visible, []);
  assert.deepEqual(samucarSelection([added], {}, []).visible, [added]);
  assert.deepEqual(await cache.latest({fallbackPrimary:null}), legacy);
  assert.equal((await cache.refresh({force:true})).count,1);
  assert.equal((await cache.latest()).revision,legacy.revision);
  assert.deepEqual((await cache.latest()).items,[vehicle]);
  assert.equal((await cache.latest()).reviewHeld,undefined);
  live = [changed,added];
  await cache.refresh({force:true});
  assert.deepEqual((await cache.latest()).items,[changed]);
  assert.equal((await cache.latest()).revision,hashItems([changed]));
  primary = [];
  assert.deepEqual((await cache.latest()).items,[changed,added]);
  primary = null;
  live = [{...changed,title:'Porsche Cayenne GTS Hybrid'},added];
  await cache.refresh({force:true});
  assert.deepEqual((await cache.latest()).items,[]);
  live = [changed,added];
  await cache.refresh({force:true});
  assert.deepEqual((await cache.latest()).items,[],'a lost identity never regains its v1 exemption');
});

test('a provisional drop during v1 migration preserves its published hybrid without promoting v2 intake', async () => {
  const blob = memoryBlob();
  const path = 'samucar-stock/v1/production/latest.json';
  const checkedAt = '2026-12-13T10:00:00.000Z';
  const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const cache = createSamucarStockCache({env:{VERCEL_ENV:'production'},storage:blob.storage,
    readSource:async () => [],readCommittedPrimary:async () => null});
  blob.records.set(path, { etag:'v1', text:JSON.stringify({ version:1, items:[vehicle], checkedAt, revision:digest([vehicle]) }) });
  await assert.rejects(cache.refresh({force:true}),{code:'samucar_stock_drop_unconfirmed'});
  assert.deepEqual((await cache.latest()).items,[vehicle]);
  assert.equal((await cache.latest()).revision,digest([vehicle]));
  blob.records.set(path, { etag:'v2', text:JSON.stringify({ version:2, items:[vehicle], decisions:{}, checkedAt,
    revision:digest([[vehicle],{}]) }) });
  assert.deepEqual((await cache.latest()).items,[]);
  assert.deepEqual((await cache.latest({fallbackPrimary:[]})).items,[vehicle]);
});
