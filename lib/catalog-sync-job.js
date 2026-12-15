import { randomUUID } from 'node:crypto';
import { get, head, put } from '@vercel/blob';
import { normalizeInventory, fuelCategory, fuelPriority, isVehicleId } from '../app/catalogue-core.js';
import { catalogueVehicles } from './catalogue-app-feed.js';
import { readInstagramBlob, instagramStorageConflict } from './instagram-storage.js';
import { whatsappPhotoUrl } from './whatsapp-catalog-photo-url.js';
import { publicReviewDetails } from './catalog-review-status.js';
import { catalogMonitoring } from './catalog-monitoring.js';

const PATH = 'catalog-sync/v1/production/latest.json';
const MAX_BYTES = 1024 * 1024;
const HISTORY_LIMIT = 20;
const LEASE_MS = 330000; // Longer than the server's 300-second execution limit.
const SOURCE_REFRESH_MS = 60 * 60 * 1000;
const RECOVERY_INTERVAL_MS = 15 * 60 * 1000;
// Small delivery jitter must not skip the next quarter-hour/hour cron tick.
// This only relaxes automatic cadence; it never shortens the running lease.
const CRON_JITTER_MS = 60000;
const fail = code => Object.assign(new Error(code), { code });
const safeCode = (value, fallback = 'sync_unavailable') => /^[a-z_]{1,70}$/.test(value || '') ? value : fallback;
const safeCount = value => Number.isSafeInteger(value) && value >= 0 && value <= 5000;
const uuid = value => /^[a-f0-9-]{36}$/.test(value || '');
const validTime = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const pending = () => ({ status: 'pending', confirmed: false });
const terminal = status => ['finished', 'partial', 'failed'].includes(status);
const trigger = value => ['manual', 'scheduled'].includes(value) ? value : 'unknown';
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
            (row.image_link !== vehicle.image && row.image_link !== whatsappPhotoUrl(vehicle.id, vehicle.image,row.commercialState)) ||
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
    ...(safeCount(value?.moderatedCount) ? { moderatedCount: value.moderatedCount } : {}),
    ...(safeCount(value?.removedCount) ? { removedCount: value.removedCount } : {}),
    ...(safeCount(value?.noPhotoCount) ? { noPhotoCount: value.noPhotoCount } : {}),
    ...(value?.photoReviewAutomatic===true?{photoReviewAutomatic:true}:{}),
    ...Object.fromEntries(['photoReviewPending','photoReviewPrepared','photoReviewFailed'].filter(k=>Number.isSafeInteger(value?.[k])&&value[k]>=0&&value[k]<=200000).map(k=>[k,value[k]])),
    ...(typeof value?.electricFirst === 'boolean' ? { electricFirst: value.electricFirst } : {}),
  };
}

function catalogSummary(value) {
  return { status: safeCode(value?.status, 'unverified'), confirmed: value?.catalogConfirmed === true,
    catalogConfirmed: value?.catalogConfirmed === true,
    catalogDataConfirmed: value?.catalogDataConfirmed === true,
    imagesVerified: value?.imagesVerified === true,
    permissionRequired: value?.permissionRequired === true,
    reviewDetails: publicReviewDetails(value?.reviewDetails),
    ...Object.fromEntries(['pendingReviewIds', 'rejectedIds', 'notPublishedIds'].map(key => [key,
      Array.isArray(value?.[key]) ? value[key].filter(isVehicleId).slice(0, 2000) : []])),
    ...(['live_source', 'saved_snapshot'].includes(value?.comparisonBasis) ? { comparisonBasis: value.comparisonBasis } : {}),
    ...(validTime(value?.sourceCheckedAt) ? { sourceCheckedAt: value.sourceCheckedAt } : {}),
    ...(value?.reason || value?.error ? { reason: safeCode(value.reason || value.error) } : {}),
    ...(validTime(value?.checkedAt) ? { checkedAt: value.checkedAt } : {}),
    ...(safeCount(value?.expectedCount) ? { expectedCount: value.expectedCount } : {}),
    ...(safeCount(value?.actualCount) ? { actualCount: value.actualCount } : {}),
  };
}

function progressSummary(value, counts = []) {
  return { status: safeCode(value?.status, 'unverified'), confirmed: value?.confirmed === true,
    ...(value?.reason ? { reason: safeCode(value.reason) } : {}),
    ...(validTime(value?.checkedAt) ? { checkedAt: value.checkedAt } : {}),
    ...Object.fromEntries(counts.filter(key => safeCount(value?.[key])).map(key => [key, value[key]])),
    ...(typeof value?.electricFirst === 'boolean' ? { electricFirst: value.electricFirst } : {}),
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

  function runSummary(value) {
    if (!value || !uuid(value.jobId) || !validTime(value.startedAt) || !validTime(value.updatedAt) ||
        !['running', 'finished', 'partial', 'failed'].includes(value.status)) return null;
    const stale = value.status === 'running' && now() - Date.parse(value.startedAt) >= LEASE_MS;
    const sourceCount = value.source?.afterCount ?? value.sourceCount;
    return { jobId: value.jobId, trigger: trigger(value.trigger), status: stale ? 'partial' : value.status,
      startedAt: value.startedAt, updatedAt: value.updatedAt,
      sourceStartedAt: validTime(value.sourceStartedAt) ? value.sourceStartedAt : null,
      ...(safeCount(sourceCount) ? { sourceCount } : {}),
      ...(stale ? { reason: 'sync_interrupted' } : value.reason ? { reason: safeCode(value.reason) } : {}),
      source: progressSummary(value.source), app: progressSummary(value.app, ['count']),
      site: siteSummary(value.site), catalog: catalogSummary(value.catalog) };
  }

  function telemetry(state) {
    const current = runSummary(state);
    const candidates = [current, ...(Array.isArray(state?.history) ? state.history.slice(0, HISTORY_LIMIT) : [])];
    const seen = new Set();
    const history = candidates.map(runSummary).filter(value => {
      if (!value || !terminal(value.status) || seen.has(value.jobId)) return false;
      seen.add(value.jobId); return true;
    }).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).slice(0, HISTORY_LIMIT);
    const automatic = runSummary(state?.lastScheduled);
    const successful = runSummary(state?.lastSuccess);
    return { history,
      lastScheduled: current?.trigger === 'scheduled' ? current : automatic?.trigger === 'scheduled' ? automatic :
        history.find(value => value.trigger === 'scheduled') || null,
      lastSuccess: current?.status === 'finished' ? current : successful?.status === 'finished' ? successful :
        history.find(value => value.status === 'finished') || null };
  }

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
        (state.sourceStartedAt !== undefined && !validTime(state.sourceStartedAt)) ||
        !['running', 'finished', 'partial', 'failed'].includes(state.status) ||
        ![null, 'source', 'app', 'site', 'catalog', 'verify'].includes(state.step)) throw fail('sync_state_invalid');
    return { state, etag: blob.blob.etag };
  }

  async function save(record) {
    record.state.updatedAt = timestamp();
    // Keep a bounded, credential-free history in the same conditional write.
    // Reading/polling status never changes stored history or adds Blob writes.
    Object.assign(record.state, telemetry(record.state));
    const text = JSON.stringify(record.state);
    if (Buffer.byteLength(text) > MAX_BYTES) throw fail('sync_state_invalid');
    const result = await storage.put(PATH, text, { access: 'private', addRandomSuffix: false,
      allowOverwrite: Boolean(record.etag), ...(record.etag ? { ifMatch: record.etag } : {}),
      contentType: 'application/json', cacheControlMaxAge: 60, abortSignal: AbortSignal.timeout(8000) });
    if (!result.etag) throw fail('sync_state_unavailable');
    record.etag = result.etag;
  }

  function publicState(state) {
    if (!state) return { ok: true, status: 'idle', jobId: null, step: null, trigger: 'unknown', sourceStartedAt: null,
      history: [], lastScheduled: null, lastSuccess: null };
    const stale = state.status === 'running' && now() - Date.parse(state.startedAt) >= LEASE_MS;
    return { ok: !['failed', 'partial'].includes(state.status) && !stale,
      status: stale ? 'partial' : state.status, jobId: state.jobId, step: stale ? null : state.step,
      startedAt: state.startedAt, updatedAt: state.updatedAt, trigger: trigger(state.trigger),
      sourceStartedAt: validTime(state.sourceStartedAt) ? state.sourceStartedAt : null,
      ...(stale ? { reason: 'sync_interrupted', retryable: true } : state.reason ? { reason: state.reason } : {}),
      source: state.source, app: state.app, site: state.site,
      catalog: state.catalog ? { ...state.catalog, monitoring: catalogMonitoring(state.catalog, { env, now: now() }) } : state.catalog,
      ...telemetry(state) };
  }

  async function status() {
    if (env.VERCEL_ENV !== 'production') return { ok: false, status: 'failed', reason: 'production_only' };
    return publicState((await read())?.state);
  }

  async function start({ fullImport = false, scheduled = false, monitorOnly = false } = {}) {
    if (env.VERCEL_ENV !== 'production') return { accepted: false, result: { ok: false, status: 'failed', reason: 'production_only' } };
    monitorOnly = scheduled && monitorOnly === true;
    const prior = await read();
    if (prior?.state.status === 'running' && now() - Date.parse(prior.state.startedAt) < LEASE_MS)
      return { accepted: false, result: publicState(prior.state) };
    let recoverDestinations = false;
    const sourceStartedAt = prior?.state.sourceStartedAt || prior?.state.startedAt;
    // Outside the source-refresh window, only follow an already validated
    // snapshot with unresolved Meta state. No portal/photo reads or imports.
    if (monitorOnly && (!prior || prior.state.source?.confirmed !== true || prior.state.app?.confirmed !== true ||
        prior.state.catalog?.confirmed === true))
      return { accepted: false, result: publicState(prior?.state) };
    if (scheduled && prior) {
      if (now() - Date.parse(prior.state.startedAt) < RECOVERY_INTERVAL_MS - CRON_JITTER_MS)
        return { accepted: false, result: publicState(prior.state) };
      // Frequent cron ticks mostly read one small state record. Between hourly
      // source refreshes, recover only unfinished destinations for the exact
      // app revision already verified. A failed/interrupted source job can
      // retry on the next tick instead of waiting an hour for a first success.
      if (monitorOnly) recoverDestinations = true;
      else if (prior.state.source?.confirmed === true && prior.state.app?.confirmed === true &&
          now() - Date.parse(sourceStartedAt) < SOURCE_REFRESH_MS - CRON_JITTER_MS) {
        recoverDestinations = prior.state.site?.confirmed !== true || prior.state.site?.electricFirst !== true ||
          prior.state.catalog?.confirmed !== true;
        // Manual states and the committed Samucar inventory can change
        // independently of the hourly source job. Do not retry an obsolete feed.
        const changed=services.hasCatalogueChange && await services.hasCatalogueChange(prior.state.app.revision);
        if(changed) recoverDestinations=false;
        else if (!recoverDestinations) return { accepted: false, result: publicState(prior.state) };
      }
    }
    const record = { etag: prior?.etag || null, state: {
      version: 1, jobId: randomUUID(), status: 'running', step: recoverDestinations ? 'app' : 'source', claimed: false,
      // Automatic synchronization never restores locally hidden stock.
      ...(fullImport === true && !scheduled ? { fullImport: true } : {}),
      trigger: scheduled ? 'scheduled' : 'manual',
      ...(monitorOnly ? { monitorOnly: true } : {}),
      sourceStartedAt: recoverDestinations ? sourceStartedAt : timestamp(),
      ...(recoverDestinations ? { recoverDestinations: true } : {}),
      startedAt: timestamp(), updatedAt: timestamp(),
      source: recoverDestinations ? prior.state.source : pending(),
      app: recoverDestinations ? prior.state.app : pending(),
      site: recoverDestinations ? prior.state.site : pending(),
      catalog: recoverDestinations ? prior.state.catalog : pending(),
      ...telemetry(prior?.state),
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
      if (state.recoverDestinations === true) {
        after = verifiedApp(await services.readApp());
        if (after.revision !== state.app?.revision) {
          state.app = { ...state.app, status: 'unverified', confirmed: false, reason: 'source_changed_during_sync' };
          state.site = { ...state.site, status: 'unverified', confirmed: false, reason: 'source_changed_during_sync' };
          throw fail('source_changed_during_sync');
        }
        state.app = { ...state.app, updatedAt: after.updatedAt, checkedAt: timestamp() };
      } else {
        // An absent previous snapshot must not prevent bootstrapping a valid one.
        try { before = verifiedApp(await services.readApp()); } catch { before = null; }
        original = await services.syncSource({ force: true, budgetMs: remaining(),
          ...(state.fullImport === true ? { fullImport: true } : {}) });
        if (original?.valid !== true || !Array.isArray(original.items) || original.sourceCount !== original.items.length) {
          state.source = { status: 'failed', confirmed: false, reason: safeCode(original?.reason, 'source_unavailable'),
            ...(validTime(original?.checkedAt) ? { checkedAt: original.checkedAt } : {}) };
          state.status = 'failed'; state.reason = state.source.reason; state.step = null;
          await save(record);
          report({ jobId, trigger: trigger(state.trigger), status: state.status, reason: state.reason });
          return;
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
      }
      await step('site');
      if (after && state.monitorOnly !== true && (state.recoverDestinations !== true || state.site.confirmed !== true || state.site.electricFirst !== true)) {
        try { state.site = siteSummary(await services.syncSite(after, { timeoutMs: Math.min(90000, Math.max(1, remaining() - 45000)) })); }
        catch (error) { state.site = { status: 'failed', confirmed: false, reason: safeCode(error?.code, 'site_sync_unavailable') }; }
      } else if (!after) state.site = { status: 'unverified', confirmed: false, reason: 'app_snapshot_unavailable' };
      await step('catalog');
      let checkedCatalog = false;
      if (state.recoverDestinations !== true || state.catalog.confirmed !== true) {
        if (remaining() <= 30000) state.catalog = { status: 'deferred', confirmed: false, catalogConfirmed: false, reason: 'sync_budget_exhausted' };
        else try {
          // A pending/uncertain upload must be reconciled by reading Meta. A
          // destination deferred before any import can use its existing safe
          // run method, whose own ledger still prevents duplicate uploads.
          const monitor = services.monitorCatalog || services.checkCatalog;
          if (state.monitorOnly === true && !services.monitorCatalog) throw fail('catalog_monitor_unavailable');
          const inspectOnly = state.monitorOnly === true || state.recoverDestinations === true &&
            !['pending', 'deferred', 'check_deferred', 'catalog_mismatch'].includes(state.catalog.status) && monitor;
          checkedCatalog = Boolean(inspectOnly);
          const settings = { budgetMs: Math.max(1, remaining() - 30000) };
          state.catalog = catalogSummary(await (inspectOnly ? monitor(settings) : services.runCatalog(settings)));
        } catch (error) {
          state.catalog = { status: 'unverified', confirmed: false, catalogConfirmed: false, reason: safeCode(error?.code, 'catalog_sync_unavailable') };
        }
      }
      await step('verify');
      // A Meta upload may be pending. Its own ledger prevents a second import;
      // a bounded read-only check can confirm it without reissuing a mutation.
      if (state.monitorOnly !== true && !state.catalog.confirmed && !checkedCatalog && remaining() > 60000 && (services.monitorCatalog || services.checkCatalog)) {
        try { state.catalog = catalogSummary(await (services.monitorCatalog || services.checkCatalog)({ budgetMs: remaining() - 30000 })); }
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
      report({ jobId, trigger: trigger(state.trigger), status: state.status, sourceCount: state.source.afterCount,
        removedCount: state.source.removed.length, site: state.site.status, catalog: state.catalog.status,
        ...(safeCount(state.site.count) ? { siteVisibleCount: state.site.count } : {}),
        ...(safeCount(state.site.moderatedCount) ? { siteWithheldCount: state.site.moderatedCount } : {}),
        ...(state.trigger === 'scheduled' ? { automatic: true } : {}),
        ...(state.monitorOnly === true ? { monitorOnly: true } : {}),
        catalogDataConfirmed: state.catalog.catalogDataConfirmed === true,
        pendingReviewCount: state.catalog.pendingReviewIds?.length || 0,
        rejectedCount: state.catalog.rejectedIds?.length || 0,
        ...(state.site.reason ? { siteReason: safeCode(state.site.reason) } : {}),
        ...(state.catalog.reason ? { catalogReason: safeCode(state.catalog.reason) } : {}),
        ...(state.site.photoReviewAutomatic===true?{photoReviewAutomatic:true}:{}),
        ...(Number.isSafeInteger(state.site.photoReviewPending) && state.site.photoReviewPending >= 0 && state.site.photoReviewPending <= 200000
          ? { photoReviewPending: state.site.photoReviewPending } : {}),
        ...(safeCount(state.site.noPhotoCount) ? { noPhotoCount: state.site.noPhotoCount } : {}),
      });
    } catch (error) {
      // A concurrent replacement owns the new record; an old invocation cannot
      // overwrite its progress. Every remote service also owns its mutation ledger.
      if (instagramStorageConflict(error)) return;
      state.status = state.source.confirmed ? 'partial' : 'failed'; state.step = null;
      state.reason = safeCode(error?.code, 'sync_interrupted');
      if (!state.source.confirmed) state.source = { status: 'failed', confirmed: false, reason: state.reason };
      try { await save(record); } catch { /* A failed progress write remains visibly unconfirmed. */ }
      report({ jobId, trigger: trigger(state.trigger), status: state.status, reason: state.reason });
    }
  }

  return { start, status, execute };
}
