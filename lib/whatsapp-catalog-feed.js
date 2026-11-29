import { get, head, put } from '@vercel/blob';
import { fuelCategory } from '../app/catalogue-core.js';
import { catalogueVehicles } from './catalogue-app-feed.js';
import { catalogFailure, catalogHash, putCatalogImmutable, readCatalogBlob } from './catalog-images.js';
import { createSamucarStockCache } from './samucar-stock-cache.js';
import { createStockSource, parseCatalogStockCsv, stockFeedRow, stockSnapshotUrl } from './stock-source.js';
import { MAX_CATALOG_ADDITIONAL_PHOTOS } from './stock-photos.js';

const fields = ['id', 'title', 'description', 'availability', 'condition', 'price', 'link', 'image_link', 'brand'];
const escapeXml = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
const path = hash => `whatsapp-catalog/v1/production/snapshots/${hash}.xml`;
const maxBytes = 8 * 1024 * 1024;

export function catalogRowsXml(rows, additionalImages) {
  const items = rows.map(row => ['<item>',
    ...fields.map(field => `<g:${field}>${escapeXml(row[field])}</g:${field}>`),
    ...(row.product_type ? [`<g:product_type>${escapeXml(row.product_type)}</g:product_type>`] : []),
    ...additionalImages[row.id].map(url => `<additional_image_link>${escapeXml(url)}</additional_image_link>`),
    '</item>'].join('\n'));
  return ['<?xml version="1.0" encoding="UTF-8"?>', '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">',
    '<channel><title>AutoValorPT</title><link>https://autovalorpt-assistente.vercel.app/app/index.html</link><description>Viaturas AutoValorPT e Samucar</description>',
    ...items, '</channel></rss>'].join('\n') + '\n';
}

export function createWhatsAppCatalogFeed(options = {}) {
  const stock = options.stockSource || createStockSource(options);
  const samucar = options.samucar || createSamucarStockCache(options);
  const storage = options.storage || { get, head, put };

  async function combine(rows) {
    const saved = await samucar.latest();
    // A missing supplier snapshot must not turn a full Meta import into a partial replacement.
    if (!saved) throw catalogFailure('samucar_snapshot_unavailable');
    const vehicles = catalogueVehicles(rows, saved.items);
    const originals = new Map(rows.map(row => [row.id, row]));
    const expectedImages = Object.fromEntries(vehicles.map(v => [v.id, v.image]));
    const expectedAdditionalImages = Object.fromEntries(vehicles.map(v => [v.id, v.images.slice(1, 1 + MAX_CATALOG_ADDITIONAL_PHOTOS)]));
    const items = vehicles.map(v => ({
      ...(originals.get(v.id) || stockFeedRow({ ...v, price: `${v.price.toFixed(2)} EUR`, link: v.url, photos: v.images })),
      product_type: fuelCategory(v.fuel) === 'electric' ? 'Elétricos' : 'Híbridos',
    }));
    const xml = catalogRowsXml(items, expectedAdditionalImages);
    if (Buffer.byteLength(xml) > maxBytes) throw catalogFailure('catalog_feed_too_large');
    return { items, expectedImages, expectedAdditionalImages, xml };
  }

  async function snapshot(rows) {
    const { xml, ...data } = await combine(rows);
    const feedHash = catalogHash(xml);
    // Meta may fetch the upload after the next stock sync. Keep its exact bytes addressable.
    await putCatalogImmutable(storage, path(feedHash), xml, 'application/rss+xml; charset=utf-8', maxBytes);
    return { ...data, feedHash, feedUrl: `${stockSnapshotUrl(feedHash)}&format=xml&version=2` };
  }

  async function xml(fingerprint) {
    if (fingerprint === 'latest') {
      const raw = await stock.feed('latest');
      return (await combine(parseCatalogStockCsv(raw.csv))).xml;
    }
    if (!/^[a-f0-9]{64}$/.test(fingerprint || '')) throw catalogFailure('catalog_snapshot_invalid');
    const stored = await readCatalogBlob(storage, path(fingerprint), maxBytes);
    if (!stored || catalogHash(stored.buffer) !== fingerprint) throw catalogFailure('catalog_snapshot_invalid');
    return stored.buffer.toString('utf8');
  }

  return { snapshot, xml, refreshSamucar: samucar.refresh };
}
