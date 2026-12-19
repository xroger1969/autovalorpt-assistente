import { createHash } from 'node:crypto';
import { BlobError, get, head, put } from '@vercel/blob';
import { instagramStorageConflict, readInstagramBlob } from './instagram-storage.js';
import { readSamucarStock, validateSamucarHybrids, validateSamucarStock } from './samucar-stock.js';
import { samucarApprovalIdentity, samucarSelection, validFallbackPrimary } from './samucar-stock-selection.js';
import { stockOwnerIdentity } from './catalogue-duplicates.js';
import { createStockSource } from './stock-source.js';
import { createStockOwnerEdits } from './stock-owner-edits.js';

const PATH = 'samucar-stock/v1/production/latest.json';
const MAX_BYTES = 2 * 1024 * 1024;
const MIN_REFRESH_MS = 60_000;
const MAX_DROP_OBSERVATION_MS = 24 * 60 * 60_000;
const hash = items => createHash('sha256').update(JSON.stringify(items)).digest('hex');
const failure = (code = 'samucar_snapshot_unavailable') => Object.assign(new Error(code), { code });
const ID = /^SAM[0-9a-f]{32}$/;
const HASH = /^[a-f0-9]{64}$/;

function validDecisions(decisions) {
  return decisions && typeof decisions === 'object' && !Array.isArray(decisions) &&
    Object.entries(decisions).every(([id, value]) => ID.test(id) && (value === 'review' ||
      (value && value.photosConfirmed === true && HASH.test(value.identity) && Array.isArray(value.distinct) && value.distinct.every(key => HASH.test(key)) &&
       typeof value.approvedAt === 'string' && Number.isFinite(Date.parse(value.approvedAt)))));
}

// A coherent but sharply reduced supplier page can still be a temporary outage.
// Confirm the same missing IDs in a second independent read at least a minute
// later. Evaluate each fuel separately so new BEVs cannot mask lost hybrids.
function dropSignature(previous, items) {
  if (!previous) return null;
  const active = new Set(items.map(item => item.id));
  const missing = [];
  for (const electric of [true, false]) {
    const prior = previous.items.filter(item => (item.fuel === 'Elétrico') === electric);
    const lost = prior.filter(item => !active.has(item.id)).map(item => item.id);
    if (lost.length * 2 > prior.length) missing.push(...lost);
  }
  return missing.length ? hash(missing.sort()) : null;
}

function stateRevision(snapshot) {
  const values = [snapshot.items, snapshot.decisions];
  if (snapshot.drop) values.push(snapshot.drop);
  if (snapshot.legacyHybrids) values.push(snapshot.legacyHybrids);
  return hash(values);
}

// Only v1 was a published, hybrid-only snapshot. An older v2 contains both
// reviewed and unreviewed intake, so its rows cannot grant a legacy exemption.
function legacyHybrids(snapshot) {
  return snapshot?.version === 1 ? snapshot.items.map(samucarApprovalIdentity) : snapshot?.legacyHybrids || [];
}

function validLegacyHybrids(snapshot) {
  if (snapshot.legacyHybrids === undefined) return true;
  const legacy = snapshot.legacyHybrids;
  if (!Array.isArray(legacy) || legacy.length > snapshot.items.length || new Set(legacy).size !== legacy.length) return false;
  const live = new Set(snapshot.items.filter(item => item.fuel !== 'Elétrico').map(samucarApprovalIdentity));
  return legacy.every(identity => live.has(identity));
}

export function createSamucarStockCache(options = {}) {
  const env = options.env || process.env;
  const storage = options.storage || { get, head, put };
  const now = options.now || Date.now;
  const readSource = options.readSource || readSamucarStock;
  const primarySource = options.stockSource || options.source || createStockSource(options);
  const primaryCommitted = options.readCommittedPrimary || (() => primarySource.fallbackPrimary());
  const primaryLive = options.readLivePrimary || (() => primarySource.reviewFallbackPrimary());
  const ownerEdits = options.ownerEdits || createStockOwnerEdits(options);
  const year = () => new Date(now()).getUTCFullYear();

  async function read(forWrite = false) {
    if (env.VERCEL_ENV !== 'production') return null;
    const blob = forWrite ? await readInstagramBlob(storage, PATH) :
      await storage.get(PATH, { access: 'private', useCache: false, abortSignal: AbortSignal.timeout(8000) });
    if (!blob) return null;
    if (blob.statusCode !== 200 || !blob.blob?.etag || !blob.stream) throw failure();
    const reader = blob.stream.getReader();
    const chunks = [];
    let bytes = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BYTES) {
        await reader.cancel();
        throw failure();
      }
      chunks.push(value);
    }
    let snapshot;
    try { snapshot = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw failure(); }
    if (!snapshot || typeof snapshot.checkedAt !== 'string' || !Number.isFinite(Date.parse(snapshot.checkedAt))) throw failure();
    if (snapshot.version === 1) {
      if (!validateSamucarHybrids(snapshot.items, year()) || snapshot.revision !== hash(snapshot.items)) throw failure();
    } else {
      const drop = snapshot.drop;
      if (snapshot.version !== 2 || !validateSamucarStock(snapshot.items, year()) || !validDecisions(snapshot.decisions) || !validLegacyHybrids(snapshot) ||
          (drop !== undefined && (!drop || !HASH.test(drop.signature) || !Number.isFinite(Date.parse(drop.observedAt)))) ||
          snapshot.revision !== stateRevision(snapshot)) throw failure();
    }
    return { snapshot, etag: blob.blob.etag };
  }

  function build(items, previous) {
    if (!validateSamucarStock(items, year())) throw failure();
    const active = new Map(items.map(item => [item.id, item]));
    const decisions = { ...previous?.decisions };
    for (const [id, decision] of Object.entries(decisions)) {
      if (decision !== 'review' && (!active.has(id) || decision.identity !== samucarApprovalIdentity(active.get(id))))
        decisions[id] = 'review';
    }
    const previousLegacy = new Set(legacyHybrids(previous));
    const legacy = previousLegacy.size ? items.filter(item => item.fuel !== 'Elétrico')
      .map(samucarApprovalIdentity).filter(identity => previousLegacy.has(identity)) : [];
    const snapshot = { version: 2, checkedAt: new Date(now()).toISOString(), items, decisions,
      ...(legacy.length ? { legacyHybrids: legacy } : {}) };
    snapshot.revision = stateRevision(snapshot);
    return snapshot;
  }

  async function write(snapshot, previous) {
    const serialized = JSON.stringify(snapshot);
    if (Buffer.byteLength(serialized) > MAX_BYTES) throw failure();
    const etag = previous?.etag;
    const saved = await storage.put(PATH, serialized, {
      access: 'private', addRandomSuffix: false, allowOverwrite: Boolean(etag), ...(etag ? { ifMatch: etag } : {}),
      contentType: 'application/json', cacheControlMaxAge: 60, abortSignal: AbortSignal.timeout(8000),
    });
    if (!saved.etag) throw failure();
  }

  async function projection(snapshot, primary) {
    if (primary === undefined) primary = await primaryCommitted();
    if (primary !== null && !validFallbackPrimary(primary)) throw failure();
    const { visible, pending } = samucarSelection(snapshot.items, snapshot.decisions || {}, primary, legacyHybrids(snapshot));
    const reviewHeld = pending.filter(item => (item.fuel !== 'Elétrico' && primary !== null) || Object.hasOwn(snapshot.decisions || {}, item.id))
      .map(item => ({ id: item.id, identityDigest: stockOwnerIdentity(item), sourceAvailable: true }));
    const distinctIds = Object.keys(snapshot.decisions || {});
    return { version: 1, checkedAt: snapshot.checkedAt, revision: hash(visible), items: visible,
      ...(distinctIds.length ? { distinctIds } : {}),
      ...(reviewHeld.length ? { reviewHeld } : {}) };
  }

  async function result(snapshot, status) {
    const projected = await projection(snapshot);
    // Filtering for identity review isn't a source withdrawal. Preserve owner
    // decisions while a vehicle is paused in the administrative queue.
    await ownerEdits.reconcile(snapshot.items, { namespace: 'SAM',
      isCurrent: async () => (await read())?.snapshot.revision === snapshot.revision });
    return { status, count: projected.items.length, checkedAt: snapshot.checkedAt };
  }

  async function refresh({ force = false } = {}) {
    if (env.VERCEL_ENV !== 'production') return { status: 'production_only' };
    const previous = await read(true);
    if (!force && previous && !previous.snapshot.drop && now() - Date.parse(previous.snapshot.checkedAt) < MIN_REFRESH_MS)
      return result(previous.snapshot, 'recently_checked');
    const snapshot = build(await readSource({ now, fetchImpl: options.fetchImpl }), previous?.snapshot);
    const signature = dropSignature(previous?.snapshot, snapshot.items);
    const observed = previous?.snapshot.drop;
    let toWrite = snapshot;
    const age = now() - Date.parse(observed?.observedAt);
    if (signature && (observed?.signature !== signature || !Number.isFinite(age) || age < 0 || age > MAX_DROP_OBSERVATION_MS)) {
      // Only record the observation. Keep all approved items, their last good
      // timestamp, moderation decisions and the public content revision intact.
      const legacy = legacyHybrids(previous.snapshot);
      toWrite = { ...previous.snapshot, version: 2, decisions: previous.snapshot.decisions || {},
        ...(legacy.length ? { legacyHybrids: legacy } : {}),
        drop: { signature, observedAt: new Date(now()).toISOString() } };
      toWrite.revision = stateRevision(toWrite);
    } else if (signature && age < MIN_REFRESH_MS) {
      throw failure('samucar_stock_drop_unconfirmed');
    }
    try { await write(toWrite, previous); }
    catch (error) {
      if (instagramStorageConflict(error) || !previous && error?.constructor === BlobError) {
        const latest = await read(true);
        if (latest?.etag && latest.etag !== previous?.etag) {
          if (latest.snapshot.drop) throw failure('samucar_stock_drop_unconfirmed');
          return result(latest.snapshot, 'already_refreshed');
        }
      }
      throw error;
    }
    if (toWrite !== snapshot) throw failure('samucar_stock_drop_unconfirmed');
    return result(snapshot, 'refreshed');
  }

  async function reviewContext() {
    if (env.VERCEL_ENV !== 'production') throw failure();
    // Read the persisted version first. A concurrent sync or approval must win
    // its conditional write even if a slow source request finishes later.
    const previous = await read(true);
    const [items, primary] = await Promise.all([readSource({ now, fetchImpl: options.fetchImpl }), primaryLive()]);
    if (!validFallbackPrimary(primary)) throw failure();
    const snapshot = build(items, previous?.snapshot);
    // Review commands cannot commit a mass withdrawal or skip its second observation.
    if (dropSignature(previous?.snapshot, items)) throw failure('samucar_stock_drop_unconfirmed');
    const { visible, pending } = samucarSelection(items, snapshot.decisions, primary);
    const revision = hash([pending, snapshot.decisions]);
    return { snapshot, previous, review: { revision, pending, approvedCount: visible.length } };
  }

  async function selectElectric(command) {
    if (!command || !ID.test(command.id) || !HASH.test(command.revision) || command.photosConfirmed !== true ||
        !Array.isArray(command.distinctFrom) || command.distinctFrom.some(id => typeof id !== 'string')) throw failure('samucar_selection_invalid');
    const { snapshot, previous, review } = await reviewContext();
    const vehicle = review.pending.find(item => item.id === command.id);
    if (!vehicle || command.revision !== review.revision) throw failure('samucar_selection_stale');
    const matches = vehicle.possibleDuplicates;
    if (JSON.stringify([...command.distinctFrom].sort()) !== JSON.stringify(matches.map(item => item.id).sort()))
      throw failure('samucar_selection_invalid');
    snapshot.decisions[vehicle.id] = { identity: samucarApprovalIdentity(vehicle), distinct: matches.map(stockOwnerIdentity),
      photosConfirmed: true, approvedAt: new Date(now()).toISOString() };
    snapshot.revision = stateRevision(snapshot);
    try { await write(snapshot, previous); }
    catch (error) {
      if (instagramStorageConflict(error) || !previous && error?.constructor === BlobError) throw failure('samucar_selection_stale');
      throw error;
    }
    return { id: vehicle.id, status: 'approved' };
  }

  async function latest({ fallbackPrimary } = {}) {
    const current = await read();
    if (!current) return null;
    // Legacy blobs contain only previously published hybrids. They can still be
    // read while the first complete primary inventory is being migrated.
    if (current.snapshot.version === 1 && fallbackPrimary === undefined) return current.snapshot;
    return projection(current.snapshot, fallbackPrimary);
  }

  return { latest, refresh, reviewElectric: async () => (await reviewContext()).review, selectElectric };
}
