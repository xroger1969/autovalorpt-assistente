import { adminRequestAuthorized } from './admin-security.js';
import { noStoreHeaders } from './photo-security.js';
import { fuelCategory, fuelPriority, isVehicleId, normalizeInventory } from '../app/catalogue-core.js';

export const APP_CATALOGUE_URL = 'https://autovalorpt-assistente.vercel.app/api/stock?integration=catalogue-app&version=3';
export const SITE_CATALOGUE_URL = 'https://eletrigo.pt/api/catalogo';
export const SITE_SYNC_URL = 'https://eletrigo.pt/api/sincronizar';
const SITE_URL = 'https://eletrigo.pt';
const STALE_AFTER_MS = 36 * 60 * 60 * 1000; // Same freshness window as the iPhone app.
const MODERATION_MAX_AGE_MS = 150 * 60 * 1000; // Same window as the portal's stored catalogue.
const MAX_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 12000;
const fold = value => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase().replace(/\s+/g, ' ');
const validTime = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value));

function electricFirst(items, fuelField) {
  // Inspect the received sequence without sorting it first: matching IDs and
  // counts alone must not make an interleaved destination appear ordered.
  const rank=v=>fuelField==='fuelLabel' ? ({reserved:1,sold:2}[v.commercialState]||0) : 0;
  return items.every((item, index) => index === 0 || rank(items[index-1])<rank(item) ||
    (rank(items[index-1])===rank(item) && fuelPriority(items[index - 1][fuelField]) <= fuelPriority(item[fuelField])));
}

async function readJson(fetchImpl, endpoint, headers = {}) {
  const response = await fetchImpl(endpoint, {
    method: 'GET', redirect: 'error', cache: 'no-store',
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { Accept: 'application/json', 'Cache-Control': 'no-cache', ...headers },
  });
  if (!response.ok || !/\bapplication\/json\b/i.test(response.headers.get('content-type') || '') ||
      Number(response.headers.get('content-length')) > MAX_BYTES) throw new Error('catalogue_unavailable');
  if (!response.body) throw new Error('catalogue_unavailable');
  const reader = response.body.getReader();
  const chunks = []; let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) throw new Error('catalogue_unavailable');
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally { reader.releaseLock(); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function appCatalogue(payload, now) {
  if (typeof payload?.revision !== 'string') throw new Error('catalogue_invalid');
  const snapshot = normalizeInventory(payload);
  // Do not silently drop malformed/non-electrified rows for a green diagnosis.
  if (snapshot.items.length !== payload.total || Date.parse(snapshot.updatedAt) > now + 60000)
    throw new Error('catalogue_invalid');
  return snapshot;
}

function siteCatalogue(payload, now) {
  if (!payload || !Array.isArray(payload.vehicles) || payload.vehicles.length > 5000 ||
      (payload.partial !== undefined && typeof payload.partial !== 'boolean') ||
      !validTime(payload.updatedAt) || Date.parse(payload.updatedAt) > now + 60000)
    throw new Error('catalogue_invalid');
  const ids = new Set(); const items = []; let orderKnown = true;
  for (const vehicle of payload.vehicles) {
    if (!vehicle || typeof vehicle.id !== 'string' || vehicle.id.length > 100 || !vehicle.id || ids.has(vehicle.id))
      throw new Error('catalogue_invalid');
    ids.add(vehicle.id);
    // Stock matching below belongs to AutoValor, but ordering covers the whole
    // visible portal, including independent sellers. Unknown fuel cannot be
    // silently skipped to produce a green, supposedly global order badge.
    if (!['electric', 'hybrid'].includes(vehicle.fuelGroup) || typeof vehicle.fuelLabel !== 'string' ||
        fuelCategory(vehicle.fuelLabel) !== vehicle.fuelGroup) orderKnown = false;
    // The portal also accepts independent sellers. Their marketplace IDs are
    // outside the ID…/SAM… namespace owned by the imported AutoValor catalogue.
    if (!isVehicleId(vehicle.id)) continue;
    if (typeof vehicle.title !== 'string' || !vehicle.title.trim() || vehicle.title.length > 500 ||
        typeof vehicle.make !== 'string' || !vehicle.make.trim() || vehicle.make.length > 100 ||
        typeof vehicle.price !== 'number' || !Number.isFinite(vehicle.price) || vehicle.price <= 0 ||
        !(vehicle.year === null || Number.isSafeInteger(vehicle.year) && vehicle.year >= 1900 && vehicle.year <= new Date(now).getUTCFullYear() + 1) ||
        !(vehicle.km === null || Number.isSafeInteger(vehicle.km) && vehicle.km >= 0 && vehicle.km <= 3_000_000) ||
        !['electric', 'hybrid'].includes(vehicle.fuelGroup) ||
        typeof vehicle.fuelLabel !== 'string' || fuelCategory(vehicle.fuelLabel) !== vehicle.fuelGroup)
      throw new Error('catalogue_invalid');
    items.push(vehicle);
  }
  return { items, updatedAt: new Date(payload.updatedAt).toISOString(), partial: payload.partial === true,
    electricFirst: orderKnown && payload.partial !== true ? electricFirst(payload.vehicles, 'fuelLabel') : null };
}

function sameVehicle(source, published) {
  return source.price === published.price && source.year === published.year && source.mileage === published.km &&
    fold(source.title) === fold(published.title) && fold(source.brand) === fold(published.make) &&
    fold(source.fuel) === fold(published.fuelLabel) && fuelCategory(source.fuel) === published.fuelGroup;
}

// A count alone cannot describe which upstream vehicles were withheld. The
// portal binds the exact IDs to the source revision and committed stock count.
export function currentModeratedIds(proof, source, now) {
  if (!proof || proof.sourceRevision !== source.revision || proof.sourceUpdatedAt !== source.updatedAt ||
      !validTime(proof.checkedAt) || !Array.isArray(proof.moderatedIds) ||
      proof.moderatedIds.length > source.items.length ||
      proof.count !== source.items.length - proof.moderatedIds.length) return null;
  const checkedAt = Date.parse(proof.checkedAt);
  if (proof.moderatedIds.length && (checkedAt <= now - MODERATION_MAX_AGE_MS || checkedAt > now + 300_000 ||
      checkedAt < Date.parse(source.updatedAt) - 300_000)) return null;
  const sourceIds = new Set(source.items.map(item => item.id));
  const ids = new Set(proof.moderatedIds);
  if (ids.size !== proof.moderatedIds.length || !proof.moderatedIds.every(id => sourceIds.has(id))) return null;
  return ids;
}

async function readModeration(fetchImpl, source, secret, now) {
  if (typeof secret !== 'string' || secret.length < 32 || /[\r\n]/.test(secret)) return null;
  const endpoint = new URL(SITE_SYNC_URL);
  endpoint.search = new URLSearchParams({ mode: 'moderation', sourceRevision: source.revision, sourceUpdatedAt: source.updatedAt });
  try {
    const proof = await readJson(fetchImpl, endpoint.href, { Authorization: `Bearer ${secret}` });
    return proof?.ok === true && proof.status === 'verified' ? currentModeratedIds(proof, source, now()) : null;
  } catch {
    // Missing or stale private evidence leaves the public discrepancy visible.
    return null;
  }
}

export async function inspectChannelSync({ fetchImpl = fetch, now = Date.now, env = process.env, moderationReceipt } = {}) {
  const started = now();
  const [appRead, siteRead] = await Promise.allSettled([
    readJson(fetchImpl, APP_CATALOGUE_URL).then(value => appCatalogue(value, started)),
    readJson(fetchImpl, SITE_CATALOGUE_URL).then(value => siteCatalogue(value, started)),
  ]);
  const checkedAt = new Date(now()).toISOString();
  const appSource = appRead.status === 'fulfilled' ? appRead.value : null;
  const siteSource = siteRead.status === 'fulfilled' ? siteRead.value : null;
  const app = {
    status: 'unavailable', checkedAt, updatedAt: null, total: null, electric: null, hybrid: null,
    revision: null, deviceConfirmed: false, electricFirst: null,
  };
  const site = {
    status: 'unavailable', url: SITE_URL, checkedAt, updatedAt: siteSource?.updatedAt || null,
    sourceCount: appSource?.items.length ?? null, actualCount: siteSource?.items.length ?? null,
    matchedCount: null, missingCount: null, moderatedCount: null, extraCount: null, changedCount: null,
    photosCompared: false, photoCoverageChecked: false, noPhotoCount: null, noPhotoIds: [], electricFirst: siteSource?.electricFirst ?? null,
  };
  if (appSource) {
    const electric = appSource.items.filter(item => fuelCategory(item.fuel) === 'electric').length;
    Object.assign(app, {
      status: started - Date.parse(appSource.updatedAt) > STALE_AFTER_MS ? 'stale' : 'available',
      updatedAt: appSource.updatedAt, total: appSource.items.length, electric,
      hybrid: appSource.items.length - electric, revision: appSource.revision,
      electricFirst: electricFirst(appSource.items, 'fuel'),
    });
  }
  if (siteSource && !appSource) {
    site.status = 'unverified'; site.reason = 'app_unavailable';
  } else if (siteSource && appSource) {
    const sourceById = new Map(appSource.items.map(item => [item.id, item]));
    const siteById = new Map(siteSource.items.map(item => [item.id, item]));
    const absent = new Set(appSource.items.filter(item => !siteById.has(item.id)).map(item => item.id));
    let moderated = null;
    if (moderationReceipt) {
      moderated = currentModeratedIds(moderationReceipt, appSource, now());
    } else if (absent.size && !siteSource.partial && siteSource.updatedAt === appSource.updatedAt) {
      moderated = await readModeration(fetchImpl, appSource, env.AUTOVALOR_SYNC_SECRET, now);
    }
    const proofConflict = moderated?.size > 0 && (siteSource.updatedAt !== appSource.updatedAt ||
      [...moderated].some(id => !absent.has(id)));
    site.moderatedCount = proofConflict ? 0 : moderated?.size || 0;
    site.missingCount = absent.size - site.moderatedCount;
    site.extraCount = siteSource.items.filter(item => !sourceById.has(item.id)).length;
    site.changedCount = appSource.items.filter(item => siteById.has(item.id) && !sameVehicle(item, siteById.get(item.id))).length;
    site.matchedCount = appSource.items.length - absent.size - site.changedCount;
    // Local photos can be deliberately excluded, so counts/URLs need not match
    // the supplier's gallery. But a visible car without any valid reference
    // is not a completed photo sync. Never confuse reference presence with
    // actual HTTP availability or claim every photo has been compared.
    const matched = appSource.items.filter(item => siteById.has(item.id));
    site.photoCoverageChecked = matched.every(item => {
      const photos = siteById.get(item.id).photos;
      return Array.isArray(photos) && photos.every(p => typeof p === 'string' && p.trim() && p.length <= 4096);
    });
    if (site.photoCoverageChecked) {
      site.noPhotoIds = matched.filter(item => siteById.get(item.id).photos.length === 0).map(item => item.id);
      site.noPhotoCount = site.noPhotoIds.length;
    }
    if (siteSource.partial) {
      site.status = 'unverified'; site.reason = 'partial_catalogue';
    } else if (proofConflict || site.missingCount || site.extraCount || site.changedCount) site.status = 'mismatch';
    else if (app.status === 'stale') {
      site.status = 'stale'; site.reason = 'source_stale';
    } else if (!site.photoCoverageChecked) {
      site.status = 'unverified'; site.reason = 'photo_coverage_unverified';
    } else if (site.noPhotoCount > 0) {
      site.status = 'unverified'; site.reason = 'photos_pending';
    } else site.status = 'synced';
    // Site updatedAt is its imported source timestamp, not its most recent
    // successful check. Matching it to the live app is evidence of current
    // data even when the import timestamp has not changed. Photos are hosted
    // locally and can have authorised exclusions; only nonempty reference coverage is checked.
  }
  return { ok: true, checkedAt, app, site };
}

export function createChannelSyncHandler(options = {}) {
  const env = options.env || process.env;
  const authorize = options.authorizeAdmin || (req => adminRequestAuthorized(req, env));
  return async (req, res) => {
    noStoreHeaders(res);
    res.setHeader('CDN-Cache-Control', 'no-store');
    if (!authorize(req)) return res.status(401).json({ ok: false, error: 'private_access_required' });
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      return res.status(405).json({ ok: false, error: 'method_not_allowed' });
    }
    if (req.query?.action && req.query.action !== 'status')
      return res.status(400).json({ ok: false, error: 'invalid_action' });
    try { return res.status(200).json(await inspectChannelSync(options)); }
    catch { return res.status(503).json({ ok: false, error: 'channel_sync_unavailable' }); }
  };
}

export default createChannelSyncHandler();
