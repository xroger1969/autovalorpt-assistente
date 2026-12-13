import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createCatalogueAppFeed as createFeed } from '../lib/catalogue-app-feed.js';
import { createStockSource, stockFeedCsv, stockFeedRow } from '../lib/stock-source.js';
import { META_CATALOG_SOURCE_URLS } from '../lib/meta-catalog-source.js';
import { memoryBlob } from './helpers/memory-blob.mjs';
import stockHandler from '../api/stock.js';
import { createWhatsAppCatalogFeed } from '../lib/whatsapp-catalog-feed.js';

// Vercel builds expose the production environment. An injected source must
// not leave its newly added private override reader connected to live Blob.
const createCatalogueAppFeed = options => createFeed({
  env: { VERCEL_ENV: 'production' }, storage: memoryBlob().storage, ...options,
});

const checkedAt = '2026-11-26T08:12:03.000Z';
const fingerprint = csv => createHash('sha256').update(csv).digest('hex');
const car = (id = 'ID8Qapp01', fields = {}) => stockFeedRow({
  id, title: 'BMW X1 1.5 xDrive25e', brand: 'BMW', year: 2020, mileage: 68000,
  fuel: 'Híbrido Plug-In', price: '22990.00 EUR',
  link: `https://www.standvirtual.com/carros/anuncio/bmw-x1-${id}.html`,
  image: `https://ireland.apollo.olxcdn.com/v1/files/${id}/image`, ...fields,
});
function snapshot(items = [car()], extra = {}) {
  const csv = stockFeedCsv(items);
  return { csv, fingerprint: fingerprint(csv), count: items.length, checkedAt, ...extra };
}
function response() {
  return {
    headers: {}, code: 200,
    setHeader(key, value) { this.headers[key] = value; },
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; },
    end() { this.ended = true; return this; },
  };
}
async function call(handler, method = 'GET', query = {}) {
  const res = response();
  await handler({ method, query, headers: {} }, res);
  return res;
}

test('public catalogue projects the committed snapshot without scraping, writing or exposing private state', async () => {
  const blob = memoryBlob();
  const active = car(); const sold = { ...car('ID8Qsold1'), availability: 'out of stock' };
  const record = snapshot([active]);
  const state = {
    version: 1, inventoryUrl: META_CATALOG_SOURCE_URLS.inventory, seedUrl: META_CATALOG_SOURCE_URLS.stock,
    initializedAt: '2026-11-10T08:00:00.000Z', checkedAt, sourceCount: 1,
    feedHash: record.fingerprint, items: [active, sold], accessToken: 'PRIVATE_STATE_TOKEN',
  };
  const statePath = 'stock-source/v1/production/state.json';
  blob.records.set(statePath, { text: JSON.stringify(state), etag: 'state-1' });
  blob.records.set(`stock-source/v1/production/snapshots/${record.fingerprint}.csv`, { text: record.csv, etag: 'snapshot-1' });
  let networkCalls = 0;
  const source = createStockSource({ env: { VERCEL_ENV: 'production' }, storage: blob.storage,
    fetchImpl: async () => { networkCalls++; throw new Error('public_network_forbidden'); } });
  const handler = createCatalogueAppFeed({ source });
  const result = await call(handler);
  assert.equal(result.code, 200);
  assert.deepEqual(result.body, {
    ok: true, updatedAt: checkedAt, revision: fingerprint(record.fingerprint + '\nelectric-first-v1'), total: 1,
    items: [{ id: 'ID8Qapp01', title: 'BMW X1 1.5 xDrive25e', brand: 'BMW', year: 2020,
      mileage: 68000, price: 22990, fuel: 'Híbrido Plug-In', image: active.image_link, images: [active.image_link], url: active.link }],
    contact: { whatsapp: '351965637736' },
  });
  assert.equal(result.headers['Cache-Control'], 'no-store');
  assert.equal(result.headers['CDN-Cache-Control'], 'no-store');
  assert.equal(result.headers['Set-Cookie'], undefined);
  assert.equal(networkCalls, 0);
  assert.equal(blob.calls.some(entry => entry.method !== 'get'), false);
  assert.equal(blob.records.get(statePath).text, JSON.stringify(state));
  assert.doesNotMatch(JSON.stringify(result.body), /PRIVATE_STATE_TOKEN|ID8Qsold1|seedUrl|itemSources/);
  assert.equal((await source.feed('latest')).checkedAt, checkedAt);
  assert.equal((await source.feed(record.fingerprint)).checkedAt, undefined);
});

test('both public feeds keep only confirmed electrics and hybrids, including diesel hybrids', async () => {
  const rows = [
    car('ID8Qplug1', { title: 'BMW X1 1.5 xDrive25e', fuel: 'Híbrido Plug-In', price: '22990.50 EUR' }),
    car('ID8Qhybr1', { title: 'Toyota Corolla 1.8', brand: 'Toyota', fuel: 'Híbrido (Gasolina)' }),
    car('ID8Qdies1', { fuel: 'Diesel' }),
    car('ID8Qpetr1', { fuel: 'Gasolina' }),
    car('ID8Qdies2', { title: 'Mercedes-Benz E 300 de | AMG', brand: 'Mercedes-Benz', fuel: 'Híbrido-Diesel', mileage: 0 }),
    car('ID8Qelec1', { title: 'Renault ZOE "Intens"', brand: 'Renault', fuel: 'Elétrico' }),
  ];
  const record = snapshot(rows, { secret: 'PRIVATE_SNAPSHOT_TOKEN' });
  const samucar = { latest: async () => ({ checkedAt, revision: fingerprint('[]'), items: [] }) };
  const handler = createCatalogueAppFeed({ source: { feed: async () => record }, samucar });
  const result = await call(handler);
  assert.equal(result.code, 200);
  const merged = await call(handler, 'GET', { version: '2' });
  assert.equal(merged.code, 200);
  assert.equal(merged.body.total, result.body.total);
  assert.deepEqual(merged.body.items, result.body.items);
  assert.notEqual(result.body.revision, record.fingerprint, 'older clients refresh their mixed snapshot');
  assert.equal(result.body.total, 4);
  assert.deepEqual(result.body.items.map(item => item.fuel), ['Elétrico', 'Híbrido-Diesel', 'Híbrido (Gasolina)', 'Híbrido Plug-In']);
  assert.equal(result.body.items[3].price, 22990.5);
  assert.equal(result.body.items[1].title, 'Mercedes-Benz E 300 de | AMG');
  assert.equal(result.body.items[1].mileage, 0);
  assert.equal(result.body.items[0].title, 'Renault ZOE "Intens"');
  assert.deepEqual(result.body.items.map(item => item.image), [rows[5], rows[4], rows[1], rows[0]].map(item => item.image_link));
  assert.doesNotMatch(JSON.stringify(result.body), /PRIVATE_SNAPSHOT_TOKEN/);
});

test('clients expecting Samucar keep their complete saved catalogue if that snapshot is missing', async () => {
  const source = { feed: async () => snapshot([car()]) };
  const handler = createCatalogueAppFeed({ source, samucar: { latest: async () => null } });
  const merged = await call(handler, 'GET', { version: '2' });
  assert.equal(merged.code, 503);
  assert.equal(merged.body.ok, false);
  assert.equal(merged.body.items, undefined);
  assert.equal(merged.headers['CDN-Cache-Control'], 'no-store');
  const legacy = await call(handler);
  assert.equal(legacy.code, 200);
  assert.equal(legacy.body.total, 1);
});

test('v3 and WhatsApp receive announced battery/range while legacy feeds retain their contract', async () => {
  const rows = [car('ID8Qzoe01', { title: 'Renault Zoe Intens 50', brand: 'Renault', fuel: 'Elétrico',
    batteryKwh: 52, advertisedRangeKm: 395 })];
  const saved = snapshot(rows);
  const samucar = { latest: async () => ({ checkedAt, revision: fingerprint('[]'), items: [] }) };
  const blob = memoryBlob();
  const options = { env: { VERCEL_ENV: 'production' }, storage: blob.storage,
    source: { feed: async () => saved }, stockSource: { feed: async () => saved }, samucar };
  const handler = createCatalogueAppFeed(options);
  const modern = await call(handler, 'GET', { version: '3' });
  assert.equal(modern.code, 200);
  assert.equal(modern.body.items[0].batteryKwh, 52);
  assert.equal(modern.body.items[0].advertisedRangeKm, 395);
  assert.equal(modern.body.items[0].rangeKm, undefined);
  assert.equal(modern.body.items[0].technicalSource, rows[0].link);
  assert.equal(modern.body.items[0].description, undefined);
  for (const version of ['1', '2']) {
    const legacy = await call(handler, 'GET', { version });
    assert.equal(legacy.code, 200);
    assert.equal(legacy.body.items[0].batteryKwh, undefined);
    assert.equal(legacy.body.items[0].fuel, 'Elétrico');
  }
  const whatsapp = await createWhatsAppCatalogFeed(options).snapshot(rows);
  assert.match(whatsapp.items[0].description, /Bateria: 52 kWh/);
  assert.match(whatsapp.items[0].description, /395 km \(ciclo não indicado\)/);
  assert.doesNotMatch(whatsapp.items[0].description, /WLTP/);
  assert.equal(whatsapp.vehicles[0].batteryKwh, 52);
});

test('catalogue v2 adds saved Samucar hybrids without changing legacy clients or dropping ambiguous matches', async () => {
  const image = 'https://www.samucar.pt/api/images/migrated/421045219/1.jpg';
  const samucarVehicle = (suffix, fields = {}) => ({
    id: `SAM${suffix.padStart(32, '0')}`, title: 'BMW X1 1.5 xDrive25e', brand: 'BMW',
    year: 2020, mileage: 68000, price: 23500, fuel: 'Híbrido-Gasolina',
    image, images: [image], url: `https://www.samucar.pt/viaturas/bmw-x1-${suffix}`, ...fields,
  });
  const match = samucarVehicle('000001');
  const different = samucarVehicle('000002', { mileage: 94000 });
  const second = samucarVehicle('000003', { mileage: 138000 });
  const third = samucarVehicle('000004', { mileage: 138000 });
  const snapshotTime = '2026-11-25T08:10:43.000Z';
  let hybridReads = 0;
  const handler = createCatalogueAppFeed({
    source: { feed: async () => snapshot([car(), car('ID8Qapp02', { mileage: 138000 })]) },
    samucar: { latest: async () => {
      hybridReads++;
      return { revision: 'a'.repeat(64), checkedAt: snapshotTime, items: [match, different, second, third] };
    } },
  });
  const legacy = await call(handler);
  assert.equal(legacy.code, 200);
  assert.equal(hybridReads, 0);
  const merged = await call(handler, 'GET', { version: '2' });
  assert.equal(merged.code, 200);
  assert.equal(merged.body.updatedAt, snapshotTime);
  assert.notEqual(legacy.body.revision, merged.body.revision);
  assert.deepEqual(merged.body.items, [...legacy.body.items, match, different, second, third]);
  assert.equal(merged.body.total, 6);
  assert.equal(hybridReads, 1);
  assert.deepEqual((await call(handler, 'GET', { version: ['2'] })).body, legacy.body);
});

test('duplicate review keeps previously published Samucar IDs active for v3 moderation until the source removes them', async () => {
  const held = { id: 'SAM00000000000000000000000000000001', identityDigest: 'a'.repeat(64), sourceAvailable: true };
  let reviewHeld = [held];
  const handler = createCatalogueAppFeed({
    source: { feed: async () => snapshot([car()]) },
    samucar: { latest: async () => ({ items: [], checkedAt, revision: 'd'.repeat(64), reviewHeld }) },
  });
  const read = async version => (await call(handler, 'GET', { version })).body;
  const pending = await read('3');
  const legacy = await read('2');
  assert.deepEqual(pending.ownerHidden, [held]);
  assert.equal(pending.items.some(vehicle => vehicle.id === held.id), false);
  assert.equal(legacy.ownerHidden, undefined);
  reviewHeld = [];
  const withdrawn = await read('3');
  assert.deepEqual(withdrawn.ownerHidden, []);
  assert.notEqual(withdrawn.revision, pending.revision);
  assert.deepEqual(withdrawn.items, pending.items);
  assert.deepEqual(await read('2'), legacy);
});

test('legacy or conflicting text never becomes guessed year, mileage or fuel', async () => {
  const legacy = { ...car(), title: 'Peugeot 2008', description: 'Electric design. Contacte-nos.' };
  const conflicting = { ...car('ID8Qother'), description: 'BMW X1 1.5 xDrive25e. Gasolina. 2021. 68 000 km.' };
  const result = await call(createCatalogueAppFeed({ source: { feed: async () => snapshot([legacy, conflicting]) } }));
  assert.equal(result.code, 200);
  assert.deepEqual(result.body.items, []);
  assert.equal(result.body.total, 0);
});

test('GET and HEAD read latest only; user parameters cannot synchronise, select snapshots or mutate stock', async () => {
  const calls = [];
  const source = {
    feed: async key => { calls.push(key); return snapshot(); },
    audit: () => assert.fail('public audit'), sync: () => assert.fail('public synchronization'),
  };
  const handler = createCatalogueAppFeed({ source });
  assert.equal((await call(handler, 'GET', { action: 'sync', snapshot: '../state.json', url: 'https://attacker.test' })).code, 200);
  const head = await call(handler, 'HEAD');
  assert.equal(head.code, 200); assert.equal(head.ended, true); assert.equal(head.body, undefined);
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
    const result = await call(handler, method, { action: 'sync' });
    assert.equal(result.code, 405); assert.equal(result.headers.Allow, 'GET, HEAD');
  }
  assert.deepEqual(calls, ['latest', 'latest']);
  // Exercise the deployed multiplexer as well: the new integration must not
  // fall through to the legacy stock loader or another private integration.
  const routed = await call(stockHandler, 'POST', { integration: 'catalogue-app' });
  assert.equal(routed.code, 405); assert.equal(routed.headers.Allow, 'GET, HEAD');
});

test('missing, corrupt or unsafe snapshots fail closed with no empty catalogue or private diagnostic', async () => {
  const valid = snapshot();
  const mutations = [
    null,
    { ...valid, checkedAt: undefined },
    { ...valid, checkedAt: 'not-a-date' },
    { ...valid, fingerprint: 'f'.repeat(64) },
    { ...valid, count: 2 },
    snapshot([{ ...car(), availability: 'out of stock' }]),
    snapshot([{ ...car(), link: 'https://attacker.test/vehicle' }]),
    snapshot([{ ...car(), image_link: 'https://autovalorpt-assistente.vercel.app/api/stock?integration=catalog-image&secret=PRIVATE' }]),
    snapshot([car(), car()]),
  ];
  for (const value of mutations) {
    const result = await call(createCatalogueAppFeed({ source: { feed: async () => value } }));
    assert.equal(result.code, 503);
    assert.deepEqual(result.body, { ok: false, error: 'catalogue_unavailable' });
    assert.equal(result.headers['Cache-Control'], 'no-store');
    assert.equal(result.headers['CDN-Cache-Control'], 'no-store');
  }
  const unavailable = createCatalogueAppFeed({ source: { feed: async () => {
    throw Object.assign(new Error('PRIVATE_CREDENTIAL provider-details'), { token: 'PRIVATE_CREDENTIAL' });
  } } });
  assert.deepEqual((await call(unavailable)).body, { ok: false, error: 'catalogue_unavailable' });
  const head = await call(unavailable, 'HEAD');
  assert.equal(head.code, 503); assert.equal(head.body, undefined); assert.equal(head.ended, true);
});

test('the dashboard summary counts the combined stock after classification and only returns the totals', async () => {
  const rows = [car('ID8Qapp01', { fuel: 'Elétrico' }), car('ID8Qapp02'), car('ID8Qapp03', { fuel: 'Gasóleo' })];
  const hybrid = { id: 'SAM00000000000000000000000000123456', title: 'Fiat 500 Hybrid', brand: 'Fiat',
    year: 2021, mileage: 10000, price: 12000, fuel: 'Híbrido-Gasolina', images: [] };
  const h = createCatalogueAppFeed({ source: { feed: async () => snapshot(rows) },
    samucar: { latest: async () => ({ revision: 'a'.repeat(64), checkedAt, items: [hybrid] }) } });
  const full = await call(h, 'GET', { version: '2' });
  const summary = await call(h, 'GET', { version: '2', view: 'summary' });
  assert.equal(summary.code, 200);
  assert.deepEqual(summary.body, { ok: true, revision: full.body.revision, updatedAt: checkedAt, total: 3, electric: 1, hybrid: 2 });
  assert.equal(full.body.items.length, summary.body.total);
});

test('a committed withdrawal is visible on the next app and summary read without a CDN waiting period', async () => {
  const zoe = car('ID8Qzoe01', { title: 'Renault Zoe', brand: 'Renault', fuel: 'Elétrico' });
  const tesla = car('ID8Qtes01', { title: 'Tesla Model 3', brand: 'Tesla', fuel: 'Elétrico', price: '26990.00 EUR' });
  const plugIn = car('ID8Qplug1', { price: '19990.00 EUR' });
  const before = snapshot([zoe, plugIn, tesla]);
  const after = snapshot([plugIn, tesla], { checkedAt: '2026-11-26T08:12:04.000Z' });
  const hybrid = { id: 'SAM00000000000000000000000000123456', title: 'Fiat 500 Hybrid', brand: 'Fiat',
    year: 2021, mileage: 10000, price: 12000, fuel: 'Híbrido-Gasolina', images: [] };

  for (const query of [{}, { version: '2' }, { version: '2', view: 'summary' }]) {
    let committed = before;
    const handler = createCatalogueAppFeed({
      source: { feed: async key => { assert.equal(key, 'latest'); return committed; } },
      samucar: { latest: async () => ({ revision: 'a'.repeat(64), checkedAt: after.checkedAt, items: [hybrid] }) },
    });
    const first = await call(handler, 'GET', query);
    const expectedTotal = query.version === '2' ? 4 : 3;
    assert.equal(first.code, 200);
    assert.equal(first.body.total, expectedTotal);
    // Both cache layers must bypass a previously fetched stable URL. A recent
    // cached HTTP response could otherwise hide this withdrawal for 30 seconds.
    assert.equal(first.headers['Cache-Control'], 'no-store');
    assert.equal(first.headers['CDN-Cache-Control'], 'no-store');

    committed = after;
    const next = await call(handler, 'GET', query);
    assert.equal(next.body.total, expectedTotal - 1);
    assert.equal(next.body.updatedAt, after.checkedAt);
    assert.notEqual(next.body.revision, first.body.revision);
    assert.equal(next.headers['CDN-Cache-Control'], 'no-store');
    if (query.view === 'summary') {
      assert.equal(first.body.electric, 2);
      assert.equal(next.body.electric, 1);
      assert.equal(next.body.hybrid, 2);
    } else {
      assert.equal(next.body.items[0].id, tesla.id);
      assert.equal(next.body.items.some(item => item.id === zoe.id), false);
    }
    const head = await call(handler, 'HEAD', query);
    assert.equal(head.headers['CDN-Cache-Control'], 'no-store');
    assert.equal(head.body, undefined);

    committed = null;
    const unavailable = await call(handler, 'GET', query);
    assert.equal(unavailable.code, 503);
    assert.equal(unavailable.body.items, undefined, 'an unavailable source must not replace the client offline copy');
    assert.equal(unavailable.headers['CDN-Cache-Control'], 'no-store');
  }
});
