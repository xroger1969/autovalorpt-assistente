import { randomUUID } from 'node:crypto';
import { get, head, put } from '@vercel/blob';
import { normalizeInventory, fuelCategory, fuelPriority } from '../app/catalogue-core.js';
import { catalogueVehicles } from './catalogue-app-feed.js';
import { readInstagramBlob, instagramStorageConflict } from './instagram-storage.js';
import { whatsappPhotoUrl } from './whatsapp-catalog-photo-url.js';

const PATH = 'catalog-sync/v1/production/latest.json';
const MAX_BYTES = 1024 * 1024;
const LEASE_MS = 330000; // Longer than the server's 300-second execution limit.
const fail = code => Object.assign(new Error(code), { code });
const safeCode = (value, fallback = 'sync_unavailable') => /^[a-z_]{1,70}$/.test(value || '') ? value : fallback;
const safeCount = value => Number.isSafeInteger(value) && value >= 0 && value <= 5000;
const uuid = value => /^[a-f0-9-]{36}$/.test(value || '');
const validTime = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const pending = () => ({ status: 'pending', confirmed: false });
const fold = value => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase().replace(/\s+/g, ' ');

function verifiedApp(payload) {
  const parsed = normalizeInventory(payload);
  if (payload?.ok !== true || !/^[a-f0-9]{64}$/.test(payload.revision || '') || parsed.items.length !== payload.total)
    throw fail('app_snapshot_invalid');
  return { ...payload, items: parsed.items };
}

function sameStock(items, expected) {
  const byId = new Map(expected.map(item => [item.id, item]));
  return items.length === expected.length && items.every(item => {
    const wanted = byId.get(item.id);
    return wanted && ['title', 'brand', 'fuel'].every(key => fold(item[key]) === fold(wanted[key])) &&
      ['price', 'year', 'mileage'].every(key => item[key] === wanted[key]);
  });
}

function preparedVehicles(source) {
  // Owner descriptions are human text, so never decode them as the strict
  // raw CSV fact format. The prepared projection carries verified structure.
  if (Array.isArray(source.vehicles)) {
    const byId = new Map(source.items.map(item => [item.id, item]));
    if (source.vehicles.length !== source.items.length || new Set(source.vehicles.map(item => item.id)).size !== source.items.length ||
        source.vehicles.some(vehicle => {
          const row = byId.get(vehicle.id);
          return !row || source.expectedImages?.[vehicle.id] !== row.image_link ||
            (row.image_link !== vehicle.image && row.image_link !== whatsappPhotoUrl(vehicle.id, vehicle.image)) ||
            row.price !== `${vehicle.price.toFixed(2)} EUR`;
        })) throw fail('source_invalid_inventory');
    return source.vehicles;
  }
  // The prepared Meta rows include Samucar as well as Standvirtual. Their
  // validated photo maps retain each supplier's original gallery; decoding
  // every row as Standvirtual would reject the Samucar image host.
  const galleries = {};
  for (const item of source.items) {
    const additional = source.expectedAdditionalImages?.[item.id];
    if (additional === undefined && !item.id.startsWith('SAM')) continue;
    if (source.expectedImages?.[item.id] !== item.image_link || !Array.isArray(additional) || additional.length > 20 ||
        additional.some(url => typeof url !== 'string' || !url || url.length > 4096)) throw fail('source_gallery_invalid');
    galleries[item.id] = [item.image_link, ...additional];
  }
  return catalogueVehicles(source.items, [], galleries);
}

function siteSummary(value) {
  return { status: safeCode(value?.status, 'unverified'), confirmed: value?.confirmed === true,
    ...(value?.reason ? { reason: safeCode(value.reason) } : {}),
    ...(validTime(value?.checkedAt) ? { checkedAt: value.checkedAt } : {}),
    ...(safeCount(value?.count) ? { count: value.count } : {}),
    ...(safeCount(value?.removedCount) ? { removedCount: value.removedCount } : {}),
    ...(typeof value?.dataConfirmed === 'boolean' ? { dataConfirmed: value.dataConfirmed } : {}),
    ...(safeCount(value?.missingPhotoCount) ? { missingPhotoCount: value.missingPhotoCount } : {}),
    ...(safeCount(value?.unknownPhotoCount) ? { unknownPhotoCount: value.unknownPhotoCount } : {}),
    ...(safeCount(value?.shorterGalleryCount) ? { shorterGalleryCount: value.shorterGalleryCount } : {}),
    ...(typeof value?.electricFirst === 'boolean' ? { electricFirst: value.electricFirst } : {}),
  };
}

function catalogSummary(value) {
  return { status: safeCode(value?.status, 'unverified'), confirmed: value?.catalogConfirmed === true,
    catalogConfirmed: value?.catalogConfirmed === true,
    ...(value?.reason || value?.error ? { reason: safeCode(value.reason || value.error) } : {}),
    ...(validTime(value?.checkedAt) ? { checkedAt: value.checkedAt } : {}),
    ...(safeCount(value?.expectedCount) ? { expectedCount: value.expectedCount } : {}),
    ...(safeCount(value?.actualCount) ? { actualCount: value.actualCount } : {}),
  };
}

// Every finished request may start a fresh read, even on the same day. The
// scheduled/photo/Story ledgers are deliberately outside this stock-only job.
export function createCatalogSyncJob(options = {}) {
  const env = options.env || process.env;
  const storage = options.storage || { get, head, put };
  const now = options.now || Date.now;
  const runtimeNow = options.runtimeNow || Date.now;
  const services = options.services;
  const budgetMs = Math.max(1000, Math.min(270000, options.budgetMs || 265000));
  const timestamp = () => new Date(now()).toISOString();
  const report = options.report || (entry => console.info('catalog_sync_result', JSON.stringify(entry)));

  async function read() {
    const blob = await readInstagramBlob(storage, PATH);
    if (!blob) return null;
    if (blob.statusCode !== 200 || !blob.blob?.etag || !blob.stream) throw fail('sync_state_unavailable');
    const reader = blob.stream.getReader(); const chunks = []; let size = 0;
    let state;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_BYTES) throw fail('sync_state_invalid');
        chunks.push(value);
      }
      state = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } finally { await reader.cancel().catch(() => {}); }
    if (state?.version !== 1 || !uuid(state.jobId) || !validTime(state.startedAt) || !validTime(state.updatedAt) ||
        !['running', 'finished', 'partial', 'failed'].includes(state.status) ||
        ![null, 'source', 'app', 'site', 'catalog', 'verify'].includes(state.step)) throw fail('sync_state_invalid');
    return { state, etag: blob.blob.etag };
  }

  async function save(record) {
    record.state.updatedAt = timestamp();
    const text = JSON.stringify(record.state);
    if (Buffer.byteLength(text) > MAX_BYTES) throw fail('sync_state_invalid');
    const result = await storage.put(PATH, text, { access: 'private', addRandomSuffix: false,
      allowOverwrite: Boolean(record.etag), ...(record.etag ? { ifMatch: record.etag } : {}),
      contentType: 'application/json', cacheControlMaxAge: 60, abortSignal: AbortSignal.timeout(8000) });
    if (!result.etag) throw fail('sync_state_unavailable');
    record.etag = result.etag;
  }

  function publicState(state) {
    if (!state) return { ok: true, status: 'idle', jobId: null, step: null };
    const stale = state.status === 'running' && now() - Date.parse(state.startedAt) >= LEASE_MS;
    return { ok: !['failed', 'partial'].includes(state.status) && !stale,
      status: stale ? 'partial' : state.status, jobId: state.jobId, step: stale ? null : state.step,
      startedAt: state.startedAt, updatedAt: state.updatedAt,
      ...(stale ? { reason: 'sync_interrupted', retryable: true } : state.reason ? { reason: state.reason } : {}),
      source: state.source, app: state.app, site: state.site, catalog: state.catalog };
  }

  async function status() {
    if (env.VERCEL_ENV !== 'production') return { ok: false, status: 'failed', reason: 'production_only' };
    return publicState((await read())?.state);
  }

  async function start({ fullImport = false } = {}) {
    if (env.VERCEL_ENV !== 'production') return { accepted: false, result: { ok: false, status: 'failed', reason: 'production_only' } };
    const prior = await read();
    if (prior?.state.status === 'running' && now() - Date.parse(prior.state.startedAt) < LEASE_MS)
      return { accepted: false, result: publicState(prior.state) };
    const record = { etag: prior?.etag || null, state: {
      version: 1, jobId: randomUUID(), status: 'running', step: 'source', claimed: false,
      ...(fullImport === true ? { fullImport: true } : {}),
      startedAt: timestamp(), updatedAt: timestamp(),
      source: pending(), app: pending(), site: pending(), catalog: pending(),
    } };
    try { await save(record); }
    catch (error) {
      if (instagramStorageConflict(error)) return { accepted: false, result: await status() };
      throw error;
    }
    return { accepted: true, jobId: record.state.jobId, result: publicState(record.state) };
  }

  async function execute(jobId) {
    if (env.VERCEL_ENV !== 'production' || !uuid(jobId)) return;
    const record = await read();
    if (!record || record.state.jobId !== jobId || record.state.status !== 'running' || record.state.claimed ||
        now() - Date.parse(record.state.startedAt) >= LEASE_MS) return;
    record.state.claimed = true;
    try { await save(record); } catch (error) { if (instagramStorageConflict(error)) return; throw error; }
    const state = record.state;
    const deadline = runtimeNow() + budgetMs;
    const remaining = () => Math.max(1, deadline - runtimeNow());
    const step = async name => { state.step = name; await save(record); };
    let before; let after; let original;
    try {
      // An absent previous snapshot must not prevent bootstrapping a valid one.
      try { before = verifiedApp(await services.readApp()); } catch { before = null; }
      original = await services.syncSource({ force: true, budgetMs: remaining(),
        ...(state.fullImport === true ? { fullImport: true } : {}) });
      if (original?.valid !== true || !Array.isArray(original.items) || original.sourceCount !== original.items.length) {
        state.source = { status: 'failed', confirmed: false, reason: safeCode(original?.reason, 'source_unavailable'),
          ...(validTime(original?.checkedAt) ? { checkedAt: original.checkedAt } : {}) };
        state.status = 'failed'; state.reason = state.source.reason; state.step = null;
        await save(record); return;
      }
      const expected = preparedVehicles(original);
      if (expected.length !== original.items.length) throw fail('source_invalid_inventory');
      state.source = { status: 'refreshed', confirmed: true, checkedAt: timestamp(),
        beforeCount: before?.items.length ?? null, afterCount: expected.length,
        removed: before ? before.items.filter(item => !expected.some(live => live.id === item.id)).map(({ id, title }) => ({ id, title })) : [],
        added: before ? expected.filter(item => !before.items.some(prior => prior.id === item.id)).map(({ id, title }) => ({ id, title })) : [],
      };
      await step('app');
      try {
        after = verifiedApp(await services.readApp());
        if (!sameStock(after.items, expected)) throw fail('app_snapshot_changed');
        const electric = after.items.filter(item => fuelCategory(item.fuel) === 'electric').length;
        state.app = { status: 'available', confirmed: true, count: after.items.length, electric, hybrid: after.items.length - electric,
          revision: after.revision, updatedAt: after.updatedAt, checkedAt: timestamp(), deviceConfirmed: false,
          electricFirst: after.items.every((item, index) => !index || fuelPriority(after.items[index - 1].fuel) <= fuelPriority(item.fuel)) };
      } catch (error) {
        after = null; state.app = { status: 'failed', confirmed: false, reason: safeCode(error?.code, 'app_snapshot_unavailable') };
      }
      await step('site');
      if (after) {
        try { state.site = siteSummary(await services.syncSite(after, { timeoutMs: Math.min(90000, Math.max(1, remaining() - 45000)) })); }
        catch (error) { state.site = { status: 'failed', confirmed: false, reason: safeCode(error?.code, 'site_sync_unavailable') }; }
      } else state.site = { status: 'unverified', confirmed: false, reason: 'app_snapshot_unavailable' };
      await step('catalog');
      if (remaining() <= 30000) state.catalog = { status: 'deferred', confirmed: false, catalogConfirmed: false, reason: 'sync_budget_exhausted' };
      else try {
        state.catalog = catalogSummary(await services.runCatalog({ budgetMs: Math.max(1, remaining() - 30000) }));
      } catch (error) {
        state.catalog = { status: 'unverified', confirmed: false, catalogConfirmed: false, reason: safeCode(error?.code, 'catalog_sync_unavailable') };
      }
      await step('verify');
      // A Meta upload may be pending. Its own ledger prevents a second import;
      // a bounded read-only check can confirm it without reissuing a mutation.
      if (!state.catalog.confirmed && remaining() > 60000 && services.checkCatalog) {
        try { state.catalog = catalogSummary(await services.checkCatalog({ budgetMs: remaining() - 30000 })); }
        catch { /* Keep the explicit, unconfirmed import outcome. */ }
      }
      if (after) {
        try {
          const current = verifiedApp(await services.readApp());
          if (current.revision !== after.revision || !sameStock(current.items, after.items)) throw fail('source_changed_during_sync');
        } catch (error) {
          // A scheduled import or a selection change can commit while Meta is
          // processing. Never combine confirmation of two different revisions.
          const reason = safeCode(error?.code, 'app_snapshot_unavailable');
          state.app = { ...state.app, status: 'unverified', confirmed: false, reason };
          state.site = { ...state.site, status: 'unverified', confirmed: false, reason };
        }
      }
      state.status = state.source.confirmed && state.app.confirmed && state.app.electricFirst === true &&
        state.site.confirmed && state.site.electricFirst === true && state.catalog.confirmed ? 'finished' : 'partial';
      state.step = null;
      await save(record);
      report({ jobId, status: state.status, sourceCount: state.source.afterCount,
        removedCount: state.source.removed.length, site: state.site.status, catalog: state.catalog.status });
    } catch (error) {
      // A concurrent replacement owns the new record; an old invocation cannot
      // overwrite its progress. Every remote service also owns its mutation ledger.
      if (instagramStorageConflict(error)) return;
      state.status = state.source.confirmed ? 'partial' : 'failed'; state.step = null;
      state.reason = safeCode(error?.code, 'sync_interrupted');
      if (!state.source.confirmed) state.source = { status: 'failed', confirmed: false, reason: state.reason };
      try { await save(record); } catch { /* A failed progress write remains visibly unconfirmed. */ }
      report({ jobId, status: state.status, reason: state.reason });
    }
  }

  return { start, status, execute };
}
