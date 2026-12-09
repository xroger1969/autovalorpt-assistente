import test from 'node:test';
import assert from 'node:assert/strict';
import { createManualStoryCatalogue } from '../lib/manual-story-catalogue.js';
import { catalogueVehicles } from '../lib/catalogue-app-feed.js';
import { stockFeedRow, stockFeedCsv } from '../lib/stock-source.js';
import { instagramVideoDetails } from '../lib/instagram-video.js';
import { validInstagramImageSource } from '../lib/instagram-image.js';
import { memoryBlob } from './helpers/memory-blob.mjs';

const electric = { id: 'ID8Qelectric', title: 'Renault ZOE', brand: 'Renault', fuel: 'Elétrico', price: '16990.00 EUR',
  year: 2020, mileage: 60000, link: 'https://www.standvirtual.com/carros/anuncio/renault-ID8Qelectric.html',
  image: 'https://ireland.apollo.olxcdn.com/v1/files/electric/image' };
const hybrid = { id: 'SAM' + 'b'.repeat(32), title: 'Toyota Corolla', brand: 'Toyota', fuel: 'Híbrido-Gasolina', year: 2022,
  mileage: 34000, price: 21990, image: 'https://www.samucar.pt/api/images/migrated/123456/0.jpg',
  images: ['https://www.samucar.pt/api/images/migrated/123456/0.jpg'], url: 'https://www.samucar.pt/viaturas/toyota-corolla-bbbbbb' };
const duplicate = { ...electric, id: 'ID8Qduplicate', title: hybrid.title, brand: hybrid.brand, fuel: hybrid.fuel, year: hybrid.year,
  mileage: hybrid.mileage, price: '21990.00 EUR', link: 'https://www.standvirtual.com/carros/anuncio/toyota-ID8Qduplicate.html' };

test('manual video catalogue shares iOS/WhatsApp selection and electric-first ordering', async () => {
  const rows = [stockFeedRow(duplicate), stockFeedRow(electric)];
  const other = { ...hybrid, id: 'SAM' + 'c'.repeat(32), title: 'Toyota Yaris', url: 'https://www.samucar.pt/viaturas/toyota-yaris-cccccc' };
  const hybrids = [hybrid, other];
  const source = { feed: async key => { assert.equal(key, 'latest'); return { csv: stockFeedCsv(rows), count: rows.length }; } };
  const options = { env: { VERCEL_ENV: 'production' }, storage: memoryBlob().storage, source };
  const load = createManualStoryCatalogue({ ...options, samucar: { latest: async () => ({ items: hybrids }) } });
  assert.deepEqual(await load(), catalogueVehicles(rows, hybrids));
  assert.deepEqual((await load()).map(item => item.id), [electric.id, duplicate.id, hybrid.id, other.id]);
  const missing = createManualStoryCatalogue({ ...options, samucar: { latest: async () => null } });
  await assert.rejects(missing(), { code: 'stock_not_synchronized' });
});

test('video renderer accepts only approved Samucar original image paths', () => {
  const row = { ...stockFeedRow({ ...hybrid, price: '21990.00 EUR', link: hybrid.url }), image_links: hybrid.images };
  assert.deepEqual(instagramVideoDetails(row).sources, hybrid.images);
  assert.equal(validInstagramImageSource(hybrid.image), true);
  assert.equal(validInstagramImageSource(hybrid.image + '?url=https://example.com'), false);
  assert.equal(validInstagramImageSource('https://www.samucar.pt/api/other/123.jpg'), false);
  assert.equal(validInstagramImageSource('https://www.samucar.pt.evil.example/api/images/migrated/123456/0.jpg'), false);
});
