import { createHash } from 'node:crypto';
import { BlobError, get, head, put } from '@vercel/blob';
import { instagramStorageConflict, readInstagramBlob } from './instagram-storage.js';
import { readSamucarHybrids, validateSamucarHybrids } from './samucar-stock.js';
import { createStockOwnerEdits } from './stock-owner-edits.js';

const PATH = 'samucar-stock/v1/production/latest.json';
const MAX_BYTES = 2 * 1024 * 1024;
const MIN_REFRESH_MS = 60_000;
const hash = items => createHash('sha256').update(JSON.stringify(items)).digest('hex');
const failure = () => Object.assign(new Error('Samucar stock snapshot unavailable'), { code: 'samucar_snapshot_unavailable' });

export function createSamucarStockCache(options = {}) {
  const env = options.env || process.env;
  const storage = options.storage || { get, head, put };
  const now = options.now || Date.now;
  const readSource = options.readSource || readSamucarHybrids;
  const ownerEdits = options.ownerEdits || createStockOwnerEdits(options);
  const reconcile = snapshot => ownerEdits.reconcile(snapshot.items, { namespace: 'SAM',
    isCurrent: async () => (await read())?.snapshot.revision === snapshot.revision });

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
    if (snapshot?.version !== 1 || typeof snapshot.checkedAt !== 'string' ||
        !Number.isFinite(Date.parse(snapshot.checkedAt)) ||
        !validateSamucarHybrids(snapshot.items, new Date(now()).getUTCFullYear()) ||
        snapshot.revision !== hash(snapshot.items)) throw failure();
    return { snapshot, etag: blob.blob.etag };
  }

  async function refresh({ force = false } = {}) {
    if (env.VERCEL_ENV !== 'production') return { status: 'production_only' };
    const previous = await read(true);
    if (!force && previous && now() - Date.parse(previous.snapshot.checkedAt) < MIN_REFRESH_MS) {
      await reconcile(previous.snapshot);
      return { status: 'recently_checked', count: previous.snapshot.items.length, checkedAt: previous.snapshot.checkedAt };
    }

    const items = await readSource({ now, fetchImpl: options.fetchImpl });
    if (!validateSamucarHybrids(items, new Date(now()).getUTCFullYear())) throw failure();
    const snapshot = { version: 1, checkedAt: new Date(now()).toISOString(), revision: hash(items), items };
    const serialized = JSON.stringify(snapshot);
    if (Buffer.byteLength(serialized) > MAX_BYTES) throw failure();
    const etag = previous?.etag;
    try {
      const saved = await storage.put(PATH, serialized, {
        access: 'private', addRandomSuffix: false, allowOverwrite: Boolean(etag),
        ...(etag ? { ifMatch: etag } : {}), contentType: 'application/json',
        cacheControlMaxAge: 60, abortSignal: AbortSignal.timeout(8000),
      });
      if (!saved.etag) throw failure();
    } catch (error) {
      if (instagramStorageConflict(error) || !etag && error?.constructor === BlobError) {
        const latest = await read(true);
        if (latest?.etag && latest.etag !== etag) {
          await reconcile(latest.snapshot);
          return { status: 'already_refreshed', count: latest.snapshot.items.length, checkedAt: latest.snapshot.checkedAt };
        }
      }
      throw error;
    }
    await reconcile(snapshot);
    return { status: 'refreshed', count: items.length, checkedAt: snapshot.checkedAt };
  }

  return { latest: async () => (await read())?.snapshot ?? null, refresh };
}
