import { createHmac, timingSafeEqual } from 'node:crypto';
import { waitUntil } from '@vercel/functions';
import { BlobError, get, head, put } from '@vercel/blob';
import { instagramStorageConflict, readInstagramBlob } from './instagram-storage.js';

const ID = /^(?:ID[A-Za-z0-9]{5,30}|SAM[a-f0-9]{32})$/;
const HASH = /^[a-f0-9]{64}$/;
const META_ID = /^\d{5,30}$/;
const CLOSED = new Set(['published', 'canceled', 'failed']);
const UNCERTAIN = new Set(['publishing', 'unknown']);
const PHASES = new Set(['creating', 'preparing', ...UNCERTAIN, ...CLOSED]);
// The account also publishes one morning stock photo, one Story and one daily editorial.
const SCHEDULED_SLOTS = 3;
const hasCapacity = quota => Number.isSafeInteger(quota?.total) && Number.isSafeInteger(quota?.usage) && quota.total - quota.usage > SCHEDULED_SLOTS;
const stockChanged = error => ['stock_changed_before_publication', 'story_vehicle_unavailable', 'story_preview_required', 'story_asset_invalid'].includes(error?.code);
const REVIEW_MS = 2 * 3600_000;
const LEASE_MS = 300_000;
const MAX_AUTOMATIC_CONTINUATIONS = 3;
const fail = code => Object.assign(new Error(code), { code });
const response = (id, status, fields = {}) => ({ ok: ['ready', 'published', 'preparing', 'busy'].includes(status),
  id, status, published: status === 'published' ? 1 : 0, ...fields });

export function createManualStoryPublisher(options) {
  const env = options.env || process.env;
  const storage = options.storage || { get, head, put };
  const { videos } = options;
  const openProvider = options.openProvider || (() => options.provider);
  const now = options.now || Date.now;
  const background = options.waitUntil || waitUntil;
  const report = options.report || (entry => console.error('manual_story_failed', JSON.stringify(entry)));
  const pause = options.pause || (ms => new Promise(resolve => setTimeout(resolve, ms)));
  const account = String(env.INSTAGRAM_USER_ID || '');
  const reel = options.destination === 'reel';
  const enabled = () => env.INSTAGRAM_STORIES_ENABLED === 'true' && META_ID.test(account);
  const path = id => `instagram/v1/production/${reel ? 'manual-reels' : 'manual-stories'}/${id}.json`;
  function assertProduction() {
    if (env.VERCEL_ENV !== 'production') throw fail('production_required');
    if (String(env.ADMIN_SESSION_SECRET || '').length < 32) throw fail('video_signing_not_configured');
  }
  function mac(id, fingerprint, generation, expires) {
    return createHmac('sha256', env.ADMIN_SESSION_SECRET)
      .update([reel ? 'autovalorpt:manual-reel:v1' : 'autovalorpt:manual-story:v1', account, id, fingerprint, generation, expires].join('\n')).digest();
  }
  function receipt(id, fingerprint, generation) {
    const expires = now() + REVIEW_MS;
    const reviewToken = [generation, expires, mac(id, fingerprint, generation, expires).toString('base64url')].join('.');
    return { id, fingerprint, reviewToken };
  }
  function verify({ id, fingerprint, reviewToken }) {
    assertProduction();
    const parts = typeof reviewToken === 'string' && /^(\d{1,8})\.(\d{13})\.([A-Za-z0-9_-]{43})$/.exec(reviewToken);
    if (!ID.test(id) || !HASH.test(fingerprint) || !parts) throw fail('story_manual_review_invalid');
    const generation = Number(parts[1]), expires = Number(parts[2]);
    const actual = Buffer.from(parts[3], 'base64url');
    if (generation < 1 || expires > now() + REVIEW_MS || !timingSafeEqual(actual, mac(id, fingerprint, generation, expires))) {
      throw fail('story_manual_review_invalid');
    }
    return { generation, expires };
  }
  async function read(id) {
    const blob = await readInstagramBlob(storage, path(id));
    if (!blob) return { etag: null, state: { version: 1, id, account, attempts: [] } };
    if (blob.statusCode !== 200 || !blob.blob?.etag) throw fail('story_manual_state_unavailable');
    const state = JSON.parse(await new Response(blob.stream).text());
    if (state?.version !== 1 || state.id !== id || state.account !== account || !Array.isArray(state.attempts) ||
        state.attempts.some(a => !a || !PHASES.has(a.phase) || !HASH.test(a.fingerprint) || !Number.isSafeInteger(a.at) ||
          (['preparing', 'publishing', 'unknown', 'published'].includes(a.phase) && !META_ID.test(a.containerId)))) {
      throw fail('story_manual_state_invalid');
    }
    return { state, etag: blob.blob.etag };
  }
  async function save(record) {
    const stored = await storage.put(path(record.state.id), JSON.stringify(record.state), {
      access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: Boolean(record.etag),
      ...(record.etag ? { ifMatch: record.etag } : {}), cacheControlMaxAge: 60, abortSignal: AbortSignal.timeout(8000),
    });
    if (!stored.etag) throw fail('story_manual_state_unavailable');
    record.etag = stored.etag;
  }
  function view(id, attempt) {
    if (!attempt) return response(id, 'ready');
    const { phase, reason, instagramMediaId, permalink } = attempt;
    let status = phase;
    if (UNCERTAIN.has(phase)) status = 'review_required';
    if (phase === 'creating') status = (attempt.workerUntil ?? attempt.at + LEASE_MS) > now() ? 'busy' : 'preparing';
    if (phase === 'preparing' && attempt.workerUntil > now()) status = 'busy';
    if (phase === 'failed' && attempt.authorizationRequired) status = 'authorization_required';
    return response(id, status, { ...(reason ? { reason } : {}), ...(instagramMediaId ? { instagramMediaId } : {}),
      ...(phase === 'published' ? { publishedAt: new Date(attempt.at).toISOString(), ...(reel && permalink ? { permalink } : {}) } : {}) });
  }
  async function transition(record, attempt, phase, fields = {}) {
    Object.assign(attempt, { phase, at: now() }, fields);
    await save(record);
    return view(record.state.id, attempt);
  }
  async function preview(id) {
    assertProduction();
    if (!ID.test(id)) throw fail('story_manual_id_invalid');
    const asset = await videos.preview(id);
    if (!asset.ok || asset.status !== 'preview_ready') return asset;
    return reviewAsset(id, asset);
  }
  // Reuse the exact reviewed video; never render a replacement for a Reel.
  async function prepare(id, fingerprint) {
    assertProduction();
    if (!reel || !ID.test(id) || !HASH.test(fingerprint)) throw fail('story_manual_review_invalid');
    const links = await videos.validate(id, fingerprint);
    return reviewAsset(id, { ...links, id, fingerprint, ok: true, status: 'preview_ready' });
  }
  async function reviewAsset(id, asset) {
    const { state } = await read(id);
    if (reel) {
      const index = state.attempts.findIndex(attempt => attempt.phase === 'published' && attempt.fingerprint === asset.fingerprint);
      if (index >= 0) return { ...asset, ...receipt(id, asset.fingerprint, index + 1), publicationStatus: 'published',
        publicationEnabled: false, previousPublishedAt: new Date(state.attempts[index].at).toISOString() };
    }
    const last = state.attempts.at(-1);
    const pending = last && !CLOSED.has(last.phase);
    // Browsers reviewing the same generation share one durable publication.
    // Only a new preview after a terminal result can authorize a repeat.
    const reuse = pending && (last.fingerprint === asset.fingerprint || UNCERTAIN.has(last.phase));
    const generation = state.attempts.length + (reuse ? 0 : 1);
    const { reviewToken } = receipt(id, asset.fingerprint, generation);
    const pendingPublication = pending && UNCERTAIN.has(last.phase) ? receipt(id, last.fingerprint, generation) : null;
    const priorStatus = reuse ? view(id, last).status : 'ready';
    const previous = state.attempts.findLast(attempt => attempt.phase === 'published');
    return { ...asset, pendingPublication, previousPublishedAt: previous ? new Date(previous.at).toISOString() : null, reviewToken, publicationEnabled: enabled() && priorStatus !== 'review_required',
      publicationStatus: priorStatus };
  }
  function differentAsset(id, attempt) {
    return UNCERTAIN.has(attempt.phase) ? response(id, 'review_required', { reason: 'story_manual_other_video_pending' }) :
      response(id, 'canceled', { reason: 'story_manual_review_stale' });
  }
  async function reconcile(record, attempt) {
    // The stored, account-bound container is the sole source of recovery.
    // Absence, FINISHED, errors and elapsed time cannot disprove a publication.
    try {
      const provider = await openProvider();
      const remote = await provider.inspect(attempt.containerId, Date.now() + 12000);
      if (remote.status_code === 'PUBLISHED') return await transition(record, attempt, 'published', { reason: 'story_provider_confirmed' });
    } catch { /* The durable claim continues to block another media_publish. */ }
    return view(record.state.id, attempt);
  }
  async function reelLink(record, attempt) {
    if (!reel || attempt?.phase !== 'published' || attempt.permalink || !META_ID.test(attempt.instagramMediaId || '')) return;
    try {
      const provider = await openProvider();
      if (!provider.media) return;
      const media = await provider.media(attempt.instagramMediaId, Date.now() + 12000);
      const url = new URL(media.permalink);
      const segments = url.pathname.split('/').filter(Boolean);
      if (String(media.id) !== attempt.instagramMediaId || media.media_product_type !== 'REELS' ||
          url.protocol !== 'https:' || !['www.instagram.com','instagram.com'].includes(url.hostname) ||
          url.username || url.password || url.port || url.search || url.hash || segments.length !== 2 ||
          segments[0] !== 'reel' || !/^[A-Za-z0-9_-]+$/.test(segments[1])) return;
      attempt.permalink = url.href;
      await save(record);
    } catch { /* Publication remains confirmed; later status can obtain the link. */ }
  }
  async function status(input) {
    const { generation } = verify(input);
    const record = await read(input.id);
    const attempt = record.state.attempts[generation - 1];
    if (attempt && attempt.fingerprint !== input.fingerprint) return differentAsset(input.id, attempt);
    if (attempt && UNCERTAIN.has(attempt.phase)) return reconcile(record, attempt);
    await reelLink(record, attempt);
    const result = view(input.id, attempt);
    if (result.status === 'preparing') {
      result.pendingPublication = receipt(input.id, input.fingerprint, generation);
      if (attempt.waitingForMeta === true && attempt.confirmedUntil > now()) result.canContinueAutomatically = true;
    }
    return result;
  }
  async function execute(record, attempt, expires, backgroundRun) {
    const { id } = record.state;
    const { fingerprint } = attempt;
    const deadline = Date.now() + 225000;
    const finish = (phase, fields) => transition(record, attempt, phase, { workerUntil: 0, ...fields });
    const authRequired = reason => finish('failed', { authorizationRequired: true, reason });

    const provider = await openProvider();
    const auth = await provider.authorize(deadline);
    if (!auth.ready) return authRequired(auth.reason);
    if (!hasCapacity(auth.publishingQuota)) return authRequired('story_manual_quota_reserved');
    if (attempt.phase === 'creating') {
      let asset;
      try { asset = await videos.validate(id, fingerprint); }
      catch (error) {
        if (!stockChanged(error)) throw error;
        return finish('canceled', { reason: error.code });
      }
      let container;
      try {
        container = await provider.create(asset.videoUrl, deadline);
        if (!META_ID.test(container.id)) throw fail('story_container_invalid');
      } catch (error) {
        // A failed create can leave an unpublished container, never a public Story.
        return finish('failed', { reason: error.code || 'story_container_failed' });
      }
      await transition(record, attempt, 'preparing', { containerId: String(container.id) });
    }
    let remote = await provider.inspect(attempt.containerId, deadline);
    const interval = backgroundRun ? 5000 : 2000;
    const pollLimit = options.pollAttempts ?? (backgroundRun ? 38 : 35);
    for (let poll = 0; remote.status_code === 'IN_PROGRESS' && poll < pollLimit && Date.now() + interval + 35000 < deadline; poll++) {
      await pause(interval);
      remote = await provider.inspect(attempt.containerId, deadline);
    }
    if (remote.status_code === 'IN_PROGRESS') return finish('preparing', {
      waitingForMeta: backgroundRun && attempt.confirmedUntil > now() && attempt.automaticContinuations < MAX_AUTOMATIC_CONTINUATIONS,
    });
    if (remote.status_code === 'PUBLISHED') return finish('published', { reason: 'story_provider_confirmed' });
    if (remote.status_code !== 'FINISHED') return finish('failed', { reason: 'story_container_not_ready' });
    try { await videos.validate(id, fingerprint); }
    catch (error) {
      if (!stockChanged(error)) throw error;
      return finish('canceled', { reason: error.code });
    }
    if (!hasCapacity(await provider.quota(deadline))) return authRequired('story_manual_quota_reserved');
    if (expires <= now()) throw fail('story_manual_review_expired');
    // Only the ETag holder can reach media_publish. From here, even a killed
    // function or a lost confirmation may only be reconciled by exact container.
    await transition(record, attempt, 'publishing', { workerUntil: 0 });
    let published;
    try {
      published = await provider.publish(attempt.containerId, deadline);
      if (!META_ID.test(published.id)) throw fail('story_publish_unknown');
    } catch (error) {
      return finish('unknown', { reason: error.code || 'story_publish_unknown' });
    }
    return finish('published', { instagramMediaId: String(published.id) });
  }
  async function publish(input) {
    const { id, fingerprint } = input;
    const { generation, expires } = verify(input);
    if (input.confirmed !== true) throw fail('story_manual_confirmation_required');
    try {
      const record = await read(id);
      const attempts = record.state.attempts;
      let attempt = attempts[generation - 1];
      if (attempt && attempt.fingerprint !== fingerprint) return differentAsset(id, attempt);
      if (attempt && UNCERTAIN.has(attempt.phase)) return reconcile(record, attempt);
      if (attempt && (CLOSED.has(attempt.phase) || view(id, attempt).status === 'busy')) return view(id, attempt);
      if (reel) {
        const existing = attempts.find(a => a.phase === 'published' && a.fingerprint === fingerprint);
        if (existing) return view(id, existing);
      }
      if (!enabled()) return response(id, 'disabled');
      const automatic = input.automatic === true;
      const backgroundRun = input.background === true;
      // Only a normal IN_PROGRESS response can authorize another worker from
      // polling. Its original consent deadline cannot be extended by status.
      if (automatic && (!backgroundRun || attempt?.phase !== 'preparing' || attempt.waitingForMeta !== true ||
          !(attempt.confirmedUntil > now()) || !(attempt.automaticContinuations < MAX_AUTOMATIC_CONTINUATIONS))) return view(id, attempt);
      const consentExpires = automatic ? Math.min(expires, attempt.confirmedUntil) : expires;
      if (consentExpires <= now()) throw fail('story_manual_review_expired');
      if (!attempt) {
        const last = attempts.at(-1);
        if (generation !== attempts.length + 1 || last && UNCERTAIN.has(last.phase)) return response(id, 'review_required');
        if (last && !CLOSED.has(last.phase)) {
          if (last.fingerprint === fingerprint) return response(id, 'busy');
          // Validate the replacement before superseding another reviewed video.
          try { await videos.validate(id, fingerprint); }
          catch (error) {
            if (!stockChanged(error)) throw error;
            return response(id, 'canceled', { reason: error.code });
          }
          Object.assign(last, { phase: 'canceled', at: now(), reason: 'stock_changed' });
        }
        attempt = { phase: 'creating', fingerprint, createdAt: now() };
        attempts.push(attempt);
      }
      // Persist ownership before any Meta calls or acknowledgment. Existing
      // preparing containers keep their identity, including legacy records.
      const workerUntil = now() + LEASE_MS;
      await transition(record, attempt, attempt.phase, { workerUntil, reason: undefined, waitingForMeta: false,
        confirmedUntil: backgroundRun ? consentExpires : undefined, automaticContinuations: automatic ? attempt.automaticContinuations + 1 : 0 });
      if (!backgroundRun) return await execute(record, attempt, consentExpires, false);

      // Register before starting. If registration fails, release this exact
      // claim so another confirmed request can resume without a five-minute wait.
      let launch;
      const registered = new Promise(resolve => { launch = resolve; });
      const work = registered.then(async allowed => {
        if (!allowed) return;
        try { await execute(record, attempt, consentExpires, true); }
        catch (error) {
          const code = /^[a-z_]{3,70}$/.test(error?.code || '') ? error.code : 'story_manual_interrupted';
          try { report({ action: 'stories-manual-publish', id, error: code }); } catch { /* Keep the reservation recoverable. */ }
          // Re-read because a failed CAS can leave the in-memory record dirty.
          // Never downgrade an uncertain or confirmed publication.
          try {
            const latest = await read(id);
            const owned = latest.state.attempts[generation - 1];
            if (owned?.workerUntil === workerUntil && ['creating', 'preparing'].includes(owned.phase)) {
              await transition(latest, owned, owned.phase, { workerUntil: 0, reason: code });
            }
          } catch { /* A replacement owns the claim or its bounded lease will expire. */ }
        }
      });
      try { background(work); }
      catch (error) {
        launch(false);
        await transition(record, attempt, attempt.phase, { workerUntil: 0 });
        throw error;
      }
      launch(true);
      return response(id, 'busy');
    } catch (error) {
      if (instagramStorageConflict(error) || error?.code === 'blob_read_version_changed' ||
          error?.constructor === BlobError && /already exists|precondition/i.test(error.message)) return response(id, 'busy');
      throw error;
    }
  }
  return { preview, prepare, publish, status };
}
