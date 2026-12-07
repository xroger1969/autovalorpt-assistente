import { createHash, randomUUID } from 'node:crypto';
import { get, head, put, list } from '@vercel/blob';
import { readInstagramBlob, instagramStorageConflict } from './instagram-storage.js';
import { META_CATALOG_FEED_URL } from './meta-catalog.js';

export const RESET_ID = '20261207-operations-reset-01';
export const REQUESTED_AT = '2026-12-07T16:29:26.000Z';
const ROOT = 'maintenance/v1/production/' + RESET_ID;
const RECEIPT = ROOT + '/receipt.json';
const JOB_PREFIX = 'instagram/v1/production/manual-video-jobs/';
const DAY = REQUESTED_AT.slice(0, 10);
const cutoff = Date.parse(REQUESTED_AT);
const hash = value => createHash('sha256').update(value).digest('hex');
const validTime = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const newer = (...values) => values.some(value => validTime(value) && Date.parse(value) > cutoff);
const fail = code => Object.assign(new Error(code), { code });
const oldEnough = (value, now, ms) => validTime(value) && now - Date.parse(value) >= ms;
const noChange = status => ({ status });
const preservePublication = new Set(['published', 'mapped', 'mapping_pending', 'retired', 'expired', 'unknown', 'publish_unknown', 'review_required']);

export async function resetOperations({ env = process.env, storage = { get, head, put, list }, now = Date.now } = {}) {
  if (env.VERCEL_ENV !== 'production') return { status: 'production_only' };
  const at = new Date(now()).toISOString();
  const account = String(env.INSTAGRAM_USER_ID || '');
  if (!/^\d{5,30}$/.test(account) || !env.INSTAGRAM_FEED_URL) throw fail('reset_binding_unavailable');
  const sourceHash = hash(env.INSTAGRAM_FEED_URL);
  const binding = hash(JSON.stringify({
    catalogId: String(env.META_CATALOG_ID || '1817371622874450'),
    feedId: String(env.META_CATALOG_FEED_ID || '1117326544352704'),
    businessId: String(env.META_CATALOG_BUSINESS_ID || '759014320107772'),
    url: META_CATALOG_FEED_URL
  }));
  const read = async path => {
    const blob = await readInstagramBlob(storage, path);
    if (!blob) return null;
    if (blob.statusCode !== 200 || !blob.blob?.etag || !blob.stream) throw fail('reset_read_unavailable');
    const raw = await new Response(blob.stream).text();
    if (Buffer.byteLength(raw) > 8 * 1024 * 1024) throw fail('reset_record_too_large');
    let state;
    try { state = JSON.parse(raw); } catch { throw fail('reset_record_invalid'); }
    if (!state || typeof state !== 'object' || Array.isArray(state)) throw fail('reset_record_invalid');
    return { raw, state, etag: blob.blob.etag };
  };
  const prior = await read(RECEIPT);
  if (prior) {
    if (prior.state.id !== RESET_ID || !Array.isArray(prior.state.results)) throw fail('reset_receipt_invalid');
    return { ...prior.state, alreadyApplied: true };
  }
  const opts = { access: 'private', contentType: 'application/json', addRandomSuffix: false, cacheControlMaxAge: 60 };
  const write = async (path, body, conditions) => {
    const result = await storage.put(path, body, { ...opts, ...conditions, abortSignal: AbortSignal.timeout(8000) });
    if (!result.etag) throw fail('reset_write_unavailable');
  };
  const results = [];
  async function mutate(name, path, transform) {
    try {
      const current = await read(path);
      if (!current) return { name, status: 'absent' };
      if (current.state.operationsResetId === RESET_ID) return { name, status: 'already_reset' };
      const plan = transform(structuredClone(current.state));
      if (!plan.state) return { name, status: plan.status };
      plan.state.operationsResetId = RESET_ID;
      const backup = ROOT + '/backup/' + hash(path) + '-' + hash(current.raw) + '.json';
      const body = JSON.stringify({ path, original: current.raw, etag: current.etag });
      try { await write(backup, body, { allowOverwrite: false }); }
      catch (error) {
        if (!instagramStorageConflict(error)) throw error;
        if ((await read(backup))?.raw !== body) throw fail('reset_backup_mismatch');
      }
      await write(path, JSON.stringify(plan.state), { allowOverwrite: true, ifMatch: current.etag });
      return { name, status: plan.status, ...(Number.isSafeInteger(plan.count) ? { count: plan.count } : {}) };
    } catch (error) {
      return { name, status: instagramStorageConflict(error) ? 'concurrent_change_preserved' : 'error' };
    }
  }

  function social(state, isStory) {
    if (state.version !== 1 || state.accountId !== account || state.sourceHash !== sourceHash ||
        !state.items || typeof state.items !== 'object' || Array.isArray(state.items) ||
        (isStory ? state.facebookId !== String(env.INSTAGRAM_RETIREMENTS_USER_ID || '') ||
          state.pageId !== String(env.INSTAGRAM_RETIREMENTS_PAGE_ID || '') :
          state.username !== 'autovalorpt' || state.loginMode !== (env.INSTAGRAM_LOGIN_MODE || 'instagram'))) return noChange('binding_preserved');
    if (newer(state.lastResult?.at, state.active?.startedAt)) return noChange('newer_preserved');
    // Do not cancel a live or ambiguous publication. It might already be public.
    if (state.active) return noChange('active_preserved');
    const statuses = new Set(isStory ? ['queued', 'failed', 'preview_failed', 'preview_ready', 'ready', 'canceled'] : ['failed', 'skipped', 'canceled', 'pending']);
    let count = 0;
    for (const [id, item] of Object.entries(state.items)) {
      if (!/^ID[A-Za-z0-9]{5,30}$/.test(id) || !item || typeof item !== 'object' ||
          newer(item.at, item.updatedAt) || !statuses.has(item.status) ||
          item.mediaId || item.instagramMediaId || item.facebookMediaId) continue;
      state.items[id] = { status: 'baseline', ...(isStory ? { at } : { updatedAt: at }) };
      count++;
    }
    const last = state.lastResult;
    const timeout = ['video_render_timeout', 'video_budget_exhausted', 'story_render_failed'].includes(last?.reason);
    if (!preservePublication.has(last?.status) || last?.status === 'review_required' && timeout)
      state.lastResult = { status: 'reset', ok: true, at, published: 0 };
    return { state, status: 'reset', count };
  }
  results.push(await mutate('instagram_photos', 'instagram/v1/production/state.json', state => social(state, false)));
  results.push(await mutate('instagram_stories', 'instagram/v1/production/stories.json', state => social(state, true)));
  results.push(await mutate('whatsapp_catalog', 'meta-catalog/v1/production/state.json', state => {
    if (state.version !== 1 || state.binding !== binding) return noChange('binding_preserved');
    if (newer(state.lastResult?.checkedAt, state.active?.startedAt)) return noChange('newer_preserved');
    // Keep live provider uploads and all source safety checks intact.
    state.lastResult = { status: 'reset', ok: true, checkedAt: at };
    if (!state.active) delete state.lastCompletedHash;
    return { state, status: state.active ? 'reset_pending_import_preserved' : 'reset' };
  }));
  results.push(await mutate('catalog_sync', 'catalog-sync/v1/production/latest.json', state => {
    if (state.version !== 1 || !validTime(state.startedAt) || !validTime(state.updatedAt)) return noChange('binding_preserved');
    if (newer(state.updatedAt, state.startedAt)) return noChange('newer_preserved');
    if (state.status === 'running' && !oldEnough(state.startedAt, now(), 330000)) return noChange('active_preserved');
    if (!['running', 'finished', 'partial', 'failed', 'reset'].includes(state.status)) return noChange('binding_preserved');
    const pending = () => ({ status: 'pending', confirmed: false });
    return { status: 'reset', state: { version: 1, jobId: randomUUID(), status: 'reset', step: null,
      startedAt: at, updatedAt: at, claimed: false, reason: 'manual_reset',
      source: pending(), app: pending(), site: pending(), catalog: pending() } };
  }));
  for (const mode of ['scheduled', 'manual']) {
    results.push(await mutate('morning_' + mode, 'morning-flow/v1/production/' + (mode === 'manual' ? 'manual-' : '') + DAY + '.json', state => {
      if (state.version !== 1 || state.day !== DAY || (state.mode || 'scheduled') !== mode ||
          !validTime(state.startedAt) || !validTime(state.updatedAt)) return noChange('binding_preserved');
      if (newer(state.updatedAt, state.startedAt)) return noChange('newer_preserved');
      if (state.status === 'running' && !oldEnough(state.updatedAt, now(), 360000)) return noChange('active_preserved');
      if (!['queued', 'running', 'finished', 'blocked', 'interrupted'].includes(state.status)) return noChange('binding_preserved');
      return { status: 'reset', state: { version: 1, day: DAY, ...(mode === 'manual' ? { mode } : {}),
        startedAt: state.startedAt, updatedAt: at, status: 'interrupted', reason: 'manual_reset',
        step: 'source', ticket: randomUUID(), attempts: {}, results: {}, waitMs: 0 } };
    }));
  }
  let cursor, jobs = 0;
  try {
    do {
      const page = await storage.list({ prefix: JOB_PREFIX, limit: 100, ...(cursor ? { cursor } : {}) });
      const paths = page.blobs.map(blob => blob.pathname).filter(path =>
        /^instagram\/v1\/production\/manual-video-jobs\/(?:ID[A-Za-z0-9]{5,30}|SAM[a-f0-9]{32})\.json$/.test(path));
      if (jobs + paths.length > 500) throw fail('reset_job_limit');
      for (let i = 0; i < paths.length; i += 4) {
        results.push(...await Promise.all(paths.slice(i, i + 4).map(path => mutate('video_job', path, state => {
          if (state.version !== 1 || state.account !== account || path !== JOB_PREFIX + state.id + '.json' ||
              !validTime(state.startedAt) || !Number.isSafeInteger(state.leaseExpiresAt)) return noChange('binding_preserved');
          if (newer(state.startedAt, state.completedAt)) return noChange('newer_preserved');
          if (state.status === 'preparing' && state.leaseExpiresAt > now()) return noChange('active_preserved');
          if (!['preparing', 'preview_ready', 'failed'].includes(state.status)) return noChange('binding_preserved');
          state.status = 'failed'; state.reason = 'manual_video_job_reset'; state.completedAt = at;
          delete state.result; delete state.expiresAt;
          return { state, status: 'reset' };
        }))));
      }
      jobs += paths.length;
      if (page.hasMore && (!page.cursor || page.cursor === cursor)) throw fail('reset_job_pagination');
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
  } catch { results.push({ name: 'video_jobs', status: 'error' }); }
  const preserved = results.filter(result => !['reset', 'absent', 'already_reset'].includes(result.status));
  const receipt = { id: RESET_ID, status: preserved.length ? 'partial' : 'reset', at, results };
  try { await write(RECEIPT, JSON.stringify(receipt), { allowOverwrite: false }); }
  catch (error) {
    if (!instagramStorageConflict(error)) throw error;
    const winner = await read(RECEIPT);
    if (winner?.state.id !== RESET_ID) throw fail('reset_receipt_invalid');
    return { ...winner.state, alreadyApplied: true };
  }
  return receipt;
}
