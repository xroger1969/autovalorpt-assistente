import {commercialStock} from './commercial-stock.js';
import { get, head, put } from '@vercel/blob';
import { fuelCategory } from '../app/catalogue-core.js';
import { catalogueCandidates } from './catalogue-app-feed.js';
import { catalogFailure, catalogHash, putCatalogImmutable, readCatalogBlob } from './catalog-images.js';
import { createSamucarStockCache } from './samucar-stock-cache.js';
import { createStockSource, parseCatalogStockCsv, stockFeedRow, stockSnapshotUrl } from './stock-source.js';
import { MAX_CATALOG_ADDITIONAL_PHOTOS } from './stock-photos.js';
import { createStockOwnerEdits } from './stock-owner-edits.js';
import { whatsappPhotoUrl } from './whatsapp-catalog-photo-url.js';
import { advertisedTechnicalText } from './advertised-technical-data.js';

const fields = ['id', 'title', 'description', 'availability', 'condition', 'price', 'link', 'image_link', 'brand'];
const escapeXml = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
const path = hash => `whatsapp-catalog/v1/production/snapshots/${hash}.xml`;
const maxBytes = 8 * 1024 * 1024;

function manualDescriptionWithTechnicalData(vehicle) {
  const description = vehicle.description;
  const text = description.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  // An owner-supplied technical statement takes precedence, including an
  // explicit uncertainty. Do not duplicate it or append a contrary source
  // measurement. The model name “(c/ Bateria) Intens 50” is not such a claim.
  if (/k\s*w\s*h\b|\b(?:autonomia|range|wltp|nedc|epa|cltc|wltc)\b/.test(text) ||
      /\bcapacidade\b[^.\n]{0,50}\bbateria\b|\bbateria\b[^.\n]{0,50}\b(?:capacidade|confirmar|desconhecida|indicada)\b/.test(text)) return description;
  const technical = advertisedTechnicalText(vehicle);
  return technical ? `${description}\n\nDados anunciados da viatura:\n${technical}` : description;
}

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
  const ownerEdits = options.ownerEdits || createStockOwnerEdits(options);

  async function combine(rows, context = {}) {
    let saved = await samucar.latest({ fallbackPrimary: context.fallbackPrimary });
    // A missing supplier snapshot must not turn a full Meta import into a partial replacement.
    if (!saved) throw catalogFailure('samucar_snapshot_unavailable');
    saved=await commercialStock(saved,catalogueCandidates(rows),context.standvirtualStates);
    const projected = await ownerEdits.project(catalogueCandidates(rows, saved.items, context.galleries), context);
    const vehicles = projected.items.filter(v=>!saved.states?.get(v.id)?.archived);
    const expectedImages = {};
    const expectedAdditionalImages = {};
    const items = vehicles.map(v => {
      const state=saved.states?.get(v.id)?.state;
      const label=state==='sold'?'Vendido':state==='reserved'?'Reservado':'';
      const photos = v.images.slice(0, 1 + MAX_CATALOG_ADDITIONAL_PHOTOS).map((original,i) => whatsappPhotoUrl(v.id, original,i===0?state:undefined));
      expectedImages[v.id] = photos[0];
      expectedAdditionalImages[v.id] = photos.slice(1);
      const row = {
        ...stockFeedRow({ ...v, price: `${v.price.toFixed(2)} EUR`, link: v.url, image: photos[0], photos }),
        ...(v.description ? { description: manualDescriptionWithTechnicalData(v) } : {}),
        product_type: fuelCategory(v.fuel) === 'electric' ? 'Elétricos' : 'Híbridos',
      };
      return label ? {...row,commercialState:state,title:label+' · '+row.title,
        availability:'out of stock',description:label+'. '+row.description} : row;
    });
    const xml = catalogRowsXml(items, expectedAdditionalImages);
    if (Buffer.byteLength(xml) > maxBytes) throw catalogFailure('catalog_feed_too_large');
    const expectedText = Object.fromEntries(items.map(item => [item.id, { name: item.title, description: item.description }]));
    const textRevision = catalogHash(JSON.stringify(Object.entries(expectedText).sort(([a], [b]) => a.localeCompare(b))));
    return { items, vehicles, expectedImages, expectedAdditionalImages, expectedText, textRevision, xml };
  }

  async function snapshot(rows, context) {
    const { xml, ...data } = await combine(rows, context);
    const feedHash = catalogHash(xml);
    // Meta may fetch the upload after the next stock sync. Keep its exact bytes addressable.
    await putCatalogImmutable(storage, path(feedHash), xml, 'application/rss+xml; charset=utf-8', maxBytes);
    return { ...data, feedHash, feedUrl: `${stockSnapshotUrl(feedHash)}&format=xml&version=2` };
  }

  async function xml(fingerprint) {
    if (fingerprint === 'latest') {
      const raw = await stock.feed('latest');
      return (await combine(parseCatalogStockCsv(raw.csv), raw)).xml;
    }
    if (!/^[a-f0-9]{64}$/.test(fingerprint || '')) throw catalogFailure('catalog_snapshot_invalid');
    const stored = await readCatalogBlob(storage, path(fingerprint), maxBytes);
    if (!stored || catalogHash(stored.buffer) !== fingerprint) throw catalogFailure('catalog_snapshot_invalid');
    return stored.buffer.toString('utf8');
  }

  return { snapshot, xml, refreshSamucar: samucar.refresh };
}
