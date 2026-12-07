import sharp from 'sharp';
import { fetchOriginalStockPhoto } from './instagram-image.js';
import { noStoreHeaders } from './photo-security.js';
import { createStockEditCatalogue } from './stock-edit-handler.js';
import { parseStockEditPhotoUrl, STOCK_EDIT_HASH, STOCK_EDIT_ID } from './stock-edit-photo-url.js';
import { createStockOwnerEdits } from './stock-owner-edits.js';
import { whatsappPhotoKey } from './whatsapp-catalog-photo-url.js';

export function createWhatsAppPhotoHandler(options = {}) {
  const loadCatalogue = options.loadCatalogue || createStockEditCatalogue(options);
  const edits = options.ownerEdits || createStockOwnerEdits(options);
  // Share the stock read when Meta requests several gallery photos at once.
  let reading;
  function readCatalogue() {
    reading ??= loadCatalogue().then(async current => ({
      current, published: (await edits.project(current.vehicles, current)).items,
    })).finally(() => { reading = null; });
    return reading;
  }

  return async (req, res) => {
    noStoreHeaders(res);
    if (!['GET', 'HEAD'].includes(req.method)) {
      res.setHeader('Allow', 'GET, HEAD');
      return res.status(405).end();
    }
    const { id, photo, v } = req.query || {};
    if (v !== '1' || typeof id !== 'string' || !STOCK_EDIT_ID.test(id) ||
        typeof photo !== 'string' || !STOCK_EDIT_HASH.test(photo) ||
        Object.keys(req.query).some(key => !['integration', 'v', 'id', 'photo'].includes(key)))
      return res.status(400).end();
    try {
      const { current, published } = await readCatalogue();
      const vehicle = published.find(item => item.id === id);
      const original = vehicle?.images.find(url => whatsappPhotoKey(url) === photo);
      if (!original) return res.status(404).end();
      const upload = parseStockEditPhotoUrl(original, id);
      const bytes = upload
        ? await edits.image(current.vehicles, id, upload.photo, current)
        : await fetchOriginalStockPhoto(original, options.fetchImpl);
      const jpeg = await sharp(bytes, { limitInputPixels: 40_000_000, failOn: 'error' })
        .autoOrient().resize(1080, 1080, { fit: 'cover', position: 'centre' })
        .toColourspace('srgb').jpeg({ quality: 90 }).toBuffer();
      // Owner uploads retain the original delivery route's revocation policy.
      if (!upload) res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400');
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Content-Length', String(jpeg.length));
      return req.method === 'HEAD' ? res.status(200).end() : res.status(200).send(jpeg);
    } catch (error) {
      return res.status(error?.code === 'stock_edit_not_found' ? 404 : 503).end();
    }
  };
}

export default createWhatsAppPhotoHandler();
