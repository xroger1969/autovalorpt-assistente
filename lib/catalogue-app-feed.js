import {commercialStock} from './commercial-stock.js';
import { createHash } from 'node:crypto';
import { stockOwnerIdentity, catalogueDuplicateRevision, catalogueGroups, samucarWithStandvirtualData } from './catalogue-duplicates.js';
import { filterVehicles, fuelCategory } from '../app/catalogue-core.js';
import { createStockSource, parseCatalogStockCsv } from './stock-source.js';
import { validateFeed } from './meta-catalog-source.js';
import { originalPhotoGallery, additionalStockPhotos } from './stock-photos.js';
import { createSamucarStockCache } from './samucar-stock-cache.js';
import { createStockOwnerEdits } from './stock-owner-edits.js';
import { technicalDataFromCanonicalText } from './advertised-technical-data.js';

const WHATSAPP = '351965637736';
const HASH = /^[a-f0-9]{64}$/;

// Only decode the explicit format written by stockFeedRow. Model numbers,
// free-form legacy descriptions and conflicting text are not vehicle facts.
function publicVehicle(item, images) {
  let title = item.title;
  let year = null;
  let mileage = null;
  let fuel = '';
  let technicalData = {};
  const suffix = title.match(/^(.*?) \| ((?:19|20)\d{2}) \| (\d{1,3}(?: \d{3})*|\d{1,7}) km$/);
  if (suffix && suffix[1].trim()) {
    const distance = Number(suffix[3].replaceAll(' ', ''));
    if (Number.isSafeInteger(distance) && distance <= 3_000_000) {
      title = suffix[1];
      year = Number(suffix[2]);
      mileage = distance;
      const prefix = `${title}. `;
      const ending = `. ${suffix[2]}. ${suffix[3]} km.`;
      const endingIndex = item.description.indexOf(ending, prefix.length);
      const extraText = endingIndex >= 0 ? item.description.slice(endingIndex + ending.length).trim() : '';
      const technical = technicalDataFromCanonicalText(extraText, item.link);
      if (item.description.startsWith(prefix) && endingIndex >= 0 && (!extraText || Object.keys(technical).length)) {
        const recordedFuel = item.description.slice(prefix.length, endingIndex);
        if (recordedFuel && recordedFuel.length <= 100 && !/[\u0000-\u001f<>]/.test(recordedFuel)) fuel = recordedFuel;
        if (fuel) technicalData = technical;
      }
    }
  }
  // Deliberate field projection: never expose the stored state, private source
  // diagnostics, access tokens, historical rows or arbitrary future fields.
  return {
    id: item.id, title, brand: item.brand, year, mileage,
    price: Number(item.price.split(' ')[0]), fuel,
    image: item.image_link, images, url: item.link,
    ...technicalData,
  };
}

// Shared by the public app and the WhatsApp export, including duplicate matching.
export function catalogueCandidates(rows, hybrids = [], galleries) {
  const standvirtual = rows.map(item => publicVehicle(item, galleries?.[item.id] || [item.image_link, ...additionalStockPhotos(item)]));
  return filterVehicles([...standvirtual, ...samucarWithStandvirtualData(hybrids, standvirtual)]);
}

export function catalogueVehicles(rows, hybrids = [], galleries) {
  const groups = catalogueGroups(catalogueCandidates(rows, hybrids, galleries));
  if (groups.length > 2000) throw new Error('invalid_snapshot');
  return groups.map(([vehicle]) => vehicle);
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
      const snapshot = await source.feed('latest');
      let hybridSnapshot = includesSamucar && snapshot
        ? await samucar.latest({ fallbackPrimary: snapshot.fallbackPrimary }) : null;
      // An unavailable supplier must not replace a complete catalogue cached on the iPhone.
      if (includesSamucar && !hybridSnapshot) throw new Error('samucar_snapshot_unavailable');
      const { rows, galleries } = checkedCatalogueSnapshot(snapshot);
      if(version>=3) hybridSnapshot=await commercialStock(hybridSnapshot,catalogueCandidates(rows),snapshot.standvirtualStates);
      const projected = await ownerEdits.project(catalogueCandidates(rows, hybridSnapshot?.items, galleries), {
        version, sourceOrigins: snapshot.sourceOrigins,
      });
      // Keep archived sales reversible and out of both public channels.
      if(version>=3 && hybridSnapshot?.states){
        const archived=new Set(projected.items.filter(v=>hybridSnapshot.states.get(v.id)?.archived).map(v=>v.id));
        const retained=projected.stockAliases.filter(a=>archived.has(a.canonicalId));
        projected.ownerHidden.push(...retained.map(({id,identityDigest})=>({id,identityDigest,sourceAvailable:true})));
        projected.stockAliases=projected.stockAliases.filter(a=>!archived.has(a.canonicalId));
        projected.items=projected.items.filter(v=>{
          if(!archived.has(v.id))return true;
          projected.ownerHidden.push({id:v.id,identityDigest:v.ownerEdits?.identityDigest ?? stockOwnerIdentity(v),sourceAvailable:true});
          return false;
        });
      }
      // Technical fields are an additive v3 contract. Installed legacy clients
      // receive their unchanged field set; WhatsApp uses the full projection.
      const items = version >= 3 ? projected.items.map(vehicle => {
        const commercialSource=hybridSnapshot?.sources?.[vehicle.id];
        return commercialSource ? {...vehicle,commercialSource} : vehicle;
      }) : projected.items.map(vehicle => {
        const { batteryKwh, batteryCapacityType, rangeKm, advertisedRangeKm, rangeStandard, technicalSource, ...legacy } = vehicle;
        return legacy;
      });
      const checkedAt = hybridSnapshot
        ? Math.min(Date.parse(snapshot.checkedAt), Date.parse(hybridSnapshot.checkedAt))
        : Date.parse(snapshot.checkedAt);
      const stockRevision = snapshot.galleryRevision ? createHash('sha256').update(`${snapshot.fingerprint}\n${snapshot.galleryRevision}`).digest('hex') : snapshot.fingerprint;
      const mergedRevision = hybridSnapshot ? createHash('sha256').update(`${stockRevision}\n${hybridSnapshot.revision}`).digest('hex') : stockRevision;
      // The portal records a withdrawal for absent approved IDs. A previously
      // eligible advert held for duplicate review is still active at its source.
      const reviewHeld = version >= 3 ? [...(hybridSnapshot?.reviewHeld || [])].sort((a,b) => a.id.localeCompare(b.id)) : [];
      // Installed clients use the revision to replace a previously mixed catalogue.
      const revision = createHash('sha256').update(`${mergedRevision}\nelectric-first-v1` +
        (includesSamucar ? `\ncatalogue-duplicates-v1:${catalogueDuplicateRevision}` : '') +
        (version >= 3 || projected.hasEdits ? `\nowner-edits-v${version}\n${projected.revision}` : '') +
        (reviewHeld.length ? `\nsamucar-review-held\n${JSON.stringify(reviewHeld)}` : '')).digest('hex');
      if (req.method === 'HEAD') return res.status(200).end();
      const body = { ok: true, updatedAt: new Date(checkedAt).toISOString(), revision, total: items.length };
      if (version >= 2 && req.query?.view === 'summary') {
        const electric = items.filter(item => fuelCategory(item.fuel) === 'electric').length;
        return res.status(200).json({ ...body, electric, hybrid: items.length - electric });
      }
      return res.status(200).json({ ...body, items, contact: { whatsapp: WHATSAPP },
        ...(version >= 3 ? { ownerHidden: [...projected.ownerHidden, ...reviewHeld], stockAliases: projected.stockAliases } : {}) });
    } catch {
      // Missing or corrupt state is not an empty catalogue. No private error,
      // provider response or credential is ever returned to a visitor.
      if (req.method === 'HEAD') return res.status(503).end();
      return res.status(503).json({ ok: false, error: 'catalogue_unavailable' });
    }
  };
}

export default createCatalogueAppFeed();
