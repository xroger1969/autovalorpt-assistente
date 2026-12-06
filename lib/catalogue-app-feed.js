import { createHash } from 'node:crypto';
import { filterVehicles, fuelCategory } from '../app/catalogue-core.js';
import { createStockSource, parseCatalogStockCsv } from './stock-source.js';
import { validateFeed } from './meta-catalog-source.js';
import { originalPhotoGallery, additionalStockPhotos } from './stock-photos.js';
import { createSamucarStockCache } from './samucar-stock-cache.js';
import { createStockOwnerEdits } from './stock-owner-edits.js';

const WHATSAPP = '351965637736';
const HASH = /^[a-f0-9]{64}$/;

function vehicleMatchKey({ brand, title, year, mileage, fuel }) {
  const normalize = value => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();
  if (year === null || mileage === null || !/hibrid|hybrid|phev|mhev|\bhev\b|plug.in/.test(normalize(fuel))) return '';
  const make = normalize(brand);
  let label = normalize(title).replace(/\bver\b/g, ' ').replace(/ +/g, ' ').trim();
  // BMW hybrid engine badges can be spaced differently across providers (45 e / 45e).
  // Limit the equivalence to BMW's numeric e badge; retain the existing unique-match guard.
  if (make === 'bmw') label = label.replace(/\b(\d{2})\s+e\b/g, '$1e');
  return JSON.stringify([make, label.startsWith(`${make} `) ? label.slice(make.length + 1) : label, year, mileage]);
}

function matchCounts(items) {
  const counts = new Map();
  for (const item of items) {
    const key = vehicleMatchKey(item);
    if (key) counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}

function mergeVehicles(standvirtual, samucar) {
  const standvirtualMatches = matchCounts(standvirtual);
  const samucarMatches = matchCounts(samucar);
  return [...standvirtual, ...samucar.filter(item => {
    // Keep the existing listing (and its favourites) for an unambiguous match.
    const key = vehicleMatchKey(item);
    return standvirtualMatches.get(key) !== 1 || samucarMatches.get(key) !== 1;
  })];
}

// Only decode the explicit format written by stockFeedRow. Model numbers,
// free-form legacy descriptions and conflicting text are not vehicle facts.
function publicVehicle(item, images) {
  let title = item.title;
  let year = null;
  let mileage = null;
  let fuel = '';
  const suffix = title.match(/^(.*?) \| ((?:19|20)\d{2}) \| (\d{1,3}(?: \d{3})*|\d{1,7}) km$/);
  if (suffix && suffix[1].trim()) {
    const distance = Number(suffix[3].replaceAll(' ', ''));
    if (Number.isSafeInteger(distance) && distance <= 3_000_000) {
      title = suffix[1];
      year = Number(suffix[2]);
      mileage = distance;
      const prefix = `${title}. `;
      const ending = `. ${suffix[2]}. ${suffix[3]} km.`;
      if (item.description.startsWith(prefix) && item.description.endsWith(ending)) {
        const recordedFuel = item.description.slice(prefix.length, -ending.length);
        if (recordedFuel && recordedFuel.length <= 100 && !/[\u0000-\u001f<>]/.test(recordedFuel)) fuel = recordedFuel;
      }
    }
  }
  // Deliberate field projection: never expose the stored state, private source
  // diagnostics, access tokens, historical rows or arbitrary future fields.
  return {
    id: item.id, title, brand: item.brand, year, mileage,
    price: Number(item.price.split(' ')[0]), fuel,
    image: item.image_link, images, url: item.link,
  };
}

// Shared by the public app and the WhatsApp export, including duplicate matching.
export function catalogueVehicles(rows, hybrids = [], galleries) {
  const standvirtual = rows.map(item => publicVehicle(item, galleries?.[item.id] || [item.image_link, ...additionalStockPhotos(item)]));
  const merged = mergeVehicles(standvirtual, hybrids);
  if (merged.length > 2000) throw new Error('invalid_snapshot');
  return filterVehicles(merged);
}

export function checkedCatalogueSnapshot(snapshot) {
  if (!snapshot || typeof snapshot.csv !== 'string' || !HASH.test(snapshot.fingerprint || '') ||
      createHash('sha256').update(snapshot.csv).digest('hex') !== snapshot.fingerprint ||
      typeof snapshot.checkedAt !== 'string' || !Number.isFinite(Date.parse(snapshot.checkedAt))) {
    throw new Error('invalid_snapshot');
  }
  const rows = parseCatalogStockCsv(snapshot.csv);
  validateFeed(rows, 'catalog');
  if (snapshot.count !== rows.length) throw new Error('invalid_snapshot');
  let galleries;
  if (snapshot.galleries !== undefined || snapshot.galleryRevision !== undefined) {
    if (!snapshot.galleries || typeof snapshot.galleries !== 'object' || Array.isArray(snapshot.galleries) ||
        Object.keys(snapshot.galleries).length !== rows.length || !HASH.test(snapshot.galleryRevision || '')) throw new Error('invalid_snapshot');
    galleries = Object.fromEntries(rows.map(item => {
      const photos = originalPhotoGallery(snapshot.galleries[item.id], item.image_link);
      if (!photos || JSON.stringify(photos) !== JSON.stringify(snapshot.galleries[item.id]) ||
          JSON.stringify(photos.slice(1, 21)) !== JSON.stringify(additionalStockPhotos(item))) throw new Error('invalid_snapshot');
      return [item.id, photos];
    }));
    const revision = createHash('sha256').update(JSON.stringify(Object.entries(galleries).sort(([a], [b]) => a.localeCompare(b)))).digest('hex');
    if (revision !== snapshot.galleryRevision) throw new Error('invalid_snapshot');
  }
  return { rows, galleries };
}

export function createCatalogueAppFeed(options = {}) {
  const source = options.source || createStockSource(options);
  const samucar = options.samucar || createSamucarStockCache(options);
  const ownerEdits = options.ownerEdits || createStockOwnerEdits(options);
  return async function catalogueAppFeed(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    // A manual stock sync must be visible on the next read, including the
    // dashboard summary and installed clients using the stable feed URL.
    // Offline copies remain the clients' responsibility and are marked stale.
    res.setHeader('CDN-Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (!['GET', 'HEAD'].includes(req.method)) {
      res.setHeader('Allow', 'GET, HEAD');
      return res.status(405).json({ ok: false, error: 'method_not_allowed' });
    }
    try {
      // Read committed snapshots only. Older app versions keep their original
      // contract, whose links and image hosts are restricted to Standvirtual.
      const version = req.query?.version === '3' ? 3 : req.query?.version === '2' ? 2 : 1;
      const includesSamucar = version >= 2;
      const [snapshot, hybridSnapshot] = await Promise.all([
        source.feed('latest'), includesSamucar ? samucar.latest() : null,
      ]);
      // An unavailable supplier must not replace a complete catalogue cached on the iPhone.
      if (includesSamucar && !hybridSnapshot) throw new Error('samucar_snapshot_unavailable');
      const { rows, galleries } = checkedCatalogueSnapshot(snapshot);
      const projected = await ownerEdits.project(catalogueVehicles(rows, hybridSnapshot?.items, galleries), {
        version, sourceOrigins: snapshot.sourceOrigins,
      });
      const items = projected.items;
      const checkedAt = hybridSnapshot
        ? Math.min(Date.parse(snapshot.checkedAt), Date.parse(hybridSnapshot.checkedAt))
        : Date.parse(snapshot.checkedAt);
      const stockRevision = snapshot.galleryRevision ? createHash('sha256').update(`${snapshot.fingerprint}\n${snapshot.galleryRevision}`).digest('hex') : snapshot.fingerprint;
      const mergedRevision = hybridSnapshot ? createHash('sha256').update(`${stockRevision}\n${hybridSnapshot.revision}`).digest('hex') : stockRevision;
      // Installed clients use the revision to replace a previously mixed catalogue.
      const revision = createHash('sha256').update(`${mergedRevision}\nelectric-first-v1` +
        (includesSamucar ? '\nbmw-engine-badge-v1' : '') +
        (version >= 3 || projected.hasEdits ? `\nowner-edits-v${version}\n${projected.revision}` : '')).digest('hex');
      if (req.method === 'HEAD') return res.status(200).end();
      const body = { ok: true, updatedAt: new Date(checkedAt).toISOString(), revision, total: items.length };
      if (version >= 2 && req.query?.view === 'summary') {
        const electric = items.filter(item => fuelCategory(item.fuel) === 'electric').length;
        return res.status(200).json({ ...body, electric, hybrid: items.length - electric });
      }
      return res.status(200).json({ ...body, items, ...(version >= 3 ? { ownerHidden: projected.ownerHidden } : {}), contact: { whatsapp: WHATSAPP } });
    } catch {
      // Missing or corrupt state is not an empty catalogue. No private error,
      // provider response or credential is ever returned to a visitor.
      if (req.method === 'HEAD') return res.status(503).end();
      return res.status(503).json({ ok: false, error: 'catalogue_unavailable' });
    }
  };
}

export default createCatalogueAppFeed();
