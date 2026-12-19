import {commercialStock} from './commercial-stock.js';
import { adminRequestAuthorized } from './admin-security.js';
import { noStoreHeaders, readJsonBody, sameOriginRequest } from './photo-security.js';
import { catalogueCandidates, checkedCatalogueSnapshot } from './catalogue-app-feed.js';
import { createStockSource } from './stock-source.js';
import { createSamucarStockCache } from './samucar-stock-cache.js';
import { createStockOwnerEdits, MAX_STOCK_EDIT_UPLOAD_BYTES } from './stock-owner-edits.js';
import { STOCK_EDIT_ID as ID, STOCK_EDIT_HASH as HASH } from './stock-edit-photo-url.js';

const fail = code => Object.assign(new Error(code), { code });

// Every editor read and image authorization starts from the committed, merged
// catalogue. Manual hiding is applied afterwards, so it remains reversible.
export function createStockEditCatalogue(options = {}) {
  const source = options.source || options.stockSource || createStockSource(options);
  const samucar = options.samucar || createSamucarStockCache(options);
  return async () => {
    const snapshot = await source.feed('latest');
    const hybrids = snapshot && await samucar.latest({ fallbackPrimary: snapshot.fallbackPrimary });
    if (!hybrids || !Array.isArray(hybrids.items)) throw fail('stock_edit_source_unavailable');
    const { rows, galleries } = checkedCatalogueSnapshot(snapshot);
    // Match catalogue-app v3 for editing and for photo access checks.
    const current = options.commercial === false ? hybrids
      : await commercialStock(hybrids, catalogueCandidates(rows), snapshot.standvirtualStates);
    return { ...(current.states?{states:current.states}:{}), vehicles: catalogueCandidates(rows, current.items, galleries), sourceOrigins: snapshot.sourceOrigins };
  };
}

function errorResponse(res, error) {
  const code = error?.code;
  if (code === 'stock_edit_stale') return res.status(409).json({ ok: false, error: code });
  if (code === 'stock_edit_not_found') return res.status(404).json({ ok: false, error: code });
  if (['stock_edit_invalid', 'stock_edit_image_invalid', 'stock_edit_upload_invalid'].includes(code))
    return res.status(400).json({ ok: false, error: code });
  return res.status(503).json({ ok: false, error: 'stock_edit_unavailable' });
}

export function createStockEditHandler(options = {}) {
  const env = options.env || process.env;
  const isAdmin = options.authorizeAdmin || (req => adminRequestAuthorized(req, env));
  const loadCatalogue = options.loadCatalogue || createStockEditCatalogue(options);
  const edits = options.ownerEdits || createStockOwnerEdits(options);
  return async (req, res) => {
    noStoreHeaders(res); res.setHeader('CDN-Cache-Control', 'no-store');
    if (!isAdmin(req)) return res.status(401).json({ ok: false, error: 'private_access_required' });
    if (!['GET', 'POST'].includes(req.method)) {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ ok: false, error: 'method_not_allowed' });
    }
    if (req.method === 'POST' && (!req.headers?.origin || !sameOriginRequest(req)))
      return res.status(403).json({ ok: false, error: 'admin_post_required' });
    try {
      if (req.method === 'GET') {
        const id = req.query?.id;
        if (id !== undefined && (typeof id !== 'string' || !ID.test(id))) throw fail('stock_edit_invalid');
        const current = await loadCatalogue();
        const result = await edits.review(current.vehicles, current);
        if (id !== undefined) {
          result.items = result.items.filter(item => item.id === id);
          if (!result.items.length) throw fail('stock_edit_not_found');
        }
        return res.status(200).json(result);
      }
      let body;
      try { body = await readJsonBody(req, Math.ceil(MAX_STOCK_EDIT_UPLOAD_BYTES / 3) * 4 + 32 * 1024); }
      catch { throw fail('stock_edit_invalid'); }
      if (body?.action === 'exclude-batch') {
        if (Object.keys(body).some(key => !['action', 'ids', 'revision', 'confirmed'].includes(key)))
          throw fail('stock_edit_invalid');
        const current = await loadCatalogue();
        return res.status(200).json(await edits.excludeBatch(current.vehicles, body, current));
      }
      if (body?.action === 'availability-batch') {
        if (Object.keys(body).some(key => !['action', 'ids', 'revision', 'availability'].includes(key)))
          throw fail('stock_edit_invalid');
        const current = await loadCatalogue();
        return res.status(200).json(await edits.batchAvailability(current.vehicles, body, current));
      }
      if (!body || !['save', 'reset', 'upload'].includes(body.action) || typeof body.id !== 'string' || !ID.test(body.id) ||
          typeof body.revision !== 'string' || !HASH.test(body.revision))
        throw fail('stock_edit_invalid');
      const allowed = body.action === 'upload' ? ['action', 'id', 'revision', 'mime', 'data'] :
        body.action === 'save' ? ['action', 'id', 'revision', 'changes'] : ['action', 'id', 'revision'];
      if (Object.keys(body).some(key => !allowed.includes(key))) throw fail('stock_edit_invalid');
      const current = await loadCatalogue();
      return res.status(200).json(await edits[body.action === 'upload' ? 'upload' : 'save'](current.vehicles, body, current));
    } catch (error) { return errorResponse(res, error); }
  };
}

export function createStockEditImageHandler(options = {}) {
  const env = options.env || process.env;
  const isAdmin = options.authorizeAdmin || (req => adminRequestAuthorized(req, env));
  const loadCatalogue = options.loadCatalogue || createStockEditCatalogue(options);
  const edits = options.ownerEdits || createStockOwnerEdits(options);
  return async (req, res) => {
    // Re-check the active source, selection and manual availability on every
    // request. Neither public CDN caching nor a previously shared draft URL
    // may bypass revocation.
    noStoreHeaders(res); res.setHeader('CDN-Cache-Control', 'no-store');
    if (!['GET', 'HEAD'].includes(req.method)) {
      res.setHeader('Allow', 'GET, HEAD');
      return res.status(405).json({ ok: false, error: 'method_not_allowed' });
    }
    try {
      const { id, photo } = req.query || {};
      if (typeof id !== 'string' || !ID.test(id) || typeof photo !== 'string' || !HASH.test(photo) ||
          Object.keys(req.query || {}).some(key => !['integration', 'id', 'photo'].includes(key)))
        throw fail('stock_edit_not_found');
      const current = await loadCatalogue();
      const buffer = await edits.image(current.vehicles, id, photo, { ...current, admin: Boolean(isAdmin(req)) });
      res.setHeader('Content-Type', 'image/webp'); res.setHeader('Content-Length', buffer.length);
      return req.method === 'HEAD' ? res.status(200).end() : res.status(200).send(buffer);
    } catch (error) {
      if (req.method === 'HEAD') return res.status(error?.code === 'stock_edit_not_found' ? 404 : 503).end();
      return errorResponse(res, error);
    }
  };
}

export default createStockEditHandler();
