import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createPreparedCatalogSource, syncCatalogStock } from '../lib/catalog-photo-source.js';
import { createPublicCatalogFeed, createStockFeedHandler } from '../lib/stock-feed-handler.js';
import { createWhatsAppCatalogFeed } from '../lib/whatsapp-catalog-feed.js';
import { whatsappPhotoUrl } from '../lib/whatsapp-catalog-photo-url.js';
import { stockFeedRow, stockFeedCsv } from '../lib/stock-source.js';
import { memoryBlob } from './helpers/memory-blob.mjs';

const originalSamucar = 'https://ireland.apollo.olxcdn.com/v1/files/samucar/image';
const originalAutoValor = 'https://ireland.apollo.olxcdn.com/v1/files/autovalorpt/image';
const row = (id, image, fuel, price) => stockFeedRow({
  id, image, photos: [image], title: 'Modelo', brand: 'Marca', fuel, price, mileage: 10000, year: 2020,
  link: `https://www.standvirtual.com/carros/anuncio/modelo-${id}.html`,
});
const rawAudit = {
  valid: true, status: 'source_matches', sourceCount: 2, expectedCount: 2,
  feedHash: 'a'.repeat(64), feedUrl: 'https://example.test/original-feed.csv',
  items: [
    row('ID8Q12345', originalSamucar, 'Elétrico', '13000.00 EUR'),
    row('ID8Q54321', originalAutoValor, 'Híbrido-Gasolina', '11000.00 EUR'),
  ],
  sources: [
    { id: 'samucar', ids: ['ID8Q12345'] },
    { id: 'autovalorpt', ids: ['ID8Q54321'] },
  ],
};

test('manual force refresh reaches Samucar before a combined catalogue is prepared, without changing ordinary refreshes', async () => {
  const calls = [];
  const stockSource = { sync: async input => { calls.push(['stock', input]); return { valid: true }; },
    audit: async () => { calls.push(['audit']); return structuredClone(rawAudit); } };
  const source = createPreparedCatalogSource({ stockSource, storage: memoryBlob().storage,
    samucar: { latest: async () => ({ items: [] }), refresh: async input => calls.push(['samucar', input.force]) } });
  await syncCatalogStock(stockSource, source, { force: true });
  assert.deepEqual(calls, [['stock', {}], ['samucar', true], ['audit']]);
  calls.length = 0;
  await syncCatalogStock(stockSource, source);
  assert.deepEqual(calls, [['stock', {}], ['samucar', false], ['audit']]);
});

test('catálogo inclui as duas contas e nunca substitui as fotos originais', async () => {
  let audits = 0; let syncs = 0; let preparationCalls = 0;
  const stockSource = {
    async audit() { audits++; return structuredClone(rawAudit); },
    async sync() { syncs++; return { valid: true }; },
    async feed(fingerprint) { return { csv: 'original:' + fingerprint }; },
  };
  const catalog = createPreparedCatalogSource({
    stockSource,
    storage: memoryBlob().storage, samucar: { latest: async () => ({ items: [] }), refresh: async () => {} },
    preparePhoto() { preparationCalls++; throw Error('Image processing must never run'); },
  });
  const result = await syncCatalogStock(stockSource, catalog);
  assert.equal(result.valid, true);
  assert.equal(syncs, 1);
  assert.equal(audits, 1);
  assert.equal(preparationCalls, 0);
  const covers = [whatsappPhotoUrl('ID8Q12345', originalSamucar), whatsappPhotoUrl('ID8Q54321', originalAutoValor)];
  assert.deepEqual(result.items.map(item => item.image_link), covers);
  assert.deepEqual(result.vehicles.map(vehicle => vehicle.image), [originalSamucar, originalAutoValor]);
  assert.deepEqual(result.sourceOriginals, {
    ID8Q12345: originalSamucar, ID8Q54321: originalAutoValor,
  });
  assert.deepEqual(result.expectedImages, { ID8Q12345: covers[0], ID8Q54321: covers[1] });
  assert.deepEqual(result.imageDiagnostics, [{ id: 'ID8Q54321', status: 'unchanged' }]);
  assert.deepEqual(result.preparedIds, []);
  const expectedHash = createHash('sha256').update(JSON.stringify([
    ['ID8Q12345', covers[0]], ['ID8Q54321', covers[1]]
  ])).digest('hex');
  assert.equal(result.imageRevision, expectedHash);
  const checked = await catalog.audit();
  assert.deepEqual(checked.expectedImages, result.expectedImages);
});

test('the scheduled and pinned WhatsApp feeds include both sources, electrics first, with original galleries', async () => {
  const image = 'https://www.samucar.pt/api/images/migrated/123456/0.jpg';
  const side = 'https://www.samucar.pt/api/images/migrated/123456/1.jpg';
  const hybrid = { id: 'SAM00000000000000000000000000123456', title: 'Fiat 500', brand: 'Fiat',
    year: 2021, mileage: 20000, price: 10990, fuel: 'Híbrido-Gasolina', image, images: [image, side],
    url: 'https://www.samucar.pt/viaturas/fiat-500-123456' };
  const rows = [...rawAudit.items, row('ID8Qpetro', originalAutoValor, 'Gasolina', '9000.00 EUR')];
  const blob = memoryBlob();
  let saved = { items: [hybrid] };
  const source = createWhatsAppCatalogFeed({ storage: blob.storage,
    stockSource: { feed: async () => ({ csv: stockFeedCsv(rows) }) }, samucar: { latest: async () => saved } });
  const pinned = await source.snapshot(rows);
  assert.deepEqual(pinned.items.map(i => i.id), ['ID8Q12345', hybrid.id, 'ID8Q54321']);
  const squareSide = whatsappPhotoUrl(hybrid.id, side);
  assert.deepEqual(pinned.expectedAdditionalImages[hybrid.id], [squareSide]);
  assert.equal(pinned.items[1].price, '10990.00 EUR');
  const original = await source.xml('latest');
  assert.deepEqual([...original.matchAll(/<g:product_type>([^<]+)</g)].map(match => match[1]), ['Elétricos', 'Híbridos', 'Híbridos']);
  assert.ok(original.includes(`<additional_image_link>${squareSide.replaceAll('&', '&amp;')}</additional_image_link>`));
  assert.equal(await source.xml(pinned.feedHash), original);
  const handler = createStockFeedHandler({ whatsappSource: source });
  async function serve(url) {
    const res = { setHeader() {}, status(code) { this.code = code; return this; },
      send(body) { this.body = body; }, json(body) { this.body = body; } };
    await handler({ method: 'GET', query: Object.fromEntries(new URL(url).searchParams) }, res);
    return res;
  }
  assert.equal((await serve(pinned.feedUrl)).body, original);
  saved = { items: [] };
  assert.notEqual(await source.xml('latest'), original);
  saved = null;
  await assert.rejects(source.xml('latest'), { code: 'samucar_snapshot_unavailable' });
  assert.equal((await serve(pinned.feedUrl)).body, original);
  assert.equal(blob.calls.filter(c => c.method === 'put').length, 1);
});

test('o feed latest nunca recupera capas modificadas anteriormente', async () => {
  const requested = [];
  const raw = { async feed(id) { requested.push('raw:' + id); return { csv: 'raw:' + id }; } };
  const historical = { async feed(id) { requested.push('historical:' + id); return { csv: 'historical:' + id }; } };
  const feed = createPublicCatalogFeed({ stockSource: raw, catalogSource: historical });
  assert.deepEqual(await feed.feed('latest'), { csv: 'raw:latest' });
  assert.deepEqual(requested, ['raw:latest']);
  assert.deepEqual(await feed.feed('a'.repeat(64)), { csv: 'historical:' + 'a'.repeat(64) });
});
