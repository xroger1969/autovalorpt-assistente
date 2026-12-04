import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { createStockOwnerEdits, stockOwnerIdentity, STOCK_OWNER_EDITS_PATH } from '../lib/stock-owner-edits.js';
import { stockEditPhotoUrl, parseStockEditPhotoUrl } from '../lib/stock-edit-photo-url.js';
import { createStockEditHandler, createStockEditImageHandler, createStockEditCatalogue } from '../lib/stock-edit-handler.js';
import { createCatalogueAppFeed } from '../lib/catalogue-app-feed.js';
import { createWhatsAppCatalogFeed } from '../lib/whatsapp-catalog-feed.js';
import { createManualStoryCatalogue } from '../lib/manual-story-catalogue.js';
import { stockFeedRow, stockFeedCsv } from '../lib/stock-source.js';
import { memoryBlob } from './helpers/memory-blob.mjs';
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
  for (const changes of [{ title: 'New title' }, { year: 2025 }, { fuel: 'Híbrido' }, { url: 'https://attacker.test/' },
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
  let saved = await f.edits.save(f.vehicles, command(own.id, upload.revision, { price: 16900, mileage: 121000,
    description: 'Descrição livre, sem formato técnico.\nSegunda linha.', images: [upload.url, own.images[1]] }), context);
  const v3 = await call(handler, { query: { version: '3' } });
  const v2 = await call(handler, { query: { version: '2' } });
  assert.equal(v3.code, 200); assert.equal(v2.code, 200);
  assert.deepEqual(v3.body.items.map(item => item.fuel), ['Elétrico', 'Híbrido-Gasolina']);
  assert.equal(v3.body.items[0].image, upload.url); assert.equal(v3.body.items[0].price, 16900); assert.equal(v3.body.items[0].mileage, 121000);
  assert.equal(v2.body.items[0].image, own.image); assert.deepEqual(v2.body.items[0].images, own.images);
  assert.equal(v2.body.items[0].price, 16900); assert.equal(v2.body.items[0].mileage, 121000);
  assert.equal(v2.body.items[0].ownerEdits, undefined); assert.equal(v2.body.items[0].description, undefined);
  assert.equal(v2.body.ownerHidden, undefined);
  const whatsapp = createWhatsAppCatalogFeed(settings);
  const xml = await whatsapp.xml('latest');
  assert.match(xml, /16900.00 EUR/); assert.match(xml, /121 000 km/); assert.match(xml, /Descrição livre/);
  assert.ok(xml.includes(upload.url.replaceAll('&', '&amp;')));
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
