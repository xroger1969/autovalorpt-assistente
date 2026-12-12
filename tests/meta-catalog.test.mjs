import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createMetaCatalog, META_CATALOG_FEED_URL, META_CATALOG_LATEST_FEED_URL } from '../lib/meta-catalog.js';
import { whatsappPhotoUrl } from '../lib/whatsapp-catalog-photo-url.js';
import { memoryBlob } from './helpers/memory-blob.mjs';

const CATALOG = '1817371622874450';
const FEED = '1117326544352704';
const BUSINESS = '759014320107772';
const TIME = Date.parse('2026-11-14T12:00:00Z');
const STATE = 'meta-catalog/v1/production/state.json';
const items = [
  { id: 'ID8Q11111', price: '26990.00 EUR', availability: 'in stock' },
  { id: 'ID8Q22222', price: '31990.00 EUR', availability: 'in stock' },
];
const asProduct = (item) => ({ id: item.id === items[0].id ? '111111111111' : '222222222222', retailer_id: item.id,
  availability: 'in stock', price: item.price, currency: 'EUR', review_status: '',
  capability_to_review_status: [{ key: 'WHATSAPP', value: 'APPROVED' }], visibility: 'published', product_feed: { id: FEED } });
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const acknowledgedScheduleWrite = { acknowledged: true, readbackPresent: false, feedIdentityMatches: null,
  sources: { schedule: 'absent', update_schedule: 'absent' } };
const originalImages = items.map((_, index) => `https://ireland.apollo.olxcdn.com/v1/files/test-photo-${index}/image`);
const catalogImage = (id, asset = 'b'.repeat(64)) => `https://autovalorpt-assistente.vercel.app/api/stock?integration=catalog-image&id=${id}&asset=${asset}`;
function imageAudit(images = [catalogImage(items[0].id), originalImages[1]], extra = {}) {
  const imageItems = items.map((item, index) => ({ ...item, image_link: images[index] }));
  const expectedImages = Object.fromEntries(imageItems.map(item => [item.id, item.image_link]));
  const imageRevision = createHash('sha256').update(JSON.stringify(Object.entries(expectedImages).sort(([a], [b]) => a.localeCompare(b)))).digest('hex');
  return { valid: true, sourceCount: items.length, expectedCount: items.length, items: imageItems, expectedImages, imageRevision, ...extra };
}
const imageProducts = audit => audit.items.map(item => ({ ...asProduct(item), image_url: item.image_link, image_fetch_status: 'FETCHED' }));
function galleryAudit(galleries = [[originalImages[0].replace('/image', '-interior/image'),
  originalImages[0].replace('/image', '-rear/image')], []], extra = {}) {
  const audit = imageAudit(originalImages);
  audit.items = audit.items.map((item, index) => ({ ...item, additional_image_link: galleries[index].join(',') }));
  audit.expectedAdditionalImages = Object.fromEntries(audit.items.map((item, index) => [item.id, galleries[index]]));
  audit.additionalImageRevision = createHash('sha256').update(JSON.stringify(
    Object.entries(audit.expectedAdditionalImages).sort(([a], [b]) => a.localeCompare(b)))).digest('hex');
  return { ...audit, ...extra };
}
const galleryProducts = audit => imageProducts(audit).map(item => ({ ...item, additional_image_urls: [...audit.expectedAdditionalImages[item.retailer_id]] }));

function textAudit() {
  const audit = galleryAudit();
  audit.items = audit.items.map((item, index) => ({ ...item, title: `Modelo ${index} | 2022 | 40 000 km`, description: `Descrição manual ${index}.` }));
  audit.expectedText = Object.fromEntries(audit.items.map(item => [item.id, { name: item.title, description: item.description }]));
  audit.textRevision = createHash('sha256').update(JSON.stringify(Object.entries(audit.expectedText).sort(([a], [b]) => a.localeCompare(b)))).digest('hex');
  return audit;
}

test('description-only and mileage-title changes request an immediate import and require text readback', async () => {
  for (const field of ['name', 'description']) {
    const audit = textAudit();
    const products = galleryProducts(audit).map(item => ({ ...item, ...audit.expectedText[item.retailer_id] }));
    products[0][field] = 'Texto antigo';
    const f = fixture({ auditSource: async () => structuredClone(audit), remote: { products } });
    const check = await f.service.check();
    assert.equal(check.status, 'catalog_mismatch'); assert.equal(check.catalogConfirmed, false);
    assert.deepEqual(check.priceMismatchIds, []); assert.deepEqual(check.imageMismatchIds, []);
    assert.deepEqual(check.textMismatchIds, [items[0].id]);
    assert.equal((await f.service.run()).status, 'import_requested'); assert.equal(f.posts().length, 1);
    assert.equal((await f.service.run()).status, 'import_pending'); assert.equal(f.posts().length, 1);
    Object.assign(f.remote.uploads[0], { end_time: new Date(TIME + 1000).toISOString(), error_count: 0, num_invalid_items: 0 });
    Object.assign(products[0], audit.expectedText[items[0].id]);
    const confirmed = await f.service.check();
    assert.equal(confirmed.status, 'catalog_matches'); assert.equal(confirmed.textVerified, true);
    assert.equal(confirmed.catalogConfirmed, true); assert.equal(confirmed.catalogDataConfirmed, true);
  }
});

test('unreadable text is not a successful sync and a changed text revision prevents a stale import', async () => {
  const audit = textAudit();
  const products = galleryProducts(audit).map(item => ({ ...item, ...audit.expectedText[item.retailer_id] }));
  delete products[0].description;
  const missing = fixture({ auditSource: async () => structuredClone(audit), remote: { products } });
  assert.equal((await missing.service.run()).reason, 'product_text_unverified');
  assert.equal(missing.posts().length, 0);
  const changed = textAudit(); changed.items[0].description = 'Outra edição'; changed.expectedText[items[0].id].description = 'Outra edição';
  delete changed.textRevision;
  products[0].description = 'Descrição antiga';
  let reads = 0;
  const f = fixture({ auditSource: async () => structuredClone(reads++ ? changed : audit), remote: { products } });
  assert.equal((await f.service.run()).status, 'source_changed'); assert.equal(f.posts().length, 0);
});

test('Meta checks Samucar IDs, the pinned XML and every original photo before confirming WhatsApp approval', async () => {
  const id = 'SAM00000000000000000000000000123456';
  const image = 'https://www.samucar.pt/api/images/migrated/123456/0.jpg';
  const side = 'https://www.samucar.pt/api/images/migrated/123456/1.jpg';
  const feedHash = 'b'.repeat(64);
  const audit = { valid: true, sourceCount: 1, expectedCount: 1, feedHash,
    feedUrl: `https://autovalorpt-assistente.vercel.app/api/stock?integration=stock-feed&snapshot=${feedHash}&format=xml&version=2`,
    items: [{ ...items[0], id, image_link: image, additional_image_link: side }],
    expectedImages: { [id]: image }, expectedAdditionalImages: { [id]: [side] } };
  const products = galleryProducts(audit);
  const f = fixture({ auditSource: async () => structuredClone(audit), remote: { products } });
  assert.equal((await f.service.check()).catalogConfirmed, true);
  products[0].additional_image_urls = [];
  assert.deepEqual((await f.service.check()).imageMismatchIds, [id]);
  audit.expectedAdditionalImages[id] = [side.replace('www.samucar.pt', 'www.example.com')];
  assert.equal((await f.service.check()).sourceValid, false);
});

test('Meta requests a fresh import until every cover and gallery URL matches the square version for that vehicle', async () => {
  const secondId = 'SAM00000000000000000000000000123456';
  const sources = [originalImages[0], 'https://www.samucar.pt/api/images/migrated/123456/0.jpg'];
  const sides = [originalImages[1], 'https://www.samucar.pt/api/images/migrated/123456/1.jpg'];
  const rows = [items[0], { ...items[1], id: secondId }].map((item, index) => ({
    ...item, image_link: whatsappPhotoUrl(item.id, sources[index]), additional_image_link: whatsappPhotoUrl(item.id, sides[index]),
  }));
  const audit = { valid: true, sourceCount: 2, expectedCount: 2, items: rows,
    expectedImages: Object.fromEntries(rows.map(row => [row.id, row.image_link])),
    expectedAdditionalImages: Object.fromEntries(rows.map(row => [row.id, [row.additional_image_link]])) };
  const products = galleryProducts(audit);
  products[0].image_url = sources[0];
  products[1].additional_image_urls = [sides[1]];
  const f = fixture({ auditSource: async () => audit, remote: { products } });
  assert.deepEqual((await f.service.check()).imageMismatchIds, rows.map(row => row.id));
  assert.equal((await f.service.run()).status, 'import_requested');
  Object.assign(f.remote.uploads[0], { end_time: new Date(TIME + 1000).toISOString(), error_count: 0, num_invalid_items: 0 });
  products[0].image_url = rows[0].image_link;
  products[1].additional_image_urls = [rows[1].additional_image_link];
  assert.equal((await f.service.check()).catalogConfirmed, true);
  products[1].additional_image_urls = [whatsappPhotoUrl(rows[0].id, sides[1])];
  assert.equal((await f.service.check()).catalogConfirmed, false);
});

test('different source and feed counts survive persistence and status reads', async () => {
  const f = fixture({ auditSource: async () => ({ valid: false, reason: 'source_feed_mismatch', sourceCount: 9, expectedCount: 7 }) });
  const report = await f.service.run();
  assert.equal(report.status, 'source_invalid');
  assert.equal(report.sourceCount, 9);
  assert.equal(report.expectedCount, 7);
  const saved = (await f.service.status()).lastResult;
  assert.equal(saved.sourceCount, 9);
  assert.equal(saved.expectedCount, 7);
  assert.equal(saved.catalogConfirmed, false);
  assert.equal(f.calls.length, 0);
});

test('an unreadable source never inherits the known feed count', async () => {
  const f = fixture({ auditSource: async () => ({ valid: false, reason: 'source_unavailable', expectedCount: 7 }) });
  assert.equal((await f.service.run()).sourceCount, null);
  const saved = (await f.service.status()).lastResult;
  assert.equal(saved.sourceCount, null);
  assert.equal(saved.expectedCount, 7);
});

test('source count survives successful audits and invalid item validation', async () => {
  for (const invalid of [false, true]) {
    const f = fixture({ auditSource: async () => ({ valid: true, sourceCount: 2, expectedCount: 2,
      items: items.map(item => ({ ...item, ...(invalid ? { id: 'invalid' } : {}) })) }) });
    const report = await f.service.run();
    assert.equal(report.status, invalid ? 'source_invalid' : 'catalog_matches');
    assert.equal(report.sourceCount, 2);
    assert.equal((await f.service.status()).lastResult.sourceCount, 2);
  }
});

test('legacy saved reports without a source count remain unknown', async () => {
  const f = fixture();
  await f.service.run();
  const record = f.blob.records.get(STATE);
  const state = JSON.parse(record.text);
  delete state.lastResult.sourceCount;
  record.text = JSON.stringify(state);
  const report = (await f.service.status()).lastResult;
  assert.equal(report.sourceCount, null);
  assert.equal(report.expectedCount, 2);
});

function fixture(options = {}) {
  const blob = options.blob || memoryBlob();
  const calls = [];
  const remote = { products: items.map(asProduct), uploads: [], granted: true, catalog: { id: CATALOG, name: 'AutoValorPT' }, feeds: [{ id: FEED, name: 'Samucar' }], feed: { id: FEED }, ...options.remote };
  const env = { VERCEL_ENV: 'production', META_CATALOG_ACCESS_TOKEN: 'synthetic-catalog-token', META_CATALOG_SYNC_ENABLED: 'true', ...options.env };
  let auditCalls = 0;
  const auditSource = options.auditSource || (async () => { auditCalls++; return { valid: true, expectedCount: items.length, items: structuredClone(items) }; });
  const fetchImpl = async (input, init) => {
    const url = new URL(input); calls.push({ url, init });
    assert.equal(url.origin, 'https://graph.facebook.com');
    assert.equal(init.redirect, 'error');
    assert.equal(url.searchParams.has('access_token'), false);
    if (url.pathname.endsWith('/me/permissions')) return json({ data: [{ permission: 'catalog_management', status: remote.granted ? 'granted' : 'declined' }] });
    if (url.pathname === `/v27.0/${CATALOG}`) {
      // The real catalog_management-only credential cannot expand Business.
      if (/business/.test(url.searchParams.get('fields') || '')) return json({ error: { code: 100, message: 'Missing Permission' } }, 400);
      return json(remote.catalog);
    }
    if (url.pathname.endsWith('/product_feeds')) return json({ data: remote.feeds });
    if (url.pathname === `/v27.0/${FEED}`) {
      if (init.method === 'GET') return json(remote.feed);
      if (options.schedulePost) return options.schedulePost(url, init, remote);
      for (const [key, value] of new URLSearchParams(init.body)) {
        assert.ok(['schedule', 'update_schedule'].includes(key));
        remote.feed[key] = JSON.parse(value);
      }
      return json({ success: true });
    }
    if (url.pathname.endsWith('/products')) return options.productsResponse ? options.productsResponse(url, init) : json({ data: remote.products });
    if (url.pathname === `/v27.0/${FEED}/uploads` && init.method === 'GET') return json({ data: remote.uploads });
    if (url.pathname === `/v27.0/${FEED}/uploads` && init.method === 'POST') {
      assert.equal(JSON.parse(blob.records.get(STATE).text).active.phase, 'requesting', 'intent is durable before POST');
      const feedUrl = options.feedUrl || META_CATALOG_FEED_URL;
      assert.deepEqual(Object.fromEntries(new URLSearchParams(init.body)), { url: feedUrl, update_only: 'false' });
      if (options.post) return options.post(url, init, remote);
      remote.uploads.unshift({ id: '900000000001', start_time: new Date(TIME).toISOString(), url: feedUrl });
      return json({ id: '900000000001' });
    }
    throw new Error(`Unexpected synthetic request ${url.pathname}`);
  };
  const service = createMetaCatalog({ env, storage: blob.storage, fetchImpl, now: options.now || (() => TIME), auditSource,
    runBudgetMs: options.runBudgetMs, ...(options.runtimeNow ? { runtimeNow: options.runtimeNow } : {}) });
  return { service, blob, calls, remote, env, auditCalls: () => auditCalls, posts: () => calls.filter((c) => c.init.method === 'POST') };
}

test('missing dedicated authorization does not reuse Facebook credentials or start Graph calls', async () => {
  const f = fixture({ env: { META_CATALOG_ACCESS_TOKEN: '', INSTAGRAM_RETIREMENTS_FACEBOOK_ACCESS_TOKEN: 'synthetic-existing-token' } });
  const result = await f.service.run();
  assert.equal(result.status, 'authorization_required');
  assert.equal(result.permissionRequired, true);
  assert.equal(result.expectedCount, 2);
  assert.equal(result.actualCount, null);
  assert.equal(f.calls.length, 0);
  assert.deepEqual(JSON.parse(f.blob.records.get(STATE).text).lastValidSource.ids, items.map((item) => item.id));
  assert.ok([...f.blob.records.keys()].every((path) => path.startsWith('meta-catalog/')));
});

test('authorization probe reads only me/permissions even when catalog_management was already granted', async () => {
  const f = fixture({ env: { META_CATALOG_ACCESS_TOKEN: '', META_CATALOG_AUTHORIZATION_PROBE_ENABLED: 'true', INSTAGRAM_RETIREMENTS_FACEBOOK_ACCESS_TOKEN: 'synthetic-existing-token' } });
  const result = await f.service.run();
  assert.equal(result.authorization.catalogManagementGranted, true);
  assert.equal(result.authorization.ready, false);
  assert.equal(result.reason, 'catalog_existing_token_not_enabled');
  assert.deepEqual(f.calls.map((c) => [c.url.pathname, c.init.method]), [['/v27.0/me/permissions', 'GET']]);
  assert.doesNotMatch(JSON.stringify(await f.service.status()), /synthetic-existing-token/);
});

test('explicit existing-token opt-in still requires granted catalog_management', async () => {
  const f = fixture({ env: { META_CATALOG_ACCESS_TOKEN: '', META_CATALOG_USE_EXISTING_FACEBOOK_TOKEN: 'true', INSTAGRAM_RETIREMENTS_FACEBOOK_ACCESS_TOKEN: 'synthetic-existing-token' }, remote: { granted: false } });
  const result = await f.service.run();
  assert.equal(result.authorization.catalogManagementGranted, false);
  assert.equal(result.status, 'authorization_required');
  assert.equal(f.calls.length, 1);
});

test('explicit existing-token opt-in validates permission and the pinned catalog/feed binding', async () => {
  const f = fixture({ env: { META_CATALOG_ACCESS_TOKEN: '', META_CATALOG_USE_EXISTING_FACEBOOK_TOKEN: 'true', INSTAGRAM_RETIREMENTS_FACEBOOK_ACCESS_TOKEN: 'synthetic-existing-token' } });
  const result = await f.service.check();
  assert.equal(f.calls[0].url.pathname, '/v27.0/me/permissions');
  assert.equal(result.authorization.source, 'existing_facebook');
  assert.equal(result.catalogValidated, true);
  assert.equal(result.status, 'catalog_matches');
  assert.equal(result.catalogConfirmed, true);
});

test('least-privilege catalog access confirms WhatsApp approval despite an empty legacy status', async () => {
  const f = fixture();
  f.remote.products[0].price = '€26,990.00';
  f.remote.products[1].price = '31.990,00 €';
  const result = await f.service.run();
  assert.equal(result.status, 'catalog_matches');
  assert.equal(result.actualCount, 2);
  assert.equal(result.whatsappVisibilityVerified, false);
  assert.equal(result.catalogConfirmed, true);
  assert.equal(f.calls.find((c) => c.url.pathname === `/v27.0/${CATALOG}`).url.searchParams.get('fields'), 'id,name');
  const productFields = f.calls.find((c) => c.url.pathname.endsWith('/products')).url.searchParams.get('fields').split(',');
  assert.ok(productFields.includes('capability_to_review_status'));
  assert.ok(productFields.includes('image_url'));
  assert.ok(productFields.includes('additional_image_urls'));
  assert.ok(productFields.includes('image_fetch_status'));
  assert.ok(!productFields.includes('review_status'));
  assert.equal(f.posts().length, 0);
  assert.equal((await f.service.status()).lastResult.status, 'catalog_matches');
  assert.ok(f.blob.calls.filter((c) => c.method === 'put').every((c) => c.options.access === 'private'));
});

test('an image-only change requests one import with matching IDs and prices', async () => {
  const audit = imageAudit();
  const products = imageProducts(audit);
  products[0].image_url = originalImages[0];
  const f = fixture({ auditSource: async () => structuredClone(audit), remote: { products } });
  const checked = await f.service.check();
  assert.equal(checked.status, 'catalog_mismatch');
  assert.deepEqual(checked.missingIds, []);
  assert.deepEqual(checked.priceMismatchIds, []);
  assert.deepEqual(checked.imageMismatchIds, [items[0].id]);
  assert.equal(checked.imagesVerified, false);
  assert.equal(checked.catalogConfirmed, false);
  assert.equal(f.posts().length, 0);
  assert.equal((await f.service.run()).status, 'import_requested');
  assert.equal((await f.service.run()).status, 'import_pending');
  assert.equal(f.posts().length, 1);
  const saved = (await f.service.status()).lastResult;
  assert.deepEqual(saved.imageMismatchIds, [items[0].id]);
  assert.equal(saved.imageRevision, audit.imageRevision);
  assert.equal(saved.imagesVerified, false);
});

test('completed image imports await FETCHED without reimporting the same image', async () => {
  const audit = imageAudit();
  const products = imageProducts(audit);
  products[0].image_url = originalImages[0];
  const f = fixture({ auditSource: async () => structuredClone(audit), remote: { products } });
  assert.equal((await f.service.run()).status, 'import_requested');
  Object.assign(f.remote.uploads[0], { end_time: new Date(TIME + 5000).toISOString(), error_count: 0, num_invalid_items: 0 });
  f.remote.products[0].image_url = audit.items[0].image_link;
  for (const status of [undefined, 'NO_STATUS', 'DIRECT_UPLOAD', 'OUTDATED', 'PARTIAL_FETCH', 'UNRECOGNISED']) {
    f.remote.products[0].image_fetch_status = status;
    const result = await f.service.run();
    assert.equal(result.status, 'images_pending', String(status));
    assert.deepEqual(result.imageMismatchIds, []);
    assert.deepEqual(result.imagePendingIds, [items[0].id]);
    assert.deepEqual(result.imageFailedIds, []);
    assert.deepEqual(result.imageFetchDetails, [{ id: items[0].id,
      status: !status || status === 'UNRECOGNISED' ? 'UNKNOWN' : status }]);
    assert.equal(result.imagesVerified, false);
    assert.equal(result.catalogConfirmed, false);
    assert.equal((await f.service.status()).active, null);
    assert.equal(f.posts().length, 1);
  }
  f.remote.products[0].image_fetch_status = 'FETCHED';
  const result = await f.service.check();
  assert.equal(result.status, 'catalog_matches');
  assert.equal(result.imagesVerified, true);
  assert.equal(result.catalogConfirmed, true);
  assert.equal((await f.service.status()).lastResult.imagesVerified, true);
  assert.equal(f.posts().length, 1);
});

test('explicit Meta fetch failures survive reload, stay separate from partial fetches and clear on a fresh successful comparison', async () => {
  const audit = textAudit();
  const products = galleryProducts(audit).map(item => ({ ...item, ...audit.expectedText[item.retailer_id] }));
  products[0].image_fetch_status = 'FETCH_FAILED';
  products[1].image_fetch_status = 'PARTIAL_FETCH';
  const f = fixture({ auditSource: async () => audit, remote: { products } });
  const result = await f.service.run();
  assert.equal(result.status, 'images_failed');
  assert.equal(result.ok, false);
  assert.equal(result.imagesVerified, false);
  assert.equal(result.catalogDataConfirmed, false);
  assert.deepEqual(result.imageFailedIds, [items[0].id]);
  assert.deepEqual(result.imagePendingIds, [items[1].id]);
  assert.deepEqual(result.imageFetchDetails, products.map(p => ({
    id: p.retailer_id, status: p.image_fetch_status, title: p.name,
  })));
  assert.deepEqual((await f.service.status()).lastResult, result);
  assert.equal(f.posts().length, 0);
  products[0].image_fetch_status = 'FETCHED';
  assert.equal((await f.service.check()).status, 'images_pending');
  products[1].image_fetch_status = 'FETCHED';
  const complete = await f.service.check();
  assert.equal(complete.catalogDataConfirmed, true);
  assert.deepEqual(complete.imageFailedIds, []);
  assert.deepEqual(complete.imageFetchDetails, []);
  assert.equal(f.posts().length, 0);
});

test('missing remote image URLs require review instead of claiming or forcing an image update', async () => {
  for (const value of [undefined, null, '', '   ', {}]) {
    const audit = imageAudit();
    const products = imageProducts(audit);
    products[0].image_url = value;
    const f = fixture({ auditSource: async () => audit, remote: { products } });
    const result = await f.service.run();
    assert.equal(result.status, 'review_required');
    assert.equal(result.reason, 'product_image_unverified');
    assert.deepEqual(result.imageUnverifiedIds, [items[0].id]);
    assert.equal(result.imagesVerified, false);
    assert.equal(result.catalogConfirmed, false);
    assert.equal(f.posts().length, 0);
  }
});

test('expected image maps must cover every item and exactly match the audited feed', async () => {
  const valid = imageAudit();
  for (const expectedImages of [null, [], {},
    { [items[0].id]: valid.expectedImages[items[0].id] },
    { ...valid.expectedImages, ID8Q33333: originalImages[0] },
    { ...valid.expectedImages, [items[0].id]: originalImages[0] }]) {
    const f = fixture({ auditSource: async () => ({ ...valid, expectedImages }) });
    const result = await f.service.run();
    assert.equal(result.status, 'source_invalid');
    assert.equal(result.reason, 'source_images_invalid');
    assert.equal(result.catalogConfirmed, false);
    assert.equal(f.calls.length, 0);
    assert.equal((await f.service.status()).active, null);
  }
});

test('unapproved image hosts, wrong vehicle IDs and modified asset URLs fail before Graph reads', async () => {
  const valid = catalogImage(items[0].id);
  for (const image of [catalogImage(items[1].id), `${valid}&extra=1`, `${valid}#fragment`,
    valid.replace('https:', 'http:'), valid.replace('.vercel.app', '.evil.test'),
    catalogImage(items[0].id, 'B'.repeat(64)), catalogImage(items[0].id, 'b'.repeat(63)),
    'https://ireland.apollo.olxcdn.com.evil.test/v1/files/photo/image',
    'https://ireland.apollo.olxcdn.com/v1/files/photo/image#fragment',
    'https://ireland.apollo.olxcdn.com/v1/files/photo/not-an-image']) {
    const f = fixture({ auditSource: async () => imageAudit([image, originalImages[1]]) });
    const result = await f.service.run();
    assert.equal(result.status, 'source_invalid', image);
    assert.equal(result.reason, 'source_images_invalid');
    assert.equal(f.calls.length, 0);
  }
});

test('only OLX resize variants share an identity; catalogue asset queries and fragments remain exact', async () => {
  const audit = imageAudit(originalImages);
  const products = imageProducts(audit);
  products[0].image_url += ';w=1920;h=1080;s=1';
  const sameOriginal = fixture({ auditSource: async () => audit, remote: { products } });
  assert.equal((await sameOriginal.service.check()).catalogConfirmed, true);
  assert.equal(sameOriginal.posts().length, 0);
  const derived = imageAudit();
  for (const remoteImage of [catalogImage(items[0].id, 'c'.repeat(64)), `${derived.items[0].image_link}&extra=1`,
    `${derived.items[0].image_link}#fragment`]) {
    const remote = imageProducts(derived);
    remote[0].image_url = remoteImage;
    const f = fixture({ auditSource: async () => derived, remote: { products: remote } });
    const result = await f.service.check();
    assert.equal(result.status, 'catalog_mismatch', remoteImage);
    assert.deepEqual(result.imageMismatchIds, [items[0].id]);
    assert.equal(result.imagesVerified, false);
    assert.equal(result.catalogConfirmed, false);
    assert.equal(f.posts().length, 0);
  }
});

test('saved reports without a fresh image marker remain unconfirmed until checked again', async () => {
  const f = fixture();
  const first = await f.service.check();
  assert.equal(first.catalogConfirmed, true, 'legacy injected audits still support a fresh comparison');
  assert.equal(first.imagesVerified, true);
  const record = f.blob.records.get(STATE);
  const state = JSON.parse(record.text);
  delete state.lastResult.imagesVerified;
  record.text = JSON.stringify(state);
  const old = (await f.service.status()).lastResult;
  assert.equal(old.status, 'catalog_matches');
  assert.equal(old.imagesVerified, false);
  assert.equal(old.catalogConfirmed, false);
  assert.equal((await f.service.check()).catalogConfirmed, true);
});

test('image revision must match the expected map and changes during revalidation prevent import', async () => {
  const invalid = fixture({ auditSource: async () => imageAudit(undefined, { imageRevision: 'f'.repeat(64) }) });
  assert.equal((await invalid.service.run()).reason, 'source_images_invalid');
  assert.equal(invalid.calls.length, 0);
  let calls = 0;
  const f = fixture({ remote: { products: imageProducts(imageAudit(originalImages)) }, auditSource: async () => {
    const asset = ++calls === 1 ? 'b'.repeat(64) : 'c'.repeat(64);
    return imageAudit([catalogImage(items[0].id, asset), originalImages[1]], { feedHash: 'd'.repeat(64) });
  } });
  const result = await f.service.run();
  assert.equal(result.status, 'source_changed');
  assert.equal(f.posts().length, 0);
  assert.equal((await f.service.status()).active, null);
});

test('unknown upload outcomes reconcile only after the expected images have been fetched', async () => {
  const audit = imageAudit();
  const f = fixture({ auditSource: async () => audit, remote: { products: imageProducts(imageAudit(originalImages)) },
    post: async () => { throw new Error('interrupted'); } });
  assert.equal((await f.service.run()).status, 'import_unknown');
  f.remote.products = imageProducts(audit);
  f.remote.products[0].image_fetch_status = 'NO_STATUS';
  assert.equal((await f.service.run()).status, 'import_unknown');
  assert.equal((await f.service.status()).active.phase, 'unknown');
  assert.equal(f.posts().length, 1);
  f.remote.products[0].image_fetch_status = 'FETCHED';
  const result = await f.service.check();
  assert.equal(result.catalogConfirmed, true);
  assert.equal((await f.service.status()).active, null);
  assert.equal(f.posts().length, 1);
});

test('image diagnostics retain only valid IDs, known states and simple reason codes through persistence', async () => {
  const diagnostics = [
    { id: items[0].id, status: 'prepared', reason: 'image_prepared', token: 'private-token', url: 'https://private.example' },
    { id: items[1].id, status: 'pending', reason: 'https://private.example/?token=private-token' },
    { id: 'invalid-id', status: 'prepared' }, { id: items[0].id, status: 'unknown' }, null,
  ];
  const expected = [{ id: items[0].id, status: 'prepared', reason: 'image_prepared' }, { id: items[1].id, status: 'pending' }];
  for (const valid of [true, false]) {
    const audit = imageAudit(undefined, { valid, reason: valid ? undefined : 'image_review_required', imageDiagnostics: diagnostics });
    const f = fixture({ auditSource: async () => audit, remote: { products: imageProducts(audit) } });
    const result = await f.service.check();
    assert.deepEqual(result.imageDiagnostics, expected);
    assert.deepEqual((await f.service.status()).lastResult.imageDiagnostics, expected);
    assert.doesNotMatch(f.blob.records.get(STATE).text, /private-token|private\.example|invalid-id/);
  }
});

test('changing any approved destination ID fails before source or Graph reads', async () => {
  for (const name of ['META_CATALOG_ID', 'META_CATALOG_FEED_ID', 'META_CATALOG_BUSINESS_ID']) {
    const f = fixture({ env: { [name]: '999999999999' } });
    const result = await f.service.run();
    assert.equal(result.status, 'check_failed');
    assert.equal(result.reason, 'meta_catalog_configuration_invalid');
    assert.equal(result.catalogConfirmed, false);
    assert.equal((await f.service.status()).configuration.valid, false);
    assert.equal(f.auditCalls(), 0);
    assert.equal(f.calls.length, 0);
  }
});

test('wrong catalogue, optional owner contradiction or feed membership prevents product reads and imports', async () => {
  for (const remote of [
    { catalog: { id: '999999999999' } },
    { catalog: { id: CATALOG, business: { id: '999999999999' } } },
    { catalog: { id: CATALOG, owner_business: { id: '999999999999' } } },
    { catalog: { id: CATALOG, business: { id: BUSINESS }, owner_business: { id: '999999999999' } } },
    { catalog: { id: CATALOG, owner_business: null } },
    { feeds: [{ id: '999999999999' }] },
    { feeds: [{ id: FEED }, { id: FEED }] },
  ]) {
    const f = fixture({ remote });
    const result = await f.service.run();
    assert.equal(result.status, 'check_failed');
    assert.match(result.reason, /mismatch$/);
    assert.equal(result.catalogValidated, false);
    assert.ok(f.calls.every((c) => !c.url.pathname.endsWith('/products')));
    assert.equal(f.posts().length, 0);
  }
});

test('an optional matching owner field preserves the least-privilege result', async () => {
  for (const key of ['business', 'owner_business']) {
    const f = fixture({ remote: { catalog: { id: CATALOG, [key]: { id: BUSINESS } } } });
    assert.equal((await f.service.check()).catalogConfirmed, true);
  }
});

test('incomplete remote pagination blocks imports and never follows provider next URLs', async () => {
  const f = fixture({ productsResponse: () => json({ data: [asProduct(items[0])], paging: { next: 'https://evil.test/?access_token=do-not-follow' } }) });
  const result = await f.service.run();
  assert.equal(result.reason, 'meta_catalog_listing_incomplete');
  assert.equal(f.posts().length, 0);
  assert.ok(f.calls.every((c) => c.url.origin === 'https://graph.facebook.com'));
});

test('products pagination reconstructs a fixed Graph endpoint from cursors', async () => {
  const f = fixture({ productsResponse: (url) => url.searchParams.has('after') ? json({ data: [asProduct(items[1])] }) :
    json({ data: [asProduct(items[0])], paging: { next: 'https://untrusted.invalid/page?access_token=hidden', cursors: { after: 'next-page' } } }) });
  assert.equal((await f.service.run()).status, 'catalog_matches');
  assert.equal(f.calls.filter((c) => c.url.pathname.endsWith('/products')).length, 2);
  assert.equal(f.posts().length, 0);
});

test('unknown price units do not cause an automatic price correction', async () => {
  const f = fixture(); f.remote.products[0].price = '2699000';
  const result = await f.service.run();
  assert.equal(result.reason, 'product_price_unverified');
  assert.deepEqual(result.priceUnverifiedIds, [items[0].id]);
  assert.equal(f.posts().length, 0);
});

test('foreign-feed products are not removed and expected IDs bound to another feed require review', async () => {
  const f = fixture();
  f.remote.products.push({ ...asProduct(items[0]), retailer_id: 'ID8Q33333', product_feed: { id: '777777777777' } });
  const first = await f.service.run();
  assert.equal(first.status, 'catalog_matches');
  assert.deepEqual(first.extraIds, []);
  f.remote.products[0].product_feed = { id: '777777777777' };
  const second = await f.service.run();
  assert.equal(second.reason, 'product_feed_unverified');
  assert.deepEqual(second.foreignFeedIds, [items[0].id]);
  assert.equal(f.posts().length, 0);
});

test('review rejection is reported separately and does not trigger a reimport of matching data', async () => {
  const f = fixture(); f.remote.products[1].capability_to_review_status = [{ key: 'WHATSAPP', value: 'REJECTED' }, { key: 'SHOPS', value: 'APPROVED' }];
  const result = await f.service.run();
  assert.equal(result.status, 'products_rejected');
  assert.deepEqual(result.rejectedIds, [items[1].id]);
  assert.equal(result.whatsappVisibilityVerified, false);
  assert.equal(f.posts().length, 0);
});

test('only one explicit WhatsApp approval can confirm the product, regardless of legacy or other-channel approval', async () => {
  for (const statuses of [
    undefined, null, '', [], {}, { WHATSAPP: 'APPROVED' },
    [{ key: 'SHOPS', value: 'APPROVED' }],
    [{ key: 'WHATSAPP', value: '' }],
    [{ key: 'WHATSAPP', value: 'NO_REVIEW' }],
    [{ key: 'WHATSAPP', value: 'PENDING' }],
    [{ key: 'WHATSAPP', value: 'OUTDATED' }],
    [{ key: 'WHATSAPP', value: 'approved' }],
    [{ key: 'WHATSAPP', value: 'UNRECOGNISED' }],
    [{ key: 'WHATSAPP' }],
    [{ key: 'WHATSAPP', value: null }],
    [{ key: 'WHATSAPP', value: 'APPROVED' }, { key: 'WHATSAPP', value: 'APPROVED' }],
    [{ key: 'WHATSAPP', value: 'APPROVED' }, { key: 'WHATSAPP', value: 'REJECTED' }],
    [{ key: 'WHATSAPP', value: 'APPROVED' }, null],
  ]) {
    const f = fixture();
    f.remote.products[0].review_status = 'approved';
    f.remote.products[0].capability_to_review_status = statuses;
    const report = await f.service.run();
    assert.equal(report.status, 'products_pending', JSON.stringify(statuses));
    assert.equal(report.catalogConfirmed, false);
    assert.deepEqual(report.pendingReviewIds, [items[0].id]);
    assert.equal(f.posts().length, 0);
  }
});

test('other channels neither confer nor veto an explicit WhatsApp approval', async () => {
  const f = fixture();
  f.remote.products[0].capability_to_review_status.push({ key: 'SHOPS', value: 'REJECTED' });
  assert.equal((await f.service.check()).catalogConfirmed, true);
});

test('per-vehicle WhatsApp review details survive status reads without changing strict legacy arrays', async () => {
  const cases = [
    ['APPROVED', 'approved', 'whatsapp_approved'],
    ['REJECTED', 'rejected', 'whatsapp_rejected'],
    ['PENDING', 'pending', 'whatsapp_pending'],
    ['NO_REVIEW', 'no_review', 'whatsapp_no_review'],
    ['OUTDATED', 'outdated', 'whatsapp_outdated'],
    [undefined, 'unverified', 'missing_status_field'],
    ['PRIVATE_PROVIDER_VALUE', 'unverified', 'unrecognized_whatsapp_status'],
  ];
  for (const [value, status, reason] of cases) {
    const audit = textAudit();
    const products = galleryProducts(audit).map(item => ({ ...item, ...audit.expectedText[item.retailer_id] }));
    products[0].capability_to_review_status = value === undefined ? undefined : [{ key: 'WHATSAPP', value }];
    const f = fixture({ auditSource: async () => structuredClone(audit), remote: { products } });
    const report = await f.service.check();
    assert.equal(report.reviewDetails.length, audit.items.length);
    assert.deepEqual(report.reviewDetails[0], { id: items[0].id, title: audit.items[0].title, status, reason });
    assert.equal(report.reviewDetails[1].status, 'approved');
    assert.deepEqual(report.pendingReviewIds, ['approved', 'rejected'].includes(status) ? [] : [items[0].id]);
    assert.deepEqual(report.rejectedIds, status === 'rejected' ? [items[0].id] : []);
    assert.equal(report.catalogConfirmed, status === 'approved');
    assert.deepEqual((await f.service.status()).lastResult.reviewDetails, report.reviewDetails);
    assert.doesNotMatch(JSON.stringify(report), /PRIVATE_PROVIDER_VALUE/);
    assert.equal(f.posts().length, 0);
  }
});

test('a later explicit approval clears an earlier pending state through checking alone', async () => {
  const f = fixture();
  f.remote.products[0].capability_to_review_status = [{ key: 'WHATSAPP', value: 'PENDING' }];
  assert.equal((await f.service.check()).reviewDetails[0].status, 'pending');
  f.remote.products[0].capability_to_review_status = [{ key: 'WHATSAPP', value: 'APPROVED' }];
  const approved = await f.service.check();
  assert.equal(approved.reviewDetails[0].status, 'approved');
  assert.deepEqual(approved.pendingReviewIds, []);
  assert.equal(approved.catalogConfirmed, true);
  assert.equal(f.posts().length, 0);
});

test('a missing Meta product has an explicit diagnosis without becoming a channel-review pending item', async () => {
  const f = fixture();
  f.remote.products.shift();
  const report = await f.service.check();
  assert.equal(report.reviewDetails[0].reason, 'product_missing');
  assert.deepEqual(report.missingIds, [items[0].id]);
  assert.deepEqual(report.pendingReviewIds, []);
  assert.equal(report.catalogConfirmed, false);
  assert.equal(f.posts().length, 0);
});

test('cached monitoring preserves the original source check time separately from the fresh Meta check', async () => {
  const sourceTime = new Date(TIME - 45 * 60_000).toISOString();
  const audit = textAudit();
  const products = galleryProducts(audit).map(item => ({ ...item, ...audit.expectedText[item.retailer_id] }));
  const f = fixture({ auditSource: async () => ({ ...structuredClone(audit),
    comparisonBasis: 'saved_snapshot', checkedAt: sourceTime }), remote: { products } });
  const report = await f.service.check();
  assert.equal(report.comparisonBasis, 'saved_snapshot');
  assert.equal(report.sourceCheckedAt, sourceTime);
  assert.equal(report.checkedAt, new Date(TIME).toISOString());
  const persisted = (await f.service.status()).lastResult;
  assert.equal(persisted.comparisonBasis, 'saved_snapshot');
  assert.equal(persisted.sourceCheckedAt, sourceTime);
  assert.equal(f.posts().length, 0);
});

test('live source checks identify their basis and malformed audit dates are never exposed', async () => {
  for (const checkedAt of [new Date(TIME).toISOString(), 'PRIVATE_INVALID_DATE']) {
    const f = fixture({ auditSource: async () => ({ valid: true, sourceCount: items.length,
      expectedCount: items.length, items: structuredClone(items), checkedAt }) });
    const report = await f.service.check();
    assert.equal(report.comparisonBasis, 'live_source');
    assert.equal(report.sourceCheckedAt, checkedAt === 'PRIVATE_INVALID_DATE' ? null : checkedAt);
    assert.doesNotMatch(JSON.stringify(report), /PRIVATE_INVALID_DATE/);
  }
});

test('data confirmation is independent of WhatsApp approval and publication with complete galleries', async () => {
  const audit = galleryAudit();
  for (const [patch, status] of [
    [{}, 'catalog_matches'],
    [{ capability_to_review_status: [{ key: 'WHATSAPP', value: 'PENDING' }] }, 'products_pending'],
    [{ visibility: undefined }, 'products_pending'],
    [{ capability_to_review_status: [{ key: 'WHATSAPP', value: 'REJECTED' }] }, 'products_rejected'],
  ]) {
    const products = galleryProducts(audit);
    Object.assign(products[0], patch);
    const f = fixture({ remote: { products }, auditSource: async () => audit });
    const result = await f.service.run();
    assert.equal(result.status, status);
    assert.equal(result.catalogDataConfirmed, true);
    assert.equal(result.catalogConfirmed, status === 'catalog_matches');
    assert.equal(result.whatsappVisibilityVerified, false);
    assert.equal((await f.service.status()).lastResult.catalogDataConfirmed, true);
    assert.equal(f.posts().length, 0);
  }
});

test('matching totals cannot confirm data with a real mismatch, uncertain Meta fields or unfinished import', async () => {
  const audit = galleryAudit();
  for (const [patch, status] of [
    [{ retailer_id: 'ID8WrongOne' }, 'catalog_mismatch'],
    [{ product_feed: { id: '999999' } }, 'review_required'],
    [{ price: '29999 EUR' }, 'catalog_mismatch'],
    [{ price: '2699000' }, 'review_required'],
    [{ availability: 'out of stock' }, 'catalog_mismatch'],
    [{ image_url: originalImages[1] }, 'catalog_mismatch'],
    [{ additional_image_urls: [] }, 'catalog_mismatch'],
    [{ additional_image_urls: ['https://example.invalid/unknown.jpg'] }, 'review_required'],
    [{ image_fetch_status: 'PARTIAL_FETCH' }, 'images_pending'],
    [{ image_fetch_status: 'PARTIAL_FETCH', capability_to_review_status: [{ key: 'WHATSAPP', value: 'REJECTED' }] }, 'products_rejected'],
  ]) {
    const products = galleryProducts(audit);
    Object.assign(products[0], patch);
    const f = fixture({ remote: { products }, auditSource: async () => audit });
    const result = await f.service.check();
    assert.equal(result.status, status, JSON.stringify(patch));
    assert.equal(result.expectedCount, result.actualCount);
    assert.equal(result.catalogDataConfirmed, false);
    assert.equal((await f.service.status()).lastResult.catalogDataConfirmed, false);
  }
  for (const [startedAt, expected] of [[TIME, 'import_pending'], [TIME - 31 * 60_000, 'review_required']]) {
    const f = fixture({ remote: { products: galleryProducts(audit),
      uploads: [{ id: '999999', start_time: new Date(startedAt).toISOString() }] }, auditSource: async () => audit });
    const result = await f.service.check();
    assert.equal(result.status, expected);
    assert.equal(result.imagesVerified, true);
    assert.equal(result.catalogDataConfirmed, false);
  }
});

test('stored data confirmation is rebuilt from complete evidence and never inherited from a stored flag', async () => {
  const audit = galleryAudit();
  const products = galleryProducts(audit);
  products[0].capability_to_review_status = [];
  const f = fixture({ remote: { products }, auditSource: async () => audit });
  assert.equal((await f.service.check()).catalogDataConfirmed, true);
  const record = f.blob.records.get(STATE);
  const state = JSON.parse(record.text);
  const report = state.lastResult;
  delete report.catalogDataConfirmed;
  delete report.imageFailedIds;
  delete report.imageFetchDetails;
  record.text = JSON.stringify(state);
  assert.equal((await f.service.status()).lastResult.catalogDataConfirmed, true);

  for (const patch of [
    { imageRevision: undefined }, { additionalImageRevision: undefined }, { imagesVerified: false },
    { sourceValid: false }, { catalogValidated: false }, { authorization: { ready: false } }, { ok: false },
    { checkedAt: undefined }, { feedProductCount: 1 }, { feedProductCount: undefined }, { expectedCount: 0, feedProductCount: 0 },
    { priceMismatchIds: undefined }, { foreignFeedIds: [null] }, { imageFailedIds: [items[0].id] },
    { import: undefined }, { import: { pending: false } }, { import: { pending: true, unverified: false } },
    { import: { pending: false, unverified: true } }, { status: 'check_deferred' },
  ]) {
    state.lastResult = { ...report, ...patch, catalogDataConfirmed: true };
    record.text = JSON.stringify(state);
    assert.equal((await f.service.status()).lastResult.catalogDataConfirmed, false, JSON.stringify(patch));
  }
});

test('check reports missing entries without importing; pending uploads block run', async () => {
  const f = fixture({ remote: { products: [asProduct(items[0])] } });
  const first = await f.service.check();
  assert.equal(first.status, 'catalog_mismatch');
  assert.deepEqual(first.missingIds, [items[1].id]);
  f.remote.uploads.push({ id: '800000000001', start_time: new Date(TIME - 1000).toISOString() });
  assert.equal((await f.service.run()).status, 'import_pending');
  assert.equal(f.posts().length, 0);
});

test('valid mismatch claims intent before POST and a repeated run cannot upload twice', async () => {
  const f = fixture({ remote: { products: [asProduct(items[0])] } });
  const first = await f.service.run();
  assert.equal(first.status, 'import_requested');
  assert.equal(first.import.requestedId, '900000000001');
  assert.equal(f.auditCalls(), 2);
  assert.equal((await f.service.run()).status, 'import_pending');
  assert.equal(f.posts().length, 1);
});

test('source rejection and a source change just before import preserve the destination', async () => {
  const invalid = fixture({ auditSource: async () => ({ valid: false, reason: 'inventory_count_mismatch' }) });
  assert.equal((await invalid.service.run()).status, 'source_invalid');
  assert.equal(invalid.calls.length, 0);
  let audits = 0;
  const changed = fixture({ remote: { products: [] }, auditSource: async () => {
    audits++; return { valid: true, expectedCount: 2, items: items.map((item) => ({ ...item, price: audits > 1 ? '10000.00 EUR' : item.price })) };
  } });
  assert.equal((await changed.service.run()).status, 'source_changed');
  assert.equal(changed.posts().length, 0);
});

test('sync must be explicitly enabled and cannot mutate from a preview deployment', async () => {
  for (const env of [{ META_CATALOG_SYNC_ENABLED: 'false' }, { VERCEL_ENV: 'preview' }]) {
    const f = fixture({ env, remote: { products: [] } });
    const result = await f.service.run();
    assert.ok(['sync_disabled', 'production_required'].includes(result.status));
    assert.equal(f.posts().length, 0);
  }
});

test('concurrent runs claim the same state with ETag and produce at most one upload', async () => {
  const blob = memoryBlob();
  const first = fixture({ blob, remote: { products: [] } });
  const second = fixture({ blob, remote: first.remote });
  const results = await Promise.all([first.service.run(), second.service.run()]);
  assert.equal(first.posts().length + second.posts().length, 1);
  assert.ok(results.some((r) => r.status === 'busy'));
});

test('an unknown upload outcome survives retries without another POST', async () => {
  const f = fixture({ remote: { products: [] }, post: async () => { throw new Error('synthetic-secret-token must never leak'); } });
  const first = await f.service.run();
  assert.equal(first.status, 'import_unknown');
  assert.equal((await f.service.status()).active.phase, 'unknown');
  assert.equal((await f.service.run()).status, 'import_unknown');
  assert.equal(f.posts().length, 1);
  assert.doesNotMatch(JSON.stringify(await f.service.status()), /synthetic-secret-token/);
});

test('known upload completion reconciles state, without claiming WhatsApp visibility', async () => {
  const f = fixture({ remote: { products: [] } });
  await f.service.run();
  f.remote.uploads[0].end_time = new Date(TIME + 5000).toISOString();
  f.remote.uploads[0].error_count = 0;
  f.remote.uploads[0].num_invalid_items = 0;
  f.remote.products = items.map(asProduct);
  const result = await f.service.check();
  assert.equal(result.status, 'catalog_matches');
  assert.equal((await f.service.status()).active, null);
  assert.equal(result.whatsappVisibilityVerified, false);
  assert.equal(f.posts().length, 1);
});

test('a completed upload that still differs requires review instead of uploading the same snapshot again', async () => {
  const f = fixture({ remote: { products: [] } });
  await f.service.run();
  f.remote.uploads[0].end_time = new Date(TIME + 5000).toISOString();
  f.remote.uploads[0].error_count = 1;
  const result = await f.service.run();
  assert.equal(result.reason, 'completed_import_still_differs');
  assert.equal(f.posts().length, 1);
});

test('later unrelated uploads cannot clear an unknown request', async () => {
  const f = fixture({ remote: { products: [] }, post: async () => { throw new Error('request interrupted'); } });
  await f.service.run();
  f.remote.uploads.push({ id: '900000000099', start_time: new Date(TIME + 3_600_000).toISOString(), end_time: new Date(TIME + 3_605_000).toISOString(), url: META_CATALOG_FEED_URL });
  assert.equal((await f.service.run()).status, 'import_unknown');
  assert.equal(f.posts().length, 1);
});

test('provider error bodies and authentication headers are never exposed in results or stored reports', async () => {
  const f = fixture({ remote: { products: [] }, post: async () => json({ error: { code: 200, message: 'synthetic-catalog-token is denied at a secret URL' } }, 403) });
  const result = await f.service.run();
  assert.equal(result.status, 'import_rejected');
  assert.equal(result.metaCode, 200);
  assert.equal(result.metaStatus, 403);
  assert.doesNotMatch(JSON.stringify(result), /synthetic-catalog-token|secret URL/);
  assert.doesNotMatch(f.blob.records.get(STATE).text, /synthetic-catalog-token|secret URL|Authorization/);
  assert.equal((await f.service.status()).active, null);
});

test('an empty injected source is rejected before any Graph request', async () => {
  const f = fixture({ auditSource: async () => ({ valid: true, expectedCount: 0, items: [] }) });
  assert.equal((await f.service.run()).status, 'source_invalid');
  assert.equal(f.calls.length, 0);
});

test('all nine feed fields participate in the last-moment source check', async () => {
  let audits = 0;
  const f = fixture({ remote: { products: [] }, auditSource: async () => {
    audits++;
    return { valid: true, expectedCount: 2, items: items.map((item) => ({ ...item, title: audits === 1 ? 'Original title' : 'Changed title' })) };
  } });
  assert.equal((await f.service.run()).status, 'source_changed');
  assert.equal(f.posts().length, 0);
});

test('a Meta hourly upload in the same time window does not identify an unknown POST', async () => {
  const f = fixture({ remote: { products: [] }, post: async () => { throw new Error('interrupted'); } });
  await f.service.run();
  f.remote.uploads.push({ id: '900000000009', start_time: new Date(TIME).toISOString(), end_time: new Date(TIME + 5000).toISOString(),
    error_count: 0, num_invalid_items: 0, url: META_CATALOG_FEED_URL });
  assert.equal((await f.service.run()).status, 'import_unknown');
  assert.equal((await f.service.status()).active.uploadId, null);
  assert.equal(f.posts().length, 1);
});

test('a confirmed matching snapshot can resolve an unknown desired outcome without attributing any upload', async () => {
  const f = fixture({ remote: { products: [] }, post: async () => { throw new Error('interrupted'); } });
  await f.service.run();
  f.remote.products = items.map(asProduct);
  const result = await f.service.run();
  assert.equal(result.status, 'catalog_matches');
  assert.equal(result.catalogConfirmed, true);
  assert.equal((await f.service.status()).active, null);
  const state = JSON.parse(f.blob.records.get(STATE).text);
  assert.equal(state.lastReconciliation.method, 'catalog_snapshot');
  assert.equal(state.lastCompletedUpload, undefined);
  assert.equal(f.posts().length, 1);
});

test('unknown product review status and incomplete upload counts cannot confirm success', async () => {
  const f = fixture(); delete f.remote.products[0].capability_to_review_status;
  const first = await f.service.run();
  assert.equal(first.status, 'products_pending');
  assert.equal(first.catalogConfirmed, false);
  f.remote.products = items.map(asProduct);
  f.remote.uploads.push({ id: '800000000009', start_time: new Date(TIME - 5000).toISOString(), end_time: new Date(TIME - 1000).toISOString() });
  const second = await f.service.run();
  assert.equal(second.reason, 'upload_completion_unverified');
  assert.equal(second.catalogConfirmed, false);
  assert.equal(f.posts().length, 0);
});

test('an old incomplete upload does not outweigh a newer completed upload', async () => {
  const f = fixture({ remote: { uploads: [
    { id: '800000000001', start_time: new Date(TIME - 86_400_000).toISOString() },
    { id: '800000000002', start_time: new Date(TIME - 10_000).toISOString(), end_time: new Date(TIME - 1000).toISOString(), error_count: 0, num_invalid_items: 0 },
  ] } });
  const result = await f.service.run();
  assert.equal(result.status, 'catalog_matches');
  assert.equal(result.catalogConfirmed, true);
  assert.equal(f.posts().length, 0);
});

test('a low remaining budget persists a fresh deferred result without reading the source or Meta', async () => {
  for (const [action, runBudgetMs] of [['run', 1], ['check', 29999]]) {
    const previous = fixture();
    assert.equal((await previous.service.check()).catalogConfirmed, true);
    const before = JSON.parse(previous.blob.records.get(STATE).text);
    const checkedAt = TIME + 5 * 60_000;
    const f = fixture({ blob: previous.blob, runBudgetMs, now: () => checkedAt, runtimeNow: () => 0 });
    const result = await f.service[action]();
    assert.equal(result.status, 'check_deferred');
    assert.equal(result.reason, 'meta_catalog_budget_exhausted');
    assert.equal(result.checkedAt, new Date(checkedAt).toISOString());
    assert.equal(result.catalogConfirmed, false);
    assert.equal(result.imagesVerified, false);
    assert.equal(result.sourceValid, false);
    assert.equal(f.auditCalls(), 0);
    assert.equal(f.calls.length, 0);
    const saved = JSON.parse(f.blob.records.get(STATE).text);
    assert.deepEqual(saved.lastResult, result);
    assert.deepEqual(saved.lastValidSource, before.lastValidSource);
    assert.equal(saved.active, null);
    assert.deepEqual((await f.service.status()).lastResult, result);
  }
});

test('insufficient budget before revalidation defers without a durable upload intent', async () => {
  let runtime = 0;
  const f = fixture({ runtimeNow: () => runtime, productsResponse: () => { runtime = 130_000; return json({ data: [] }); } });
  const result = await f.service.run();
  assert.equal(result.status, 'check_deferred');
  assert.equal(f.auditCalls(), 1);
  assert.equal((await f.service.status()).active, null);
  assert.equal(f.posts().length, 0);
});

test('at least thirty seconds remain before persisting an upload intent', async () => {
  let runtime = 0; let audits = 0;
  const f = fixture({ runtimeNow: () => runtime, remote: { products: [] }, auditSource: async () => {
    if (++audits === 2) runtime = 155_000;
    return { valid: true, expectedCount: 2, items };
  } });
  assert.equal((await f.service.run()).status, 'check_deferred');
  assert.equal((await f.service.status()).active, null);
  assert.equal(f.posts().length, 0);
});

test('pagination stops when the global runtime budget expires', async () => {
  let runtime = 0;
  const f = fixture({ runtimeNow: () => runtime, productsResponse: () => {
    runtime = 181_000; return json({ data: [asProduct(items[0])], paging: { next: 'https://ignored.invalid', cursors: { after: 'more' } } });
  } });
  const result = await f.service.run();
  assert.equal(result.status, 'check_deferred');
  assert.equal(f.calls.filter((c) => c.url.pathname.endsWith('/products')).length, 1);
  assert.equal(f.posts().length, 0);
});

const SNAPSHOT_HASH = 'a'.repeat(64);
const SNAPSHOT_URL = `https://autovalorpt-assistente.vercel.app/api/stock?integration=stock-feed&snapshot=${SNAPSHOT_HASH}`;
const snapshotAudit = (feedUrl = SNAPSHOT_URL) => ({ valid: true, sourceCount: items.length, expectedCount: items.length,
  items: structuredClone(items), feedHash: SNAPSHOT_HASH, feedUrl });

test('snapshot import uses the exact immutable URL while preserving the existing catalogue binding', async () => {
  const legacy = fixture();
  assert.equal((await legacy.service.check()).catalogConfirmed, true);
  const oldBinding = JSON.parse(legacy.blob.records.get(STATE).text).binding;
  const current = fixture({ blob: legacy.blob, remote: { products: [] }, feedUrl: SNAPSHOT_URL,
    auditSource: async () => snapshotAudit() });
  assert.equal((await current.service.run()).status, 'import_requested');
  const state = JSON.parse(current.blob.records.get(STATE).text);
  assert.equal(state.binding, oldBinding);
  assert.equal(state.active.feedUrl, SNAPSHOT_URL);
  assert.equal(state.active.fingerprint, SNAPSHOT_HASH);
  assert.equal(state.lastValidSource.feedUrl, SNAPSHOT_URL);
  assert.equal(current.posts().length, 1);
  current.remote.uploads[0] = { ...current.remote.uploads[0], end_time: new Date(TIME + 5000).toISOString(), error_count: 0, num_invalid_items: 0 };
  current.remote.products = items.map(asProduct);
  assert.equal((await current.service.check()).catalogConfirmed, true);
  assert.equal((await current.service.status()).active, null);
  assert.equal(current.posts().length, 1);
});

test('forged, mutable or mismatched snapshot URLs fail before Graph or an import intent', async () => {
  for (const feedUrl of [null, '', SNAPSHOT_URL.replace('https:', 'http:'),
    SNAPSHOT_URL.replace('.vercel.app', '.evil.test'), `${SNAPSHOT_URL}&extra=1`, `${SNAPSHOT_URL}#fragment`,
    SNAPSHOT_URL.replace(SNAPSHOT_HASH, 'b'.repeat(64)), SNAPSHOT_URL.replace(SNAPSHOT_HASH, 'A'.repeat(64)),
    SNAPSHOT_URL.replace('?integration=stock-feed&snapshot=', '?snapshot=')]) {
    const f = fixture({ remote: { products: [] }, auditSource: async () => snapshotAudit(feedUrl) });
    const result = await f.service.run();
    assert.equal(result.status, 'source_invalid', String(feedUrl));
    assert.equal(result.reason, 'source_feed_url_invalid');
    assert.equal(f.calls.length, 0);
    assert.equal((await f.service.status()).active, null);
  }
});

test('transport changes during revalidation prevent an import even with the same fingerprint', async () => {
  let audits = 0;
  const f = fixture({ remote: { products: [] }, auditSource: async () => snapshotAudit(++audits === 1 ? META_CATALOG_FEED_URL : SNAPSHOT_URL) });
  assert.equal((await f.service.run()).status, 'source_changed');
  assert.equal(f.posts().length, 0);
  assert.equal((await f.service.status()).active, null);
});

test('an unrelated URL cannot reconcile a known snapshot import even if the upload ID matches', async () => {
  for (const wrongUrl of [undefined, META_CATALOG_FEED_URL, SNAPSHOT_URL.replace(SNAPSHOT_HASH, 'b'.repeat(64)), 'https://evil.test/feed.csv']) {
    const f = fixture({ remote: { products: [] }, feedUrl: SNAPSHOT_URL, auditSource: async () => snapshotAudit() });
    await f.service.run();
    f.remote.uploads[0] = { ...f.remote.uploads[0], url: wrongUrl, end_time: new Date(TIME + 5000).toISOString(), error_count: 0, num_invalid_items: 0 };
    f.remote.products = items.map(asProduct);
    assert.equal((await f.service.run()).status, 'import_pending', String(wrongUrl));
    assert.equal((await f.service.status()).active.uploadId, '900000000001');
    assert.equal(f.posts().length, 1);
  }
});

test('an old Google import reconciles by its original URL after switching source providers', async () => {
  const legacy = fixture({ remote: { products: [] } });
  await legacy.service.run();
  const stored = legacy.blob.records.get(STATE);
  const state = JSON.parse(stored.text);
  delete state.active.feedUrl; // Version-1 records created before transport support.
  stored.text = JSON.stringify(state);
  legacy.remote.uploads[0] = { ...legacy.remote.uploads[0], end_time: new Date(TIME + 5000).toISOString(), error_count: 0, num_invalid_items: 0 };
  legacy.remote.products = items.map(asProduct);
  const current = fixture({ blob: legacy.blob, remote: legacy.remote, feedUrl: SNAPSHOT_URL,
    auditSource: async () => snapshotAudit() });
  const report = await current.service.check();
  assert.equal(report.catalogConfirmed, true);
  assert.equal((await current.service.status()).active, null);
  assert.equal(JSON.parse(stored.text).binding, state.binding);
  assert.equal(current.posts().length, 0);
});

test('unknown legacy imports stay blocked when a different snapshot becomes current', async () => {
  const legacy = fixture({ remote: { products: [] }, post: async () => { throw new Error('interrupted'); } });
  await legacy.service.run();
  const current = fixture({ blob: legacy.blob, remote: { products: items.map(asProduct) }, feedUrl: SNAPSHOT_URL,
    auditSource: async () => snapshotAudit() });
  assert.equal((await current.service.run()).status, 'import_unknown');
  assert.equal((await current.service.status()).active.phase, 'unknown');
  assert.equal(current.posts().length, 0);
});

test('production run migrates both known Google schedules and preserves their cadence', async () => {
  const schedule = { id: '123456789', interval: 'HOURLY', interval_count: 1, minute: 15,
    timezone: 'Europe/Lisbon', url: META_CATALOG_FEED_URL };
  const update = { interval: 'DAILY', hour: 8, minute: 0, url: META_CATALOG_FEED_URL };
  const f = fixture({ remote: { feed: { id: FEED, schedule, update_schedule: update } },
    auditSource: async () => snapshotAudit() });
  const report = await f.service.run();
  assert.equal(report.catalogConfirmed, true);
  assert.equal(report.feedScheduleVerified, true);
  assert.equal(f.posts().length, 1);
  assert.equal(f.posts()[0].url.pathname, `/v27.0/${FEED}`);
  assert.equal(f.posts()[0].url.searchParams.has('fields'), false, 'schedule confirmation uses the independent GET');
  assert.deepEqual(report.feedScheduleCheck.write, acknowledgedScheduleWrite);
  const payload = Object.fromEntries(new URLSearchParams(f.posts()[0].init.body));
  assert.deepEqual(JSON.parse(payload.schedule), { interval: 'HOURLY', interval_count: 1, minute: 15,
    timezone: 'Europe/Lisbon', url: META_CATALOG_LATEST_FEED_URL });
  assert.deepEqual(JSON.parse(payload.update_schedule), { ...update, url: META_CATALOG_LATEST_FEED_URL });
  assert.equal(f.calls.filter(call => call.url.pathname === `/v27.0/${FEED}` && call.init.method === 'GET').length, 2);
  assert.equal((await f.service.run()).feedScheduleVerified, true);
  assert.equal(f.posts().length, 1, 'readback prevents an unnecessary repeated migration');
});

test('already migrated and absent schedules require no write', async () => {
  for (const feed of [{ id: FEED }, { id: FEED, schedule: null, update_schedule: {} },
    { id: FEED, schedule: { interval: 'HOURLY', url: META_CATALOG_LATEST_FEED_URL } }]) {
    const f = fixture({ remote: { feed }, auditSource: async () => snapshotAudit() });
    assert.equal((await f.service.run()).feedScheduleVerified, true);
    assert.equal(f.posts().length, 0);
  }
});

test('foreign or malformed schedules fail closed before any import or schedule update', async () => {
  for (const schedule of [
    { interval: 'HOURLY', url: 'https://foreign.example/feed.csv' },
    { interval: 'HOURLY', url: META_CATALOG_FEED_URL, username: 'private-user' },
    { interval: 'HOURLY', url: META_CATALOG_FEED_URL, password: 'not-to-send' },
    { interval: 'HOURLY', url: META_CATALOG_FEED_URL, minute: 90 },
    { interval: 'UNRECOGNIZED', url: META_CATALOG_FEED_URL },
  ]) {
    const f = fixture({ remote: { products: [], feed: { id: FEED, schedule } }, auditSource: async () => snapshotAudit() });
    const report = await f.service.run();
    assert.equal(report.status, 'check_failed'); assert.equal(report.reason, 'meta_catalog_schedule_invalid');
    assert.equal(f.posts().length, 0); assert.equal((await f.service.status()).active, null);
    assert.doesNotMatch(f.blob.records.get(STATE).text, /not-to-send|private-user|foreign.example/);
  }
});

test('check and non-production or disabled runs cannot change an existing schedule', async () => {
  for (const variant of [{ check: true }, { env: { VERCEL_ENV: 'preview' } }, { env: { META_CATALOG_SYNC_ENABLED: 'false' } }]) {
    const f = fixture({ env: variant.env, remote: { feed: { id: FEED, schedule: { interval: 'HOURLY', url: META_CATALOG_FEED_URL } } },
      auditSource: async () => snapshotAudit() });
    await (variant.check ? f.service.check() : f.service.run());
    assert.equal(f.posts().length, 0);
    assert.equal(f.remote.feed.schedule.url, META_CATALOG_FEED_URL);
  }
});

test('a failed schedule readback blocks catalogue import and does not retry the write within the run', async () => {
  const f = fixture({ remote: { products: [], feed: { id: FEED, schedule: { interval: 'HOURLY', url: META_CATALOG_FEED_URL } } },
    auditSource: async () => snapshotAudit(), schedulePost: () => json({ success: true }) });
  const report = await f.service.run();
  assert.equal(report.reason, 'meta_catalog_schedule_unconfirmed');
  assert.deepEqual(report.feedScheduleCheck, { mismatches: ['schedule.url'], sources: { schedule: 'legacy', update_schedule: 'absent' },
    write: acknowledgedScheduleWrite });
  assert.deepEqual((await f.service.status()).lastResult.feedScheduleCheck, report.feedScheduleCheck);
  assert.equal(f.posts().length, 1);
  assert.equal(f.posts()[0].url.pathname, `/v27.0/${FEED}`);
  assert.equal((await f.service.status()).active, null);
});

test('an explicit false schedule acknowledgement is rejected even with HTTP 200', async () => {
  const f = fixture({ remote: { products: [], feed: { id: FEED, schedule: { interval: 'HOURLY', url: META_CATALOG_FEED_URL } } },
    auditSource: async () => snapshotAudit(), schedulePost: () => json({ success: false, message: 'private-provider-message', token: 'private-token' }) });
  const report = await f.service.run();
  assert.equal(report.reason, 'meta_catalog_provider_rejected');
  assert.equal(report.metaStatus, 200);
  assert.equal(report.catalogConfirmed, false);
  assert.equal(report.feedScheduleCheck.write.acknowledged, false);
  assert.equal(f.posts().length, 1);
  assert.equal(f.calls.filter(call => call.url.pathname === `/v27.0/${FEED}` && call.init.method === 'GET').length, 1);
  assert.equal((await f.service.status()).active, null);
  assert.deepEqual((await f.service.status()).lastResult.feedScheduleCheck, report.feedScheduleCheck);
  assert.doesNotMatch(f.blob.records.get(STATE).text, /private-provider-message|private-token/);
});

test('an unknown schedule acknowledgement remains unknown and cannot bypass unchanged readback', async () => {
  const f = fixture({ remote: { products: [], feed: { id: FEED, schedule: { interval: 'HOURLY', url: META_CATALOG_FEED_URL } } },
    auditSource: async () => snapshotAudit(), schedulePost: () => json({ success: 'true', private: 'not-to-save' }) });
  const report = await f.service.run();
  assert.equal(report.reason, 'meta_catalog_schedule_unconfirmed');
  assert.equal(report.feedScheduleCheck.write.acknowledged, null);
  assert.equal(report.feedScheduleCheck.write.readbackPresent, false);
  assert.deepEqual(report.feedScheduleCheck.mismatches, ['schedule.url']);
  assert.equal(f.posts().length, 1);
  assert.doesNotMatch(f.blob.records.get(STATE).text, /not-to-save/);
});

test('POST read-after-write is diagnosed separately and cannot replace the independent GET', async () => {
  const f = fixture({ remote: { products: [], feed: { id: FEED, schedule: { interval: 'HOURLY', url: META_CATALOG_FEED_URL } } },
    auditSource: async () => snapshotAudit(), schedulePost: () => json({ success: true, id: FEED,
      schedule: { interval: 'HOURLY', url: META_CATALOG_LATEST_FEED_URL }, private: 'not-to-save' }) });
  const report = await f.service.run();
  assert.equal(report.reason, 'meta_catalog_schedule_unconfirmed');
  assert.deepEqual(report.feedScheduleCheck, { mismatches: ['schedule.url'], sources: { schedule: 'legacy', update_schedule: 'absent' },
    write: { acknowledged: true, readbackPresent: true, feedIdentityMatches: true, sources: { schedule: 'server', update_schedule: 'absent' } } });
  assert.equal(report.catalogConfirmed, false);
  assert.equal(f.posts().length, 1);
  assert.doesNotMatch(JSON.stringify(report.feedScheduleCheck), /https:|not-to-save/);
});

test('node-shaped POST read-after-write still requires matching independent schedule verification', async () => {
  const f = fixture({ remote: { feed: { id: FEED, schedule: { interval: 'HOURLY', url: META_CATALOG_FEED_URL } } },
    auditSource: async () => snapshotAudit(), schedulePost: (_url, init, remote) => {
      remote.feed.schedule = JSON.parse(new URLSearchParams(init.body).get('schedule'));
      return json(remote.feed);
    } });
  const report = await f.service.run();
  assert.equal(report.catalogConfirmed, true);
  assert.equal(report.feedScheduleVerified, true);
  assert.deepEqual(report.feedScheduleCheck.write, { acknowledged: null, readbackPresent: true, feedIdentityMatches: true,
    sources: { schedule: 'server', update_schedule: 'absent' } });
  assert.equal(f.calls.filter(call => call.url.pathname === `/v27.0/${FEED}` && call.init.method === 'GET').length, 2);
});

test('schedule readback reports only field names and source classes when cadence or presence changes', async () => {
  const f = fixture({ remote: { products: [], feed: { id: FEED,
    schedule: { interval: 'DAILY', hour: 8, minute: 15, timezone: 'Europe/Lisbon', url: META_CATALOG_FEED_URL } } },
    auditSource: async () => snapshotAudit(), schedulePost: (_url, init, remote) => {
      remote.feed.schedule = { ...JSON.parse(new URLSearchParams(init.body).get('schedule')), hour: 9, minute: 30 };
      remote.feed.update_schedule = { interval: 'HOURLY', url: META_CATALOG_LATEST_FEED_URL };
      return json({ success: true });
    } });
  const report = await f.service.run();
  assert.equal(report.reason, 'meta_catalog_schedule_unconfirmed');
  assert.deepEqual(report.feedScheduleCheck, { mismatches: ['schedule.hour', 'schedule.minute', 'update_schedule.presence'],
    sources: { schedule: 'server', update_schedule: 'server' }, write: acknowledgedScheduleWrite });
  assert.equal(report.catalogConfirmed, false);
  assert.equal(f.posts().length, 1);
  assert.doesNotMatch(JSON.stringify(report.feedScheduleCheck), /https:|Europe|synthetic/);
});

test('schedule readback identity mismatch is diagnosed without returning the unexpected identifier', async () => {
  const f = fixture({ remote: { products: [], feed: { id: FEED, schedule: { interval: 'HOURLY', url: META_CATALOG_FEED_URL } } },
    auditSource: async () => snapshotAudit(), schedulePost: (_url, _init, remote) => {
      remote.feed.id = 'untrusted-private-identifier';
      return json({ success: true });
    } });
  const report = await f.service.run();
  assert.equal(report.reason, 'meta_catalog_schedule_unconfirmed');
  assert.deepEqual(report.feedScheduleCheck.mismatches, ['feed.id']);
  assert.doesNotMatch(JSON.stringify(report), /untrusted-private-identifier/);
  assert.equal(f.posts().length, 1);
});

test('persisted schedule diagnosis strips unrecognized fields and values', async () => {
  const f = fixture();
  await f.service.run();
  const record = f.blob.records.get(STATE); const state = JSON.parse(record.text);
  state.lastResult.feedScheduleCheck = { mismatches: ['schedule.url', 'schedule.password', 'sensitive-value', 'schedule.url'],
    sources: { schedule: 'server', update_schedule: 'https://secret.example/?token=secret', password: 'secret' }, raw: 'secret',
    write: { acknowledged: 'secret', readbackPresent: 'secret', feedIdentityMatches: 'secret',
      sources: { schedule: 'legacy', update_schedule: 'https://secret.example', password: 'secret' }, raw: 'secret' } };
  record.text = JSON.stringify(state);
  const report = (await f.service.status()).lastResult;
  assert.deepEqual(report.feedScheduleCheck, { mismatches: ['schedule.url'], sources: { schedule: 'server' },
    write: { acknowledged: null, readbackPresent: false, feedIdentityMatches: null, sources: { schedule: 'legacy' } } });
  assert.doesNotMatch(JSON.stringify(report), /secret|sensitive|password/);
});

test('latest-snapshot passive uploads can confirm catalogue but cannot reconcile an immutable active import', async () => {
  const f = fixture({ remote: { products: [] }, feedUrl: SNAPSHOT_URL, auditSource: async () => snapshotAudit() });
  await f.service.run();
  f.remote.uploads[0] = { ...f.remote.uploads[0], url: META_CATALOG_LATEST_FEED_URL,
    end_time: new Date(TIME + 1000).toISOString(), error_count: 0, num_invalid_items: 0 };
  f.remote.products = items.map(asProduct);
  assert.equal((await f.service.run()).status, 'import_pending');
  assert.equal(f.posts().length, 1);
  const passive = fixture({ remote: { uploads: f.remote.uploads }, auditSource: async () => snapshotAudit() });
  assert.equal((await passive.service.check()).catalogConfirmed, true);
  assert.equal(passive.posts().length, 0);
});

test('a missing remote gallery requests one XML import even when every cover, price and ID already matches', async () => {
  const feedUrl = `${SNAPSHOT_URL}&format=xml`;
  const audit = galleryAudit(undefined, { feedHash: SNAPSHOT_HASH, feedUrl });
  const products = galleryProducts(audit); products[0].additional_image_urls = [];
  const f = fixture({ feedUrl, auditSource: async () => structuredClone(audit), remote: { products } });
  const check = await f.service.check();
  assert.equal(check.status, 'catalog_mismatch');
  assert.deepEqual(check.imageMismatchIds, [items[0].id]);
  assert.deepEqual(check.imageUnverifiedIds, []);
  assert.equal(check.catalogConfirmed, false);
  assert.equal((await f.service.run()).status, 'import_requested');
  assert.equal((await f.service.run()).status, 'import_pending');
  assert.equal(f.posts().length, 1);
  assert.equal(JSON.parse(f.blob.records.get(STATE).text).active.feedUrl, feedUrl);
  Object.assign(f.remote.uploads[0], { end_time: new Date(TIME + 5000).toISOString(), error_count: 0, num_invalid_items: 0 });
  f.remote.products = galleryProducts(audit);
  f.remote.products[0].image_fetch_status = 'PARTIAL_FETCH';
  assert.equal((await f.service.run()).status, 'images_pending');
  f.remote.products[0].image_fetch_status = 'FETCHED';
  const result = await f.service.check();
  assert.equal(result.catalogConfirmed, true);
  assert.equal(result.additionalImageRevision, audit.additionalImageRevision);
  assert.equal((await f.service.status()).lastResult.additionalImageRevision, audit.additionalImageRevision);
  assert.equal(f.posts().length, 1);
});

test('remote gallery order and identity are checked, allowing only resize variants of the same originals', async () => {
  const audit = galleryAudit();
  const products = galleryProducts(audit);
  products[0].additional_image_urls = products[0].additional_image_urls.map(url => `${url};w=1200;h=800;s=1`);
  const f = fixture({ auditSource: async () => audit, remote: { products } });
  assert.equal((await f.service.check()).catalogConfirmed, true);
  f.remote.products[0].additional_image_urls.reverse();
  const reordered = await f.service.check();
  assert.deepEqual(reordered.imageMismatchIds, [items[0].id]);
  assert.equal(reordered.imagesVerified, false);
  f.remote.products[0].additional_image_urls = [originalImages[1]];
  assert.equal((await f.service.check()).catalogConfirmed, false);
});

test('malformed gallery readback remains unverified and cannot force an import', async () => {
  for (const remoteGallery of [null, '', {}, [null], ['https://unknown.example/photo.jpg']]) {
    const audit = galleryAudit(); const products = galleryProducts(audit);
    products[0].additional_image_urls = remoteGallery;
    const f = fixture({ auditSource: async () => audit, remote: { products } });
    const result = await f.service.run();
    assert.equal(result.status, 'review_required');
    assert.equal(result.reason, 'product_image_unverified');
    assert.deepEqual(result.imageUnverifiedIds, [items[0].id]);
    assert.equal(result.catalogConfirmed, false);
    assert.equal(f.posts().length, 0);
  }
});

test('omitted empty Graph fields permit gallery correction without falsely confirming missing photographs', async () => {
  const audit = galleryAudit(); const products = galleryProducts(audit);
  for (const product of products) delete product.additional_image_urls;
  const f = fixture({ auditSource: async () => audit, remote: { products } });
  const result = await f.service.run();
  assert.equal(result.status, 'import_requested');
  assert.deepEqual(result.imageMismatchIds, [items[0].id]);
  assert.deepEqual(result.imageUnverifiedIds, []);
  assert.equal(result.imagesVerified, false);
  assert.equal(result.catalogConfirmed, false);
  Object.assign(f.remote.uploads[0], { end_time: new Date(TIME + 5000).toISOString(), error_count: 0, num_invalid_items: 0 });
  assert.equal((await f.service.run()).reason, 'completed_import_still_differs');
  assert.equal(f.posts().length, 1);
  f.remote.products[0].additional_image_urls = audit.expectedAdditionalImages[items[0].id];
  assert.equal((await f.service.check()).catalogConfirmed, true);
  assert.equal(Object.hasOwn(f.remote.products[1], 'additional_image_urls'), false);
});

test('additional image expectations must exactly cover and agree with the source gallery', async () => {
  const valid = galleryAudit();
  const invalid = [
    { expectedAdditionalImages: {} },
    { expectedAdditionalImages: { ...valid.expectedAdditionalImages, [items[0].id]: [] } },
    { expectedAdditionalImages: { ...valid.expectedAdditionalImages, [items[0].id]: ['https://evil.example/photo'] } },
    { additionalImageRevision: 'f'.repeat(64) },
    { expectedAdditionalImages: undefined },
    { items: valid.items.map((item, index) => index ? item : { ...item, additional_image_link: null }) },
  ];
  for (const changes of invalid) {
    const f = fixture({ auditSource: async () => ({ ...structuredClone(valid), ...changes }) });
    const result = await f.service.run();
    assert.equal(result.status, 'source_invalid');
    assert.equal(result.reason, 'source_images_invalid');
    assert.equal(f.calls.length, 0);
  }
  for (const gallery of [[originalImages[0]], [originalImages[1], originalImages[1]],
    Array.from({ length: 21 }, (_, i) => `https://ireland.apollo.olxcdn.com/v1/files/extra-${i}/image`)]) {
    const f = fixture({ auditSource: async () => galleryAudit([gallery, []]) });
    assert.equal((await f.service.run()).reason, 'source_images_invalid');
    assert.equal(f.calls.length, 0);
  }
});

test('a gallery-only change during revalidation prevents an upload even with an unchanged claimed fingerprint', async () => {
  let reads = 0;
  const initial = galleryAudit(undefined, { feedHash: SNAPSHOT_HASH });
  const changed = galleryAudit([[`${originalImages[1]};w=1200`, ...initial.expectedAdditionalImages[items[0].id]], []], { feedHash: SNAPSHOT_HASH });
  const products = galleryProducts(initial); products[0].additional_image_urls = [];
  const f = fixture({ remote: { products }, auditSource: async () => ++reads === 1 ? initial : changed });
  const result = await f.service.run();
  assert.equal(result.status, 'source_changed');
  assert.equal(result.reason, 'source_changed_during_check');
  assert.equal(f.posts().length, 0);
});

test('an earlier CSV upload reconciles using its original transport after switching to XML', async () => {
  const legacy = fixture({ feedUrl: SNAPSHOT_URL, auditSource: async () => snapshotAudit(), remote: { products: [] } });
  assert.equal((await legacy.service.run()).status, 'import_requested');
  Object.assign(legacy.remote.uploads[0], { end_time: new Date(TIME + 5000).toISOString(), error_count: 0, num_invalid_items: 0 });
  legacy.remote.products = items.map(asProduct);
  const current = fixture({ blob: legacy.blob, remote: legacy.remote, auditSource: async () => snapshotAudit(`${SNAPSHOT_URL}&format=xml`) });
  assert.equal((await current.service.run()).status, 'catalog_matches');
  assert.equal((await current.service.status()).active, null);
  assert.equal(current.posts().length, 0);
});

test('both the old server CSV schedule and Google schedule migrate to XML without changing cadence', async () => {
  const oldServer = META_CATALOG_LATEST_FEED_URL.replace('&format=xml', '');
  const schedule = { interval: 'HOURLY', interval_count: 2, minute: 20, timezone: 'Europe/Lisbon', url: oldServer };
  const update = { interval: 'DAILY', hour: 8, minute: 15, url: META_CATALOG_FEED_URL };
  const f = fixture({ remote: { feed: { id: FEED, schedule, update_schedule: update } }, auditSource: async () => snapshotAudit(`${SNAPSHOT_URL}&format=xml`) });
  const result = await f.service.run();
  assert.equal(result.status, 'catalog_matches');
  assert.equal(result.feedScheduleVerified, true);
  assert.equal(f.posts().length, 1);
  assert.deepEqual(f.remote.feed.schedule, { ...schedule, url: META_CATALOG_LATEST_FEED_URL });
  assert.deepEqual(f.remote.feed.update_schedule, { ...update, url: META_CATALOG_LATEST_FEED_URL });
  assert.equal((await f.service.run()).catalogConfirmed, true);
  assert.equal(f.posts().length, 1);
});

test('XML transport is restricted to the exact immutable snapshot URL and format', async () => {
  for (const url of [`${SNAPSHOT_URL}&format=json`, `${SNAPSHOT_URL}&format=xml&extra=1`, `${SNAPSHOT_URL}&format=xml#fragment`,
    `${META_CATALOG_LATEST_FEED_URL}`, `${SNAPSHOT_URL}&format=xml`.replace(SNAPSHOT_HASH, 'b'.repeat(64))]) {
    const f = fixture({ auditSource: async () => snapshotAudit(url), remote: { products: [] } });
    assert.equal((await f.service.run()).reason, 'source_feed_url_invalid');
    assert.equal(f.calls.length, 0);
  }
});

