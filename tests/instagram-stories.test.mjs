import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { BlobNotFoundError } from '@vercel/blob';
import { createInstagramStories, storyFingerprint } from '../lib/instagram-stories.js';
import { memoryBlob } from './helpers/memory-blob.mjs';
import { instagramVideoPath } from '../lib/instagram-video-access.js';
import { galleryAsset } from '../lib/instagram-story-asset.js';
import { stockFeedCsv } from '../lib/stock-source.js';
import { stockEditPhotoUrl } from '../lib/stock-edit-photo-url.js';

const ledgerPath = 'instagram/v1/production/stories.json';
const publicationPath = 'instagram/v1/production/state.json';
const fields = ['id', 'title', 'description', 'availability', 'condition', 'price', 'link', 'image_link', 'brand'];
const car = (id = 'ID8live01', extra = {}) => ({ id, title: 'Tesla Model Y Long Range', description: '2023 | 42 000 km | Elétrico', availability: 'in stock', condition: 'used', price: '34990.00 EUR', link: `https://www.standvirtual.com/carros/anuncio/tesla-${id}.html`, image_link: `https://ireland.apollo.olxcdn.com/v1/files/${id}/image;q=100;s=600x0`, brand: 'Tesla', ...extra });
const csv = rows => [fields, ...rows.map(item => fields.map(key => item[key]))].map(row => row.map(value => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\r\n');
const permissions = ['instagram_basic', 'instagram_manage_contents', 'pages_read_engagement'];
const instagramPermissions = ['instagram_business_basic', 'instagram_business_content_publish'];

function fixture(options = {}) {
  const memory = memoryBlob(); const calls = []; const renders = [];
  let clock = Date.parse('2026-11-11T12:00:00Z');
  const env = { VERCEL_ENV: 'production', INSTAGRAM_USER_ID: '17841400000000000', INSTAGRAM_LOGIN_MODE: 'instagram',
    INSTAGRAM_STORIES_ENABLED: 'true', INSTAGRAM_RETIREMENTS_ENABLED: 'true', INSTAGRAM_FEED_URL: 'https://docs.google.com/spreadsheets/d/synthetic/export?format=csv&gid=0',
    INSTAGRAM_RETIREMENTS_USER_ID: '17841499990000000', INSTAGRAM_RETIREMENTS_PAGE_ID: '99111100000000',
    INSTAGRAM_RETIREMENTS_FACEBOOK_ACCESS_TOKEN: 'synthetic-story-token', INSTAGRAM_RETIREMENTS_GRAPH_VERSION: 'v27.0',
    INSTAGRAM_PUBLIC_BASE_URL: 'https://autovalorpt.example', ADMIN_SESSION_SECRET: 'synthetic-video-signing-secret-32-chars', ...options.env };
  let items = options.items || [car(), car('ID8old001')]; let rawFeed;
  let granted = [...permissions]; let accountType = 'BUSINESS'; let username = 'autovalorpt'; let linkedId = env.INSTAGRAM_RETIREMENTS_USER_ID;
  let quotaResponse = { data: [{ quota_usage: 0, config: { quota_total: 100, quota_duration: 86400 } }] }; let quotaRejected = false;
  let profileId = env.INSTAGRAM_USER_ID; const instagramToken = 'synthetic-instagram-profile-token';
  let publishResult = 'success'; let containerStatus = 'FINISHED';
  let renderHook, publishHook, containerReadHook, permissionHook, ledgerWriteHook;
  const publishedStories = new Map(); let mappingMode = 'success'; let facebookPageResponse;
  let nextContainer = 880000000; let nextMedia = 990000000;
  const publication = { version: 1, accountId: env.INSTAGRAM_USER_ID, username: 'autovalorpt', loginMode: env.INSTAGRAM_LOGIN_MODE,
    sourceHash: createHash('sha256').update(env.INSTAGRAM_FEED_URL).digest('hex'), lastFeedCount: options.lastFeedCount || items.length,
    items: Object.fromEntries(items.map((item, index) => [item.id, { status: 'published', mediaId: String(770000001 + index), updatedAt: new Date(clock - 3600_000).toISOString() }])),
    lastResult: { status: 'published', id: 'ID8live01', at: new Date(clock - 3600_000).toISOString() } };
  memory.records.set(publicationPath, { text: JSON.stringify(publication), etag: 'publication-seed' });
  const baseHead = memory.storage.head; const basePut = memory.storage.put;
  memory.storage.head = async (path, options) => {
    const entry = memory.records.get(path);
    if (!entry) throw new BlobNotFoundError();
    const result = await baseHead(path, options);
    return { ...result, size: Buffer.byteLength(entry.text), contentType: path.endsWith('.mp4') ? 'video/mp4' : 'application/json' };
  };
  memory.storage.put = async (path, body, options) => {
    if (path === ledgerPath) await ledgerWriteHook?.(JSON.parse(body));
    if (!Buffer.isBuffer(body)) return basePut(path, body, options);
    memory.calls.push({ method: 'put', path, options });
    if (memory.records.has(path)) throw Object.assign(new Error('Precondition failed'), { name: 'BlobPreconditionFailedError', status: 412 });
    const etag = `video-${memory.records.size}`; memory.records.set(path, { text: body, etag }); return { pathname: path, etag };
  };
  const fetchImpl = async (address, settings = {}) => {
    const url = new URL(address); const method = settings.method || 'GET';
    calls.push({ url: url.href, method, body: settings.body });
    if (url.hostname === 'docs.google.com') return new Response(rawFeed ?? csv(items), { headers: { 'content-type': 'text/csv' } });
    const instagram = url.hostname === 'graph.instagram.com';
    assert.ok(instagram || url.hostname === 'graph.facebook.com');
    assert.equal(url.searchParams.has('access_token'), false);
    assert.equal(settings.headers.Authorization, `Bearer ${instagram ? instagramToken : env.INSTAGRAM_RETIREMENTS_FACEBOOK_ACCESS_TOKEN}`);
    if (url.pathname.endsWith('/me/permissions')) {
      assert.equal(instagram, false, 'Instagram Login does not support the /me/permissions edge');
      await permissionHook?.(); return Response.json({ data: granted.map(permission => ({ permission, status: 'granted' })) });
    }
    if (instagram && url.pathname.endsWith('/content_publishing_limit')) {
      assert.equal(method, 'GET'); assert.equal(url.pathname, `/${env.INSTAGRAM_GRAPH_VERSION || 'v26.0'}/${env.INSTAGRAM_USER_ID}/content_publishing_limit`);
      assert.equal(url.searchParams.get('fields'), 'quota_usage,config');
      return quotaRejected ? Response.json({ error: { code: 10, message: 'Provider denies the publishing capability probe' } }, { status: 403 }) : Response.json(quotaResponse);
    }
    if (instagram && url.pathname.endsWith('/me')) {
      assert.equal(method, 'GET'); assert.equal(url.pathname, `/${env.INSTAGRAM_GRAPH_VERSION || 'v26.0'}/me`);
      assert.equal(url.searchParams.get('fields'), 'user_id,username,account_type');
      return Response.json({ user_id: profileId, username, account_type: accountType });
    }
    if (!instagram && url.pathname.endsWith(`/${env.INSTAGRAM_RETIREMENTS_PAGE_ID}`)) return Response.json({ id: env.INSTAGRAM_RETIREMENTS_PAGE_ID, instagram_business_account: { id: linkedId, username } });
    if (!instagram && url.pathname.endsWith(`/${env.INSTAGRAM_RETIREMENTS_USER_ID}`)) {
      assert.equal(url.searchParams.get('fields'), 'id,username');
      return Response.json({ id: env.INSTAGRAM_RETIREMENTS_USER_ID, username });
    }
    if (method === 'POST' && url.pathname.endsWith('/media')) {
      assert.equal(instagram, true); assert.equal(url.pathname, `/${env.INSTAGRAM_GRAPH_VERSION || 'v26.0'}/${env.INSTAGRAM_USER_ID}/media`);
      const body = new URLSearchParams(settings.body); assert.equal(body.get('media_type'), 'STORIES');
      const video = new URL(body.get('video_url')); assert.equal(video.hostname, 'autovalorpt.example');
      assert.equal(video.searchParams.get('integration'), 'instagram-video'); assert.equal(video.searchParams.has('access_token'), false);
      assert.ok(memory.records.get(ledgerPath), 'Durable claim precedes container creation');
      return Response.json({ id: String(++nextContainer) });
    }
    if (method === 'POST' && url.pathname.endsWith('/media_publish')) {
      assert.equal(instagram, true); assert.equal(url.pathname, `/${env.INSTAGRAM_GRAPH_VERSION || 'v26.0'}/${env.INSTAGRAM_USER_ID}/media_publish`);
      const intent = JSON.parse(memory.records.get(ledgerPath).text);
      assert.equal(intent.active.phase, 'publishing', 'Durable claim precedes actual publication');
      await publishHook?.();
      if (publishResult === 'transport') throw new Error('Private transport diagnostic');
      if (publishResult === 'invalid') return Response.json({ success: true });
      if (publishResult === 'rejected') return Response.json({ error: { code: 10, message: 'Private provider diagnostic' } }, { status: 403 });
      const id = String(++nextMedia);
      publishedStories.set(id, { id, facebookId: String(550000000 + nextMedia - 990000000), permalink: `https://www.instagram.com/stories/autovalorpt/${nextMedia + 1000000000}/`, timestamp: new Date(clock).toISOString() });
      return Response.json({ id });
    }
    if (instagram && publishedStories.has(url.pathname.split('/').at(-1))) {
      assert.equal(method, 'GET'); assert.equal(url.searchParams.get('fields'), 'id,permalink,timestamp');
      const durable = JSON.parse(memory.records.get(ledgerPath).text);
      assert.ok(Object.values(durable.items).some(entry => entry.instagramMediaId === url.pathname.split('/').at(-1)), 'IG publication ID is durable before cross-provider readback');
      if (mappingMode === 'transport') throw new Error('Mapping read interrupted');
      const record = publishedStories.get(url.pathname.split('/').at(-1));
      return Response.json({ id: record.id, permalink: record.permalink, timestamp: record.timestamp });
    }
    if (!instagram && url.pathname.endsWith(`/${env.INSTAGRAM_RETIREMENTS_USER_ID}/stories`)) {
      assert.equal(method, 'GET'); assert.equal(url.searchParams.get('fields'), 'id,permalink,media_product_type,timestamp');
      const records = [...publishedStories.values()].map(record => ({ id: record.facebookId, permalink: record.permalink, timestamp: record.timestamp, media_product_type: 'STORY' }));
      if (facebookPageResponse) return Response.json(facebookPageResponse(url, records));
      const data = (mappingMode === 'missing' ? [] : mappingMode === 'ambiguous' && records.length ? [...records, { ...records[0], id: '550099999' }] : mappingMode === 'wrong_product' ? records.map(record => ({ ...record, media_product_type: 'FEED' })) : records);
      return Response.json({ data });
    }
    if (url.searchParams.get('fields') === 'status_code') { assert.equal(instagram, true); await containerReadHook?.(); return Response.json({ status_code: containerStatus }); }
    throw new Error(`Unexpected test request ${method} ${url.pathname}`);
  };
  const renderVideo = async (item, settings) => {
    renders.push({ ...item }); assert.ok(settings.deadline > Date.now()); await renderHook?.(item);
    return { buffer: Buffer.alloc(2048, 1), mimeType: 'video/mp4', duration: 30, width: 1080, height: 1920 };
  };
  const stories = createInstagramStories({ env, storage: memory.storage, fetchImpl, now: () => clock, renderVideo, tokenManager: { resolve: async () => instagramToken }, pause: async () => {}, ...(options.defaultPolling ? {} : { pollAttempts: 0 }) });
  return { env, memory, calls, renders, stories, publication, publishedStories, getItems: () => items,
    ledger: () => JSON.parse(memory.records.get(ledgerPath).text),
    posts: () => calls.filter(call => call.method === 'POST' && call.url.includes('/media_publish')),
    containers: () => calls.filter(call => call.method === 'POST' && call.url.endsWith('/media')),
    deletes: () => calls.filter(call => call.method === 'DELETE'),
    setItems: value => { items = value; }, setRawFeed: value => { rawFeed = value; },
    setPermissions: value => { granted = value; }, setAccountType: value => { accountType = value; },
    setQuotaResponse: value => { quotaResponse = value; }, setQuotaRejected: value => { quotaRejected = value; },
    setUsername: value => { username = value; }, setLinkedId: value => { linkedId = value; }, setProfileId: value => { profileId = value; },
    setPublishResult: value => { publishResult = value; }, setContainerStatus: value => { containerStatus = value; },
    setRenderHook: value => { renderHook = value; }, setPublishHook: value => { publishHook = value; },
    setContainerReadHook: value => { containerReadHook = value; }, setPermissionHook: value => { permissionHook = value; },
    setLedgerWriteHook: value => { ledgerWriteHook = value; },
    setMappingMode: value => { mappingMode = value; },
    setFacebookPageResponse: value => { facebookPageResponse = value; },
    advance: milliseconds => { clock += milliseconds; },
    rewriteLedger: change => { const current = memory.records.get(ledgerPath); const value = JSON.parse(current.text); change(value); current.text = JSON.stringify(value); },
  };
}

test('Stories default disabled never reads feed, storage or Meta', async () => {
  const f = fixture({ env: { INSTAGRAM_STORIES_ENABLED: undefined } });
  assert.deepEqual(await f.stories.run(), { ok: true, status: 'disabled', published: 0 });
  assert.equal(f.calls.length, 0); assert.equal(f.memory.calls.length, 0); assert.equal(f.renders.length, 0);
});

test('automatic story previews retain the committed manual gallery without re-reading supplier photos', async () => {
  const f = fixture();
  const upload = stockEditPhotoUrl('ID8live01', 'a'.repeat(64));
  const second = 'https://ireland.apollo.olxcdn.com/v1/files/manually-selected-side/image';
  const item = car('ID8live01', { price: '32990.00 EUR', image_link: upload, additional_image_link: second });
  f.setRawFeed(stockFeedCsv([item, car('ID8old001')]));
  const result = await f.stories.preview(item.id);
  assert.equal(result.status, 'preview_ready');
  assert.deepEqual(f.renders.at(-1).image_links, [upload, second + ';s=1440x0']);
  assert.equal(f.renders.at(-1).price, '32990.00 EUR');
  assert.equal(f.calls.some(call => call.url.includes('standvirtual.com')), false);
  assert.equal(f.posts().length, 0); assert.equal(f.containers().length, 0);
});

test('processing beyond the first ten polls publishes once without waiting for another cron', async () => {
  const f = fixture({ defaultPolling: true }); let reads = 0;
  f.setContainerStatus('IN_PROGRESS');
  f.setContainerReadHook(() => { if (++reads === 15) f.setContainerStatus('FINISHED'); });
  assert.equal((await f.stories.run({ sampleId: 'ID8live01' })).status, 'published');
  assert.equal(reads, 15); assert.equal(f.containers().length, 1); assert.equal(f.posts().length, 1);
});

test('continuing a prepared sample reuses its exact container despite another queued vehicle', async () => {
  const f = fixture(); f.setContainerStatus('IN_PROGRESS');
  assert.equal((await f.stories.run({ sampleId: 'ID8live01' })).status, 'preparing');
  const containerId = f.ledger().active.containerId;
  assert.equal((await f.stories.run({ sampleId: 'ID8live01' })).status, 'busy');
  f.setItems([...f.getItems(), car('ID8new002')]); f.advance(6 * 60000); f.setContainerStatus('FINISHED');
  const result = await f.stories.run({ sampleId: 'ID8live01' });
  assert.equal(result.status, 'published'); assert.equal(result.id, 'ID8live01');
  assert.equal(f.containers().length, 1); assert.equal(f.posts().length, 1); assert.equal(f.renders.length, 1);
  assert.equal(new URLSearchParams(f.posts()[0].body).get('creation_id'), containerId);
  assert.equal(f.ledger().items.ID8new002.status, 'queued');
});

test('first automatic execution baselines stock without backfilling old vehicles', async () => {
  const f = fixture(); assert.equal((await f.stories.run()).status, 'baseline_initialized');
  assert.equal((await f.stories.run()).status, 'no_new_stock');
  assert.equal(f.renders.length, 0); assert.equal(f.posts().length, 0);
  assert.deepEqual(Object.values(f.ledger().items).map(item => item.status), ['baseline', 'baseline']);
});

test('new IDs are queued and one newest available vehicle is published each run', async () => {
  const f = fixture(); await f.stories.run();
  f.setItems([...f.getItems(), car('ID8new001'), car('ID8new002'), car('ID8sold01', { availability: 'out of stock' })]);
  assert.equal((await f.stories.run()).id, 'ID8new002');
  assert.equal(f.ledger().items.ID8new001.status, 'queued'); assert.equal(f.ledger().items.ID8sold01.status, 'canceled');
  assert.equal((await f.stories.run()).id, 'ID8new001');
  assert.equal((await f.stories.run()).status, 'no_new_stock');
  assert.equal(f.posts().length, 2); assert.deepEqual(f.renders.map(item => item.id), ['ID8new002', 'ID8new001']);
});

test('explicit first sample requires latest confirmed photo publication and is not repeated', async () => {
  const f = fixture(); const originalPublication = f.memory.records.get(publicationPath).text;
  assert.equal((await f.stories.run({ sampleId: 'ID8live01' })).status, 'published');
  assert.equal((await f.stories.run({ sampleId: 'ID8live01' })).status, 'already_processed');
  assert.equal(f.ledger().publicationProvider, 'instagram');
  assert.equal(f.ledger().items.ID8live01.mappingStatus, 'ready');
  assert.notEqual(f.ledger().items.ID8live01.instagramMediaId, f.ledger().items.ID8live01.facebookMediaId);
  assert.equal(f.posts().length, 1); assert.equal(f.memory.records.get(publicationPath).text, originalPublication);
  for (const sampleId of ['ID8old001', 'ID8absent', '../other', '', null]) await assert.rejects(f.stories.run({ sampleId }));
  f.advance(49 * 3600_000); assert.equal((await f.stories.run({ sampleId: 'ID8live01' })).status, 'already_processed');
});

test('older latest photo can be explicitly tested with current price and no automatic backfill', async () => {
  const f = fixture(); f.advance(7 * 24 * 3600_000);
  f.setItems(f.getItems().map(item => item.id === 'ID8live01' ? { ...item, price: '32990.00 EUR' } : item));
  assert.equal((await f.stories.preview('ID8live01')).status, 'preview_ready');
  assert.equal(f.renders[0].price, '32990.00 EUR');
  assert.equal((await f.stories.run()).status, 'no_new_stock');
  assert.equal(f.posts().length, 0);
  assert.equal((await f.stories.run({ sampleId: 'ID8live01' })).status, 'published');
  assert.equal(f.posts().length, 1);
  assert.equal((await f.stories.run({ sampleId: 'ID8live01' })).status, 'already_processed');
});

test('older photo never permits a withdrawn sample or a future-dated confirmation', async () => {
  for (const mode of ['withdrawn', 'future']) {
    const f = fixture(); f.advance(7 * 24 * 3600_000);
    if (mode === 'withdrawn') f.setItems(f.getItems().map(item => item.id === 'ID8live01' ? { ...item, availability: 'out of stock' } : item));
    else {
      f.publication.items.ID8live01.updatedAt = '2099-01-01T00:00:00Z';
      f.memory.records.get(publicationPath).text = JSON.stringify(f.publication);
    }
    await assert.rejects(f.stories.preview('ID8live01'), { code: 'story_test_requires_latest_publication' });
    await assert.rejects(f.stories.run({ sampleId: 'ID8live01' }), { code: 'story_test_requires_latest_publication' });
    assert.equal(f.renders.length, 0); assert.equal(f.posts().length, 0);
    assert.equal(f.memory.records.has(ledgerPath), false);
  }
});

test('explicit sample publishes only its ID while a newer queued vehicle stays queued', async () => {
  const f = fixture(); await f.stories.run();
  const originalPublication = f.memory.records.get(publicationPath).text;
  f.setItems([...f.getItems(), car('ID8newer1')]);
  const result = await f.stories.run({ sampleId: 'ID8live01' });
  assert.equal(result.status, 'published'); assert.equal(result.id, 'ID8live01');
  assert.deepEqual(f.renders.map(item => item.id), ['ID8live01']); assert.equal(f.posts().length, 1);
  assert.equal(f.ledger().items.ID8live01.status, 'published'); assert.equal(f.ledger().items.ID8newer1.status, 'queued');
  const beforeRetry = f.memory.records.get(ledgerPath).text;
  const retry = await f.stories.run({ sampleId: 'ID8live01' });
  assert.equal(retry.status, 'already_processed'); assert.equal(retry.published, 0);
  assert.equal(f.posts().length, 1); assert.equal(f.renders.length, 1);
  assert.equal(f.memory.records.get(ledgerPath).text, beforeRetry); assert.equal(f.memory.records.get(publicationPath).text, originalPublication);
  assert.equal((await f.stories.run()).id, 'ID8newer1'); assert.equal(f.posts().length, 2);
});

test('explicit sample cannot resume another vehicle container or fall back from an invalid ID', async () => {
  const f = fixture(); await f.stories.run();
  f.setItems([...f.getItems(), car('ID8newer1')]); f.setContainerStatus('IN_PROGRESS');
  assert.equal((await f.stories.run()).status, 'preparing'); f.advance(7 * 60_000); f.setContainerStatus('FINISHED');
  const before = f.memory.records.get(ledgerPath).text;
  const result = await f.stories.run({ sampleId: 'ID8live01' });
  assert.equal(result.status, 'busy'); assert.equal(result.id, 'ID8newer1'); assert.equal(result.published, 0);
  assert.equal(f.posts().length, 0); assert.equal(f.renders.length, 1); assert.equal(f.memory.records.get(ledgerPath).text, before);
  for (const sampleId of ['', null, 'ID8absent']) await assert.rejects(f.stories.run({ sampleId }));
  assert.equal(f.posts().length, 0); assert.equal(f.memory.records.get(ledgerPath).text, before);
  assert.equal((await f.stories.run()).id, 'ID8newer1'); assert.equal(f.posts().length, 1);
});

test('private preview renders an SDK BlobNotFoundError cache miss without publishing', async () => {
  const missing = new BlobNotFoundError();
  assert.equal(missing.name, 'Error');
  assert.equal(missing.status, undefined);
  assert.equal(missing.statusCode, undefined);
  const f = fixture({ env: { INSTAGRAM_STORIES_ENABLED: undefined } });
  const result = await f.stories.preview('ID8live01');
  assert.equal(result.status, 'preview_ready'); assert.equal(result.published, 0); assert.match(result.videoUrl, /signature=/);
  assert.equal(f.posts().length, 0); assert.equal(f.calls.filter(call => call.url.includes('graph.facebook.com')).length, 0);
  assert.equal(f.ledger().items.ID8live01.status, 'preview_ready');
});

test('failed or interrupted private previews never automatically publish baseline stock', async () => {
  for (const interrupted of [false, true]) {
    const f = fixture(); f.setRenderHook(() => { throw new Error('Preview renderer interrupted'); });
    if (interrupted) f.setLedgerWriteHook(state => { if (state.lastResult?.status === 'preview_failed') throw new Error('Preview cleanup interrupted'); });
    await assert.rejects(f.stories.preview('ID8live01'));
    if (interrupted) { assert.equal(f.ledger().active.mode, 'preview'); assert.equal(f.ledger().active.phase, 'rendering'); }
    else assert.equal(f.ledger().items.ID8live01.status, 'preview_failed');
    f.setRenderHook(undefined); f.setLedgerWriteHook(undefined); f.advance(7 * 60_000);
    assert.equal((await f.stories.run()).status, 'no_new_stock');
    assert.equal(f.ledger().active, null); assert.equal(f.ledger().items.ID8live01.status, 'preview_failed');
    assert.equal(f.posts().length, 0); assert.equal(f.containers().length, 0); assert.equal(f.renders.length, 1);
    assert.equal((await f.stories.run({ sampleId: 'ID8live01' })).status, 'published'); assert.equal(f.posts().length, 1);
  }
});

test('dry run authorizes Instagram publishing without Facebook publish permission and writes nothing', async () => {
  const f = fixture(); f.setAccountType('business'); const before = [...f.memory.records.entries()]; const result = await f.stories.dryRun();
  assert.equal(result.authorization.ready, true); assert.equal(result.wouldInitializeBaseline, true);
  assert.equal(result.authorization.publicationProvider, 'instagram');
  assert.equal(result.authorization.permissionCheck, 'provider_enforced'); assert.deepEqual(result.authorization.requiredPermissions, instagramPermissions);
  assert.equal(f.calls.some(call => new URL(call.url).hostname === 'graph.instagram.com' && new URL(call.url).pathname.endsWith('/me/permissions')), false);
  assert.deepEqual([...f.memory.records.entries()], before); assert.equal(f.renders.length, 0); assert.equal(f.posts().length, 0);
});

test('each required Facebook permission is enforced before render or publish', async () => {
  for (const omitted of permissions) {
    const f = fixture(); f.setPermissions(permissions.filter(permission => permission !== omitted));
    const result = await f.stories.run({ sampleId: 'ID8live01' });
    assert.equal(result.status, 'authorization_required'); assert.deepEqual(result.authorization.missingPermissions, [omitted]);
    assert.equal(f.renders.length, 0); assert.equal(f.posts().length, 0); assert.equal(f.memory.records.has(ledgerPath), false);
  }
});

test('Instagram capability rejection or malformed quota prevents writes and publishing', async () => {
  const rejected = fixture(); rejected.setQuotaRejected(true);
  await assert.rejects(rejected.stories.run({ sampleId: 'ID8live01' }), { code: 'story_provider_rejected' });
  assert.equal(rejected.renders.length, 0); assert.equal(rejected.posts().length, 0); assert.equal(rejected.memory.records.has(ledgerPath), false);
  for (const quota of [{}, { data: [] }, { data: [{}] },
    { data: [{ quota_usage: -1, config: { quota_total: 100, quota_duration: 86400 } }] },
    { data: [{ quota_usage: '0', config: { quota_total: 100, quota_duration: 86400 } }] },
    { data: [{ quota_usage: Number.MAX_SAFE_INTEGER + 1, config: { quota_total: 100, quota_duration: 86400 } }] },
    { data: [{ quota_usage: 0, config: { quota_total: 0, quota_duration: 86400 } }] },
    { data: [{ quota_usage: 0, config: { quota_total: '100', quota_duration: 86400 } }] },
    { data: [{ quota_usage: 0, config: { quota_total: Number.MAX_SAFE_INTEGER + 1, quota_duration: 86400 } }] },
    ...[0, -1, 1.5, '86400', null, Number.MAX_SAFE_INTEGER + 1].map(quota_duration => ({ data: [{ quota_usage: 0, config: { quota_total: 100, quota_duration } }] }))]) {
    const f = fixture(); f.setQuotaResponse(quota);
    await assert.rejects(f.stories.run({ sampleId: 'ID8live01' }));
    assert.equal(f.renders.length, 0); assert.equal(f.posts().length, 0); assert.equal(f.memory.records.has(ledgerPath), false);
  }
});

test('publishing preflight uses live capacity and treats duration as optional metadata', async () => {
  for (const config of [{ quota_total: 7 }, { quota_total: 7, quota_duration: 3600 }]) {
    const f = fixture(); f.setQuotaResponse({ data: [{ quota_usage: 6, config }] });
    const result = await f.stories.dryRun();
    assert.equal(result.authorization.ready, true);
    assert.deepEqual(result.authorization.publishingQuota, { usage: 6, total: 7,
      ...(config.quota_duration !== undefined ? { durationSeconds: config.quota_duration } : {}) });
    assert.equal(f.renders.length, 0); assert.equal(f.posts().length, 0); assert.equal(f.memory.records.has(ledgerPath), false);
  }
});

test('exhausted Instagram publishing quota is not ready and never publishes', async () => {
  const f = fixture(); f.setQuotaResponse({ data: [{ quota_usage: 100, config: { quota_total: 100, quota_duration: 86400 } }] });
  const result = await f.stories.run({ sampleId: 'ID8live01' });
  assert.equal(result.status, 'authorization_required'); assert.equal(result.authorization.ready, false);
  assert.equal(result.authorization.reason, 'story_publishing_limit_reached');
  assert.equal(f.renders.length, 0); assert.equal(f.posts().length, 0); assert.equal(f.memory.records.has(ledgerPath), false);
});

test('creator or unknown account type cannot publish a Story', async () => {
  for (const type of ['MEDIA_CREATOR', 'PERSONAL', undefined]) {
    const f = fixture(); f.setAccountType(type); const result = await f.stories.run({ sampleId: 'ID8live01' });
    assert.equal(result.status, 'authorization_required'); assert.equal(result.authorization.reason, 'instagram_business_account_required');
    assert.equal(f.posts().length, 0); assert.equal(f.renders.length, 0);
  }
});

test('wrong account or Page association fails closed', async () => {
  for (const alter of [f => f.setUsername('unrelated_account'), f => f.setLinkedId('17841488880000000'), f => f.setProfileId('17841488880000000')]) {
    const f = fixture(); alter(f); await assert.rejects(f.stories.run({ sampleId: 'ID8live01' }), { code: 'wrong_story_account' });
    assert.equal(f.posts().length, 0); assert.equal(f.renders.length, 0);
  }
});

test('nonproduction, invalid feed and unsupported Graph version cannot publish', async () => {
  for (const [env, expected] of [[{ VERCEL_ENV: 'preview' }, 'production_required'], [{ INSTAGRAM_FEED_URL: 'https://untrusted.example/feed.csv' }, 'feed_not_configured']]) {
    const f = fixture({ env });
    await assert.rejects(f.stories.run({ sampleId: 'ID8live01' }), { code: expected });
    assert.equal(f.posts().length, 0); assert.equal(f.renders.length, 0);
  }
  const outdated = fixture({ env: { INSTAGRAM_RETIREMENTS_GRAPH_VERSION: 'v26.0' } });
  assert.equal((await outdated.stories.run({ sampleId: 'ID8live01' })).status, 'authorization_required');
  assert.equal(outdated.posts().length, 0); assert.equal(outdated.renders.length, 0);
});

test('malformed, duplicate and suspiciously shrunken feeds never publish', async () => {
  const broken = fixture(); broken.setRawFeed(csv([car()]) + '\n"unfinished');
  const duplicate = fixture(); duplicate.setRawFeed(csv([car(), car()]));
  const partial = fixture({ lastFeedCount: 10 });
  const mismatched = fixture({ items: [car('ID8live01', { link: car('ID8wrong1').link }), car('ID8old001')] });
  for (const f of [broken, duplicate, partial, mismatched]) {
    await assert.rejects(f.stories.run({ sampleId: 'ID8live01' })); assert.equal(f.posts().length, 0); assert.equal(f.renders.length, 0);
  }
});

test('withdrawal or price change during rendering cancels before container creation', async () => {
  for (const change of [{ availability: 'out of stock' }, { price: '33990.00 EUR' }]) {
    const f = fixture(); f.setRenderHook(() => f.setItems([car('ID8live01', change), car('ID8old001')]));
    const result = await f.stories.run({ sampleId: 'ID8live01' });
    assert.equal(result.status, 'canceled'); assert.equal(result.reason, 'stock_changed_during_render');
    assert.equal(f.containers().length, 0); assert.equal(f.posts().length, 0);
  }
});

test('withdrawal after Meta preparation prevents final publication', async () => {
  const f = fixture(); f.setContainerReadHook(() => f.setItems([car('ID8live01', { availability: 'out of stock' }), car('ID8old001')]));
  const result = await f.stories.run({ sampleId: 'ID8live01' });
  assert.equal(result.status, 'canceled'); assert.equal(result.reason, 'stock_changed_before_publication');
  assert.equal(f.containers().length, 1); assert.equal(f.posts().length, 0);
});

test('changed price after preview regenerates the video before publishing', async () => {
  const f = fixture(); await f.stories.preview('ID8live01');
  f.setItems([car('ID8live01', { price: '33990.00 EUR' }), car('ID8old001')]);
  assert.equal((await f.stories.run({ sampleId: 'ID8live01' })).status, 'published');
  assert.deepEqual(f.renders.map(item => item.price), ['34990.00 EUR', '33990.00 EUR']);
  assert.equal(f.ledger().items.ID8live01.fingerprint, storyFingerprint(f.getItems()[0]));
});

test('an overlapping publisher cannot publish while another holds the durable intent', async () => {
  const f = fixture(); let unblock; let reached;
  const entered = new Promise(resolve => { reached = resolve; });
  const hold = new Promise(resolve => { unblock = resolve; });
  f.setPublishHook(async () => { reached(); await hold; });
  const first = f.stories.run({ sampleId: 'ID8live01' }); await entered;
  assert.equal((await f.stories.run({ sampleId: 'ID8live01' })).status, 'review_required');
  unblock(); assert.equal((await first).status, 'published'); assert.equal(f.posts().length, 1);
  const race = fixture(); const results = await Promise.all([race.stories.run({ sampleId: 'ID8live01' }), race.stories.run({ sampleId: 'ID8live01' })]);
  assert.deepEqual(results.map(result => result.status).sort(), ['busy', 'published']); assert.equal(race.posts().length, 1);
});

test('resumed containers keep a single publish claim and missing stock releases the queue safely', async () => {
  const race = fixture(); race.setContainerStatus('IN_PROGRESS');
  assert.equal((await race.stories.run({ sampleId: 'ID8live01' })).status, 'preparing');
  race.advance(7 * 60_000); race.setContainerStatus('FINISHED');
  const results = await Promise.all([race.stories.run(), race.stories.run()]);
  assert.deepEqual(results.map(result => result.status).sort(), ['busy', 'published']);
  assert.equal(race.containers().length, 1); assert.equal(race.posts().length, 1);

  const missing = fixture(); missing.setContainerStatus('IN_PROGRESS');
  assert.equal((await missing.stories.run({ sampleId: 'ID8live01' })).status, 'preparing');
  missing.advance(7 * 60_000); missing.setItems([car('ID8old001'), car('ID8next01')]);
  const canceled = await missing.stories.run();
  assert.equal(canceled.status, 'canceled'); assert.equal(canceled.reason, 'stock_entry_missing');
  assert.equal(missing.ledger().active, null); assert.equal(missing.posts().length, 0); assert.equal(missing.deletes().length, 0);
  missing.setContainerStatus('FINISHED');
  assert.equal((await missing.stories.run()).id, 'ID8next01'); assert.equal(missing.posts().length, 1);
});

test('unknown publish outcomes block automatic retries and later cars', async () => {
  for (const outcome of ['transport', 'invalid', 'rejected']) {
    const f = fixture(); f.setPublishResult(outcome);
    await assert.rejects(f.stories.run({ sampleId: 'ID8live01' }));
    assert.equal(f.ledger().active.phase, 'unknown');
    f.setItems([...f.getItems(), car('ID8next01')]);
    assert.equal((await f.stories.run()).status, 'review_required'); assert.equal(f.posts().length, 1);
  }
  const failedCommit = fixture(); failedCommit.setLedgerWriteHook(state => { if (state.lastResult?.status === 'mapping_pending') throw new Error('Durable confirmation write failed'); });
  await assert.rejects(failedCommit.stories.run({ sampleId: 'ID8live01' }), /Durable confirmation write failed/);
  assert.equal(failedCommit.ledger().active.phase, 'publishing');
  assert.equal((await failedCommit.stories.run()).status, 'review_required'); assert.equal(failedCommit.posts().length, 1);
  const publishedContainer = fixture(); publishedContainer.setContainerStatus('PUBLISHED');
  assert.equal((await publishedContainer.stories.run({ sampleId: 'ID8live01' })).status, 'review_required');
  assert.equal(publishedContainer.ledger().active.phase, 'unknown');
  assert.equal((await publishedContainer.stories.run()).status, 'review_required'); assert.equal(publishedContainer.posts().length, 0);
});

test('missing, ambiguous or unreadable mappings block new publications and recover without reposting', async () => {
  for (const mode of ['missing', 'ambiguous', 'transport', 'wrong_product']) {
    const f = fixture(); f.setMappingMode(mode);
    const first = await f.stories.run({ sampleId: 'ID8live01' });
    assert.equal(first.status, 'mapping_pending'); assert.equal(first.published, 1);
    assert.equal(f.ledger().items.ID8live01.status, 'mapping_pending');
    assert.ok(f.ledger().items.ID8live01.instagramMediaId); assert.equal(f.ledger().items.ID8live01.facebookMediaId, undefined);
    f.setItems([...f.getItems(), car('ID8next01')]);
    const retry = await f.stories.run(); assert.equal(retry.status, 'mapping_pending'); assert.equal(retry.published, 0);
    assert.equal((await f.stories.run({ sampleId: 'ID8live01' })).status, 'mapping_pending');
    assert.equal(f.posts().length, 1); assert.equal(f.renders.length, 1); assert.equal(f.deletes().length, 0);
    f.setMappingMode('success'); const mapped = await f.stories.run();
    assert.equal(mapped.status, 'mapped'); assert.equal(mapped.published, 0); assert.equal(f.posts().length, 1);
    assert.equal(f.ledger().items.ID8live01.mappingStatus, 'ready');
    assert.equal((await f.stories.run()).id, 'ID8next01'); assert.equal(f.posts().length, 2);
  }
});

test('successful publication survives failed mapping commit without another publish request', async () => {
  const f = fixture(); f.setLedgerWriteHook(state => { if (state.lastResult?.status === 'published') throw new Error('Mapping commit unavailable'); });
  await assert.rejects(f.stories.run({ sampleId: 'ID8live01' }), /Mapping commit unavailable/);
  assert.equal(f.ledger().active, null); assert.equal(f.ledger().items.ID8live01.status, 'mapping_pending');
  assert.equal(f.posts().length, 1); f.setLedgerWriteHook(undefined);
  assert.equal((await f.stories.run()).status, 'mapped'); assert.equal(f.posts().length, 1);
});

test('unmapped Stories expire from their original publication time without deletion or reposting', async () => {
  const f = fixture(); f.setMappingMode('missing');
  assert.equal((await f.stories.run({ sampleId: 'ID8live01' })).status, 'mapping_pending');
  const originalTime = f.ledger().items.ID8live01.at; f.advance(24 * 3600_000 - 1);
  assert.equal((await f.stories.run()).status, 'mapping_pending'); assert.equal(f.ledger().items.ID8live01.at, originalTime);
  const mediaReads = () => f.calls.filter(call => new URL(call.url).searchParams.get('fields') === 'id,permalink,timestamp').length;
  const beforeExpiry = mediaReads(); f.advance(1); f.setItems([...f.getItems(), car('ID8next01')]);
  const result = await f.stories.run(); assert.equal(result.status, 'expired'); assert.equal(result.published, 0);
  assert.equal(f.ledger().items.ID8live01.mappingStatus, 'expired_unmapped'); assert.equal(f.ledger().items.ID8live01.at, originalTime);
  assert.equal(mediaReads(), beforeExpiry); assert.equal(f.deletes().length, 0); assert.equal(f.posts().length, 1);
  f.setMappingMode('success'); assert.equal((await f.stories.run()).id, 'ID8next01'); assert.equal(f.posts().length, 2);
});

test('mapping reads every bounded Story page and refuses incomplete pagination before publishing', async () => {
  const complete = fixture(); complete.setFacebookPageResponse((url, records) => url.searchParams.get('after') === 'second' ? { data: records } :
    { data: [], paging: { next: 'https://graph.facebook.com/ignored-next', cursors: { after: 'second' } } });
  assert.equal((await complete.stories.run({ sampleId: 'ID8live01' })).status, 'published');
  assert.ok(complete.calls.some(call => new URL(call.url).searchParams.get('after') === 'second'));
  assert.equal(complete.calls.some(call => call.url.includes('ignored-next')), false, 'Only validated graph resource and cursor are used');
  for (const response of [() => ({ data: [], paging: { next: 'https://evil.example/untrusted', cursors: {} } }),
    url => ({ data: [], paging: { next: 'https://graph.facebook.com/more', cursors: { after: url.searchParams.get('after') || 'repeat' } } }),
    url => ({ data: [], paging: { next: 'https://graph.facebook.com/more', cursors: { after: String(Number(url.searchParams.get('after') || 0) + 1) } } })]) {
    const f = fixture(); f.setFacebookPageResponse(response);
    await assert.rejects(f.stories.run({ sampleId: 'ID8live01' }), { code: 'story_mapping_list_incomplete' });
    assert.equal(f.posts().length, 0); assert.equal(f.renders.length, 0);
    assert.ok(f.calls.filter(call => call.url.includes('/stories?')).length <= 5);
  }
});

test('only unpublished legacy ledgers migrate and old Facebook containers never resume on Instagram', async () => {
  const baseline = fixture(); await baseline.stories.run(); baseline.rewriteLedger(state => { delete state.publicationProvider; });
  assert.equal((await baseline.stories.run()).status, 'no_new_stock'); assert.equal(baseline.ledger().publicationProvider, 'instagram');
  for (const kind of ['published', 'old-active', 'wrong-provider', 'active-provider']) {
    const f = fixture();
    if (kind === 'published') await f.stories.run({ sampleId: 'ID8live01' });
    else if (kind === 'old-active' || kind === 'active-provider') { f.setContainerStatus('IN_PROGRESS'); await f.stories.run({ sampleId: 'ID8live01' }); }
    else await f.stories.run();
    f.rewriteLedger(state => {
      if (kind === 'wrong-provider') state.publicationProvider = 'facebook';
      else if (kind === 'active-provider') state.active.provider = 'facebook';
      else delete state.publicationProvider;
    });
    const previousPosts = f.posts().length; const previousContainers = f.containers().length;
    f.advance(7 * 60_000); await assert.rejects(f.stories.run(), { code: 'story_provider_binding_changed' });
    assert.equal(f.posts().length, previousPosts); assert.equal(f.containers().length, previousContainers);
  }
});

test('a legacy unresolved deletion remains recorded without retrying it', async () => {
  const f = fixture();
  await f.stories.run({ sampleId: 'ID8live01' });
  f.rewriteLedger(state => { state.active = { id: 'ID8live01', provider: 'facebook', phase: 'deleting' }; });
  const before = f.ledger();
  assert.equal((await f.stories.run()).status, 'review_required');
  assert.deepEqual(f.ledger(), before);
  assert.equal(f.deletes().length, 0);
});

test('changed ledger account binding is rejected before further rendering or publishing', async () => {
  const f = fixture(); await f.stories.run(); f.rewriteLedger(state => { state.facebookId = '17841488880000000'; });
  await assert.rejects(f.stories.run({ sampleId: 'ID8live01' }), { code: 'story_binding_changed' });
  assert.equal(f.posts().length, 0); assert.equal(f.renders.length, 0);
});

test('sold, absent and repriced vehicles retain their Story and MP4 through natural expiry', async () => {
  for (const current of [
    [car('ID8live01', { availability: 'out of stock' }), car('ID8old001')],
    [car('ID8live01', { price: '33990.00 EUR' }), car('ID8old001')],
    [car('ID8old001')],
  ]) {
    const f = fixture(); // Includes the old retirement flag set to true.
    await f.stories.run({ sampleId: 'ID8live01' });
    const before = f.ledger().items.ID8live01;
    const video = f.memory.records.get(before.videoPath);
    f.setItems(current);
    f.advance(24 * 3600_000 - 1);
    await f.stories.run();
    assert.deepEqual(f.ledger().items.ID8live01, before);
    f.advance(1);
    await f.stories.run();
    assert.deepEqual(f.ledger().items.ID8live01, { ...before, status: 'expired' });
    assert.equal(f.memory.records.get(before.videoPath), video);
    assert.equal(f.deletes().length, 0);
    assert.equal(f.posts().length, 1);
  }
});

test('explicit continuation reuses the reviewed preparing attempt and a stale request cannot start another Story', async () => {
  const f = fixture();
  f.setContainerStatus('IN_PROGRESS');
  assert.equal((await f.stories.run({ sampleId: 'ID8live01' })).status, 'preparing');
  const { id, attemptId } = (await f.stories.status()).active;
  assert.match(attemptId, /^[0-9a-f-]{36}$/);
  const resume = { id, attemptId, confirmed: true };
  f.advance(6 * 60_000);
  f.setContainerStatus('FINISHED');
  f.setItems([...f.getItems(), car('ID8next01')]);
  for (const invalid of [{ ...resume, id: 'ID8next01' }, { ...resume, attemptId: '00000000-0000-0000-0000-000000000000' }, { ...resume, confirmed: false }]) {
    assert.equal((await f.stories.run({ resume: invalid })).status, 'no_pending_story');
  }
  assert.equal(f.posts().length, 0);
  const results = await Promise.all([f.stories.run({ resume }), f.stories.run({ resume })]);
  assert.equal(results.filter(r => r.published === 1).length, 1);
  assert.equal((await f.stories.run({ resume })).status, 'no_pending_story');
  assert.equal(f.posts().length, 1);
  assert.equal(f.renders.length, 1);
  assert.equal(f.containers().length, 1);
  assert.equal((await f.stories.run()).id, 'ID8next01');
});


test('a new preview versions its artwork without overwriting legacy assets or changing the stock fingerprint', async () => {
  const f = fixture();
  const item = f.getItems()[0]; const fingerprint = storyFingerprint(item);
  const oldPath = instagramVideoPath(item.id, fingerprint);
  const oldAsset = { text: Buffer.alloc(2048, 7), etag: 'legacy-orange-video' };
  f.memory.records.set(oldPath, oldAsset);
  const first = await f.stories.preview(item.id);
  const delivered = new URL(first.videoUrl).searchParams.get('fingerprint');
  assert.notEqual(delivered, fingerprint, 'new work cannot reuse an unversioned previous design');
  assert.equal(first.fingerprint, fingerprint, 'visual design does not enroll a different stock identity');
  assert.equal(f.renders.length, 1);
  assert.equal(f.memory.records.get(oldPath), oldAsset, 'the previous asset remains accessible');
  const again = await f.stories.preview(item.id);
  assert.equal(new URL(again.videoUrl).searchParams.get('fingerprint'), delivered);
  assert.equal(f.renders.length, 1, 'an unchanged premium preview reuses its rendered video');
  assert.equal(f.posts().length, 0);
});

test('a timed-out Story is reconciled only against an exact current cached gallery, without publishing or rewriting history', async () => {
  const f = fixture();
  const cover = 'https://ireland.apollo.olxcdn.com/v1/files/cover/image';
  const side = 'https://ireland.apollo.olxcdn.com/v1/files/side/image';
  const item = car('ID8live01', { image_link: cover, additional_image_link: side });
  f.setRawFeed(stockFeedCsv([item, car('ID8old001')]));
  f.setRenderHook(() => { throw Object.assign(new Error('timeout'), { code: 'video_render_timeout' }); });
  await assert.rejects(f.stories.preview(item.id), { code: 'video_render_timeout' });
  assert.equal((await f.stories.status()).recovery, undefined);
  const old = f.memory.records.get(ledgerPath).text;
  const asset = galleryAsset(item, [cover + ';s=1440x0', side + ';s=1440x0']);
  f.memory.records.set(asset.path, { text: Buffer.alloc(2048, 1), etag: 'verified-video' });
  const result = await f.stories.status();
  assert.equal(result.recovery?.status, 'preview_ready');
  assert.equal(result.recovery?.id, item.id);
  assert.equal(result.recovery?.publicationConfirmed, false);
  assert.equal(result.lastResult.reason, 'video_render_timeout');
  assert.equal(f.memory.records.get(ledgerPath).text, old);
  assert.equal(f.posts().length, 0); assert.equal(f.containers().length, 0);
  f.setRawFeed(stockFeedCsv([{ ...item, price: '32990.00 EUR' }, car('ID8old001')]));
  assert.equal((await f.stories.status()).recovery, undefined, 'changed price must invalidate recovery');
});
