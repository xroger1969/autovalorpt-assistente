import test from 'node:test';
import assert from 'node:assert/strict';
import { createEletrigoSync } from '../lib/eletrigo-sync.js';

const time = '2026-12-04T10:15:00.000Z';
const secret = 'synthetic-server-to-server-secret-for-tests';
const image = 'https://ireland.apollo.olxcdn.com/v1/files/zoe/image';
const vehicle = { id: 'ID8Q1pLS', title: 'Renault Zoe', brand: 'Renault', year: 2020, mileage: 10000,
  price: 12990, fuel: 'Elétrico', image, images: [image], url: 'https://www.standvirtual.com/carros/anuncio/zoe-ID8Q1pLS.html' };
const snapshot = { ok: true, revision: 'a'.repeat(64), updatedAt: time, total: 1, items: [vehicle] };
const receipt = { ok: true, status: 'synchronized', count: 1, sourceRevision: snapshot.revision,
  sourceUpdatedAt: time, checkedAt: time, removedCount: 1 };
const visible = { updatedAt: time, vehicles: [{ id: vehicle.id, title: vehicle.title, make: vehicle.brand,
  year: vehicle.year, km: vehicle.mileage, price: vehicle.price, fuelLabel: vehicle.fuel, fuelGroup: 'electric', photos: ['/media/viaturas/'+vehicle.id+'/0123456789abcdef.webp'] }] };
const json = value => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
function fixture() {
  const calls = []; const data = { receipt, visible };
  const sync = createEletrigoSync({ env: { AUTOVALOR_SYNC_SECRET: secret }, now: () => Date.parse(time),
    fetchImpl: async (url, init) => { calls.push({ url, init }); return json(init.method === 'POST' ? data.receipt : data.visible); } });
  return { calls, data, sync };
}

test('only the fixed portal receives the credential and verified source identity, followed by a public data comparison', async () => {
  const f = fixture(); const result = await f.sync(snapshot);
  assert.equal(result.status, 'synced'); assert.equal(result.confirmed, true); assert.equal(result.removedCount, 1);
  assert.equal(result.electricFirst, true);
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[0].url, 'https://eletrigo.pt/api/sincronizar');
  assert.equal(f.calls[0].init.headers.Authorization, `Bearer ${secret}`);
  assert.equal(f.calls[0].init.redirect, 'error'); assert.equal(f.calls[0].init.cache, 'no-store');
  assert.deepEqual(JSON.parse(f.calls[0].init.body), { sourceUpdatedAt: time, sourceRevision: snapshot.revision });
  assert.match(f.calls[1].url, /^https:\/\/eletrigo\.pt\/api\/catalogo\?syncRevision=/);
  assert.equal(f.calls[1].init.headers.Authorization, undefined);
  assert.equal(JSON.stringify(result).includes(secret), false);
});

test('an accepted import alone is never confirmation when the public list still contains the withdrawn car', async () => {
  const f = fixture();
  f.data.visible = { ...visible, vehicles: [...visible.vehicles, { ...visible.vehicles[0], id: 'ID8extra1' }] };
  const result = await f.sync(snapshot);
  assert.equal(result.status, 'unverified'); assert.equal(result.confirmed, false);
  assert.equal(result.reason, 'site_sync_verification_failed');
});

test('matching IDs alone cannot mask stale price data or an incomplete catalogue', async () => {
  for (const bad of [
    { ...visible, vehicles: [{ ...visible.vehicles[0], price: 99999 }] },
    { ...visible, partial: true },
    { ...visible, vehicles: [{ id: vehicle.id }] },
  ]) {
    const f = fixture(); f.data.visible = bad;
    assert.equal((await f.sync(snapshot)).confirmed, false);
  }
});

test('a stale or incomplete acknowledgement cannot claim the submitted source revision was imported', async () => {
  for (const bad of [
    { ...receipt, sourceRevision: 'b'.repeat(64) }, { ...receipt, sourceUpdatedAt: '2026-12-04T08:00:00Z' },
    { ...receipt, count: 2 }, { ok: true },
  ]) {
    const f = fixture(); f.data.receipt = bad;
    await assert.rejects(f.sync(snapshot), { code: 'site_sync_unverified' });
    assert.equal(f.calls.length, 1);
  }
});

test('missing configuration and malformed app data never make a remote request', async () => {
  let requests = 0;
  const fetchImpl = async () => { requests++; return json(receipt); };
  await assert.rejects(createEletrigoSync({ env: {}, fetchImpl })(snapshot), { code: 'site_sync_not_configured' });
  const sync = createEletrigoSync({ env: { AUTOVALOR_SYNC_SECRET: secret }, fetchImpl });
  await assert.rejects(sync({ ...snapshot, items: [{ id: vehicle.id }] }));
  assert.equal(requests, 0);
});

test('invalid, oversized or non-JSON upstream responses remain unconfirmed without leaking provider text', async () => {
  for (const response of [
    new Response('private provider error', { status: 500 }),
    new Response('private provider error', { headers: { 'Content-Type': 'text/html' } }),
    new Response('x'.repeat(65537), { headers: { 'Content-Type': 'application/json' } }),
    new Response('{invalid', { headers: { 'Content-Type': 'application/json' } }),
  ]) {
    const sync = createEletrigoSync({ env: { AUTOVALOR_SYNC_SECRET: secret }, fetchImpl: async () => response });
    await assert.rejects(sync(snapshot), error => /^site_sync_(unavailable|invalid_response)$/.test(error.code) && !error.message.includes('private provider error'));
  }
});

test('successful receipt cannot turn a photo-less listing into confirmed synchronization',async()=>{
 const f=fixture();f.data.visible={...visible,vehicles:[{...visible.vehicles[0],photos:[]}]};
 const result=await f.sync(snapshot);
 assert.equal(result.confirmed,false);assert.equal(result.status,'unverified');assert.equal(result.reason,'photos_pending');assert.equal(result.noPhotoCount,1);
});

test('new private gallery review is reported separately from successful stock reconciliation',async()=>{
 const f=fixture();f.data.receipt={...receipt,photoReview:{pending:10,prepared:5,failed:1}};
 const result=await f.sync(snapshot);
 assert.equal(result.confirmed,false);assert.equal(result.reason,'photos_review_pending');assert.equal(result.photoReviewPending,10);assert.equal(result.photoReviewPrepared,5);assert.equal(result.photoReviewFailed,1);
 const good=fixture();good.data.receipt={...receipt,photoReview:{pending:0,prepared:0,failed:0}};assert.equal((await good.sync(snapshot)).confirmed,true);
 const invalid=fixture();invalid.data.receipt={...receipt,photoReview:{pending:0,prepared:3,failed:0}};await assert.rejects(invalid.sync(snapshot),{code:'site_sync_unverified'});
});

test('reconciles moderated receipt IDs against the same source and public set', async () => {
  const withdrawnId = 'ID8Qdrop1';
  const withdrawn = { ...vehicle, id: withdrawnId, url: vehicle.url.replace(vehicle.id,withdrawnId) };
  const twoCars = { ...snapshot, total: 2, items: [vehicle,withdrawn] };
  const f = fixture(); f.data.receipt = { ...receipt, moderatedIds: [withdrawnId] };
  const result = await f.sync(twoCars);
  assert.equal(result.status,'synced'); assert.equal(result.count,1); assert.equal(result.moderatedCount,1);
  assert.equal(f.calls.length,2);
  for (const moderatedIds of [[],[withdrawnId,withdrawnId],['ID8Qwrong'],null]) {
    const invalid=fixture(); invalid.data.receipt={...receipt,moderatedIds};
    await assert.rejects(invalid.sync(twoCars), {code:'site_sync_unverified'});
  }
  for (const published of [
    { ...visible, vehicles: [{...visible.vehicles[0],id:withdrawnId}] }, { ...visible, vehicles: [] },
    { ...visible, updatedAt: '2026-12-04T10:14:00.000Z' },
    { ...visible, vehicles: [...visible.vehicles, {...visible.vehicles[0],id:withdrawnId}] },
  ]) {
    const conflict=fixture(); conflict.data.receipt=f.data.receipt; conflict.data.visible=published;
    assert.equal((await conflict.sync(twoCars)).confirmed,false);
  }
});
