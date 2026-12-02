import test from 'node:test';
import assert from 'node:assert/strict';
import { createCataloguePriceNote } from '../lib/catalogue-price-note.js';

const peugeot = 'ID8Q1pSL';
const zoe = 'ID8Q1pLS';
const note = 'Ao preço anunciado acrescem 350 € de despesas administrativas, mais IVA sobre essas despesas.';
const upstream = (...items) => new Response(JSON.stringify({ vehicles: items }));
const invoke = async (handler, query, method = 'GET') => {
  const res = {
    headers: {},
    setHeader(key, value) { this.headers[key.toLowerCase()] = value; },
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; },
  };
  return handler({method, query}, res);
};

test('reuses one fixed-source lookup, returns only the published note for the requested ID', async () => {
  let reads = 0;
  const handler = createCataloguePriceNote({ fetchImpl: async (url, opts) => {
    reads++;
    assert.equal(url, 'https://eletrigo.pt/api/catalogo');
    assert.equal(opts.redirect, 'error');
    return upstream({id: peugeot, priceNote: note, internalField: 'ignored'}, {id: zoe});
  }});
  const [yes, no] = await Promise.all([
    invoke(handler, {id: peugeot, priceNote: 'fake'}),
    invoke(handler, {id: zoe}),
  ]);
  assert.equal(yes.code, 200);
  assert.equal(no.code, 200);
  assert.equal(yes.headers['access-control-allow-origin'], 'https://xroger1969.github.io');
  assert.equal(yes.headers['access-control-allow-credentials'], undefined);
  assert.deepEqual(yes.body, {id: peugeot, priceNote: note});
  assert.deepEqual(no.body, {id: zoe, priceNote: null});
  assert.equal(reads, 1);
});

test('missing or malformed selections never become a no-fee assertion', async () => {
  let reads = 0;
  const handler = createCataloguePriceNote({ fetchImpl: async () => { reads++; return upstream({id: zoe}); }});
  const invalid = await invoke(handler, {id: [peugeot, zoe]});
  const blocked = await invoke(handler, {id: peugeot}, 'POST');
  assert.equal(invalid.code, 404);
  assert.equal(blocked.code, 405);
  assert.equal(reads, 0);
  const missing = await invoke(handler, {id: peugeot});
  assert.equal(missing.code, 404);
  assert.equal(missing.headers['cache-control'], 'no-store');
});

test('after expiry an unavailable upstream does not serve a stale note or a false exemption', async () => {
  let now = 0;
  const handler = createCataloguePriceNote({
    fetchImpl: async () => now ? new Response('indisponível', { status: 503 }) : upstream({id: peugeot, priceNote: note}),
    now: () => now,
  });
  assert.equal((await invoke(handler, {id: peugeot})).code, 200);
  now = 121_000;
  const result = await invoke(handler, {id: peugeot});
  assert.equal(result.code, 503);
  assert.equal(result.headers['cache-control'], 'no-store');
  assert.deepEqual(result.body, {error: 'price_note_unavailable'});
});
