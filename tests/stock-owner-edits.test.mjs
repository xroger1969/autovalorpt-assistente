import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { createStockOwnerEdits, stockOwnerIdentity, STOCK_OWNER_EDITS_PATH } from '../lib/stock-owner-edits.js';
import { stockEditPhotoUrl, parseStockEditPhotoUrl } from '../lib/stock-edit-photo-url.js';
import { createStockEditHandler, createStockEditImageHandler, createStockEditCatalogue } from '../lib/stock-edit-handler.js';
import { catalogueCandidates, createCatalogueAppFeed } from '../lib/catalogue-app-feed.js';
import { createWhatsAppCatalogFeed } from '../lib/whatsapp-catalog-feed.js';
import { whatsappPhotoUrl } from '../lib/whatsapp-catalog-photo-url.js';
import { createManualStoryCatalogue } from '../lib/manual-story-catalogue.js';
import { stockFeedRow, stockFeedCsv } from '../lib/stock-source.js';
import { memoryBlob } from './helpers/memory-blob.mjs';
import { possibleDuplicateGroups } from '../stock-edit-model.js';
import stockRoute from '../api/stock.js';

const origin = 'https://autovalorpt-assistente.vercel.app';
const env = { VERCEL_ENV: 'production' };
const now = () => Date.parse('2026-12-04T20:00:00.000Z');
const own = { id: 'ID8Qedit01', title: 'Peugeot e-2008 Active Pack', brand: 'Peugeot', year: 2021,
  mileage: 119980, price: 17490, fuel: 'Elétrico', image: 'https://ireland.apollo.olxcdn.com/v1/files/edit-cover/image',
  images: ['https://ireland.apollo.olxcdn.com/v1/files/edit-cover/image', 'https://ireland.apollo.olxcdn.com/v1/files/edit-side/image'],
  url: 'https://www.standvirtual.com/carros/anuncio/peugeot-e2008-ID8Qedit01.html' };
const supplier = { id: 'SAM' + 'a'.repeat(32), title: 'Toyota Corolla Hybrid', brand: 'Toyota', year: 2022,
  mileage: 44000, price: 22990, fuel: 'Híbrido-Gasolina', image: 'https://www.samucar.pt/api/images/migrated/123456/0.jpg',
  images: ['https://www.samucar.pt/api/images/migrated/123456/0.jpg'], url: 'https://www.samucar.pt/viaturas/toyota-corolla-aaaaaa' };
const context = { sourceOrigins: { [own.id]: ['autovalorpt'] } };
function fixture() {
  const blob = memoryBlob(); const vehicles = structuredClone([own, supplier]);
  const options = { env, now, storage: blob.storage };
  return { blob, vehicles, options, edits: createStockOwnerEdits(options) };
}
const command = (id, revision, changes) => ({ action: 'save', id, revision, changes });
function response() {
  return { headers: {}, code: 200, setHeader(key, value) { this.headers[key] = value; },
    status(code) { this.code = code; return this; }, json(value) { this.body = value; return this; },
    send(value) { this.body = value; return this; }, end() { this.ended = true; return this; } };
}
async function call(handler, options = {}) {
  const res = response(); await handler({ method: 'GET', headers: {}, query: {}, ...options }, res); return res;
}
const headers = { origin, host: new URL(origin).host };

test('persistent overrides use the exact source identity, preserve source data and both ID/SAM namespaces', async () => {
  const f = fixture(); const original = JSON.stringify(f.vehicles);
  const review = await f.edits.review(f.vehicles, context);
  assert.deepEqual(review.items[0].overrides, {});
  assert.equal(review.items[0].effective.availability, 'available');
  const saved = await f.edits.save(f.vehicles, command(own.id, review.revision, { price: 16990.5, mileage: 120100,
    description: 'Viatura revista.\nGarantia incluída.', images: [...own.images].reverse() }), context);
  const persisted = createStockOwnerEdits(f.options);
  let projected = await persisted.project(f.vehicles, context);
  assert.equal(projected.items[0].price, 16990.5);
  assert.equal(projected.items[0].mileage, 120100);
  assert.equal(projected.items[0].description, 'Viatura revista.\nGarantia incluída.');
  assert.equal(projected.items[0].image, own.images[1]);
  assert.deepEqual(projected.items[0].ownerEdits.fields, ['price', 'mileage', 'description', 'images']);
  assert.equal(projected.items[0].ownerEdits.identityDigest, stockOwnerIdentity(own));
  assert.equal(JSON.stringify(f.vehicles), original, 'immutable source facts were not edited');
  assert.doesNotMatch(JSON.stringify(projected), /autovalorpt-standvirtual|uploads|stock-owner-edits\/v1\/production/);
  await f.edits.save(f.vehicles, command(supplier.id, saved.revision, { price: 21990, mileage: 45000 }), context);
  projected = await persisted.project(f.vehicles, context);
  assert.equal(projected.items[1].price, 21990);
  assert.equal(projected.items[1].mileage, 45000);
  const refreshed = f.vehicles.map(vehicle => ({ ...vehicle, price: vehicle.price + 500, mileage: vehicle.mileage + 100 }));
  await persisted.reconcile(refreshed, context);
  assert.equal((await persisted.project(refreshed, context)).items[0].price, 16990.5, 'ordinary sync preserves owner price');
  assert.equal((await persisted.project(refreshed, context)).items[0].mileage, 120100);
  assert.equal((await persisted.project(refreshed, { sourceOrigins: { [own.id]: ['samucar'] } })).items[0].price, refreshed[0].price,
    'moving the advert to a different source account cannot inherit its correction');
  const changedIdentity = [{ ...own, title: 'Another vehicle' }, supplier];
  assert.equal((await persisted.project(changedIdentity, context)).items[0].price, own.price);
});

test('display titles survive imports by source identity, and reset independently of other edits', async () => {
  const f = fixture();
  const original = await f.edits.review(f.vehicles, context);
  const title = 'Peugeot e-2008 Elétrico';
  const saved = await f.edits.save(f.vehicles, command(own.id, original.revision,
    { title: '  Peugeot   e-2008 Ele\u0301trico  ', mileage: 120000 }), context);
  assert.equal(saved.items[0].effective.title, title);
  assert.equal(saved.items[0].source.title, own.title);
  const fresh = [{ ...own, price: 15000 }, supplier];
  await f.edits.reconcile(fresh, context);
  await f.edits.restoreAllAvailability();
  const projected = await f.edits.project(fresh, context);
  const [car] = projected.items;
  assert.equal(car.title, title);
  assert.equal(car.price, 15000);
  assert.equal(car.ownerEdits.sourceTitle, own.title);
  assert.equal(car.ownerEdits.identityDigest, stockOwnerIdentity(own));
  assert.deepEqual(car.ownerEdits.fields, ['title','mileage']);
  const changed = await f.edits.project([{ ...own, title: 'Outro anúncio' }], context);
  assert.equal(changed.items[0].title, 'Outro anúncio');
  const latest = await f.edits.review(fresh, context);
  await f.edits.save(fresh, command(own.id, latest.revision, {title:null}), context);
  const reset = await f.edits.project(fresh, context);
  assert.notEqual(reset.revision, projected.revision);
  assert.equal(reset.items[0].title, own.title);
  assert.equal(reset.items[0].mileage, 120000);
  assert.equal(Object.hasOwn(reset.items[0].ownerEdits, 'sourceTitle'), false);
});

test('manual hiding is reversible while source removal prunes its binding and never resurrects edits', async () => {
  const f = fixture(); const first = await f.edits.review(f.vehicles, context);
  let result = await f.edits.save(f.vehicles, command(own.id, first.revision, { availability: 'hidden', price: 15990 }), context);
  let published = await f.edits.project(f.vehicles, context);
  assert.deepEqual(published.items.map(item => item.id), [supplier.id]);
  assert.deepEqual(published.ownerHidden, [{ id: own.id, identityDigest: stockOwnerIdentity(own), sourceAvailable: true }]);
  assert.equal(result.items.length, 2, 'the private list retains a hidden but active vehicle');
  result = await f.edits.save(f.vehicles, command(own.id, result.revision, { availability: 'available' }), context);
  assert.equal((await f.edits.project(f.vehicles, context)).items[0].price, 15990);
  result = await f.edits.save(f.vehicles, command(own.id, result.revision, { price: null, availability: null }), context);
  assert.equal(result.items[0].effective.price, own.price);
  result = await f.edits.save(f.vehicles, command(own.id, result.revision, { price: 15990, availability: 'hidden' }), context);
  published = await f.edits.project([supplier], context);
  assert.deepEqual(published.ownerHidden, [], 'an absent source never becomes a manual-hidden proof');
  await f.edits.reconcile([supplier], context);
  assert.equal((await f.edits.project(f.vehicles, context)).items[0].price, own.price, 'a later arrival has no stale binding');
  const after = await f.edits.review(f.vehicles, context);
  assert.deepEqual(after.items[0].overrides, {});
});

test('CAS rejects competing tabs, changed source baselines and unsafe or out-of-scope edits', async () => {
  const f = fixture(); const first = await f.edits.review(f.vehicles, context);
  const both = await Promise.allSettled([
    f.edits.save(f.vehicles, command(own.id, first.revision, { price: 15990 }), context),
    f.edits.save(f.vehicles, command(own.id, first.revision, { price: 16990 }), context),
  ]);
  assert.equal(both.filter(value => value.status === 'fulfilled').length, 1);
  assert.equal(both.find(value => value.status === 'rejected').reason.code, 'stock_edit_stale');
  const review = await f.edits.review(f.vehicles, context);
  await assert.rejects(f.edits.save([{ ...own, price: 19990 }, supplier], command(own.id, review.revision, { price: 14990 }), context), { code: 'stock_edit_stale' });
  for (const changes of [{ title: false }, { title: '   ' }, { title: '<b>Título</b>' }, { title: 'x'.repeat(151) },
    { title: 'a\nb' }, { sourceTitle: 'New title' }, { brand: 'Outra' }, { year: 2025 }, { fuel: 'Híbrido' }, { url: 'https://attacker.test/' },
    { price: -1 }, { price: 10000000 }, { price: 99.999 }, { mileage: 1.5 }, { mileage: 3000001 },
    { description: '<script>private</script>' }, { description: 'x'.repeat(4001) }, { description: 'x\u0000y' },
    { availability: 'sold' }, { images: [] }, { images: [own.image, own.image] }]) {
    await assert.rejects(f.edits.save(f.vehicles, command(own.id, review.revision, changes), context), { code: 'stock_edit_invalid' });
  }
  for (const image of ['https://attacker.test/image.jpg', supplier.image, 'http://127.0.0.1/latest/meta-data'])
    await assert.rejects(f.edits.save(f.vehicles, command(own.id, review.revision, { images: [image] }), context), { code: 'stock_edit_image_invalid' });
  assert.equal((await f.edits.review(f.vehicles, context)).revision, review.revision);
});

test('private upload re-encodes and strips metadata; only the active selected ID can serve it publicly', async () => {
  const f = fixture(); const loadCatalogue = async () => ({ vehicles: f.vehicles, ...context });
  const imageHandler = createStockEditImageHandler({ ...f.options, ownerEdits: f.edits, loadCatalogue, authorizeAdmin: req => req.admin === true });
  const input = await sharp({ create: { width: 40, height: 20, channels: 3, background: '#112233' } })
    .withMetadata({ orientation: 6, exif: { IFD0: { Make: 'PRIVATE_CAMERA' } } }).jpeg().toBuffer();
  const review = await f.edits.review(f.vehicles, context);
  const upload = await f.edits.upload(f.vehicles, { action: 'upload', id: own.id, revision: review.revision, mime: 'image/jpeg', data: input.toString('base64') }, context);
  assert.equal(upload.url, upload.previewUrl);
  const ref = parseStockEditPhotoUrl(upload.url, own.id);
  assert.ok(ref); assert.equal(parseStockEditPhotoUrl(upload.url, supplier.id), null);
  assert.equal(parseStockEditPhotoUrl(upload.url + '&url=https://evil.test'), null);
  assert.equal(parseStockEditPhotoUrl(upload.url.replace(origin, 'https://evil.test')), null);
  const query = { integration: 'stock-edit-image', ...ref };
  assert.equal((await call(imageHandler, { query })).code, 404, 'draft is not public');
  const preview = await call(imageHandler, { query, admin: true });
  assert.equal(preview.code, 200); assert.equal(preview.headers['Content-Type'], 'image/webp');
  assert.match(preview.headers['Cache-Control'], /no-store/);
  const metadata = await sharp(preview.body).metadata();
  assert.equal(metadata.format, 'webp'); assert.equal(metadata.width, 20); assert.equal(metadata.height, 40);
  assert.equal(metadata.exif, undefined); assert.equal(metadata.icc, undefined); assert.equal(metadata.orientation, undefined);
  assert.equal(f.blob.calls.filter(item => item.method === 'put').every(item => item.options.access === 'private'), true);
  let saved = await f.edits.save(f.vehicles, command(own.id, upload.revision, { images: [upload.url, ...own.images] }), context);
  assert.equal((await call(imageHandler, { query })).code, 200);
  assert.equal((await call(imageHandler, { method: 'HEAD', query })).code, 200);
  assert.equal((await call(imageHandler, { query: { ...query, url: 'http://localhost/' } })).code, 404);
  assert.equal((await call(imageHandler, { query: { ...query, id: supplier.id } })).code, 404);
  saved = await f.edits.save(f.vehicles, command(own.id, saved.revision, { availability: 'hidden' }), context);
  assert.equal((await call(imageHandler, { query })).code, 404);
  assert.equal((await call(imageHandler, { query, admin: true })).code, 200);
  await f.edits.save(f.vehicles, { action: 'reset', id: own.id, revision: saved.revision }, context);
  assert.equal((await call(imageHandler, { query, admin: true })).code, 404, 'reset revokes even the prior draft binding');
  f.vehicles.splice(0, 1);
  assert.equal((await call(imageHandler, { query, admin: true })).code, 404, 'removed source is never publicly or privately authorized');
});

test('invalid image formats, fake MIME and oversized or animated inputs never produce an asset', async () => {
  const f = fixture(); const review = await f.edits.review(f.vehicles, context);
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#123456' } }).png().toBuffer();
  const invalid = [
    { mime: 'image/svg+xml', data: Buffer.from('<svg></svg>').toString('base64') },
    { mime: 'image/jpeg', data: png.toString('base64') },
    { mime: 'image/png', data: Buffer.from('not an image').toString('base64') },
    { mime: 'image/png', data: 'file://local/private' },
    { mime: 'image/png', data: 'A'.repeat(4 * 1024 * 1024 + 4) },
  ];
  for (const value of invalid) await assert.rejects(f.edits.upload(f.vehicles, { action: 'upload', id: own.id, revision: review.revision, ...value }, context), { code: 'stock_edit_upload_invalid' });
  assert.equal(f.blob.records.size, 0);
});

test('editor and upload require existing admin plus same-origin POST; GET is private and read-only', async () => {
  const f = fixture(); let reads = 0;
  const handle = createStockEditHandler({ ...f.options, ownerEdits: f.edits, authorizeAdmin: req => req.admin === true,
    loadCatalogue: async () => { reads++; return { vehicles: f.vehicles, ...context }; } });
  assert.equal((await call(handle)).code, 401);
  const privateRoute = await call(stockRoute, { query: { integration: 'stock-edit' } });
  assert.equal(privateRoute.code, 401);
  assert.equal((await call(handle, { method: 'POST', admin: true, headers: {} })).code, 403);
  assert.equal((await call(handle, { method: 'POST', admin: true, headers: { ...headers, origin: 'https://attacker.test' } })).code, 403);
  assert.equal(reads, 0);
  const get = await call(handle, { admin: true, query: { id: own.id } });
  assert.equal(get.code, 200); assert.equal(get.body.items.length, 1);
  assert.equal(get.body.items[0].source.id, own.id); assert.equal(get.body.items[0].effective.id, own.id);
  assert.match(get.headers['Cache-Control'], /no-store/);
  assert.equal(f.blob.calls.some(item => item.method === 'put'), false);
  const body = command(own.id, get.body.revision, { description: 'Propriedade manual' });
  assert.equal((await call(handle, { method: 'POST', admin: true, headers, body })).code, 200);
  assert.equal((await call(handle, { method: 'POST', admin: true, headers, body })).code, 409);
  assert.equal((await call(handle, { method: 'POST', admin: true, headers, body: { ...body, target: 'https://evil.test' } })).code, 400);
  assert.equal((await call(handle, { method: 'DELETE', admin: true })).code, 405);
});

test('app v3, Meta and manual story catalogue share effective values; installed v2 keeps its original photo contract', async () => {
  const f = fixture();
  const rows = [stockFeedRow({ ...own, price: `${own.price.toFixed(2)} EUR`, photos: own.images, link: own.url })];
  const csv = stockFeedCsv(rows); const fingerprint = createHash('sha256').update(csv).digest('hex');
  const source = { feed: async () => ({ csv, fingerprint, count: 1, checkedAt: new Date(now()).toISOString(), ...context }) };
  const samucar = { latest: async () => ({ items: [supplier], revision: 'a'.repeat(64), checkedAt: new Date(now()).toISOString() }) };
  const settings = { ...f.options, source, stockSource: source, samucar, ownerEdits: f.edits };
  const handler = createCatalogueAppFeed(settings);
  const editor = createStockEditCatalogue(settings);
  assert.deepEqual((await editor()).vehicles, f.vehicles);
  const input = await sharp({ create: { width: 12, height: 10, channels: 3, background: '#334455' } }).png().toBuffer();
  const initial = await f.edits.review(f.vehicles, context);
  const upload = await f.edits.upload(f.vehicles, { action: 'upload', id: own.id, revision: initial.revision, mime: 'image/png', data: input.toString('base64') }, context);
  const title = 'Peugeot e-2008 Active & Pack';
  let saved = await f.edits.save(f.vehicles, command(own.id, upload.revision, { title, price: 16900, mileage: 121000,
    description: 'Descrição livre, sem formato técnico.\nSegunda linha.', images: [upload.url, own.images[1]] }), context);
  const v3 = await call(handler, { query: { version: '3' } });
  const v2 = await call(handler, { query: { version: '2' } });
  assert.equal(v3.code, 200); assert.equal(v2.code, 200);
  assert.equal(v3.body.items[0].title, title);
  assert.equal(v3.body.items[0].ownerEdits.sourceTitle, own.title);
  assert.equal(v2.body.items[0].title, title);
  assert.deepEqual(v3.body.items.map(item => item.fuel), ['Elétrico', 'Híbrido-Gasolina']);
  assert.equal(v3.body.items[0].image, upload.url); assert.equal(v3.body.items[0].price, 16900); assert.equal(v3.body.items[0].mileage, 121000);
  assert.equal(v2.body.items[0].image, own.image); assert.deepEqual(v2.body.items[0].images, own.images);
  assert.equal(v2.body.items[0].price, 16900); assert.equal(v2.body.items[0].mileage, 121000);
  assert.equal(v2.body.items[0].ownerEdits, undefined); assert.equal(v2.body.items[0].description, undefined);
  assert.equal(v2.body.ownerHidden, undefined);
  const whatsapp = createWhatsAppCatalogFeed(settings);
  const xml = await whatsapp.xml('latest');
  assert.ok(xml.includes('<g:title>Peugeot e-2008 Active &amp; Pack | 2021 | 121 000 km</g:title>'));
  assert.match(xml, /16900.00 EUR/); assert.match(xml, /121 000 km/); assert.match(xml, /Descrição livre/);
  assert.ok(xml.includes(whatsappPhotoUrl(own.id, upload.url).replaceAll('&', '&amp;')));
  assert.equal(source.feed ? (await source.feed()).csv : null, csv, 'raw CSV remains unchanged and parseable');
  const pinned = await whatsapp.snapshot(rows, context);
  assert.deepEqual(pinned.vehicles, v3.body.items);
  assert.deepEqual(await createManualStoryCatalogue(settings)(), v3.body.items);
  saved = await f.edits.save(f.vehicles, command(own.id, saved.revision, { availability: 'hidden' }), context);
  const hidden = await call(handler, { query: { version: '3' } });
  assert.deepEqual(hidden.body.items.map(item => item.id), [supplier.id]);
  assert.deepEqual(hidden.body.ownerHidden, [{ id: own.id, identityDigest: stockOwnerIdentity(own), sourceAvailable: true }]);
  assert.doesNotMatch(await whatsapp.xml('latest'), /ID8Qedit01/);
  assert.deepEqual((await createManualStoryCatalogue(settings)()).map(item => item.id), [supplier.id]);
  assert.equal((await f.edits.review(f.vehicles, context)).items.length, 2);
  assert.ok(f.blob.records.has(STOCK_OWNER_EDITS_PATH));
});

const bmwSource = { ...own, id: 'ID8Q1tsD', title: 'BMW X5 45 e xDrive Pack M', brand: 'BMW',
  year: 2021, fuel: 'Híbrido Plug-In', mileage: 167000, price: 43990,
  url: 'https://www.standvirtual.com/carros/anuncio/bmw-x5-ver-45-e-xdrive-pack-ID8Q1tsD.html' };
const bmwApproved = { ...supplier, id: 'SAMc5dce7d596a54538ae5659f545a6c684', title: 'BMW X5 45e XDrive Pack M',
  brand: 'BMW', year: 2021, mileage: 167000, price: 43990,
  url: 'https://www.samucar.pt/viaturas/bmw-x5-45e-xdrive-pack-m-a6c684' };
const bmwContext = { sourceOrigins: { [bmwSource.id]: ['samucar'] } };

test('confirmed BMW uses live Standvirtual commercial data and its approved Samucar gallery across channels', async () => {
  const { options } = fixture();
  const row = stockFeedRow({ ...bmwSource, link: bmwSource.url, price: '39990.00 EUR',
    mileage: 168010, batteryKwh: 24, advertisedRangeKm: 72 });
  const expected = { ...bmwApproved, price: 39990, mileage: 168010, batteryKwh: 24,
    advertisedRangeKm: 72, rangeStandard: 'unspecified', technicalSource: bmwSource.url };
  const csv = stockFeedCsv([row]);
  const checkedAt = new Date(now()).toISOString();
  const primaryContext = { ...bmwContext, fallbackPrimary: [{ ...bmwSource }] };
  const source = { feed: async () => ({ csv, fingerprint: createHash('sha256').update(csv).digest('hex'), count: 1, checkedAt, ...primaryContext }) };
  let hybrids = [{ ...bmwApproved, rangeKm: 60, rangeStandard: 'WLTP', technicalSource: bmwApproved.url }];
  const samucar = { latest: async ({ fallbackPrimary }) => {
    assert.equal(fallbackPrimary, primaryContext.fallbackPrimary, 'compare against the same committed Standvirtual stock in every channel');
    return { items: hybrids, checkedAt, revision: 'd'.repeat(64) };
  } };
  const settings = { ...options, source, stockSource: source, samucar };
  const feed = createCatalogueAppFeed(settings);
  const v3 = await call(feed, { query: { version: '3' } });
  assert.deepEqual(v3.body.items, [expected]);
  assert.deepEqual(v3.body.stockAliases, [{ id: bmwSource.id, canonicalId: bmwApproved.id, identityDigest: stockOwnerIdentity(bmwSource) }]);
  assert.deepEqual((await createWhatsAppCatalogFeed(settings).snapshot([row], primaryContext)).vehicles, [expected]);
  assert.match(await createWhatsAppCatalogFeed(settings).xml('latest'), /39990.00 EUR/);
  assert.deepEqual((await createStockEditCatalogue(settings)()).vehicles.find(v => v.id === expected.id), expected);
  assert.deepEqual(await createManualStoryCatalogue(settings)(), [expected]);
  for (const version of ['1', '2']) {
    const result = await call(feed, { query: { version } });
    assert.deepEqual(result.body.items.map(item => item.id), [version === '1' ? bmwSource.id : bmwApproved.id]);
    assert.equal(result.body.items[0].price, expected.price);
    assert.equal(result.body.items[0].mileage, expected.mileage);
    assert.equal(result.body.stockAliases, undefined);
  }
  hybrids = [];
  const single = await call(feed, { query: { version: '3' } });
  assert.deepEqual(single.body.items.map(item => item.id), [bmwSource.id]);
  assert.deepEqual(single.body.stockAliases, []);
  hybrids = [{ ...bmwApproved, title: bmwSource.title }];
  const replaced = await call(feed, { query: { version: '3' } });
  assert.equal(replaced.body.items.length, 2);
  assert.equal(replaced.body.items.find(item => item.id === bmwApproved.id).price, bmwApproved.price);
  assert.deepEqual(replaced.body.stockAliases, []);
});

test('BMW price follows the exact active Standvirtual listing across increases, absence and owner edits', async () => {
  const { edits } = fixture();
  const row = stockFeedRow({ ...bmwSource, link: bmwSource.url, price: '45990.00 EUR' });
  const candidates = catalogueCandidates([row], [bmwApproved]);
  const review = await edits.review(candidates, bmwContext);
  assert.equal(review.items[0].source.price, 45990);
  await edits.save(candidates, command(bmwApproved.id, review.revision, { price: 40990 }), bmwContext);
  assert.equal((await edits.project(candidates, bmwContext)).items[0].price, 40990);
  assert.deepEqual(catalogueCandidates([], [bmwApproved]), [bmwApproved]);
});

test('an owner hide survives removal of one confirmed source and can be reversed on the surviving ID', async () => {
  const { edits } = fixture();
  const review = await edits.review([bmwSource], bmwContext);
  await edits.save([bmwSource], command(bmwSource.id, review.revision, { availability: 'hidden' }), bmwContext);
  const both = await edits.project([bmwSource, bmwApproved], bmwContext);
  assert.deepEqual(both.items, []);
  assert.deepEqual(both.stockAliases, []);
  assert.deepEqual(both.ownerHidden.map(member => member.id), [bmwApproved.id, bmwSource.id]);
  await edits.reconcile([], { namespace: 'ID' });
  const remaining = await edits.project([bmwApproved], bmwContext);
  assert.deepEqual(remaining.items, []);
  assert.deepEqual(remaining.ownerHidden.map(member => member.id), [bmwApproved.id]);
  const replaced = { ...bmwApproved, title: 'Different vehicle' };
  assert.deepEqual((await edits.project([replaced], bmwContext)).items, [replaced]);
  const hidden = await edits.review([bmwApproved], bmwContext);
  assert.equal(hidden.items[0].effective.availability, 'hidden');
  await edits.save([bmwApproved], command(bmwApproved.id, hidden.revision, { availability: 'available' }), bmwContext);
  assert.equal((await edits.project([bmwApproved, bmwSource], bmwContext)).items[0].id, bmwApproved.id);
});

function cayenne(id, count) {
  const sourceId = String(Number(id.slice(3)));
  const images = Array.from({ length: count }, (_, i) => `https://www.samucar.pt/api/images/migrated/${sourceId}/${i + 1}.jpg`);
  return { id, title: 'Porsche Cayenne S E-Hybrid', brand: 'Porsche', year: 2017, mileage: 170000,
    price: 35990, fuel: 'Híbrido-Gasolina', image: images[0], images,
    url: `https://www.samucar.pt/viaturas/porsche-cayenne-s-e-hybrid-${id.slice(-6)}` };
}

test('confirmed Porsche and BMW keep the reviewed galleries and independent visibility decisions', async () => {
  const { edits } = fixture();
  const full = cayenne('SAM00000000000000000000001331226714', 24);
  const other = cayenne('SAM00000000000000000000000421045219', 19);
  const similar = { ...supplier, id: 'SAM' + 'b'.repeat(32), url: 'https://www.samucar.pt/viaturas/toyota-corolla-bbbbbb' };
  const vehicles = [other, full, bmwSource, bmwApproved, supplier, similar];
  const published = await edits.project(vehicles, bmwContext);
  assert.deepEqual(published.items, [full, bmwApproved, supplier, similar]);
  assert.deepEqual(published.stockAliases, [
    { id: other.id, canonicalId: full.id, identityDigest: stockOwnerIdentity(other) },
    { id: bmwSource.id, canonicalId: bmwApproved.id, identityDigest: stockOwnerIdentity(bmwSource) },
  ]);
  const review = await edits.review(vehicles, bmwContext);
  assert.deepEqual([...possibleDuplicateGroups(review.items).keys()], [supplier.id, similar.id]);
  await edits.save(vehicles, command(full.id, review.revision, { availability: 'hidden' }), bmwContext);
  const hidden = await edits.project(vehicles, bmwContext);
  assert.deepEqual(hidden.stockAliases, [published.stockAliases[1]]);
  assert.deepEqual(hidden.ownerHidden.map(member => member.id), [full.id, other.id]);
  assert.deepEqual(hidden.items, [bmwApproved, supplier, similar]);
  await edits.reconcile([other], { namespace: 'SAM' });
  const remaining = await edits.project([other], bmwContext);
  assert.deepEqual(remaining.items, []);
  assert.deepEqual(remaining.stockAliases, []);
  assert.deepEqual(remaining.ownerHidden.map(member => member.id), [other.id]);
  const single = await edits.review([other], bmwContext);
  await edits.save([other], command(other.id, single.revision, { availability: 'available' }), bmwContext);
  const restored = await edits.project([other], bmwContext);
  assert.deepEqual(restored.items.map(vehicle => vehicle.id), [other.id]);
  assert.deepEqual(restored.items[0].images, other.images);
  assert.deepEqual(restored.stockAliases, []);
});


test('bulk availability uses one conditional local write and preserves source and commercial overrides', async () => {
  const f = fixture();
  const before = structuredClone(f.vehicles);
  let review = await f.edits.review(f.vehicles, context);
  review = await f.edits.save(f.vehicles, command(own.id, review.revision, {price:15990, images:[...own.images].reverse()}), context);
  const puts = () => f.blob.calls.filter(call => call.method === 'put').length;
  const count = puts();
  const batch = {action:'availability-batch',ids:[own.id,supplier.id],revision:review.revision,availability:'hidden'};
  const hidden = await f.edits.batchAvailability(f.vehicles,batch,context);
  assert.equal(puts(),count+1);
  assert.deepEqual((await f.edits.project(f.vehicles,context)).items,[]);
  assert.equal(hidden.items.length,2);
  assert.ok(hidden.items.every(row=>row.effective.availability==='hidden'));
  assert.equal(hidden.items[0].effective.price,15990);
  assert.deepEqual(hidden.items[0].effective.images,[...own.images].reverse());
  await assert.rejects(f.edits.batchAvailability(f.vehicles,batch,context),{code:'stock_edit_stale'});
  const restored = await f.edits.batchAvailability(f.vehicles,{...batch,revision:hidden.revision,availability:null},context);
  assert.equal(puts(),count+2);
  assert.equal(restored.items[0].effective.price,15990);
  assert.equal(restored.items.length,2);
  assert.ok(restored.items.every(row=>row.effective.availability==='available'));
  assert.deepEqual(f.vehicles,before);
});

test('bulk availability rejects invalid, mixed, stale or missing targets without partial writes', async () => {
  const f = fixture();
  const initial = await f.edits.review(f.vehicles,context);
  const base = {action:'availability-batch',ids:[own.id,supplier.id],revision:initial.revision,availability:'hidden'};
  for (const patch of [{ids:[]},{ids:[own.id,own.id]},{availability:'available'},{ids:[own.id,'ID8Qmissing']},{ids:['../invalid']}]) {
    await assert.rejects(f.edits.batchAvailability(f.vehicles,{...base,...patch},context));
    assert.equal((await f.edits.review(f.vehicles,context)).revision,initial.revision);
  }
  const hidden = await f.edits.save(f.vehicles,command(own.id,initial.revision,{availability:'hidden'}),context);
  await assert.rejects(f.edits.batchAvailability(f.vehicles,{...base,revision:hidden.revision},context),{code:'stock_edit_stale'});
  assert.equal((await f.edits.project(f.vehicles,context)).items.length,1);
});

test('batch endpoint requires admin, same origin and exact payload; only one write occurs', async () => {
  const f = fixture();
  const handle = createStockEditHandler({...f.options,ownerEdits:f.edits,authorizeAdmin:req=>req.admin===true,
    loadCatalogue:async()=>({vehicles:f.vehicles,...context})});
  const initial = await f.edits.review(f.vehicles,context);
  const body = {action:'availability-batch',ids:[own.id,supplier.id],revision:initial.revision,availability:'hidden'};
  const req = {method:'POST',admin:true,headers,body};
  assert.equal((await call(handle,{...req,admin:false})).code,401);
  assert.equal((await call(handle,{...req,headers:{}})).code,403);
  assert.equal((await call(handle,{...req,body:{...body,changes:{price:1}}})).code,400);
  assert.equal((await call(handle,req)).code,200);
  assert.equal(f.blob.calls.filter(call=>call.method==='put').length,1);
  assert.equal((await call(handle,req)).code,409);
});


test('permanent exclusion persists across source removal, reimport and ordinary restore/reset while leaving other vehicles unchanged', async () => {
  const f = fixture();
  const before = structuredClone(f.vehicles);
  let review = await f.edits.review(f.vehicles, context);
  review = await f.edits.save(f.vehicles, command(own.id, review.revision, {availability:'hidden', price:15990}), context);
  const excluded = await f.edits.excludeBatch(f.vehicles, {action:'exclude-batch',ids:[own.id],revision:review.revision,confirmed:true}, context);
  assert.equal(excluded.excludedCount,1);
  assert.deepEqual(excluded.items.map(row=>row.id),[supplier.id]);
  assert.deepEqual((await f.edits.project(f.vehicles,context)).items.map(row=>row.id),[supplier.id]);
  await assert.rejects(f.edits.save(f.vehicles,{action:'reset',id:own.id,revision:excluded.revision},context),{code:'stock_edit_not_found'});
  await assert.rejects(f.edits.batchAvailability(f.vehicles,{action:'availability-batch',ids:[own.id],revision:excluded.revision,availability:null},context),{code:'stock_edit_not_found'});
  await f.edits.reconcile([supplier],context);
  const reappeared=[{...own,price:18000,title:'Peugeot e-2008 atualizado'},supplier];
  assert.deepEqual((await f.edits.project(reappeared,context)).items.map(row=>row.id),[supplier.id]);
  assert.deepEqual((await f.edits.review(reappeared,context)).items.map(row=>row.id),[supplier.id]);
  assert.deepEqual(f.vehicles,before);
});

test('exclusion batch is atomic, requires admin and same origin and rejects unconfirmed or stale requests', async () => {
  const f = fixture();
  const handle = createStockEditHandler({...f.options,ownerEdits:f.edits,authorizeAdmin:req=>req.admin===true,
    loadCatalogue:async()=>({vehicles:f.vehicles,...context})});
  const initial = await f.edits.review(f.vehicles,context);
  const body={action:'exclude-batch',ids:[own.id,supplier.id],revision:initial.revision,confirmed:true};
  const req={method:'POST',admin:true,headers,body};
  assert.equal((await call(handle,{...req,admin:false})).code,401);
  assert.equal((await call(handle,{...req,headers:{}})).code,403);
  assert.equal((await call(handle,{...req,body:{...body,confirmed:false}})).code,400);
  assert.equal((await call(handle,{...req,body:{...body,ids:[own.id,'ID8Qmissing']}})).code,404);
  assert.equal((await call(handle,{...req,body:{...body,changes:{price:1}}})).code,400);
  assert.equal(f.blob.calls.filter(call=>call.method==='put').length,0);
  assert.equal((await call(handle,req)).code,200);
  assert.equal(f.blob.calls.filter(call=>call.method==='put').length,1);
  assert.equal((await call(handle,req)).code,409);
  assert.deepEqual((await f.edits.project(f.vehicles,context)).items,[]);
});

test('full import clears earlier catalogue removals but retains manual commercial overrides', async () => {
  const f = fixture();
  let review = await f.edits.review(f.vehicles, context);
  review = await f.edits.save(f.vehicles, command(own.id, review.revision, {price:15990, availability:'hidden'}), context);
  review = await f.edits.excludeBatch(f.vehicles, {action:'exclude-batch',ids:[own.id],revision:review.revision,confirmed:true}, context);
  review = await f.edits.save(f.vehicles, command(supplier.id, review.revision, {availability:'hidden'}), context);
  assert.equal((await f.edits.project(f.vehicles, context)).items.length, 0);
  await f.edits.restoreAllAvailability();
  const result = await f.edits.project(f.vehicles, context);
  assert.equal(result.items.length, 2);
  assert.equal(result.items.find(item => item.id === own.id).price, 15990);
  assert.equal(result.ownerHidden.length, 0);
  assert.equal((await f.edits.project([supplier], context)).items.length, 1);
  assert.deepEqual(f.vehicles, [own, supplier]);
});

test('current Meta XML and the catalogue app agree after Standvirtual price changes, a website fallback and a hidden alias', async () => {
  const { options, edits } = fixture();
  const checkedAt = new Date(now()).toISOString();
  const standvirtualRow = price => stockFeedRow({ ...bmwSource, link: bmwSource.url, price });
  let rows = [standvirtualRow('39990.00 EUR')];
  const source = { feed: async () => {
    const csv = stockFeedCsv(rows);
    return { csv, fingerprint: createHash('sha256').update(csv).digest('hex'), count: rows.length, checkedAt, ...bmwContext };
  } };
  const samucar = { latest: async () => ({ items: [bmwApproved], revision: 'd'.repeat(64), checkedAt }) };
  const settings = { ...options, source, stockSource: source, samucar, ownerEdits: edits };
  const app = createCatalogueAppFeed(settings);
  const whatsapp = createWhatsAppCatalogFeed(settings);

  async function checkCurrent(price) {
    const expected = price === null ? [] : [[bmwApproved.id, price]];
    const result = await call(app, { query: { version: '3' } });
    assert.equal(result.code, 200);
    assert.deepEqual(result.body.items.map(v => [v.id, v.price]), expected);
    const xml = await whatsapp.xml('latest');
    const items = Array.from(xml.matchAll(/<item>([\s\S]*?)<\/item>/g), ([, item]) =>
      [item.match(/<g:id>([^<]+)<\/g:id>/)[1], Number(item.match(/<g:price>([\d.]+) EUR<\/g:price>/)[1])]);
    assert.deepEqual(items, expected);
    return xml;
  }

  const initial = await checkCurrent(39990);
  const pinned = await whatsapp.snapshot(rows, bmwContext);
  assert.equal(await whatsapp.xml(pinned.feedHash), initial);
  rows = [standvirtualRow('45990.00 EUR')];
  await checkCurrent(45990);
  rows = [];
  await checkCurrent(43990);
  rows = [standvirtualRow('39990.00 EUR')];
  // Hide the Standvirtual listing first. Its confirmed website alias must
  // stay hidden both while the original is active and after it disappears.
  const review = await edits.review([bmwSource], bmwContext);
  await edits.save([bmwSource], command(bmwSource.id, review.revision, { availability: 'hidden' }), bmwContext);
  await checkCurrent(null);
  rows = [];
  await checkCurrent(null);
  assert.equal(await whatsapp.xml(pinned.feedHash), initial);
});
