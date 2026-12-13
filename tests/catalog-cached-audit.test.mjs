import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createPreparedCatalogSource } from '../lib/catalog-photo-source.js';
import { createStockSource, stockFeedCsv, stockFeedRow } from '../lib/stock-source.js';
import { createSamucarStockCache } from '../lib/samucar-stock-cache.js';
import { createStockOwnerEdits, STOCK_OWNER_EDITS_PATH } from '../lib/stock-owner-edits.js';
import { createWhatsAppCatalogFeed } from '../lib/whatsapp-catalog-feed.js';
import { catalogueCandidates } from '../lib/catalogue-app-feed.js';
import { META_CATALOG_SOURCE_URLS } from '../lib/meta-catalog-source.js';
import { STOCK_INVENTORIES } from '../lib/stock-inventories.js';
import { whatsappPhotoUrl } from '../lib/whatsapp-catalog-photo-url.js';
import { memoryBlob } from './helpers/memory-blob.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const statePath = 'stock-source/v1/production/state.json';
const samucarPath = 'samucar-stock/v1/production/latest.json';
const checkedAt = '2026-12-11T18:12:03.000Z';
const env = { VERCEL_ENV: 'production' };
const now = () => Date.parse('2026-12-12T12:07:42.000Z');
const ownId = 'ID8Q1uYP';
const otherId = 'ID8Qcach2';
const photos = ['https://ireland.apollo.olxcdn.com/v1/files/cached-cover/image',
  'https://ireland.apollo.olxcdn.com/v1/files/cached-side/image'];
const own = stockFeedRow({ id: ownId, title: 'Renault Zoe (c/ Bateria) Intens 50', brand: 'Renault',
  year: 2020, mileage: 139000, fuel: 'Elétrico', price: '13990.00 EUR',
  link: `https://www.standvirtual.com/carros/anuncio/renault-zoe-${ownId}.html`,
  image: photos[0], photos, batteryKwh: 52, advertisedRangeKm: 395 });
const other = stockFeedRow({ id: otherId, title: 'BMW X1 xDrive25e', brand: 'BMW',
  year: 2021, mileage: 68000, fuel: 'Híbrido Plug-In', price: '22990.00 EUR',
  link: `https://www.standvirtual.com/carros/anuncio/bmw-x1-${otherId}.html`,
  image: 'https://ireland.apollo.olxcdn.com/v1/files/cached-bmw/image',
  photos: ['https://ireland.apollo.olxcdn.com/v1/files/cached-bmw/image'] });
const hybrid = { id: 'SAM' + 'a'.repeat(32), title: 'Toyota Corolla Hybrid', brand: 'Toyota',
  year: 2022, mileage: 44000, price: 22990, fuel: 'Híbrido-Gasolina',
  image: 'https://www.samucar.pt/api/images/migrated/123456/0.jpg',
  images: ['https://www.samucar.pt/api/images/migrated/123456/0.jpg',
    'https://www.samucar.pt/api/images/migrated/123456/1.jpg'],
  url: 'https://www.samucar.pt/viaturas/toyota-corolla-aaaaaa' };

function fixture() {
  const blob = memoryBlob(); const external = []; const reads = [];
  const forbidden = name => async () => { external.push(name); throw new Error(`unexpected_${name}`); };
  const rows = [own, other].sort((a, b) => a.id.localeCompare(b.id));
  const galleries = { [ownId]: photos, [otherId]: [other.image_link] };
  const csv = stockFeedCsv(rows); const fingerprint = hash(csv);
  const sourceOrigins = { [ownId]: ['autovalorpt'], [otherId]: ['samucar'] };
  const sources = STOCK_INVENTORIES.map(source => ({ ...source, count: 1,
    ids: [source.id === 'autovalorpt' ? ownId : otherId] }));
  const state = { version: 3, seedUrl: META_CATALOG_SOURCE_URLS.stock,
    initializedAt: checkedAt, checkedAt, sourceCount: rows.length, feedHash: fingerprint,
    items: rows, sources, itemSources: sourceOrigins, galleries,
    galleryRevision: hash(JSON.stringify(Object.entries(galleries).sort(([a], [b]) => a.localeCompare(b)))) };
  const snapshotPath = `stock-source/v1/production/snapshots/${fingerprint}.csv`;
  blob.records.set(statePath, { text: JSON.stringify(state), etag: 'stock-state' });
  blob.records.set(snapshotPath, { text: csv, etag: 'stock-snapshot' });
  blob.records.set(samucarPath, { text: JSON.stringify({ version: 1, checkedAt,
    revision: hash(JSON.stringify([hybrid])), items: [hybrid] }), etag: 'samucar-snapshot' });
  const options = { env, now, storage: blob.storage, fetchImpl: forbidden('network'),
    readSource: forbidden('samucar_inventory'), preparePhoto: forbidden('photo_processing') };
  const storedSource = createStockSource(options);
  const stockSource = { ...storedSource, audit: forbidden('stock_audit'), sync: forbidden('stock_sync'),
    feed: async key => { reads.push(['stock', key]); return storedSource.feed(key); } };
  const savedSamucar = createSamucarStockCache(options);
  const samucar = { latest: async () => { reads.push(['samucar']); return savedSamucar.latest(); },
    refresh: forbidden('samucar_refresh') };
  const edits = createStockOwnerEdits(options);
  const ownerEdits = { ...edits, project: async (...args) => { reads.push(['owner_edits']); return edits.project(...args); },
    reconcile: forbidden('owner_reconcile'), restoreAllAvailability: forbidden('owner_restore') };
  const prepared = createPreparedCatalogSource({ ...options, stockSource, samucar, ownerEdits });
  const candidates = catalogueCandidates(rows, [hybrid], galleries);
  const context = { galleries, sourceOrigins, checkedAt };
  async function save(id, changes) {
    const review = await edits.review(candidates, context);
    await edits.save(candidates, { action: 'save', id, revision: review.revision, changes }, context);
  }
  return { blob, external, reads, options, stockSource, samucar, ownerEdits, prepared, rows,
    state, snapshotPath, context, candidates, save, forbidden };
}

test('cached monitoring rebuilds the exact WhatsApp expectations from saved stock, supplier and owner edits without source or photo requests', async t => {
  const f = fixture();
  t.mock.method(globalThis, 'fetch', f.forbidden('global_fetch'));
  const manual = 'Renault Zoe (c/ Bateria) Intens 50. Elétrico. 2020. 139 000 km.\nGarantia';
  await f.save(ownId, { description: manual, price: 12990, images: [photos[1], photos[0]] });
  const ownerBefore = f.blob.records.get(STOCK_OWNER_EDITS_PATH).text;
  const sourceBefore = f.blob.records.get(statePath).text;
  f.blob.calls.length = 0;

  const result = await f.prepared.auditCached();
  assert.equal(result.valid, true);
  assert.equal(result.comparisonBasis, 'saved_snapshot');
  assert.equal(result.checkedAt, checkedAt, 'the old source check is not relabelled as fresh');
  assert.equal(result.sourceCount, 3);
  assert.equal(result.expectedCount, 3);
  assert.deepEqual(f.reads, [['stock', 'latest'], ['samucar'], ['owner_edits']]);
  assert.deepEqual(f.external, []);
  const zoe = result.items.find(item => item.id === ownId);
  assert.equal(zoe.price, '12990.00 EUR');
  assert.equal(zoe.description, `${manual}\n\nDados anunciados da viatura:\nBateria: 52 kWh. Autonomia anunciada: até 395 km (ciclo não indicado).`);
  assert.equal(result.expectedImages[ownId], whatsappPhotoUrl(ownId, photos[1]));
  assert.deepEqual(result.expectedAdditionalImages[ownId], [whatsappPhotoUrl(ownId, photos[0])]);
  assert.deepEqual(result.expectedAdditionalImages[hybrid.id], [whatsappPhotoUrl(hybrid.id, hybrid.images[1])]);
  assert.deepEqual(result.expectedText[ownId], { name: zoe.title, description: zoe.description });
  assert.equal(result.vehicles.find(item => item.id === ownId).description, manual);
  assert.equal(f.blob.records.get(STOCK_OWNER_EDITS_PATH).text, ownerBefore);
  assert.equal(f.blob.records.get(statePath).text, sourceBefore);
  const writes = f.blob.calls.filter(call => call.method === 'put');
  assert.equal(writes.length, 1);
  assert.match(writes[0].path, /^whatsapp-catalog\/v1\/production\/snapshots\/[a-f0-9]{64}\.xml$/);

  const ordinaryFeed = createWhatsAppCatalogFeed({ ...f.options,
    stockSource: f.stockSource, samucar: f.samucar, ownerEdits: f.ownerEdits });
  const ordinary = await ordinaryFeed.snapshot(f.rows, f.context);
  for (const field of ['items', 'vehicles', 'expectedImages', 'expectedAdditionalImages', 'expectedText',
    'textRevision', 'feedHash', 'feedUrl']) assert.deepEqual(result[field], ordinary[field], field);
  assert.equal(result.snapshotUrl, ordinary.feedUrl);
  assert.equal(f.blob.calls.filter(call => call.method === 'put').length, 1, 'reusing identical expectations is immutable');
  assert.deepEqual(f.external, []);
});

test('cached monitoring verifies the fallback against the same primary snapshot and keeps comparison data private', async () => {
  const f = fixture();
  const primary = f.candidates.filter(vehicle => vehicle.id.startsWith('ID')).map(vehicle => ({
    id: vehicle.id, title: vehicle.title, brand: vehicle.brand, fuel: vehicle.fuel, year: vehicle.year,
    mileage: vehicle.mileage, price: vehicle.price, url: vehicle.url, sources: f.context.sourceOrigins[vehicle.id],
  }));
  const stockSource = { feed: async key => ({ ...await f.stockSource.feed(key), fallbackPrimary: primary }) };
  const samucar = { latest: async context => {
    assert.equal(context.fallbackPrimary, primary);
    return f.samucar.latest(context);
  } };
  const check = createPreparedCatalogSource({ ...f.options, stockSource, samucar, ownerEdits: f.ownerEdits });
  const result = await check.auditCached();
  assert.equal(result.valid, true);
  assert.equal(Object.hasOwn(result, 'fallbackPrimary'), false);
});

test('cached monitoring blocks missing or corrupt saved inputs instead of refreshing portals or inventing an empty catalogue', async () => {
  const scenarios = [
    ['missing stock state', f => f.blob.records.delete(statePath), 'stock_not_synchronized'],
    ['missing CSV', f => f.blob.records.delete(f.snapshotPath), 'stock_snapshot_not_found'],
    ['altered CSV', f => { f.blob.records.get(f.snapshotPath).text += 'corrupt'; }, 'stock_snapshot_invalid'],
    ['invalid gallery', f => { f.state.galleryRevision = 'f'.repeat(64); }, 'stock_gallery_invalid'],
    ['invalid date', f => { f.state.checkedAt = 'not-a-date'; }, 'stock_state_invalid'],
    ['legacy snapshot without complete photos', f => { f.state.version = 2; delete f.state.galleries; delete f.state.galleryRevision; }, 'stock_snapshot_invalid'],
    ['missing Samucar', f => f.blob.records.delete(samucarPath), 'samucar_snapshot_unavailable'],
    ['invalid Samucar', f => { f.blob.records.get(samucarPath).text = '{invalid'; }, 'samucar_snapshot_unavailable'],
    ['invalid owner overrides', f => f.blob.records.set(STOCK_OWNER_EDITS_PATH,
      { text: '{invalid', etag: 'broken-edits' }), 'stock_edit_state_invalid'],
  ];
  for (const [name, corrupt, reason] of scenarios) {
    const f = fixture();
    corrupt(f);
    if (f.blob.records.has(statePath)) f.blob.records.get(statePath).text = JSON.stringify(f.state);
    const result = await f.prepared.auditCached();
    assert.equal(result.valid, false, name);
    assert.equal(result.reason, reason, name);
    assert.equal(result.comparisonBasis, 'saved_snapshot', name);
    assert.equal(result.items, undefined, name);
    assert.equal(result.feedUrl, undefined, name);
    assert.deepEqual(f.external, [], name);
    assert.equal(f.blob.calls.some(call => call.method === 'put'), false, name);
  }
});

test('cached monitoring honours a deliberately hidden selection without restoring cars or discarding supplier context', async () => {
  const f = fixture();
  for (const item of f.candidates) await f.save(item.id, { availability: 'hidden' });
  const before = f.blob.records.get(STOCK_OWNER_EDITS_PATH).text;
  const result = await f.prepared.auditCached();
  assert.equal(result.valid, true);
  assert.equal(result.selectionEmpty, true);
  assert.equal(result.expectedCount, 0);
  assert.deepEqual(result.items, []);
  assert.deepEqual(result.expectedText, {});
  assert.equal(result.checkedAt, checkedAt);
  assert.equal(f.blob.records.get(STOCK_OWNER_EDITS_PATH).text, before);
  assert.deepEqual(f.external, []);
});
