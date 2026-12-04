import { createHash, randomUUID } from 'node:crypto';
import { get, head, put } from '@vercel/blob';
import { readInstagramBlob, instagramStorageConflict as conflict } from './instagram-storage.js';
import { instagramImagesConfigured, signInstagramImageUrl, validInstagramImageSource } from './instagram-image.js';
import { createInstagramTokenManager } from './instagram-token.js';
import { parseStockEditPhotoUrl } from './stock-edit-photo-url.js';

const HEADERS = ['id', 'title', 'description', 'availability', 'condition', 'price', 'link', 'image_link', 'brand'];
const GALLERY_HEADERS = [...HEADERS, 'additional_image_link'];
const MAX_ADDITIONAL_IMAGES = 20;
const MAX_CAROUSEL_IMAGES = 20;
const MAX_FEED_BYTES = 2 * 1024 * 1024;
const EXPECTED_USERNAME = 'autovalorpt';
const numericId = (value) => /^\d{5,30}$/.test(String(value || ''));
const hash = (value) => createHash('sha256').update(String(value)).digest('hex');
const error = (code) => Object.assign(new Error(code), { code });
const clean = (value, max) => String(value || '').replace(/[<>\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

function safePublicUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      /\.[a-z]{2,}$/i.test(url.hostname) && !/(?:^|\.)(?:localhost|local|internal|test|invalid)$/i.test(url.hostname) ? url : null;
  } catch { return null; }
}

export function instagramConfiguration(env = process.env) {
  const mode = env.INSTAGRAM_LOGIN_MODE || 'instagram';
  const version = env.INSTAGRAM_GRAPH_VERSION || 'v26.0';
  const feed = safePublicUrl(env.INSTAGRAM_FEED_URL || '');
  const validFeed = feed?.hostname === 'docs.google.com' && /^\/spreadsheets\/d\/(?:e\/)?[A-Za-z0-9_-]+\/(?:export|pub)$/.test(feed.pathname) &&
    (feed.searchParams.get('format') === 'csv' || feed.searchParams.get('output') === 'csv');
  return {
    enabled: env.INSTAGRAM_SYNC_ENABLED === 'true', production: env.VERCEL_ENV === 'production',
    includeExistingStock: env.INSTAGRAM_INCLUDE_EXISTING_STOCK === 'true',
    tokenConfigured: Boolean(env.INSTAGRAM_ACCESS_TOKEN), accountConfigured: numericId(env.INSTAGRAM_USER_ID),
    feedConfigured: Boolean(validFeed), loginMode: mode, graphVersion: version,
    validApi: ['instagram', 'facebook'].includes(mode) && /^v\d{2}\.0$/.test(version), imagesConfigured: instagramImagesConfigured(env),
    username: EXPECTED_USERNAME, maxPostsPerRun: 1,
  };
}

// Strict RFC 4180-style parsing: malformed/truncated rows abort the entire run.
export function parseInstagramFeed(source) {
  if (typeof source !== 'string' || Buffer.byteLength(source) > MAX_FEED_BYTES) throw error('feed_too_large');
  const input = source.replace(/^\uFEFF/, '');
  const rows = []; let row = []; let field = ''; let quoted = false; let closed = false;
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (quoted) {
      if (c === '"' && input[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') { quoted = false; closed = true; }
      else field += c;
    } else if (c === ',' || c === '\n' || c === '\r') {
      row.push(field); field = ''; closed = false;
      if (c !== ',') { if (c === '\r' && input[i + 1] === '\n') i++; rows.push(row); row = []; }
    } else if (c === '"' && !field && !closed) quoted = true;
    else { if (closed || c === '"') throw error('feed_malformed_csv'); field += c; }
  }
  if (quoted) throw error('feed_truncated_csv');
  if (field || row.length || closed) { row.push(field); rows.push(row); }
  while (rows.length && rows.at(-1).length === 1 && !rows.at(-1)[0]) rows.pop();
  const headers = rows[0];
  if (rows.length < 2 || rows.length > 2001 ||
      ![HEADERS, GALLERY_HEADERS].some(expected => JSON.stringify(headers) === JSON.stringify(expected))) throw error('feed_invalid_headers_or_count');
  const ids = new Set();
  return rows.slice(1).map((values) => {
    if (values.length !== headers.length) throw error('feed_incomplete_row');
    const item = Object.fromEntries(headers.map((key, index) => [key, values[index].trim()]));
    const link = safePublicUrl(item.link); const image = safePublicUrl(item.image_link);
    if (!/^ID[A-Za-z0-9]{5,30}$/.test(item.id) || ids.has(item.id) || !item.title || item.title.length > 200 ||
      !/^\d{1,7}(?:\.\d{2})? EUR$/.test(item.price) || Number(item.price.split(' ')[0]) <= 0 ||
      !link || !(link.hostname === 'standvirtual.com' || link.hostname.endsWith('.standvirtual.com')) || !image || !validInstagramImageSource(item.image_link) ||
      !['in stock', 'out of stock', 'preorder', 'available for order', 'discontinued'].includes(item.availability) ||
      !['new', 'used', 'refurbished'].includes(item.condition)) throw error('feed_invalid_item');
    instagramPhotoUrls(item);
    ids.add(item.id);
    return item;
  });
}

// The original cover stays first. Legacy feeds deliberately keep their exact
// nine-field shape so their stored fingerprints and pending posts remain valid.
export function instagramPhotoUrls(item) {
  const additional = item.additional_image_link;
  if (additional !== undefined && typeof additional !== 'string') throw error('feed_invalid_item');
  const extra = additional ? additional.split(',').map(value => value.trim()) : [];
  if (extra.length > MAX_ADDITIONAL_IMAGES || extra.some(value => !value || !validInstagramImageSource(value))) throw error('feed_invalid_item');
  const seen = new Set();
  return [item.image_link, ...extra].filter(value => {
    if (!validInstagramImageSource(value)) throw error('feed_invalid_item');
    const upload = parseStockEditPhotoUrl(value);
    if (upload && upload.id !== item.id) throw error('feed_invalid_item');
    const original = new URL(value);
    original.pathname = original.pathname.replace(/\/image(?:;[a-z]=[A-Za-z0-9,._-]+)*$/, '/image');
    if (seen.has(original.href)) return false;
    seen.add(original.href);
    return true;
  });
}

export function instagramCaption(item) {
  const price = new Intl.NumberFormat('pt-PT', { style: 'currency', currency: 'EUR', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(Number(item.price.split(' ')[0]));
  return [clean(item.title, 200), price, clean(item.description, 1000), 'Mais informações por mensagem privada.', item.link, '#AutoValorPT #CarrosUsados #Portugal'].filter(Boolean).join('\n\n').slice(0, 2200);
}

export async function fetchInstagramFeed(url, fetchImpl, timeout = 12_000) {
  const response = await fetchImpl(url, { headers: { Accept: 'text/csv' }, signal: AbortSignal.timeout(timeout), redirect: 'follow' });
  if (!response.ok || !/text\/csv|application\/(?:csv|octet-stream)/i.test(response.headers.get('content-type') || '')) throw error('feed_unavailable');
  if (Number(response.headers.get('content-length') || 0) > MAX_FEED_BYTES || !response.body) throw error('feed_too_large');
  const reader = response.body.getReader(); const chunks = []; let bytes = 0;
  try {
    while (true) {
      const chunk = await reader.read(); if (chunk.done) break;
      bytes += chunk.value.length; if (bytes > MAX_FEED_BYTES) throw error('feed_too_large');
      chunks.push(chunk.value);
    }
  } finally { await reader.cancel().catch(() => {}); }
  return parseInstagramFeed(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
}

// An internal inventory provider changes transport, never the historical feed
// identity. Reuse the CSV validation for provider rows before any media mutation.
export async function loadInstagramFeed(options = {}, timeout = 12_000) {
  const env = options.env || process.env;
  if (options.loadFeed === undefined) return fetchInstagramFeed(env.INSTAGRAM_FEED_URL, options.fetchImpl || fetch, timeout);
  if (typeof options.loadFeed !== 'function') throw error('feed_provider_invalid');
  const items = await options.loadFeed();
  if (!Array.isArray(items) || !items.length || items.length > 2000) throw error('feed_invalid_headers_or_count');
  const headers = items.some(item => item && Object.hasOwn(item, 'additional_image_link')) ? GALLERY_HEADERS : HEADERS;
  const lines = [headers.join(',')]; let bytes = Buffer.byteLength(lines[0]);
  for (const item of items) {
    if (!item || typeof item !== 'object' || Array.isArray(item) || HEADERS.some(key => typeof item[key] !== 'string')) throw error('feed_invalid_item');
    if (item.additional_image_link !== undefined && typeof item.additional_image_link !== 'string') throw error('feed_invalid_item');
    const line = headers.map(key => `"${(item[key] ?? '').replaceAll('"', '""')}"`).join(',');
    bytes += Buffer.byteLength(line) + 2;
    if (bytes > MAX_FEED_BYTES) throw error('feed_too_large');
    lines.push(line);
  }
  return parseInstagramFeed(lines.join('\r\n'));
}

export function createInstagramPublisher(options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || fetch;
  const storage = options.storage || { get, head, put };
  const now = options.now || (() => Date.now());
  const pause = options.pause || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const config = instagramConfiguration(env);
  const tokens = options.tokenManager || createInstagramTokenManager({ env, storage, fetchImpl, now });
  const timestamp = () => new Date(now()).toISOString();
  const namespace = env.VERCEL_ENV === 'production' ? 'production' : `preview-${hash(env.VERCEL_GIT_COMMIT_REF || 'development').slice(0, 12)}`;
  const path = `instagram/v1/${namespace}/state.json`;
  const sourceHash = hash(env.INSTAGRAM_FEED_URL || '');

  async function read() {
    const result = await readInstagramBlob(storage, path);
    if (!result) return null;
    if (result.statusCode !== 200 || !result.blob?.etag) throw error('state_unavailable');
    const state = JSON.parse(await new Response(result.stream).text());
    if (state.version !== 1 || !state.items || typeof state.items !== 'object') throw error('state_invalid');
    return { state, etag: result.blob.etag };
  }

  async function save(record) {
    const result = await storage.put(path, JSON.stringify(record.state), {
      access: 'private', addRandomSuffix: false, allowOverwrite: Boolean(record.etag),
      ...(record.etag ? { ifMatch: record.etag } : {}), contentType: 'application/json', cacheControlMaxAge: 60,
      abortSignal: AbortSignal.timeout(8_000),
    });
    if (!result.etag) throw error('state_etag_missing');
    record.etag = result.etag;
  }

  async function graph(resource, { method = 'GET', fields, body, token = env.INSTAGRAM_ACCESS_TOKEN, deadline = Date.now() + 12_000 } = {}) {
    const base = config.loginMode === 'facebook' ? 'https://graph.facebook.com' : 'https://graph.instagram.com';
    const url = new URL(`${base}/${config.graphVersion}/${resource}`);
    if (fields) url.searchParams.set('fields', fields);
    let response;
    try {
      response = await fetchImpl(url.href, {
        method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
        ...(body ? { body: new URLSearchParams(body).toString() } : {}),
        signal: AbortSignal.timeout(Math.max(1, Math.min(12_000, deadline - Date.now()))), redirect: 'error',
      });
    } catch { throw error('meta_transport_unknown'); }
    const data = await response.json().catch(() => null);
    // Never propagate provider bodies, request URLs or access tokens.
    if (!response.ok || !data || data.error) {
      const failure = error('meta_request_failed');
      failure.metaStatus = response.status;
      if (Number.isSafeInteger(data?.error?.code)) failure.metaCode = data.error.code;
      throw failure;
    }
    return data;
  }

  function boundState(state) {
    if (state.accountId !== env.INSTAGRAM_USER_ID || state.username !== EXPECTED_USERNAME || state.loginMode !== config.loginMode || state.sourceHash !== sourceHash) throw error('state_account_or_feed_changed');
  }

  async function verifyAccount(token, deadline) {
    const instagram = config.loginMode === 'instagram';
    const account = await graph(instagram ? 'me' : env.INSTAGRAM_USER_ID, { fields: instagram ? 'user_id,username' : 'id,username', token, deadline });
    if (String(instagram ? account.user_id : account.id) !== String(env.INSTAGRAM_USER_ID) || String(account.username).toLowerCase() !== EXPECTED_USERNAME) throw error('wrong_instagram_account');
  }

  function summary(state) {
    const counts = {};
    for (const item of Object.values(state?.items || {})) counts[item.status] = (counts[item.status] || 0) + 1;
    return { initialized: Boolean(state), initializedAt: state?.initializedAt || null, lastCheckedAt: state?.lastCheckedAt || null,
      lastFeedCount: state?.lastFeedCount || 0, counts, active: state?.active ? { id: state.active.id, phase: state.active.phase, startedAt: state.active.startedAt, containerId: state.active.containerId || null, attempts: state.active.attempts || 1,
        ...(state.active.mediaType === 'CAROUSEL' ? { mediaType: 'CAROUSEL', imageCount: state.active.imageCount, preparedImages: state.active.childContainerIds?.length || 0 } : {}) } : null,
      lastResult: state?.lastResult || null };
  }

  const eligible = (state, item) => item.availability === 'in stock' &&
    (!state.items[item.id] || ((['skipped', 'canceled', 'failed', 'pending'].includes(state.items[item.id].status) ||
      (config.includeExistingStock && state.items[item.id].status === 'baseline')) && (state.items[item.id].attempts || 0) < 3));
  // Prefer newly discovered listings to older baseline stock. New rows are
  // appended by the daily stock sync, so the last unseen row is the newest.
  const nextForPublication = (state, items) => {
    const candidates = items.filter((item) => eligible(state, item));
    const unseen = candidates.filter((item) => !state.items[item.id]);
    return unseen.at(-1) || candidates[0] || null;
  };
  const safeFailure = (e) => ({ reason: e?.code || 'provider_failed',
    ...(Number.isSafeInteger(e?.metaStatus) ? { metaStatus: e.metaStatus } : {}),
    ...(Number.isSafeInteger(e?.metaCode) ? { metaCode: e.metaCode } : {}) });

  async function status() { return { ok: true, configuration: config, authorization: await tokens.status(), ...summary((await read())?.state) }; }

  // Public lookup is restricted to media already confirmed as published by this
  // account. It cannot publish, query arbitrary media IDs or expose queue data.
  async function postLink(id) {
    if (!/^ID[0-9A-Za-z]{5,30}$/.test(id)) return null;
    const record = await read();
    if (!record) return null;
    boundState(record.state);
    const item = record.state.items[id];
    if (item?.status !== 'published' || !numericId(item.mediaId)) return null;
    const retired = await readInstagramBlob(storage, `instagram/v1/${namespace}/retirements.json`);
    if (retired) {
      if (retired.statusCode !== 200) throw error('retirement_state_unavailable');
      const ledger = JSON.parse(await new Response(retired.stream).text());
      if (ledger.version !== 1 || ledger.accountId !== env.INSTAGRAM_USER_ID || ledger.sourceHash !== sourceHash || !ledger.items || typeof ledger.items !== 'object' || Array.isArray(ledger.items)) throw error('retirement_state_invalid');
      if (ledger.items?.[id]?.status === 'retired') return null;
    }
    const media = await graph(item.mediaId, { fields: 'permalink', token: await tokens.resolve() });
    const url = safePublicUrl(media.permalink);
    if (!url || !['instagram.com', 'www.instagram.com'].includes(url.hostname) ||
        !/^\/(?:p|reel)\/[A-Za-z0-9_-]+\/?$/.test(url.pathname) || url.search || url.hash) throw error('invalid_post_link');
    return media.permalink;
  }

  async function dryRun() {
    if (!config.feedConfigured) throw error('feed_not_configured');
    const items = await loadInstagramFeed({ env, fetchImpl, loadFeed: options.loadFeed }); const record = await read();
    if (record) { boundState(record.state); validateFeedChange(items, record.state); }
    const candidates = record ? items.filter((item) => eligible(record.state, item)) : [];
    const upcoming = record ? nextForPublication(record.state, items) : null;
    return { ok: true, dryRun: true, configuration: config, ...summary(record?.state), feedCount: items.length,
      wouldInitializeBaseline: !record, candidateCount: candidates.length,
      nextPost: upcoming ? { id: upcoming.id, imageUrl: upcoming.image_link, caption: instagramCaption(upcoming),
        imageUrls: instagramPhotoUrls(upcoming).slice(0, MAX_CAROUSEL_IMAGES),
        imageCount: Math.min(MAX_CAROUSEL_IMAGES, instagramPhotoUrls(upcoming).length) } : null };
  }

  function validateFeedChange(items, state) {
    if (state.lastFeedCount >= 4 && items.length < Math.ceil(state.lastFeedCount / 2)) throw error('feed_suspiciously_incomplete');
    if (Object.keys(state.items).length + items.filter((item) => !state.items[item.id]).length > 5000) throw error('state_capacity_reached');
  }

  async function finish(record, status, details = {}) {
    const active = record.state.active;
    if (active.mediaType === 'CAROUSEL') details = { mediaType: 'CAROUSEL', imageCount: active.imageCount, ...details };
    record.state.items[active.id] = { status, attempts: active.attempts || 1, updatedAt: timestamp(), ...details };
    record.state.lastResult = { status, id: active.id, at: timestamp(), ...details };
    record.state.active = null;
    await save(record);
    return { ok: status === 'published' || status === 'canceled', status, id: active.id, ...details };
  }

  async function prepareCarousel(record, item, runGraph, deadline) {
    const active = record.state.active;
    const images = instagramPhotoUrls(item).slice(0, MAX_CAROUSEL_IMAGES);
    if (images.length < 2 || active.imageCount !== images.length || !Array.isArray(active.childContainerIds) ||
        active.childContainerIds.length > images.length || active.childContainerIds.some(id => !numericId(id)) ||
        new Set(active.childContainerIds).size !== active.childContainerIds.length) throw error('state_invalid');

    // Claim every resumed batch. Private child/parent creation can safely be
    // resumed after a crash, while a public publish is still reconciled below.
    active.phase = 'creating_children'; active.startedAt = timestamp();
    try { await save(record); } catch (e) { if (conflict(e)) return { ok: true, status: 'busy', published: 0 }; throw e; }
    const waiting = async () => {
      active.phase = 'preparing_children';
      await save(record);
      return { ok: true, status: 'preparing', id: item.id, published: 0, imageCount: images.length, preparedImages: active.childContainerIds.length };
    };
    const batchLimit = Number.isSafeInteger(options.maxCarouselChildrenPerRun)
      ? Math.min(MAX_CAROUSEL_IMAGES, Math.max(1, options.maxCarouselChildrenPerRun)) : MAX_CAROUSEL_IMAGES;
    let created = 0;
    while (active.childContainerIds.length < images.length) {
      if (created >= batchLimit || Date.now() + 16_000 > deadline) return waiting();
      let child;
      try {
        child = await runGraph(`${env.INSTAGRAM_USER_ID}/media`, { method: 'POST', deadline,
          body: { image_url: signInstagramImageUrl(images[active.childContainerIds.length], env, now()), is_carousel_item: 'true' } });
        if (!numericId(child.id) || active.childContainerIds.includes(String(child.id))) throw error('meta_invalid_container');
      } catch (e) { return finish(record, 'failed', safeFailure(e)); }
      active.childContainerIds.push(String(child.id)); created++;
      // A lost response can orphan a private child, never a public post. Keep
      // every acknowledged child so subsequent runs do not restart the gallery.
      await save(record);
    }
    if (Date.now() + 16_000 > deadline) return waiting();
    const states = await Promise.allSettled(active.childContainerIds.map(id => runGraph(id, { fields: 'status_code', deadline })));
    for (const result of states) if (result.status === 'rejected') {
      await waiting();
      throw result.reason;
    }
    const codes = states.map(result => result.value.status_code);
    if (codes.some(code => !['FINISHED', 'IN_PROGRESS'].includes(code))) return finish(record, 'failed', { reason: 'carousel_child_not_ready' });
    if (codes.includes('IN_PROGRESS') || Date.now() + 16_000 > deadline) return waiting();

    active.phase = 'creating_carousel';
    await save(record);
    let parent;
    try {
      parent = await runGraph(`${env.INSTAGRAM_USER_ID}/media`, { method: 'POST', deadline,
        body: { media_type: 'CAROUSEL', children: active.childContainerIds.join(','), caption: instagramCaption(item) } });
      if (!numericId(parent.id) || active.childContainerIds.includes(String(parent.id))) throw error('meta_invalid_container');
    } catch (e) { return finish(record, 'failed', safeFailure(e)); }
    active.containerId = String(parent.id); active.phase = 'preparing';
    await save(record);
    return null;
  }

  async function run() {
    if (!config.enabled) return { ok: true, status: 'disabled', published: 0 };
    if (!config.production) throw error('production_required');
    if (!config.tokenConfigured || !config.accountConfigured || !config.feedConfigured || !config.validApi || !config.imagesConfigured) throw error('instagram_not_configured');
    const deadline = Date.now() + 45_000;
    // Keep authorization renewable even while the catalogue source is down.
    const accessToken = await tokens.resolve();
    const runGraph = (resource, args = {}) => graph(resource, { ...args, token: accessToken });
    const items = await loadInstagramFeed({ env, fetchImpl, loadFeed: options.loadFeed });
    let record = await read();
    if (record) { boundState(record.state); validateFeedChange(items, record.state); }
    await verifyAccount(accessToken, deadline);
    if (!record) {
      record = { state: { version: 1, accountId: env.INSTAGRAM_USER_ID, username: EXPECTED_USERNAME, loginMode: config.loginMode, sourceHash,
        initializedAt: timestamp(), lastCheckedAt: timestamp(), lastFeedCount: items.length, active: null,
        items: Object.fromEntries(items.map((item) => [item.id, { status: 'baseline', updatedAt: timestamp() }])) } };
      try { await save(record); } catch (e) { if (conflict(e)) return { ok: true, status: 'busy', published: 0 }; throw e; }
      return { ok: true, status: 'baseline_initialized', count: items.length, published: 0 };
    }
    if (record.state.active && ['creating_children', 'creating_carousel'].includes(record.state.active.phase) &&
        now() - Date.parse(record.state.active.startedAt) < 90_000) return { ok: true, status: 'busy', id: record.state.active.id, published: 0 };
    if (record.state.active && ['creating', 'publishing', 'unknown'].includes(record.state.active.phase)) {
      const active = record.state.active;
      // A concurrent live invocation may still be working. Never take over it.
      if (now() - Date.parse(active.startedAt) < 90_000) return { ok: true, status: 'busy', id: active.id, published: 0 };
      if (!active.containerId) return await finish(record, 'failed', { reason: 'container_creation_interrupted' });
      const resolved = await runGraph(active.containerId, { fields: 'status_code', deadline });
      if (resolved.status_code === 'PUBLISHED') return await finish(record, 'published', { reconciled: true });
      if (['EXPIRED', 'ERROR'].includes(resolved.status_code)) return await finish(record, 'failed', { reason: 'container_confirmed_unpublished' });
      return { ok: false, status: 'review_required', id: active.id, publicationConfirmed: false };
    }
    let item;
    if (record.state.active) {
      item = items.find((candidate) => candidate.id === record.state.active.id);
      if (!item || item.availability !== 'in stock' || hash(JSON.stringify(item)) !== record.state.active.fingerprint) return await finish(record, 'canceled');
    } else {
      item = nextForPublication(record.state, items);
      for (const candidate of items) if (candidate.availability !== 'in stock' && !record.state.items[candidate.id]) record.state.items[candidate.id] = { status: 'skipped', updatedAt: timestamp() };
      record.state.lastCheckedAt = timestamp(); record.state.lastFeedCount = items.length;
      if (!item) {
        try { await save(record); } catch (e) { if (!conflict(e)) throw e; }
        return { ok: true, status: 'no_new_stock', published: 0 };
      }
      if (Date.now() + 20_000 > deadline) return { ok: true, status: 'deferred', published: 0 };
      const images = instagramPhotoUrls(item).slice(0, MAX_CAROUSEL_IMAGES);
      record.state.active = { id: item.id, attemptId: randomUUID(), attempts: (record.state.items[item.id]?.attempts || 0) + 1,
        phase: images.length > 1 ? 'preparing_children' : 'creating', startedAt: timestamp(), fingerprint: hash(JSON.stringify(item)),
        ...(images.length > 1 ? { mediaType: 'CAROUSEL', imageCount: images.length, childContainerIds: [] } : {}) };
      try { await save(record); } catch (e) { if (conflict(e)) return { ok: true, status: 'busy', published: 0 }; throw e; }
      if (images.length === 1) {
        let container;
        try { container = await runGraph(`${env.INSTAGRAM_USER_ID}/media`, { method: 'POST', deadline, body: { image_url: signInstagramImageUrl(item.image_link, env, now()), caption: instagramCaption(item) } }); }
        catch (e) {
          // Creating a container is not a public post. A later run may retry at
          // most three times, even if this non-public request timed out.
          return await finish(record, 'failed', safeFailure(e));
        }
        if (!numericId(container.id)) throw error('meta_invalid_container');
        record.state.active.containerId = String(container.id); record.state.active.phase = 'preparing';
        await save(record);
      }
    }
    if (record.state.active.mediaType === 'CAROUSEL' && !record.state.active.containerId) {
      const pending = await prepareCarousel(record, item, runGraph, deadline);
      if (pending) return pending;
    }
    // The CAS transition below is the only right to publish. Concurrent
    // cron/manual requests cannot share that right, including resumed containers.
    let container = await runGraph(record.state.active.containerId, { fields: 'status_code', deadline });
    const polls = Math.min(8, Math.max(0, options.pollAttempts ?? 8));
    for (let poll = 0; container.status_code === 'IN_PROGRESS' && poll < polls && Date.now() + 16_000 < deadline; poll++) {
      await pause(1500);
      container = await runGraph(record.state.active.containerId, { fields: 'status_code', deadline });
    }
    if (container.status_code === 'PUBLISHED') return await finish(record, 'published', { reconciled: true });
    if (container.status_code === 'IN_PROGRESS') return { ok: true, status: 'preparing', id: item.id, published: 0 };
    if (container.status_code !== 'FINISHED') return await finish(record, 'failed', { reason: 'container_not_ready' });
    if (Date.now() + 15_000 > deadline) return { ok: true, status: 'preparing', id: item.id, published: 0 };
    record.state.active.phase = 'publishing';
    record.state.active.startedAt = timestamp();
    try { await save(record); } catch (e) { if (conflict(e)) return { ok: true, status: 'busy', published: 0 }; throw e; }
    let published;
    try { published = await runGraph(`${env.INSTAGRAM_USER_ID}/media_publish`, { method: 'POST', deadline, body: { creation_id: record.state.active.containerId } }); }
    catch (e) {
      record.state.active.phase = 'unknown'; record.state.lastResult = { status: 'publish_unknown', id: item.id, at: timestamp(), ...safeFailure(e) };
      await save(record); throw e;
    }
    if (!numericId(published.id)) {
      record.state.active.phase = 'unknown'; await save(record); throw error('meta_publish_unknown');
    }
    return await finish(record, 'published', { mediaId: String(published.id), published: 1 });
  }
  return { configuration: () => config, status, postLink, dryRun, run };
}

