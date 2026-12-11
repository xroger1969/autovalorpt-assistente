import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import * as catalogue from '../src/catalogue.ts';
import * as favoriteManagement from '../src/favorite-management.ts';
import type { Snapshot, Vehicle } from '../src/catalogue.ts';

const observedAt = '2026-12-11T10:00:00.000Z';
const sourceAt = '2026-12-11T09:50:00.000Z';
const ownId = 'IDPART001', aliasId = 'IDPART009';
const standId = '00000000-0000-4000-8000-000000000001';
const personId = '00000000-0000-4000-8000-000000000002';
const photoId = '00000000-0000-4000-8000-000000000011';
const incomplete = { status: 503, payload: { error: 'Catálogo completo temporariamente indisponível.' } };

function publicCar(id = ownId, seller: 'own'|'stand'|'particular' = 'own'): Record<string, unknown> {
  return {
    id, title: 'Renault Zoe de teste', make: 'Renault', model: 'Zoe', trim: 'Intens',
    year: 2022, km: 30000, price: 18000, fuelLabel: 'Elétrico', fuelGroup: 'electric',
    description: 'Viatura de teste.\nDados públicos.', location: 'Almada',
    photos: seller === 'own' ? [`/media/viaturas/${id}/abcdef0123456789.webp`]
      : [`/api/fotos-anuncio?anuncio=${id}&foto=${photoId}`],
    contactName: seller === 'own' ? 'AutoValorPT' : 'Anunciante de teste',
    whatsapp: seller === 'own' ? 'https://wa.me/351965637736' : 'https://wa.me/351910000001',
    phone: seller === 'own' ? '' : '+351910000001',
    batteryKwh: 52, rangeKm: 385, technicalSource: 'reviewed', priceNote: null,
    ...(seller === 'own' ? { aliases: [aliasId] } : { source: 'marketplace', sellerType: seller }),
  };
}

const publicPayload = (vehicles: unknown[] = [publicCar()]) => ({ partial: true, updatedAt: sourceAt, vehicles });
const partial = (payload: unknown = publicPayload()) => catalogue.normalizeCatalogueResponses(
  incomplete, { status: 200, payload }, observedAt,
);

const completeCar: Vehicle = {
  id: ownId, seller: 'own', title: 'Renault Zoe de teste', brand: 'Renault', year: 2022,
  mileage: 30000, price: 18000, fuel: 'Elétrico', fuelGroup: 'electric',
  image: `https://eletrigo.pt/media/viaturas/${ownId}/abcdef0123456789.webp`,
  images: [`https://eletrigo.pt/media/viaturas/${ownId}/abcdef0123456789.webp`],
  url: 'https://eletrigo.pt/?viatura=' + ownId, description: 'Viatura de teste.\nDados públicos.',
  contactName: 'AutoValorPT', whatsapp: 'https://wa.me/351965637736', phone: '', location: 'Almada',
  batteryKwh: 52, rangeKm: 385, priceNote: null, aliases: [aliasId],
};
const completePayload = (items: Vehicle[] = [completeCar]) => ({
  ok: true, schema: 'eletrigo-marketplace-v1', updatedAt: observedAt, sourceUpdatedAt: sourceAt,
  revision: 'a'.repeat(64), total: items.length, items,
});

test('only the two explicit public responses admit a partial, memory-only observation', () => {
  const vehicles = [publicCar(personId, 'particular'), publicCar(), publicCar(standId, 'stand')];
  vehicles[1].privateField = 'must never enter the native snapshot';
  const snapshot = partial(publicPayload(vehicles));
  assert.equal(snapshot.partial, true);
  assert.equal(snapshot.schema, 'eletrigo-marketplace-v1');
  assert.equal(snapshot.updatedAt, observedAt);
  assert.equal(snapshot.sourceUpdatedAt, sourceAt);
  assert.equal(snapshot.revision, 'partial:' + observedAt);
  assert.deepEqual(snapshot.items.map(car => car.id), [personId, ownId, standId], 'preserve the public subset and order');
  assert.deepEqual(snapshot.items.map(car => car.seller), ['particular', 'own', 'stand']);
  assert.deepEqual(snapshot.items[1], { ...completeCar, model: 'Zoe', trim: 'Intens', technicalSource: 'reviewed' });
  assert.equal(snapshot.items[0].images[0], `https://eletrigo.pt/api/fotos-anuncio?anuncio=${personId}&foto=${photoId}`);
  assert.doesNotMatch(JSON.stringify(snapshot), /privateField|must never/);
  assert.equal(catalogue.isSnapshotStale(snapshot, Date.parse(observedAt)), true, 'a fresh subset never confirms complete stock');
  assert.equal(catalogue.listingContactUrl(snapshot.items[0], !catalogue.isSnapshotStale(snapshot)), snapshot.items[0].url);
  assert.throws(() => catalogue.normalizeInventory({ ...snapshot, ok: true, total: snapshot.items.length }));
  assert.throws(() => catalogue.normalizeInventory({ ...snapshot, ok: true, total: snapshot.items.length, revision: 'a'.repeat(64) }));
  assert.throws(() => catalogue.mergePortalCatalogueDetails(snapshot, { ...publicPayload(vehicles), partial: false }));
});

test('normal complete responses still require the matching complete public catalogue', () => {
  const app = { status: 200, payload: completePayload() };
  const portal = { status: 200, payload: { vehicles: [publicCar()], updatedAt: sourceAt } };
  const snapshot = catalogue.normalizeCatalogueResponses(app, portal, observedAt);
  assert.equal(snapshot.partial, undefined);
  assert.equal(snapshot.revision, 'a'.repeat(64));
  assert.equal(catalogue.isSnapshotStale(snapshot, Date.parse(observedAt)), false);
  assert.equal(snapshot.items[0].model, 'Zoe');
  assert.throws(() => catalogue.normalizeCatalogueResponses(app, { ...portal, payload: publicPayload() }));
  assert.throws(() => catalogue.normalizeCatalogueResponses(incomplete, portal));
  assert.throws(() => catalogue.normalizeCatalogueResponses({ status: 200, payload: { ...completePayload(), partial: true } }, { status: 200, payload: publicPayload() }));
});

test('authentication, generic errors, invalid bodies and ambiguous status pairs cannot use the fallback', () => {
  for (const status of [0, 204, 301, 400, 401, 403, 404, 408, 429, 500, 502, 504]) {
    assert.throws(() => catalogue.normalizeCatalogueResponses({ ...incomplete, status }, { status: 200, payload: publicPayload() }), `app HTTP ${status}`);
    assert.throws(() => catalogue.normalizeCatalogueResponses(incomplete, { status, payload: publicPayload() }), `public HTTP ${status}`);
  }
  assert.throws(() => catalogue.normalizeCatalogueResponses(incomplete, { status: 503, payload: publicPayload() }));
  for (const payload of [null, [], '', '<html>Unavailable</html>', {}, { error: 'Unavailable' },
    { ...incomplete.payload, detail: 'a different contract' }, { error: incomplete.payload.error + ' ' }]) {
    assert.throws(() => catalogue.normalizeCatalogueResponses({ status: 503, payload }, { status: 200, payload: publicPayload() }));
  }
  for (const payload of [null, [], {}, { ...publicPayload(), partial: false }, { ...publicPayload(), partial: 1 },
    { ...publicPayload(), partial: 'true' }, { ...publicPayload(), partial: undefined }, publicPayload([]),
    { ...publicPayload(), updatedAt: 'invalid' }, { ...publicPayload(), updatedAt: undefined }, publicPayload(Array(2001).fill(publicCar()))]) {
    assert.throws(() => partial(payload));
  }
});

test('an invalid row rejects the entire subset instead of dropping or relabelling a listing', () => {
  const rows: Array<[string, Record<string, unknown>]> = [
    ['invalid ID', { id: '../admin' }], ['foreign UUID assigned to own stock', { id: personId }],
    ['unknown source', { source: 'another-feed' }], ['nullable source', { source: null }],
    ['stand identity on a stock ID', { source: 'marketplace', sellerType: 'stand' }],
    ['conflicting seller type', { sellerType: 'particular' }], ['zero price', { price: 0 }],
    ['invalid price', { price: '18000' }], ['combustion vehicle', { fuelLabel: 'Gasóleo', fuelGroup: 'diesel' }],
    ['invalid title', { title: null }], ['invalid make', { make: '' }], ['invalid year', { year: 2022.5 }],
    ['invalid mileage', { km: -1 }], ['invalid battery', { batteryKwh: 0 }], ['invalid range', { rangeKm: 2001 }],
    ['invalid phone', { phone: 'tel:+351910000001' }], ['unconfirmed WhatsApp', { whatsapp: 'https://wa.me/351910000001?text=changed' }],
    ['non-public image', { photos: ['https://private.invalid/photo.jpg'] }],
    ['photo for another listing', { photos: ['/media/viaturas/IDPART002/abcdef0123456789.webp'] }],
    ['photo credentials', { photos: ['https://user:secret@eletrigo.pt/media/viaturas/' + ownId + '/abcdef0123456789.webp'] }],
    ['photo token', { photos: ['/media/viaturas/' + ownId + '/abcdef0123456789.webp?token=secret'] }],
    ['too many photos', { photos: Array(101).fill('/media/viaturas/' + ownId + '/abcdef0123456789.webp') }],
    ['invalid alias', { aliases: [personId] }], ['self alias', { aliases: [ownId] }], ['invalid photos type', { photos: null }],
  ];
  for (const [label, patch] of rows) {
    assert.throws(() => partial(publicPayload([publicCar(standId, 'stand'), { ...publicCar(), ...patch }])), label);
  }
  for (const patch of [{ sellerType: 'own' }, { sellerType: 'invalid' }, { source: undefined }, { aliases: [aliasId] },
    { photos: [`/api/fotos-anuncio?anuncio=${personId}&foto=${photoId}`] },
    { photos: [`/api/fotos-anuncio?anuncio=${standId}&foto=${photoId}&token=secret`] }]) {
    assert.throws(() => partial(publicPayload([{ ...publicCar(standId, 'stand'), ...patch }])));
  }
  assert.throws(() => partial(publicPayload([publicCar(), publicCar()])));
  assert.throws(() => partial(publicPayload([publicCar(), { ...publicCar(aliasId), aliases: [] }])));
});

test('missing optional public details remain unknown and canonical reviewed stock photos remain usable', () => {
  const sparse = publicCar(standId, 'stand');
  for (const key of ['year', 'km', 'description', 'model', 'trim', 'technicalSource', 'contactName', 'whatsapp', 'phone', 'location', 'batteryKwh', 'rangeKm', 'priceNote']) delete sparse[key];
  sparse.photos = [];
  const snapshot = partial({ ...publicPayload([sparse]), updatedAt: null });
  assert.equal(snapshot.sourceUpdatedAt, null);
  assert.equal(snapshot.items[0].year, null);
  assert.equal(snapshot.items[0].mileage, null);
  assert.equal(snapshot.items[0].batteryKwh, null);
  assert.equal(snapshot.items[0].rangeKm, null);
  assert.equal(snapshot.items[0].phone, '');
  assert.equal(snapshot.items[0].image, '');
  assert.deepEqual(snapshot.items[0].images, []);
  const photo = `https://autovalorpt-assistente.vercel.app/api/stock?integration=stock-edit-image&id=${ownId}&photo=${'b'.repeat(64)}`;
  assert.deepEqual(partial(publicPayload([{ ...publicCar(), photos: [photo] }])).items[0].images, [photo]);
  assert.throws(() => partial(publicPayload([{ ...publicCar(), photos: [photo.replace(ownId, aliasId)] }])));
});

// Execute the actual storage module. Only native storage/react imports are adapted;
// the production validators and serial write queue run unchanged, without any disk or network write.
const storageCode = ts.transpileModule(readFileSync(new URL('../src/storage.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;

function memoryStorage() {
  const entries = new Map<string, string>(), writes: Array<{ key: string; value: string }> = [];
  const storage = {
    getItem: async (key: string) => entries.get(key) ?? null,
    setItem: async (key: string, value: string) => { writes.push({ key, value }); entries.set(key, value); },
  };
  const module = { exports: {} };
  const require = (name: string) => {
    if (name === '@react-native-async-storage/async-storage') return { __esModule: true, default: storage };
    if (name === 'react') return {};
    if (name === './catalogue') return catalogue;
    if (name === './favorite-management') return favoriteManagement;
    throw new Error('Unexpected storage dependency: ' + name);
  };
  new Script(storageCode, { filename: 'storage-under-test.cjs' }).runInNewContext({ module, exports: module.exports, require, JSON });
  return { entries, writes, api: module.exports as Pick<typeof import('../src/storage.ts'), 'readCachedCatalogue'|'saveCachedCatalogue'> };
}

test('a partial refresh cannot overwrite the durable complete catalogue or queue a preference write', async () => {
  const { entries, writes, api } = memoryStorage();
  const complete = catalogue.normalizeInventory(completePayload());
  assert.equal(await api.saveCachedCatalogue(complete, observedAt), true);
  const before = [...entries.entries()];
  const preferencesKey = 'autovalor.native.catalogue.preferences.v1';
  const preferences = JSON.stringify({ version: 1, favorites: [ownId, standId], comparisonIds: [ownId, standId] });
  entries.set(preferencesKey, preferences);
  assert.equal(await api.saveCachedCatalogue(partial(), observedAt), false);
  assert.equal(writes.length, 1, 'no partial snapshot or preferences were written');
  assert.equal(entries.get(before[0][0]), before[0][1]);
  assert.equal(entries.get(preferencesKey), preferences);
  assert.deepEqual((await api.readCachedCatalogue())?.snapshot, complete);
});

test('a previously persisted partial cannot masquerade as complete, even with a valid-looking revision', async () => {
  const { entries, writes, api } = memoryStorage();
  const complete = catalogue.normalizeInventory(completePayload());
  await api.saveCachedCatalogue(complete, observedAt);
  const key = writes[0].key;
  entries.set(key, JSON.stringify({ version: 1, lastChecked: observedAt,
    snapshot: { ...complete, partial: true } }));
  assert.equal(await api.readCachedCatalogue(), null);
  assert.equal(writes.length, 1);
  const next: Snapshot = { ...complete, revision: 'b'.repeat(64), updatedAt: '2026-12-11T10:01:00.000Z' };
  const saved = api.saveCachedCatalogue(next, next.updatedAt);
  assert.equal(await api.saveCachedCatalogue(partial(), next.updatedAt), false);
  assert.equal(await saved, true);
  assert.deepEqual((await api.readCachedCatalogue())?.snapshot, next);
  assert.equal(writes.length, 2);
});
