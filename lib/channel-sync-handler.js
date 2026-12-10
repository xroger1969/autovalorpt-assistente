import { adminRequestAuthorized } from './admin-security.js';
import { noStoreHeaders } from './photo-security.js';
import { fuelCategory, fuelPriority, isVehicleId, normalizeInventory } from '../app/catalogue-core.js';
import { parseStockEditPhotoUrl } from './stock-edit-photo-url.js';

export const APP_CATALOGUE_URL = 'https://autovalorpt-assistente.vercel.app/api/stock?integration=catalogue-app&version=3';
export const SITE_CATALOGUE_URL = 'https://eletrigo.pt/api/catalogo';
const SITE_URL = 'https://eletrigo.pt';
const STALE_AFTER_MS = 36 * 60 * 60 * 1000; // Same freshness window as the iPhone app.
const MAX_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 12000;
const fold = value => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase().replace(/\s+/g, ' ');
const validTime = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value));

function electricFirst(items, fuelField) {
  // Inspect the received sequence without sorting it first: matching IDs and
  // counts alone must not make an interleaved destination appear ordered.
  return items.every((item, index) => index === 0 ||
    fuelPriority(items[index - 1][fuelField]) <= fuelPriority(item[fuelField]));
}

async function readJson(fetchImpl, endpoint) {
  // Only these two fixed, public catalogue URLs are read. Private cookies,
  // source credentials and request-supplied URLs never leave the dashboard.
  const response = await fetchImpl(endpoint, {
    method: 'GET', redirect: 'error', cache: 'no-store',
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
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

// Check the presence of legitimate per-car references, not equality with the
// original gallery: individual images can be withheld for privacy/review.
// Never download photos in this read-only status check or infer byte validity.
function galleryCoverage(source, published) {
  const values = published.photos;
  if (!Array.isArray(values) || values.length > 100) return { state: 'unknown', count: 0 };
  const prefix = '/media/viaturas/' + published.id + '/';
  const approved = values.filter(value => typeof value === 'string' &&
    ((value.startsWith(prefix) && /^[a-f0-9]{16}\.webp$/.test(value.slice(prefix.length))) ||
      parseStockEditPhotoUrl(value, published.id)));
  if (approved.length !== values.length || new Set(approved).size !== approved.length)
    return { state: 'unknown', count: approved.length };
  if (!approved.length) return { state: 'missing', count: 0 };
  return { state: 'present', count: approved.length, shorterThanSource: approved.length < (source.images?.length || 1) };
}

function sameVehicle(source, published) {
  return source.price === published.price && source.year === published.year && source.mileage === published.km &&
    fold(source.title) === fold(published.title) && fold(source.brand) === fold(published.make) &&
    fold(source.fuel) === fold(published.fuelLabel) && fuelCategory(source.fuel) === published.fuelGroup;
}

export async function inspectChannelSync({ fetchImpl = fetch, now = Date.now } = {}) {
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
    matchedCount: null, missingCount: null, extraCount: null, changedCount: null,
    photosCompared: false, photoReferencesChecked: false, missingPhotoCount: null,
    unknownPhotoCount: null, shorterGalleryCount: null, dataConfirmed: false,
    electricFirst: siteSource?.electricFirst ?? null,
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
    site.missingCount = appSource.items.filter(item => !siteById.has(item.id)).length;
    site.extraCount = siteSource.items.filter(item => !sourceById.has(item.id)).length;
    site.changedCount = appSource.items.filter(item => siteById.has(item.id) && !sameVehicle(item, siteById.get(item.id))).length;
    site.matchedCount = appSource.items.length - site.missingCount - site.changedCount;
    const galleries = appSource.items.flatMap(source => {
      const published = siteById.get(source.id);
      return published && sameVehicle(source, published) ? [galleryCoverage(source, published)] : [];
    });
    site.photoReferencesChecked = !siteSource.partial;
    site.missingPhotoCount = galleries.filter(g => g.state === 'missing').length;
    site.unknownPhotoCount = galleries.filter(g => g.state === 'unknown').length;
    site.shorterGalleryCount = galleries.filter(g => g.shorterThanSource).length;
    if (siteSource.partial) {
      site.status = 'unverified'; site.reason = 'partial_catalogue';
    } else if (site.missingCount || site.extraCount || site.changedCount) site.status = 'mismatch';
    else if (app.status === 'stale') {
      site.status = 'stale'; site.reason = 'source_stale';
    } else {
      site.dataConfirmed = true;
      if (site.missingPhotoCount || site.unknownPhotoCount) {
        site.status = 'unverified';
        site.reason = 'photos_pending';
      } else site.status = 'synced';
    }
    // A shorter, reviewed gallery is allowed. A blank or malformed gallery
    // must not be reported as a successful complete sync. These counts verify
    // the API references, not the physical device or every image download.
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
