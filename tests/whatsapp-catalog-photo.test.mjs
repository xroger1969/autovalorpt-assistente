import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import stockRoute from '../api/stock.js';
import { createWhatsAppPhotoHandler } from '../lib/whatsapp-catalog-photo-handler.js';
import { whatsappPhotoUrl } from '../lib/whatsapp-catalog-photo-url.js';
import { stockEditPhotoUrl } from '../lib/stock-edit-photo-url.js';

const id = 'ID8Qphoto1';
const original = 'https://ireland.apollo.olxcdn.com/v1/files/test1/image';
const query = url => Object.fromEntries(new URL(url).searchParams);
async function request(handler, params, method = 'GET') {
  const res = { headers: {}, setHeader(key, value) { this.headers[key] = value; },
    status(code) { this.code = code; return this; }, end() { return this; }, send(bytes) { this.body = bytes; return this; } };
  await handler({ method, query: params }, res);
  return res;
}

test('horizontal, vertical, square and EXIF-rotated photos fill every corner using the centre of the original', async () => {
  const params = query(whatsappPhotoUrl(id, original));
  const vehicles = [{ id, images: [original] }];
  for (const [width, height, orientation] of [[160, 80, 1], [80, 160, 1], [80, 80, 1], [160, 80, 6]]) {
    // The central 80px square is red on top and blue below. Green outer strips must disappear.
    const svg = Buffer.from(`<svg width="${width}" height="${height}"><rect width="100%" height="100%" fill="lime"/>
      <g transform="translate(${(width - 80) / 2},${(height - 80) / 2})"><rect width="80" height="40" fill="red"/>
      <rect y="40" width="80" height="40" fill="blue"/></g></svg>`);
    const input = await sharp(svg).withMetadata({ orientation }).jpeg({ quality: 100 }).toBuffer();
    const handler = createWhatsAppPhotoHandler({ loadCatalogue: async () => ({ vehicles }), ownerEdits: { project: async () => ({ items: vehicles }) },
      fetchImpl: async (url, init) => { assert.equal(url, original); assert.equal(init.redirect, 'error');
        return new Response(input, { headers: { 'Content-Type': 'image/jpeg' } }); } });
    const result = await request(handler, params);
    assert.equal(result.code, 200);
    assert.equal(result.headers['Content-Type'], 'image/jpeg');
    assert.match(result.headers['Cache-Control'], /s-maxage=/);
    const { data, info } = await sharp(result.body).raw().toBuffer({ resolveWithObject: true });
    assert.deepEqual([info.width, info.height, info.channels], [1080, 1080, 3]);
    for (const [x, y] of [[10, 10], [1069, 10], [10, 1069], [1069, 1069]]) {
      const offset = (y * info.width + x) * 3;
      const red = orientation === 6 ? x > 540 : y < 540;
      assert.ok(data[offset + (red ? 0 : 2)] > 160 && data[offset + 1] < 40 && data[offset + (red ? 2 : 0)] < 40);
    }
    const head = await request(handler, params, 'HEAD');
    assert.equal(head.code, 200); assert.equal(head.body, undefined);
    assert.equal(head.headers['Content-Length'], String(result.body.length));
  }
});

test('the public route accepts only published photos of the requested vehicle and rechecks owner uploads', async () => {
  const upload = stockEditPhotoUrl(id, '7'.repeat(64));
  const vehicles = [{ id, images: [original, upload] }];
  const raw = await sharp({ create: { width: 20, height: 30, channels: 3, background: 'blue' } }).webp().toBuffer();
  let visible = true; let reads = 0;
  const handler = createWhatsAppPhotoHandler({ loadCatalogue: async () => ({ vehicles }), ownerEdits: {
    project: async () => ({ items: visible ? vehicles : [] }),
    image: async (current, vehicleId, hash, context) => {
      assert.equal(current, vehicles); assert.equal(vehicleId, id); assert.equal(hash, '7'.repeat(64));
      assert.ok(!context.admin); reads++; return raw;
    },
  }, fetchImpl: async () => { throw Error('unexpected network fetch'); } });
  const params = query(whatsappPhotoUrl(id, upload));
  const result = await request(handler, params);
  assert.equal(result.code, 200); assert.match(result.headers['Cache-Control'], /no-store/);
  assert.equal((await request(handler, { ...params, photo: '2'.repeat(64) })).code, 404);
  assert.equal((await request(handler, { ...params, id: 'ID8Qother' })).code, 404);
  visible = false;
  assert.equal((await request(handler, params)).code, 404); assert.equal(reads, 1);
  assert.equal((await request(stockRoute, { ...params, src: original })).code, 400);
  assert.equal((await request(stockRoute, { ...params, v: '2' })).code, 400);
  assert.equal((await request(stockRoute, params, 'POST')).code, 405);
});

test('a gallery photo can recover from one temporary origin failure without retrying permanent failures', async () => {
  const vehicles = [{ id, images: [original] }];
  const bytes = await sharp({ create: { width: 10, height: 10, channels: 3, background: 'blue' } }).jpeg().toBuffer();
  const success = () => new Response(bytes, { headers: { 'Content-Type': 'image/jpeg' } });
  const cases = [
    { first: () => new Response(null, { status: 503 }), calls: 2, code: 200 },
    { first: () => new Response(null, { status: 429, headers: { 'Retry-After': '0' } }), calls: 2, code: 200 },
    { first: () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } }); }, calls: 2, code: 200 },
    { first: () => new Response(null, { status: 503 }), again: () => new Response(null, { status: 503 }), calls: 2, code: 503 },
    { first: () => new Response(null, { status: 429, headers: { 'Retry-After': '90' } }), calls: 1, code: 503 },
    { first: () => new Response(null, { status: 404 }), calls: 1, code: 503 },
    { first: () => new Response('unavailable', { headers: { 'Content-Type': 'text/html' } }), calls: 1, code: 503 },
  ];
  for (const { first, again = success, calls, code } of cases) {
    let attempts = 0;
    const handler = createWhatsAppPhotoHandler({
      loadCatalogue: async () => ({ vehicles }), ownerEdits: { project: async () => ({ items: vehicles }) },
      fetchImpl: async () => ++attempts === 1 ? first() : again(),
    });
    const res = await request(handler, query(whatsappPhotoUrl(id, original)));
    assert.equal(res.code, code);
    assert.equal(attempts, calls);
    if (res.code === 200) assert.equal((await sharp(res.body).metadata()).width, 1080);
  }
});
