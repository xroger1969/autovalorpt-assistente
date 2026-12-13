import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { BlobAccessError, BlobError } from '@vercel/blob';
import { createStockSource, stockFeedCsv, stockSnapshotUrl } from '../lib/stock-source.js';
import { META_CATALOG_SOURCE_URLS as URLS } from '../lib/meta-catalog-source.js';
import { STOCK_INVENTORIES } from '../lib/stock-inventories.js';
import { memoryBlob } from './helpers/memory-blob.mjs';
import { createSamucarStockCache } from '../lib/samucar-stock-cache.js';
import { createCatalogueAppFeed, catalogueVehicles } from '../lib/catalogue-app-feed.js';
import { createStockOwnerEdits, STOCK_OWNER_EDITS_PATH } from '../lib/stock-owner-edits.js';
import { stockFeedXml } from '../lib/stock-feed-handler.js';
import { stockPhotoIdentity, originalPhotoGallery } from '../lib/stock-photos.js';
import { parseSamucarStock } from '../lib/samucar-stock.js';
import { createWhatsAppCatalogFeed } from '../lib/whatsapp-catalog-feed.js';
import { STOCK_SOURCE_POLICY_VERSION } from '../lib/stock-source-policy.js';

const STATE = 'stock-source/v1/production/state.json';
const AUTOVALORPT = STOCK_INVENTORIES.find(source => source.id === 'autovalorpt').url;
const env = { VERCEL_ENV: 'production' };
const now = () => Date.parse('2026-11-17T18:00:00Z');
const car = (id, fields = {}) => ({ id, title: 'Tesla Model 3 | 2022 | 138 000 km',
  description: 'Tesla Model 3. Elétrico. 2022. 138 000 km.', availability: 'in stock', condition: 'used',
  price: '31990.00 EUR', link: `https://www.standvirtual.com/carros/anuncio/tesla-model-3-${id}.html`,
  image_link: `https://ireland.apollo.olxcdn.com/v1/files/${id}/image`, brand: 'Tesla', ...fields });
const advert = item => ({ title: item.sourceTitle || 'Tesla Model 3', url: item.link,
  price: { currencyCode: 'EUR', grossMinorAmount: Math.round(Number(item.price.split(' ')[0]) * 100) },
  photos: (item.photos || [item.image_link]).slice(0, 5), attributes: [
    { key: 'make', value: item.brand.toLowerCase(), valueLabel: item.brand }, { key: 'new_used', value: 'used' },
    { key: 'first_registration_year', value: String(item.sourceYear || 2022) }, { key: 'mileage', value: String(item.sourceMileage || 138000) },
    { key: 'fuel_type', value: 'electric', valueLabel: 'Elétrico' },
    ...(item.plate ? [{ key: 'registration_plate', value: item.plate }] : [])
  ] });
const html = (items, count = items.length) => `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: {
  numberOfActiveAdverts: count, urqlState: { list: { data: JSON.stringify({ publishedAds: { total: count, ads: items.map(advert) } }) } }
} } })}</script>`;
const advertHtml = (item, owner) => `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: {
  advertDetailsId: item.id, advert: { title: item.sourceTitle || 'Tesla Model 3', url: item.link, status: 'ACTIVE',
    price: { currency: 'EUR', value: item.price.split(' ')[0] }, seller: { sellerUrl: owner },
    ...(item.advertDescription ? { description: item.advertDescription } : {}),
    images: { photos: (item.photos || [item.image_link]).map(url => ({ url })) } }
} } })}</script>`;

function fixture(options = {}) {
  const blob = options.blob || memoryBlob(); const calls = [];
  const data = { items: options.items || [car('ID8stock1'), car('ID8stock2')], body: undefined,
    autovalorptItems: options.autovalorptItems, autovalorptBody: undefined,
    seed: options.seed || [car('ID8stock1'), car('ID8stock2'), car('ID8sold01', { availability: 'out of stock' })] };
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    assert.equal(init.method, 'GET'); assert.ok(init.signal instanceof AbortSignal);
    const response = options.respond?.(url, init);
    if (response) return response;
    if (url === URLS.inventory) return new Response(data.body ?? html(data.items), { headers: { 'content-type': 'text/html; charset=utf-8' } });
    // Existing single-set scenarios deliberately exercise an identical listing
    // in both origins. Multi-source scenarios provide distinct AutoValorPT rows.
    if (url === AUTOVALORPT) return new Response(data.autovalorptBody ?? html(data.autovalorptItems ?? data.items), { headers: { 'content-type': 'text/html; charset=utf-8' } });
    if (url === URLS.stock) return new Response(stockFeedCsv(data.seed), { headers: { 'content-type': 'text/csv' } });
    const item = [...data.items, ...(data.autovalorptItems || [])].find(item => item.link === url);
    if (item) return new Response(advertHtml(item, data.items.includes(item) ? URLS.inventory : AUTOVALORPT), { headers: { 'content-type': 'text/html; charset=utf-8' } });
    throw new Error(`Unexpected URL ${url}`);
  };
  const source = createStockSource({ env: options.env || env, storage: options.storage || blob.storage, now: options.now || now, fetchImpl, samucar: options.samucar });
  return { source, blob, calls, data, fetchImpl };
}

function legacyState(blob, items) {
  const active = items.filter(item => item.availability === 'in stock').sort((a, b) => a.id.localeCompare(b.id));
  const csv = stockFeedCsv(active); const feedHash = createHash('sha256').update(csv).digest('hex');
  const state = { version: 1, inventoryUrl: URLS.inventory, seedUrl: URLS.stock,
    initializedAt: '2026-11-10T08:00:00.000Z', checkedAt: '2026-11-16T08:00:00.000Z',
    sourceCount: active.length, feedHash, items };
  blob.records.set(STATE, { text: JSON.stringify(state), etag: 'legacy-state' });
  blob.records.set(`stock-source/v1/production/snapshots/${feedHash}.csv`, { text: csv, etag: 'legacy-snapshot' });
  return state;
}

test('real source sync preserves owner corrections and social projection but prunes a withdrawn identity', async () => {
  const f = fixture();
  let synced = await f.source.sync();
  const edits = createStockOwnerEdits({ env, storage: f.blob.storage, now });
  let vehicles = catalogueVehicles(synced.items, [], synced.galleries);
  let context = { sourceOrigins: synced.sourceOrigins };
  let review = await edits.review(vehicles, context);
  await edits.save(vehicles, { action: 'save', id: 'ID8stock1', revision: review.revision,
    changes: { price: 29900, mileage: 130000, description: 'Descrição corrigida pelo proprietário.' } }, context);
  f.data.items[0].price = '31000.00 EUR';
  f.data.items[0].sourceMileage = 138100;
  synced = await f.source.sync();
  assert.equal(synced.valid, true);
  const raw = await f.source.feed('latest');
  assert.match(raw.csv, /31000.00 EUR/); assert.match(raw.csv, /138 100 km/);
  assert.doesNotMatch(raw.csv, /Descrição corrigida|29900.00 EUR|130 000 km/);
  const social = (await f.source.loadFeed()).find(item => item.id === 'ID8stock1');
  assert.equal(social.price, '29900.00 EUR'); assert.match(social.title, /130 000 km/);
  assert.equal(social.description, 'Descrição corrigida pelo proprietário.');
  vehicles = catalogueVehicles(synced.items, [], synced.galleries); context = { sourceOrigins: synced.sourceOrigins };
  review = await edits.review(vehicles, context);
  await edits.save(vehicles, { action: 'save', id: 'ID8stock1', revision: review.revision, changes: { availability: 'hidden' } }, context);
  assert.equal((await f.source.loadFeed()).find(item => item.id === 'ID8stock1').availability, 'out of stock');
  const removed = f.data.items.shift();
  assert.equal((await f.source.sync()).valid, true);
  assert.equal(JSON.parse(f.blob.records.get(STOCK_OWNER_EDITS_PATH).text).entries.ID8stock1, undefined);
  f.data.items.push(removed);
  synced = await acceptReviewed(f.source);
  vehicles = catalogueVehicles(synced.items, [], synced.galleries);
  const restored = await edits.project(vehicles, { sourceOrigins: synced.sourceOrigins });
  assert.equal(restored.items.find(item => item.id === 'ID8stock1').price, 31000);
});

test('authorised detail facts survive snapshot sync and manual descriptions without inferring WLTP', async () => {
  const f = fixture({ items: [car('ID8stock1', { advertDescription:
    '<p>Bateria: 52 kWh</p><p>Autonomia: até 395 km</p><p>Financiamento disponível.</p>' }), car('ID8stock2')] });
  let synced = await f.source.sync();
  assert.equal(synced.valid, true);
  const sourceRow = synced.items.find(item => item.id === 'ID8stock1');
  assert.match(sourceRow.description, /Bateria: 52 kWh/);
  assert.match(sourceRow.description, /395 km \(ciclo não indicado\)/);
  assert.doesNotMatch(sourceRow.description, /Financiamento/);
  const firstPhotos = [...synced.galleries.ID8stock1];
  let vehicles = catalogueVehicles(synced.items, [], synced.galleries);
  const sourceVehicle = vehicles.find(item => item.id === 'ID8stock1');
  assert.equal(sourceVehicle.batteryKwh, 52);
  assert.equal(sourceVehicle.rangeKm, undefined);
  assert.equal(sourceVehicle.advertisedRangeKm, 395);
  assert.equal(sourceVehicle.technicalSource, sourceVehicle.url);
  assert.equal(sourceVehicle.description, undefined);
  const edits = createStockOwnerEdits({ env, storage: f.blob.storage, now });
  let context = { sourceOrigins: synced.sourceOrigins };
  const review = await edits.review(vehicles, context);
  await edits.save(vehicles, { action: 'save', id: 'ID8stock1', revision: review.revision,
    changes: { description: 'Texto revisto pelo proprietário.' } }, context);
  synced = await f.source.sync();
  assert.equal(synced.valid, true);
  assert.deepEqual(synced.galleries.ID8stock1, firstPhotos);
  vehicles = catalogueVehicles(synced.items, [], synced.galleries);
  context = { sourceOrigins: synced.sourceOrigins };
  const projected = await edits.project(vehicles, context);
  const edited = projected.items.find(item => item.id === 'ID8stock1');
  assert.equal(edited.description, 'Texto revisto pelo proprietário.');
  assert.equal(edited.batteryKwh, 52);
  assert.equal(edited.advertisedRangeKm, 395);
  assert.equal(edited.rangeKm, undefined);
  assert.equal((await f.source.audit()).valid, true);
});

async function acceptReviewed(source) {
  const review = await source.review();
  return source.decide({ revision: review.revision, mode: 'all' });
}

test('migrates Samucar v1 state to both inventories while retaining IDs, sold history and immutable snapshots', async () => {
  const auto = [car('ID8auto01'), car('ID8auto02')];
  const f = fixture({ autovalorptItems: auto });
  const legacy = legacyState(f.blob, f.data.seed);
  const before = f.blob.records.get(STATE).text;
  assert.equal((await f.source.feed('latest')).fingerprint, legacy.feedHash);
  assert.equal((await f.source.audit()).reason, 'stock_source_changed');
  assert.equal(f.blob.records.get(STATE).text, before);
  assert.equal(f.blob.calls.some(call => call.method === 'put'), false);
  const result = await acceptReviewed(f.source);
  assert.equal(result.valid, true); assert.equal(result.sourceCount, 4);
  assert.deepEqual(result.sources.map(source => [source.id, source.count]), [['samucar', 2], ['autovalorpt', 2]]);
  assert.deepEqual(new Set(result.items.map(item => item.id)), new Set(['ID8stock1', 'ID8stock2', 'ID8auto01', 'ID8auto02']));
  assert.deepEqual(result.outOfStockIds, ['ID8sold01']);
  const saved = JSON.parse(f.blob.records.get(STATE).text);
  assert.equal(saved.version, 3); assert.equal(saved.initializedAt, legacy.initializedAt);
  assert.deepEqual(saved.itemSources.ID8sold01, ['samucar']);
  assert.deepEqual(saved.itemSources.ID8auto01, ['autovalorpt']);
  assert.equal(saved.items.find(item => item.id === 'ID8stock1').link, legacy.items[0].link);
  assert.equal(f.calls.some(call => call.url === URLS.stock), false);
  assert.equal((await f.source.feed(legacy.feedHash)).count, 2);
  assert.equal((await f.source.feed('latest')).fingerprint, result.feedHash);
  assert.equal((await f.source.audit()).valid, true);
});

test('new AutoValorPT listings cannot conceal a suspicious Samucar drop during v1 migration', async () => {
  const seven = Array.from({ length: 7 }, (_, i) => car(`ID8samuc${i}`));
  const auto = Array.from({ length: 5 }, (_, i) => car(`ID8auto0${i}`));
  const f = fixture({ items: seven.slice(0, 3), seed: seven, autovalorptItems: auto });
  legacyState(f.blob, seven);
  const before = f.blob.records.get(STATE).text;
  const result = await f.source.sync();
  assert.equal(result.reason, 'source_suspicious_drop'); assert.equal(result.sourceId, 'samucar');
  assert.equal(f.blob.records.get(STATE).text, before);
  assert.equal(f.blob.calls.some(call => call.method === 'put'), false);
  assert.equal((await f.source.audit()).reason, 'source_suspicious_drop');
});

test('per-source drop protection also catches a lost AutoValorPT majority despite healthy combined totals', async () => {
  const seven = Array.from({ length: 7 }, (_, i) => car(`ID8samuc${i}`));
  const auto = Array.from({ length: 5 }, (_, i) => car(`ID8auto0${i}`));
  const f = fixture({ items: seven, seed: seven, autovalorptItems: auto });
  assert.equal((await f.source.sync()).valid, true);
  const before = f.blob.records.get(STATE).text;
  const writes = f.blob.calls.filter(call => call.method === 'put').length;
  f.data.autovalorptItems = auto.slice(0, 1);
  const result = await f.source.sync();
  assert.equal(result.reason, 'source_suspicious_drop'); assert.equal(result.sourceId, 'autovalorpt');
  assert.equal(f.blob.records.get(STATE).text, before);
  assert.equal(f.blob.calls.filter(call => call.method === 'put').length, writes);
  assert.equal((await f.source.audit()).reason, 'source_suspicious_drop');
});

test('retiring a listing in either source preserves the other source and all historical rows', async () => {
  const auto = [car('ID8auto01'), car('ID8auto02')];
  const f = fixture({ autovalorptItems: auto });
  assert.equal((await acceptReviewed(f.source)).valid, true);
  f.data.items = [car('ID8stock2')];
  const samucarSale = await f.source.sync();
  assert.equal(samucarSale.valid, true);
  assert.deepEqual(samucarSale.outOfStockIds, ['ID8sold01', 'ID8stock1']);
  assert.ok(auto.every(item => samucarSale.items.some(current => current.id === item.id)));
  f.data.autovalorptItems = [car('ID8auto02')];
  const autoSale = await f.source.sync();
  assert.equal(autoSale.valid, true);
  assert.deepEqual(autoSale.items.map(item => item.id), ['ID8auto02', 'ID8stock2']);
  assert.deepEqual(autoSale.outOfStockIds, ['ID8auto01', 'ID8sold01', 'ID8stock1']);
  const history = await f.source.loadFeed();
  assert.equal(history.length, 5);
  const saved = JSON.parse(f.blob.records.get(STATE).text);
  assert.deepEqual(saved.itemSources.ID8auto01, ['autovalorpt']);
  assert.deepEqual(saved.itemSources.ID8stock1, ['samucar']);
});

test('the same ID in both sources is one item and remains available until absent from both', async () => {
  const shared = car('ID8share1');
  const f = fixture({ items: [shared, car('ID8stock1')], seed: [shared, car('ID8stock1')],
    autovalorptItems: [shared, car('ID8auto01')] });
  const first = await acceptReviewed(f.source);
  assert.equal(first.valid, true); assert.equal(first.sourceCount, 3);
  assert.deepEqual(first.sources.map(source => source.count), [2, 2]);
  const originalHash = first.feedHash;
  f.data.items = [car('ID8stock1')];
  assert.equal((await f.source.audit()).reason, 'stock_source_changed');
  const second = await f.source.sync();
  assert.equal(second.valid, true); assert.equal(second.feedHash, originalHash);
  assert.equal(second.outOfStockIds.includes(shared.id), false);
  const state = JSON.parse(f.blob.records.get(STATE).text);
  assert.deepEqual(state.itemSources[shared.id], ['samucar', 'autovalorpt']);
  assert.equal(state.sources[0].ids.includes(shared.id), false);
  assert.equal(state.sources[1].ids.includes(shared.id), true);
  assert.equal((await f.source.audit()).valid, true);
  f.data.autovalorptItems = [car('ID8auto01')];
  const third = await f.source.sync();
  assert.equal(third.valid, true); assert.deepEqual(third.outOfStockIds, [shared.id]);
});

test('the same ID with conflicting data cannot create or replace a snapshot', async () => {
  const f = fixture({ autovalorptItems: [car('ID8stock1', { price: '30000.00 EUR' })] });
  assert.equal((await f.source.sync()).reason, 'source_conflicting_vehicle');
  assert.equal(f.blob.records.size, 0);
  f.data.autovalorptItems = [car('ID8stock1')];
  assert.equal((await f.source.sync()).valid, true);
  const before = f.blob.records.get(STATE).text; const size = f.blob.records.size;
  f.data.autovalorptItems[0].price = '30000.00 EUR';
  assert.equal((await f.source.sync()).reason, 'source_conflicting_vehicle');
  assert.equal(f.blob.records.get(STATE).text, before); assert.equal(f.blob.records.size, size);
});

test('an empty, partial, malformed or timed-out AutoValorPT origin never removes its cars', async () => {
  let timeout = false;
  const f = fixture({ autovalorptItems: [car('ID8auto01'), car('ID8auto02')],
    respond: url => { if (timeout && url === AUTOVALORPT) throw new DOMException('private location', 'TimeoutError'); } });
  const first = await f.source.sync(); assert.equal(first.valid, true);
  const before = f.blob.records.get(STATE).text;
  const writes = f.blob.calls.filter(call => call.method === 'put').length;
  for (const body of [html([]), html([car('ID8auto01')], 2), '<html>Temporary error</html>']) {
    f.data.autovalorptBody = body;
    const result = await f.source.sync();
    assert.equal(result.valid, false); assert.equal(result.sourceId, 'autovalorpt');
    assert.equal(f.blob.records.get(STATE).text, before);
    assert.equal(f.blob.calls.filter(call => call.method === 'put').length, writes);
    assert.equal((await f.source.feed('latest')).fingerprint, first.feedHash);
  }
  f.data.autovalorptBody = undefined; timeout = true;
  const timedOut = await f.source.sync();
  assert.equal(timedOut.reason, 'source_timeout'); assert.equal(timedOut.sourceId, 'autovalorpt');
  assert.equal(JSON.stringify(timedOut).includes('private'), false);
  assert.equal(f.blob.records.get(STATE).text, before);
  assert.equal(f.blob.calls.filter(call => call.method === 'put').length, writes);
});

test('a partial response or a different dealer cannot withdraw an active Samucar listing', async () => {
  let partialResponse;
  const f = fixture({ autovalorptItems: [car('ID8auto01')], respond: url => {
    if (url === URLS.inventory && partialResponse) return new Response(partialResponse, {
      status: 206, headers: { 'content-type': 'text/html', 'content-range': 'bytes 0-900/1500' },
    });
  } });
  const first = await f.source.sync();
  assert.equal(first.valid, true);
  const before = f.blob.records.get(STATE).text;
  const missing = [f.data.items[0]];
  const body = html(missing);
  const next = JSON.parse(body.slice(body.indexOf('>') + 1, body.indexOf('</script>')));
  const page = next.props.pageProps;
  const list = page.urqlState.list;
  const original = JSON.parse(list.data);
  const encoded = () => '<script id="__NEXT_DATA__">' + JSON.stringify(next) + '</script>';
  partialResponse = body;
  assert.equal((await f.source.sync()).reason, 'source_incomplete_inventory');
  partialResponse = undefined;

  for (const extra of [
    { hasNext: true },
    { error: { graphQLErrors: [{ message: 'Load failed' }] } },
    { data: JSON.stringify({ publishedAds: { ...original.publishedAds, pageInfo: { offset: 1 } } }) },
  ]) {
    page.urqlState.list = { ...list, ...extra };
    f.data.body = encoded();
    assert.equal((await f.source.sync()).reason, 'source_incomplete_inventory');
    assert.equal(f.blob.records.get(STATE).text, before);
  }
  page.urqlState.list = list;
  page.subdomain = 'abigailbrito';
  f.data.body = encoded();
  assert.equal((await f.source.sync()).reason, 'source_ambiguous_inventory');
  assert.equal(f.blob.records.get(STATE).text, before);
  page.subdomain = 'spremium';
  f.data.body = encoded();
  const confirmed = await f.source.sync();
  assert.equal(confirmed.valid, true);
  assert.ok(confirmed.outOfStockIds.includes(f.data.items[1].id));
});

test('Samucar review pauses during an unconfirmed primary sell-out and reopens after its verified commit', async () => {
  const f = fixture({autovalorptItems:[car('ID8auto01',{brand:'BMW',sourceTitle:'BMW i3'})]});
  let time = now();
  const options = {env,now:() => time,fetchImpl:f.fetchImpl,storage:f.blob.storage};
  const source = createStockSource(options);
  const review = createSamucarStockCache({...options,stockSource:source,readSource:async () => []});
  function dealerPage(items, subdomain) {
    return html(items).replace('"numberOfActiveAdverts"', '"subdomain":"' + subdomain + '","numberOfActiveAdverts"');
  }
  f.data.body = dealerPage(f.data.items,'spremium');
  f.data.autovalorptBody = dealerPage(f.data.autovalorptItems,'abigailbrito');
  assert.equal((await source.sync({includeNewStock:true})).valid,true);
  f.data.body = dealerPage([],'spremium');
  await assert.rejects(review.reviewElectric(),{code:'source_suspicious_drop'});
  assert.equal((await source.sync()).reason,'source_suspicious_drop');
  time += 11 * 60_000;
  await assert.rejects(review.reviewElectric(),{code:'source_suspicious_drop'});
  const confirmed = await source.sync();
  assert.equal(confirmed.valid,true,confirmed.reason);
  assert.deepEqual((await source.reviewFallbackPrimary()).map(item => item.id),['ID8auto01']);
  assert.deepEqual((await review.reviewElectric()).pending,[]);
});

test('invalid provenance, source identities and source counts fail closed before any inventory request', async () => {
  const f = fixture({ autovalorptItems: [car('ID8auto01')] });
  assert.equal((await acceptReviewed(f.source)).valid, true);
  const original = f.blob.records.get(STATE); const requests = f.calls.length;
  for (const mutate of [
    state => { state.sources[1].url = 'https://attacker.invalid/inventory'; },
    state => { state.sources[1].count = 2; },
    state => { delete state.itemSources.ID8auto01; },
    state => { state.itemSources.ID8auto01 = ['samucar']; },
    state => { state.sources[1].ids = ['ID8stock1']; },
  ]) {
    const state = JSON.parse(original.text); mutate(state);
    f.blob.records.set(STATE, { ...original, text: JSON.stringify(state) });
    assert.equal((await f.source.sync()).reason, 'stock_state_invalid');
    assert.equal(f.calls.length, requests);
  }
});

test('seeds history once, appends new IDs and retains sold cars without reading Sheets again', async () => {
  const f = fixture(); const first = await f.source.sync();
  assert.equal(first.valid, true); assert.equal(first.status, 'source_synced');
  assert.deepEqual(first.outOfStockIds, ['ID8sold01']); assert.equal(first.expectedCount, 2);
  assert.equal(f.calls.filter(call => call.url === URLS.stock).length, 1);
  f.data.items = [car('ID8stock2', { price: '30990.00 EUR' }), car('ID8new003')];
  f.data.seed = []; // A stale/unavailable reporting sheet cannot replace server history.
  const second = await f.source.sync(); assert.equal(second.valid, true);
  assert.deepEqual(second.outOfStockIds, ['ID8sold01', 'ID8stock1']);
  const history = await f.source.loadFeed();
  assert.deepEqual(history.map(item => item.id), ['ID8stock1', 'ID8stock2', 'ID8sold01', 'ID8new003']);
  assert.equal(history[0].availability, 'out of stock'); assert.equal(history[1].price, '30990.00 EUR');
  assert.equal(history.at(-1).availability, 'in stock');
  assert.equal(f.calls.filter(call => call.url === URLS.stock).length, 1);
});

test('immutable CSV has exact hash and reads never fetch or write; older snapshots remain available', async () => {
  const f = fixture(); const first = await f.source.sync();
  const csv = stockFeedCsv(first.items);
  assert.equal(first.feedHash, createHash('sha256').update(csv).digest('hex'));
  assert.equal(first.feedUrl, stockSnapshotUrl(first.feedHash));
  assert.equal(first.snapshotUrl, first.feedUrl);
  const puts = f.blob.calls.filter(call => call.method === 'put').length; const requests = f.calls.length;
  assert.deepEqual(await f.source.feed(first.feedHash), { csv, fingerprint: first.feedHash, count: 2, contentType: 'text/csv; charset=utf-8' });
  assert.equal(f.blob.calls.filter(call => call.method === 'put').length, puts); assert.equal(f.calls.length, requests);
  f.data.items[0].price = '30000.00 EUR'; const second = await f.source.sync();
  assert.equal(second.valid, true); assert.notEqual(second.feedHash, first.feedHash);
  assert.equal((await f.source.feed(first.feedHash)).csv, csv);
  assert.equal(f.blob.records.get(`stock-source/v1/production/snapshots/${first.feedHash}.csv`).text, csv);
  await assert.rejects(() => f.source.feed('../state'), { code: 'stock_snapshot_invalid' });
  await assert.rejects(() => f.source.feed('0'.repeat(64)), { code: 'stock_snapshot_not_found' });
});

test('unchanged sync reuses the verified snapshot instead of issuing a duplicate SDK PUT', async () => {
  const blob = memoryBlob(); let snapshotPuts = 0;
  const storage = { ...blob.storage, async put(path, value, options) {
    if (path.includes('/snapshots/')) {
      snapshotPuts++;
      if (blob.records.has(path)) throw new BlobError('The blob already exists');
    }
    return blob.storage.put(path, value, options);
  } };
  const f = fixture({ blob, storage });
  const first = await f.source.sync(); assert.equal(first.valid, true);
  const path = `stock-source/v1/production/snapshots/${first.feedHash}.csv`;
  const original = blob.records.get(path);
  const second = await f.source.sync();
  assert.equal(second.valid, true); assert.equal(second.feedHash, first.feedHash);
  assert.equal(snapshotPuts, 1); assert.deepEqual(blob.records.get(path), original);
  const states = blob.calls.filter(call => call.method === 'put' && call.path === STATE);
  assert.equal(states.length, 2); assert.equal(states[0].options.allowOverwrite, false);
  assert.equal(states[1].options.allowOverwrite, true); assert.ok(states[1].options.ifMatch);
});

test('a plain SDK BlobError after a concurrent identical snapshot is accepted only after readback', async () => {
  const blob = memoryBlob(); let raced = false;
  const duplicate = new BlobError('The blob already exists');
  assert.equal(duplicate.name, 'Error'); assert.equal(duplicate.status, undefined); assert.equal(duplicate.code, undefined);
  const storage = { ...blob.storage, async put(path, value, options) {
    if (path.includes('/snapshots/')) {
      raced = true; assert.equal(options.allowOverwrite, false); assert.equal(options.ifMatch, undefined);
      // The pre-read saw no object; another writer committed these exact bytes.
      await blob.storage.put(path, value, options);
      throw duplicate;
    }
    return blob.storage.put(path, value, options);
  } };
  const f = fixture({ blob, storage }); const result = await f.source.sync();
  assert.equal(result.valid, true); assert.equal(raced, true);
  const path = `stock-source/v1/production/snapshots/${result.feedHash}.csv`;
  assert.equal(blob.calls.filter(call => call.method === 'get' && call.path === path).length, 2);
  assert.equal(blob.records.get(path).text, stockFeedCsv(result.items));
  assert.equal(JSON.parse(blob.records.get(STATE).text).feedHash, result.feedHash);
});

test('a failed snapshot PUT is never accepted without exact bytes or for unrelated storage errors', async () => {
  for (const mode of ['missing', 'corrupt', 'unrelated', 'forbidden']) {
    const blob = memoryBlob();
    const storage = { ...blob.storage, async put(path, value, options) {
      if (!path.includes('/snapshots/')) return blob.storage.put(path, value, options);
      if (mode !== 'missing') await blob.storage.put(path, mode === 'corrupt' ? value.replace('31990', '29990') : value, options);
      if (mode === 'unrelated') throw new Error('Unrelated storage fault');
      if (mode === 'forbidden') throw new BlobAccessError();
      throw new BlobError('The blob already exists');
    } };
    const f = fixture({ blob, storage }); const result = await f.source.sync();
    assert.equal(result.valid, false, mode);
    assert.equal(result.reason, mode === 'corrupt' ? 'stock_snapshot_invalid' : 'stock_source_unavailable', mode);
    assert.equal(blob.records.has(STATE), false, mode);
    assert.equal(blob.calls.some(call => call.method === 'put' && call.path === STATE), false, mode);
    assert.ok(blob.calls.filter(call => call.method === 'put').every(call => call.options.allowOverwrite === false));
  }
});

test('snapshot pre-read failures and hidden byte changes never become permission to create or overwrite', async () => {
  for (const mode of ['read-error', 'etag-mismatch', 'byte-order-mark']) {
    const f = fixture(); const first = await f.source.sync(); assert.equal(first.valid, true);
    const before = f.blob.records.get(STATE).text;
    const writes = f.blob.calls.filter(call => call.method === 'put').length;
    const path = `stock-source/v1/production/snapshots/${first.feedHash}.csv`;
    const storage = { ...f.blob.storage };
    if (mode === 'read-error') storage.get = async (requested, options) => {
      if (requested === path) throw new Error('Storage unavailable');
      return f.blob.storage.get(requested, options);
    };
    if (mode === 'etag-mismatch') storage.head = async requested => requested === path ? { etag: 'unexpected-version' } : f.blob.storage.head(requested);
    if (mode === 'byte-order-mark') {
      const record = f.blob.records.get(path);
      f.blob.records.set(path, { ...record, text: '\uFEFF' + record.text });
    }
    const retry = fixture({ blob: f.blob, storage });
    const result = await retry.source.sync();
    assert.equal(result.valid, false, mode);
    assert.equal(result.reason, mode === 'byte-order-mark' ? 'stock_snapshot_invalid' : 'stock_source_unavailable', mode);
    assert.equal(f.blob.records.get(STATE).text, before, mode);
    assert.equal(f.blob.calls.filter(call => call.method === 'put').length, writes, mode);
  }
});

test('latest resolves only the committed immutable snapshot and never fetches inventory or writes', async () => {
  const f = fixture();
  await assert.rejects(() => f.source.feed('latest'), { code: 'stock_not_synchronized' });
  assert.equal(f.calls.length, 0); assert.equal(f.blob.records.size, 0);
  const first = await f.source.sync();
  const expected = await f.source.feed(first.feedHash);
  const committed = JSON.parse(f.blob.records.get(STATE).text);
  const writes = f.blob.calls.filter(call => call.method === 'put').length; const requests = f.calls.length;
  f.data.items[0].price = '30000.00 EUR'; // Public reads must not observe an uncommitted inventory change.
  assert.deepEqual(await f.source.feed('latest'), { ...expected, checkedAt: first.checkedAt,
    galleries: committed.galleries, galleryRevision: committed.galleryRevision, fallbackPrimary: committed.selection.fallbackPrimary,
    sourceOrigins: { ID8stock1: ['samucar', 'autovalorpt'], ID8stock2: ['samucar', 'autovalorpt'] } });
  assert.equal(f.blob.calls.filter(call => call.method === 'put').length, writes); assert.equal(f.calls.length, requests);
  const second = await f.source.sync();
  assert.notEqual(second.feedHash, first.feedHash);
  assert.equal((await f.source.feed('latest')).fingerprint, second.feedHash);
  assert.equal((await f.source.feed(first.feedHash)).fingerprint, first.feedHash);
});

test('invalid, partial and empty live inventories cannot write or overwrite state', async () => {
  for (const body of ['<html>Temporarily unavailable</html>', html([car('ID8stock1')], 2), html([])]) {
    const f = fixture(); f.data.body = body;
    assert.equal((await f.source.sync()).valid, false); assert.equal(f.blob.records.size, 0);
    f.data.body = undefined; assert.equal((await f.source.sync()).valid, true);
    const before = f.blob.records.get(STATE).text; const size = f.blob.records.size;
    f.data.body = body; assert.equal((await f.source.sync()).valid, false);
    assert.equal(f.blob.records.get(STATE).text, before); assert.equal(f.blob.records.size, size);
  }
});

test('suspicious drops use both seed active count and previous runtime count, never historical count', async () => {
  const seven = Array.from({ length: 7 }, (_, i) => car(`ID8stock${i}`));
  const seeded = fixture({ items: seven.slice(0, 3), seed: seven });
  assert.equal((await seeded.source.sync()).reason, 'source_suspicious_drop'); assert.equal(seeded.blob.records.size, 0);
  const f = fixture({ items: seven, seed: seven }); assert.equal((await f.source.sync()).valid, true);
  const before = f.blob.records.get(STATE).text;
  f.data.items = seven.slice(0, 3);
  assert.equal((await f.source.sync()).reason, 'source_suspicious_drop'); assert.equal(f.blob.records.get(STATE).text, before);
  const historical = fixture({ seed: [car('ID8stock1'), car('ID8stock2'), ...seven.map((item, i) => car(`ID8sold0${i}`, { availability: 'out of stock' }))] });
  assert.equal((await historical.source.sync()).valid, true);
  assert.equal((await historical.source.sync({ previousExpectedCount: 8 })).reason, 'source_suspicious_drop');
  assert.equal((await historical.source.audit({ previousExpectedCount: '8' })).reason, 'source_invalid_previous_count');
});

test('read-only audit and loadFeed block stale prices, IDs and images without modifying saved snapshot', async () => {
  const f = fixture(); assert.equal((await f.source.audit()).reason, 'stock_not_synchronized');
  assert.equal((await f.source.sync()).valid, true);
  const before = f.blob.records.get(STATE).text; const puts = f.blob.calls.filter(call => call.method === 'put').length;
  assert.equal((await f.source.audit()).valid, true);
  f.data.items[0].price = '29000.00 EUR';
  assert.equal((await f.source.audit()).reason, 'stock_source_changed');
  await assert.rejects(() => f.source.loadFeed(), { code: 'stock_source_changed' });
  assert.equal(f.blob.records.get(STATE).text, before);
  assert.equal(f.blob.calls.filter(call => call.method === 'put').length, puts);
});

test('CAS conflicts fail closed and never replace a newer state', async () => {
  const blob = memoryBlob(); const a = fixture({ blob }); const b = fixture({ blob });
  const results = await Promise.all([a.source.sync(), b.source.sync()]);
  assert.equal(results.filter(result => result.valid).length, 1);
  assert.equal(results.find(result => !result.valid).reason, 'source_sync_conflict');
  const before = blob.records.get(STATE).text;
  const rejectOverwrite = { ...blob.storage, async put(path, value, opts) {
    if (path === STATE && opts.ifMatch) throw Object.assign(new Error('conflict'), { status: 412 });
    return blob.storage.put(path, value, opts);
  } };
  const c = fixture({ blob, storage: rejectOverwrite, items: [car('ID8stock1'), car('ID8stock2'), car('ID8new003')] });
  assert.equal((await c.source.sync()).reason, 'source_sync_conflict');
  assert.equal(blob.records.get(STATE).text, before);
  const statePuts = blob.calls.filter(call => call.method === 'put' && call.path === STATE);
  assert.ok(statePuts.every(call => call.options.allowOverwrite === false || Boolean(call.options.ifMatch)));
});

test('production-only and malformed seeds do not initialize or publish a new baseline', async () => {
  const preview = fixture({ env: { VERCEL_ENV: 'preview' } });
  assert.equal((await preview.source.sync()).reason, 'stock_production_required'); assert.equal(preview.calls.length, 0);
  await assert.rejects(() => preview.source.feed('0'.repeat(64)), { code: 'stock_production_required' });
  for (const seed of [[], [car('ID8stock1', { description: '' })], [car('ID8stock1', { link: car('ID8other0').link })]]) {
    const f = fixture({ seed }); assert.equal((await f.source.sync()).valid, false); assert.equal(f.blob.records.size, 0);
  }
});

test('seed redirects are restricted to Google export and secrets never enter diagnostics', async () => {
  const f = fixture({ respond: url => url === URLS.stock ? new Response('', { status: 302, headers: { location: 'https://attacker.example/export' } }) : null });
  assert.equal((await f.source.sync()).reason, 'feed_redirect_not_allowed');
  assert.ok(f.calls.every(call => [URLS.stock, ...STOCK_INVENTORIES.map(source => source.url), ...f.data.items.map(item => item.link)].includes(call.url)));
  const broken = createStockSource({ env, storage: memoryBlob().storage, now,
    fetchImpl: async () => { throw new Error('bearer-secret-provider-detail'); } });
  const result = await broken.sync(); assert.equal(result.valid, false); assert.equal(JSON.stringify(result).includes('bearer'), false);
});

test('corrupt immutable snapshot and corrupt state fail closed', async () => {
  const f = fixture(); const result = await f.source.sync();
  const path = `stock-source/v1/production/snapshots/${result.feedHash}.csv`;
  const good = f.blob.records.get(path); f.blob.records.set(path, { ...good, text: good.text.replace('31990', '29990') });
  await assert.rejects(() => f.source.feed(result.feedHash), { code: 'stock_snapshot_invalid' });
  assert.equal((await f.source.audit()).reason, 'stock_snapshot_invalid');
  f.blob.records.set(path, good);
  const state = f.blob.records.get(STATE); const parsed = JSON.parse(state.text); parsed.feedHash = '0'.repeat(64);
  f.blob.records.set(STATE, { ...state, text: JSON.stringify(parsed) });
  assert.equal((await f.source.sync()).reason, 'stock_state_invalid');
  parsed.feedHash = result.feedHash; delete parsed.items[0].description;
  f.blob.records.set(STATE, { ...state, text: JSON.stringify(parsed) });
  assert.equal((await f.source.audit()).reason, 'stock_state_invalid');
});

async function publicCatalogue(source) {
  const res = { headers: {}, setHeader(key, value) { this.headers[key] = value; },
    status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  await createCatalogueAppFeed({ source, env, storage: memoryBlob().storage })({ method: 'GET' }, res);
  assert.equal(res.code, 200);
  return res.body;
}

test('complete advert gallery crosses both origins, snapshot, Meta XML and public app without changing originals', async () => {
  const galleryCar = (id, length) => car(id, { photos: Array.from({ length }, (_, i) =>
    `https://ireland.apollo.olxcdn.com/v1/files/${id}${i ? '-photo-' + i : ''}/image`) });
  const first = galleryCar('ID8stock1', 27); const own = galleryCar('ID8auto01', 12);
  const f = fixture({ items: [first], autovalorptItems: [own], seed: [car('ID8stock1')] });
  const result = await acceptReviewed(f.source); assert.equal(result.valid, true);
  const snapshot = await f.source.feed('latest');
  assert.deepEqual(snapshot.galleries[first.id], first.photos);
  assert.deepEqual(snapshot.galleries[own.id], own.photos);
  assert.equal(result.items.find(item => item.id === first.id).additional_image_link.split(',').length, 20);
  const app = await publicCatalogue(f.source);
  assert.deepEqual(app.items.find(item => item.id === first.id).images, first.photos);
  assert.equal(app.items.find(item => item.id === first.id).image, first.photos[0]);
  const xml = stockFeedXml(snapshot.csv);
  assert.equal((xml.match(/<additional_image_link>/g) || []).length, 31);
  assert.match(xml, /<g:image_link>https:\/\/ireland\.apollo\.olxcdn\.com/);
  assert.equal((await f.source.audit()).valid, true);

  // A change beyond the Meta/Instagram limit must still invalidate app caches.
  first.photos[26] = first.photos[26].replace('/image', '-updated/image');
  assert.equal((await f.source.audit()).reason, 'stock_source_changed');
  assert.deepEqual((await publicCatalogue(f.source)).items.find(item => item.id === first.id).images, snapshot.galleries[first.id]);
  const changed = await f.source.sync(); assert.equal(changed.valid, true);
  assert.equal(changed.feedHash, result.feedHash);
  const refreshed = await publicCatalogue(f.source);
  assert.notEqual(refreshed.revision, app.revision);
  assert.deepEqual(refreshed.items.find(item => item.id === first.id).images, first.photos);
});

test('a missing, redirected, foreign or inconsistent advert gallery preserves the last complete catalogue', async () => {
  let bad = null;
  const f = fixture({ respond: url => url === car('ID8stock1').link ? bad : null });
  assert.equal((await f.source.sync()).valid, true);
  const before = f.blob.records.get(STATE).text;
  for (const content of [
    '<html>Unavailable</html>',
    advertHtml(car('ID8other1'), URLS.inventory),
    advertHtml(car('ID8stock1'), 'https://unapproved.standvirtual.com/inventory'),
    advertHtml(car('ID8stock1', { price: '1.00 EUR' }), URLS.inventory),
    advertHtml(car('ID8stock1', { photos: ['https://internal.invalid/private.jpg'] }), URLS.inventory),
  ]) {
    bad = new Response(content, { headers: { 'content-type': 'text/html' } });
    assert.equal((await f.source.sync()).valid, false);
    assert.equal(f.blob.records.get(STATE).text, before);
  }
  bad = new Response('', { status: 302, headers: { location: 'https://unapproved.invalid/gallery' } });
  assert.equal((await f.source.sync()).reason, 'source_gallery_unavailable');
  assert.equal(f.blob.records.get(STATE).text, before);
});

test('version two snapshots migrate galleries without losing sold history or changing legacy snapshot bytes', async () => {
  const f = fixture(); assert.equal((await f.source.sync()).valid, true);
  const original = f.blob.records.get(STATE); const state = JSON.parse(original.text);
  state.version = 2; delete state.selection; delete state.galleries; delete state.galleryRevision;
  state.items.forEach(item => { delete item.additional_image_link; });
  const csv = stockFeedCsv(state.items.filter(item => item.availability === 'in stock'));
  state.feedHash = createHash('sha256').update(csv).digest('hex');
  f.blob.records.set(STATE, { ...original, text: JSON.stringify(state) });
  f.blob.records.set(`stock-source/v1/production/snapshots/${state.feedHash}.csv`, { text: csv, etag: 'v2-snapshot' });
  assert.equal((await f.source.feed('latest')).galleries, undefined);
  assert.equal((await f.source.sync()).valid, true);
  const saved = JSON.parse(f.blob.records.get(STATE).text);
  assert.equal(saved.version, 3);
  assert.deepEqual(saved.items.map(item => item.id), state.items.map(item => item.id));
  assert.equal(saved.items.find(item => item.id === 'ID8sold01').availability, 'out of stock');
  assert.equal((await f.source.feed(state.feedHash)).csv, csv);
});

test('oversized complete galleries cannot write a snapshot or replace the last readable state', async () => {
  const f = fixture();
  assert.equal((await f.source.sync()).valid, true);
  const previousSnapshot = await f.source.feed('latest');
  const recordsBefore = [...f.blob.records].map(([path, record]) => [path, { ...record }]);
  const callsBefore = f.blob.calls.length;
  f.data.items = Array.from({ length: 60 }, (_, index) => {
    const item = car(index < 2 ? `ID8stock${index + 1}` : `ID8large${String(index).padStart(4, '0')}`);
    return { ...item, photos: [item.image_link, ...Array.from({ length: 99 }, (_, photo) =>
      `https://ireland.apollo.olxcdn.com/v1/files/${item.id}-${photo}-${'x'.repeat(900)}/image`)] };
  });
  const galleries = Object.fromEntries(f.data.items.map(item => [item.id, item.photos]));
  assert.ok(Buffer.byteLength(JSON.stringify(galleries)) > 4 * 1024 * 1024);
  const csv = stockFeedCsv(f.data.items.map(item => ({ ...item, additional_image_link: item.photos.slice(1, 21).join(',') })));
  assert.ok(Buffer.byteLength(csv) < 2 * 1024 * 1024, 'the Meta CSV fits while the complete gallery exceeds the state limit');

  const result = await acceptReviewed(f.source);
  assert.equal(result.valid, false);
  assert.equal(result.reason, 'stock_state_too_large');
  assert.equal(f.blob.calls.slice(callsBefore).some(call => call.method === 'put'), false, 'neither snapshot nor state is written');
  assert.deepEqual([...f.blob.records], recordsBefore);
  assert.deepEqual(await f.source.feed('latest'), previousSnapshot, 'the previous catalogue stays readable');
});

test('photo identities accept exactly the original CDN path supported by the web and native galleries', async () => {
  const original = 'https://ireland.apollo.olxcdn.com/v1/files/original-photo/image';
  assert.equal(stockPhotoIdentity(original), original);
  assert.equal(stockPhotoIdentity(`${original};s=960x0;q=80`), original);
  const invalid = [
    'https://ireland.apollo.olxcdn.com/v1/files/folder/nested-file/image',
    'https://ireland.apollo.olxcdn.com/v1/files//image',
    'https://ireland.apollo.olxcdn.com/v1/files/file/image/other/image',
    `${original}?token=private`,
  ];
  for (const url of invalid) {
    assert.equal(stockPhotoIdentity(url), null, url);
    assert.equal(originalPhotoGallery([original, url], original), null, url);
  }

  const f = fixture();
  assert.equal((await f.source.sync()).valid, true);
  const previousState = f.blob.records.get(STATE).text;
  const callsBefore = f.blob.calls.length;
  f.data.items[0].photos = [f.data.items[0].image_link, invalid[0]];
  assert.equal((await f.source.sync()).valid, false);
  assert.equal(f.blob.records.get(STATE).text, previousState);
  assert.equal(f.blob.calls.slice(callsBefore).some(call => call.method === 'put'), false);
});

test('automatic sync holds arrivals, applies the own-account choice and suppresses confirmed social duplicates', async () => {
  const f = fixture(); await f.source.sync();
  const first = car('ID8choose1', { plate: 'AA-11-AA' }); const second = car('ID8choose2', { plate: 'AA11AA' });
  f.data.items.push(first);
  f.data.autovalorptItems = [car('ID8stock1'), car('ID8stock2'), second];
  f.data.items[0].price = '30000.00 EUR'; f.data.autovalorptItems[0].price = '30000.00 EUR';
  const safe = await f.source.sync(); assert.equal(safe.valid, true);
  const preview = await f.source.review();
  assert.equal(preview.approvedCount, 2); assert.equal(preview.sourceCount, 4);
  assert.deepEqual(preview.pending.map(x => x.id), [first.id, second.id]);
  assert.deepEqual(preview.pending[0].duplicateIds, [second.id]);
  assert.equal(safe.items.length, 2); assert.equal(safe.items[0].price, '30000.00 EUR');
  assert.doesNotMatch(stockFeedXml((await f.source.feed('latest')).csv), /ID8choose/);
  assert.equal((await publicCatalogue(f.source)).total, 2);
  const selected = await f.source.decide({ revision: preview.revision, mode: 'choose', selectedIds: [second.id] });
  assert.equal(selected.valid, true);
  const app = await publicCatalogue(f.source);
  assert.deepEqual(app.items.map(row => row.id), ['ID8stock1', second.id, 'ID8stock2']);
  assert.equal(app.items.find(row => row.id === second.id).image, second.image_link);
  const xml = stockFeedXml((await f.source.feed('latest')).csv);
  assert.ok(xml.includes(second.image_link)); assert.ok(!xml.includes(first.id));
  assert.equal((await f.source.decide({ revision: preview.revision, mode: 'all' })).reason, 'stock_selection_stale');
  assert.equal((await f.source.audit()).valid, true);
  assert.equal((await f.source.review()).pending.length, 0);
  assert.equal((await f.source.sync()).expectedCount, 3);
  assert.ok(!(await f.source.loadFeed()).some(item => item.id === first.id && item.availability === 'in stock'));
  f.data.items = f.data.items.filter(item => item.id !== first.id);
  assert.equal((await f.source.sync()).valid, true);
  assert.ok(!(await f.source.loadFeed()).some(item => item.id === first.id && item.availability === 'in stock'));
});

test('an explicit empty selection survives refresh and both destinations serve only the approved set', async () => {
  const f = fixture({ items: [car('ID8choose1')], seed: [car('ID8sold01', { availability: 'out of stock' })] });
  const before = await f.source.review();
  const decision = await f.source.decide({ revision: before.revision, mode: 'choose', selectedIds: [] });
  assert.equal(decision.valid, true); assert.equal(decision.selectionEmpty, true);
  assert.equal((await publicCatalogue(f.source)).total, 0);
  assert.doesNotMatch(stockFeedXml((await f.source.feed('latest')).csv), /<item>/);
  assert.equal((await f.source.sync()).expectedCount, 0);
  assert.equal((await f.source.review()).pending.length, 0);
  assert.equal((await f.source.audit()).selectionEmpty, true);
});

test('a changed batch invalidates approval without advancing either public catalogue', async () => {
  const f = fixture(); await f.source.sync();
  const original = await f.source.feed('latest');
  f.data.autovalorptItems = [car('ID8fresh1')];
  const before = await f.source.review();
  f.data.autovalorptItems.push(car('ID8fresh2'));
  assert.equal((await f.source.decide({ revision: before.revision, mode: 'all' })).reason, 'stock_selection_stale');
  assert.deepEqual(await f.source.feed('latest'), original);
});

async function excludedPeugeotFixture(options = {}) {
  const base = car('ID8stock1');
  const f = fixture({ items: [base], autovalorptItems: [base], seed: [base], ...options });
  assert.equal((await f.source.sync()).valid, true);
  const own = car('ID8Q1n7N', { brand: 'Peugeot', sourceTitle: 'Peugeot e-2008 50 kWh Active Pack',
    sourceYear: 2021, sourceMileage: 119980, price: '17490.00 EUR',
    photos: Array.from({ length: 23 }, (_, i) => `https://ireland.apollo.olxcdn.com/v1/files/ID8Q1n7N${i ? '-photo-' + i : ''}/image`) });
  const alternative = car('ID8Q1qR4', { brand: 'Peugeot', sourceTitle: 'Peugeot e-2008 50 kWh Active Pack',
    sourceYear: 2021, sourceMileage: 120000, price: '17990.00 EUR' });
  const unrelated = car('ID8other1');
  f.data.items.push(alternative, unrelated); f.data.autovalorptItems = [own];
  const record = f.blob.records.get(STATE), state = JSON.parse(record.text);
  // Reproduce the pre-policy production choice: both Peugeot adverts and an
  // unrelated car were excluded; social history already contained them.
  delete state.selection.sourcePolicyVersion;
  delete state.selection.sourcePolicyAppliedAt;
  delete state.selection.sourcePolicyGroups;
  state.selection.ignoredIds = [own.id, alternative.id, unrelated.id];
  state.selection.socialItems = [own, alternative, unrelated];
  f.blob.records.set(STATE, { ...record, text: JSON.stringify(state) });
  return { ...f, own, alternative, unrelated };
}

test('authorized own-account restoration reaches app, Meta and social stock once with its complete original data', async () => {
  const f = await excludedPeugeotFixture();
  const before = await f.source.feed('latest');
  assert.equal((await f.source.audit()).reason, 'stock_source_changed');
  const first = await f.source.sync(); assert.equal(first.valid, true);
  assert.deepEqual(first.items.map(item => item.id), ['ID8Q1n7N', 'ID8stock1']);
  const saved = JSON.parse(f.blob.records.get(STATE).text);
  assert.equal(saved.selection.sourcePolicyVersion, STOCK_SOURCE_POLICY_VERSION);
  assert.ok(Number.isFinite(Date.parse(saved.selection.sourcePolicyAppliedAt)));
  assert.deepEqual(saved.selection.ignoredIds, [f.alternative.id, f.unrelated.id].sort());
  const app = await publicCatalogue(f.source), selected = app.items.find(item => item.id === f.own.id);
  assert.equal(selected.title, f.own.sourceTitle); assert.equal(selected.year, 2021);
  assert.equal(selected.mileage, 119980); assert.equal(selected.price, 17490);
  assert.deepEqual(selected.images, f.own.photos);
  const xml = stockFeedXml((await f.source.feed('latest')).csv);
  assert.match(xml, /17490\.00 EUR/); assert.ok(xml.includes(f.own.id));
  assert.ok(!xml.includes(f.alternative.id)); assert.ok(!xml.includes(f.unrelated.id));
  const social = await f.source.loadFeed();
  assert.ok(social.some(item => item.id === f.own.id && item.availability === 'in stock'));
  assert.ok(social.some(item => item.id === f.alternative.id && item.availability === 'out of stock'));
  assert.ok(social.some(item => item.id === f.unrelated.id && item.availability === 'in stock'));
  assert.equal((await f.source.feed(before.fingerprint)).csv, before.csv);

  // It is the account which wins, even after its price becomes the higher one.
  f.own.price = '21990.00 EUR';
  const repeated = await f.source.sync(); assert.equal(repeated.valid, true);
  assert.equal(repeated.items.find(item => item.id === f.own.id).price, '21990.00 EUR');
  assert.ok(!repeated.items.some(item => item.id === f.alternative.id));
  assert.equal(JSON.parse(f.blob.records.get(STATE).text).selection.sourcePolicyAppliedAt,
    saved.selection.sourcePolicyAppliedAt);
  assert.equal((await f.source.audit()).valid, true);
});

test('a failed gallery or conflicting state write cannot partially apply the own-account restoration', async () => {
  for (const mode of ['gallery', 'conflict']) {
    let breakGallery = false;
    const f = await excludedPeugeotFixture({ respond: url => breakGallery && url.includes('ID8Q1n7N')
      ? new Response('<html>Unavailable</html>', { headers: { 'content-type': 'text/html' } }) : null });
    const prior = f.blob.records.get(STATE).text;
    let source = f.source;
    if (mode === 'gallery') breakGallery = true;
    else source = createStockSource({ env, now, fetchImpl: f.fetchImpl, storage: { ...f.blob.storage,
      async put(path, value, options) {
        if (path === STATE) throw Object.assign(new Error('conflict'), { status: 412 });
        return f.blob.storage.put(path, value, options);
      } } });
    const result = await source.sync();
    assert.equal(result.valid, false, mode);
    assert.equal(f.blob.records.get(STATE).text, prior, mode);
    assert.equal(JSON.parse(prior).selection.sourcePolicyVersion, undefined);
    assert.equal((await f.source.feed('latest')).count, 1);
  }
});

test('explicit full import restores ignored and new active IDs but not sold IDs', async () => {
  const f = fixture();
  assert.equal((await f.source.sync()).valid, true);
  const added = car('ID8new01');
  f.data.items.push(added);
  const review = await f.source.review();
  assert.equal((await f.source.decide({ revision: review.revision, mode: 'choose', selectedIds: [] })).valid, true);
  assert.equal((await f.source.sync()).items.some(item => item.id === added.id), false);
  f.data.items = f.data.items.filter(item => item.id !== 'ID8stock1');
  const full = await f.source.sync({ fullImport: true });
  assert.equal(full.valid, true);
  assert.deepEqual(full.items.map(item => item.id).sort(), ['ID8new01', 'ID8stock2']);
  assert.equal((await f.source.sync()).items.some(item => item.id === added.id), true);
});
test('normal catalogue sync includes new electrified stock and respects an earlier exclusion',async()=>{
  const f=fixture();
  await f.source.sync();
  const omitted=car('ID8omit01',{sourceYear:2017});
  f.data.items.push(omitted);
  const review=await f.source.review();
  assert.equal((await f.source.decide({revision:review.revision,mode:'choose',selectedIds:[]})).valid,true);
  const added=car('ID8fresh1',{sourceYear:2024});
  f.data.items.push(added);
  const result=await f.source.sync({includeNewStock:true});
  assert.equal(result.valid,true);
  assert.ok(result.items.some(item=>item.id===added.id));
  assert.ok(!result.items.some(item=>item.id===omitted.id));
});

const identifiedInventory = (dealer, items) => html(items).replace('"numberOfActiveAdverts"',
  `"subdomain":"${dealer}","numberOfActiveAdverts"`);

test('last AutoValor vehicle can sell without losing healthy Samucar stock or advancing from read-only observations', async () => {
  let time = now();
  const auto = car('ID8auto01');
  const f = fixture({ now: () => time, autovalorptItems: [auto], seed: [car('ID8stock1'), auto] });
  const baseline = await f.source.sync();
  assert.ok(baseline.items.some(item => item.id === auto.id));
  f.data.body = identifiedInventory('spremium', f.data.items);
  f.data.autovalorptBody = identifiedInventory('abigailbrito', []);
  const before = f.blob.records.get(STATE).text;
  assert.equal((await f.source.audit()).reason, 'source_suspicious_drop');
  await assert.rejects(() => f.source.review(), { code: 'source_suspicious_drop' });
  assert.equal(f.blob.records.get(STATE).text, before);
  assert.equal((await f.source.sync()).reason, 'source_suspicious_drop');
  const marked = f.blob.records.get(STATE).text;
  assert.ok(JSON.parse(marked).pendingDrop);
  assert.equal((await f.source.feed('latest')).fingerprint, baseline.feedHash);
  assert.equal((await f.source.sync()).reason, 'source_suspicious_drop');
  time += 9 * 60_000;
  assert.equal((await f.source.sync()).reason, 'source_suspicious_drop');
  assert.equal(f.blob.records.get(STATE).text, marked);
  time += 60_000;
  const recovered = await f.source.sync();
  assert.equal(recovered.valid, true);
  assert.ok(recovered.outOfStockIds.includes(auto.id));
  assert.equal(recovered.sources.find(source => source.id === 'autovalorpt').count, 0);
  assert.equal((await f.source.feed('latest')).count, recovered.sourceCount);
  assert.equal((await f.source.audit()).valid, true);
  assert.equal((await f.source.sync()).valid, true);
});

test('a changed set of remaining adverts resets the evidence; a recovery to healthy stock clears it', async () => {
  let time = now();
  const auto = Array.from({length:5}, (_, i) => car(`ID8auto0${i}`));
  const f = fixture({ now: () => time, autovalorptItems: auto });
  assert.equal((await f.source.sync()).valid, true);
  f.data.body = identifiedInventory('spremium',f.data.items);
  f.data.autovalorptBody = identifiedInventory('abigailbrito',auto.slice(0,1));
  assert.equal((await f.source.sync()).reason, 'source_suspicious_drop');
  time += 11 * 60_000;
  f.data.autovalorptBody = identifiedInventory('abigailbrito',auto.slice(1,2));
  assert.equal((await f.source.sync()).reason, 'source_suspicious_drop');
  const marker = JSON.parse(f.blob.records.get(STATE).text).pendingDrop;
  time += 60_000;
  f.data.autovalorptBody = identifiedInventory('abigailbrito',auto);
  assert.equal((await f.source.sync()).valid, true);
  assert.equal(JSON.parse(f.blob.records.get(STATE).text).pendingDrop, undefined);
  f.data.autovalorptBody = identifiedInventory('abigailbrito',auto.slice(1,2));
  time += 11 * 60_000;
  assert.equal((await f.source.sync()).reason, 'source_suspicious_drop');
  assert.notEqual(JSON.parse(f.blob.records.get(STATE).text).pendingDrop.observedAt,marker.observedAt);
});

test('two empty primary accounts require independent live and previously approved visible secondary stock', async () => {
  let time = now();
  const websiteCar = {id:'421045219',slug:'mercedes-classe-c-045219',active:true,status:'available',fuel:'Híbrido-Gasolina',
    brand:'Mercedes',model:'Classe C',version:'C300e',year:2021,kms:64000,price:33990,photos:['/api/images/migrated/421045219/1.jpg']};
  function secondaryHtml(rows) {
    const row = `5:${JSON.stringify(['$', '$L5', null, { vehicles:rows }])}\n`;
    return `<section id="stock"><strong>${rows.length}</strong> viaturas encontradas</section><script>self.__next_f.push(${JSON.stringify([1,row])})</script>`;
  }
  let website = secondaryHtml([]);
  const approved = parseSamucarStock(secondaryHtml([websiteCar]),2026);
  let saved = { items: [] };
  const f = fixture({ now: () => time, samucar:{ latest: async () => saved },
    respond: url => url === 'https://www.samucar.pt/' ? new Response(website,{headers:{'content-type':'text/html'}}) : null });
  const baseline = await f.source.sync();
  assert.equal(baseline.valid,true);
  f.data.body = identifiedInventory('spremium',[]);
  f.data.autovalorptBody = identifiedInventory('abigailbrito',[]);
  assert.equal((await f.source.sync()).reason,'source_suspicious_drop');
  time += 11 * 60_000;
  assert.equal((await f.source.sync()).reason,'source_empty_inventory');
  saved = { items: approved, checkedAt:new Date(time).toISOString(), revision:"b".repeat(64) };
  assert.equal((await f.source.sync()).reason,'source_empty_inventory');
  assert.equal((await f.source.feed('latest')).fingerprint,baseline.feedHash);
  website = secondaryHtml([websiteCar]);
  const recovered = await f.source.sync();
  assert.equal(recovered.valid,true);
  assert.equal(recovered.sourceCount,0);
  assert.equal((await f.source.feed('latest')).count,0);
  assert.equal((await f.source.audit({previousExpectedIds:baseline.items.map(row => row.id)})).valid,true);
  const feed = createCatalogueAppFeed({env,source:f.source,samucar:{latest:async()=>saved},storage:f.blob.storage,now:()=>time});
  const res = {setHeader(){},status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
  await feed({method:'GET',query:{version:'3'}},res);
  assert.equal(res.code,200);
  assert.deepEqual(res.body.items.map(v=>v.id),approved.map(v=>v.id));
  const whatsapp = createWhatsAppCatalogFeed({env, stockSource:f.source, samucar:{latest:async()=>saved}, storage:f.blob.storage});
  const xml = await whatsapp.xml('latest');
  assert.match(xml,new RegExp(approved[0].id));
  assert.equal((xml.match(/<item>/g) || []).length,1);
});
