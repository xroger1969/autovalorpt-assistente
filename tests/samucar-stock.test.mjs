import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSamucarStock, parseSamucarHybrids, readSamucarHybrids, validateSamucarHybrids } from '../lib/samucar-stock.js';

const ORIGIN = 'https://www.samucar.pt';
const firstPhoto = '/api/images/2026/bcc177bb-6697-4714-86d7-bda2e1aff839.jpg';
const secondPhoto = '/api/images/migrated/421045219/2.jpg';

function vehicle(sequence, overrides = {}) {
  const suffix = String(sequence).padStart(6, '0');
  return {
    id: `c676b482-4968-4227-8fd2-693afd${suffix}`,
    slug: `mercedes-classe-c-c300d-${suffix}`,
    brand: 'Mercedes', model: 'Classe C', version: 'C300d', price: 33_990,
    year: 2021, kms: 64_000, fuel: 'Híbrido-Diesel', photos: [firstPhoto, secondPhoto],
    active: true, status: 'available', ...overrides,
  };
}

function chunk(value) {
  return `<script>self.__next_f.push(${JSON.stringify([1, value])})</script>`;
}

function page(vehicles, { count = vehicles.filter(item => item.active).length, duplicate = false } = {}) {
  const row = `28:${JSON.stringify(['$', '$L26', null, { vehicles }])}\n`;
  const split = Math.floor(row.length / 2);
  return `<html><section class="stock" id="stock"><strong>${count}</strong> viaturas encontradas</section>` +
    `<script>(self.__next_f=self.__next_f||[]).push([0])</script>${chunk(row.slice(0, split))}` +
    `${chunk(row.slice(split))}${duplicate ? chunk(row) : ''}</html>`;
}

test('Samucar uses complete flight data and keeps only available hybrids with original galleries', () => {
  const data = parseSamucarHybrids(page([
    vehicle(1),
    vehicle(2, { fuel: 'Híbrido-Gasolina', id: '421045219', slug: 'porsche-cayenne-s-e-hybrid-045219' }),
    vehicle(3, { status: 'reserved' }),
    vehicle(4, { status: 'sold' }),
    vehicle(5, { active: false }),
    vehicle(6, { fuel: 'Gasolina' }),
  ]), 2026);
  assert.equal(data.length, 2);
  assert.deepEqual(data[0], {
    id: 'SAMc676b482496842278fd2693afd000001', title: 'Mercedes Classe C C300d', brand: 'Mercedes',
    year: 2021, mileage: 64_000, price: 33_990, fuel: 'Híbrido-Diesel',
    image: `${ORIGIN}${firstPhoto}`, images: [`${ORIGIN}${firstPhoto}`, `${ORIGIN}${secondPhoto}`],
    url: `${ORIGIN}/viaturas/mercedes-classe-c-c300d-000001`,
  });
  assert.equal(data[1].fuel, 'Híbrido-Gasolina');
  assert.equal(data[1].id, 'SAM00000000000000000000000421045219');
  assert.equal(validateSamucarHybrids(data, 2026), true);
});

test('Samucar only accepts an empty hybrid list from a verified complete stock page', () => {
  assert.deepEqual(parseSamucarHybrids(page([])), []);
  assert.deepEqual(parseSamucarHybrids(page([vehicle(1, { fuel: 'Elétrico' })])), []);
  assert.throws(() => parseSamucarHybrids(page([vehicle(1)], { count: 2 })), { code: 'samucar_stock_incomplete_inventory' });
  assert.throws(() => parseSamucarHybrids(page([], { duplicate: true })), { code: 'samucar_stock_schema_changed' });
  assert.throws(() => parseSamucarHybrids('<html><strong>0</strong> viaturas encontradas</html>'), { code: 'samucar_stock_schema_changed' });
  assert.throws(() => parseSamucarHybrids(page([vehicle(1), vehicle(1)])), { code: 'samucar_stock_invalid_vehicle' });
});

test('Samucar reuses its authorised stock response for explicit technical facts without copying commercial text', () => {
  const [item] = parseSamucarHybrids(page([vehicle(1, { description:
    'Bateria útil: 13,6 kWh. Autonomia WLTP combinada: até 54 km. Financiamento disponível.' })]), 2026);
  assert.equal(item.batteryKwh, 13.6);
  assert.equal(item.batteryCapacityType, 'usable');
  assert.equal(item.rangeKm, 54);
  assert.equal(item.rangeStandard, 'WLTP');
  assert.equal(item.technicalSource, item.url);
  assert.equal(item.description, undefined);
  assert.equal(validateSamucarHybrids([item], 2026), true);
  assert.equal(validateSamucarHybrids([{ ...item, technicalSource: 'https://unrelated.test/' }], 2026), false);
  assert.equal(validateSamucarHybrids([{ ...item, batteryKwh: '13.6' }], 2026), false);
});

test('Samucar refuses redirected, rewritten and malformed image or advert links', () => {
  for (const photo of [
    '//samucar.pt/api/images/migrated/123/1.jpg', `${ORIGIN}.unrelated.test${firstPhoto}`,
    `${firstPhoto}?size=500`, '/api/images/migrated/123/../1.jpg',
  ]) {
    assert.throws(() => parseSamucarHybrids(page([vehicle(1, { photos: [photo] })])), { code: 'samucar_stock_invalid_vehicle' });
  }
  assert.throws(() => parseSamucarHybrids(page([vehicle(1, { slug: 'mercedes-different-ad-000007' })])), { code: 'samucar_stock_invalid_vehicle' });
  const [item] = parseSamucarHybrids(page([vehicle(1)]));
  assert.equal(validateSamucarHybrids([{ ...item, images: [item.image, item.image] }]), false);
  assert.equal(validateSamucarHybrids([{ ...item, extraField: 'not public' }]), false);
  assert.equal(validateSamucarHybrids([{ ...item, url: item.url.replace('/viaturas/', '/other/') }]), false);
});

test('Samucar makes a single bounded HTML request to its fixed stock page', async () => {
  const calls = [];
  const response = () => new Response(page([vehicle(1)]), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  const items = await readSamucarHybrids({ fetchImpl(url, options) { calls.push({ url, options }); return response(); } });
  assert.equal(items.length, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${ORIGIN}/`);
  assert.equal(calls[0].options.redirect, 'error');
  assert.equal(calls[0].options.headers.Accept, 'text/html');
  assert.ok(calls[0].options.signal instanceof AbortSignal);
  await assert.rejects(readSamucarHybrids({ fetchImpl: response, maxInventoryBytes: 32 }), { code: 'samucar_stock_too_large' });
  await assert.rejects(readSamucarHybrids({ fetchImpl: () => new Response('Unavailable', { status: 403 }) }), { code: 'samucar_stock_unavailable' });
  await assert.rejects(readSamucarHybrids({ fetchImpl() { throw new DOMException('timed out', 'TimeoutError'); } }), { code: 'samucar_stock_timeout' });
});

test('available EVs enter private intake with their own ID and exact gallery', () => {
  const fixtures = [vehicle(1,{fuel:'Elétrico'}),vehicle(2),vehicle(3,{fuel:'Elétrico',status:'sold'}),
    vehicle(4,{fuel:'Elétrico',status:'reserved'}),vehicle(5,{fuel:'Elétrico',active:false})];
  const items = parseSamucarStock(page(fixtures));
  assert.deepEqual(items.map(row => row.fuel), ['Elétrico','Híbrido-Diesel']);
  assert.deepEqual(items[0].images,[ORIGIN+firstPhoto,ORIGIN+secondPhoto]);
  assert.deepEqual(parseSamucarHybrids(page(fixtures)),[items[1]]);
});
