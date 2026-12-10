import test from 'node:test';
import assert from 'node:assert/strict';
import { APP_CATALOGUE_URL, SITE_CATALOGUE_URL, createChannelSyncHandler, inspectChannelSync } from '../lib/channel-sync-handler.js';
import stockRoute from '../api/stock.js';

const checkedAt = '2026-12-04T07:40:00.000Z';
const now = () => Date.parse(checkedAt);
const updatedAt = '2026-12-04T07:33:00.000Z';
const car = (id = 'ID8Qapp01', overrides = {}) => ({
  id, title: 'Renault Zoe Intens 50', brand: 'Renault', year: 2020, mileage: 150870,
  price: 12990, fuel: 'Elétrico', image: `https://ireland.apollo.olxcdn.com/v1/files/${id}/image`,
  url: `https://www.standvirtual.com/carros/anuncio/renault-zoe-${id}.html`, ...overrides,
});
const appPayload = (items = [car()], overrides = {}) => ({ ok: true, updatedAt, revision: 'a'.repeat(64), total: items.length, items, ...overrides });
const siteCar = (item = car(), overrides = {}) => ({
  id: item.id, title: item.title, make: item.brand, year: item.year, km: item.mileage,
  price: item.price, fuelLabel: item.fuel, fuelGroup: 'electric', photos: ['/media/viaturas/'+item.id+'/0123456789abcdef.webp'], ...overrides,
});
const sitePayload = (vehicles = [siteCar()], overrides = {}) => ({ vehicles, updatedAt: '2026-12-03T10:40:00.000Z', ...overrides });
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
function fixture(app = appPayload(), site = sitePayload()) {
  const calls = [];
  return { calls, now, fetchImpl: async (url, options) => {
    calls.push({ url, options });
    const data = url === APP_CATALOGUE_URL ? app : url === SITE_CATALOGUE_URL ? site : null;
    assert.ok(data, 'only configured public destinations may be read');
    if (data instanceof Error) throw data;
    return data instanceof Response ? data : json(data);
  } };
}
function response() {
  return { headers: {}, setHeader(key, value) { this.headers[key] = value; },
    status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
}

test('real public catalogue contracts compare identities and fields without claiming device or photo confirmation', async () => {
  const options = fixture();
  const result = await inspectChannelSync(options);
  assert.equal(result.app.status, 'available');
  assert.equal(result.app.total, 1);
  assert.equal(result.app.electric, 1);
  assert.equal(result.app.hybrid, 0);
  assert.equal(result.app.updatedAt, updatedAt);
  assert.equal(result.app.checkedAt, checkedAt);
  assert.equal(result.app.deviceConfirmed, false);
  assert.equal(result.app.electricFirst, true);
  assert.equal(result.site.status, 'synced');
  assert.equal(result.site.matchedCount, 1);
  assert.equal(result.site.updatedAt, '2026-12-03T10:40:00.000Z');
  assert.equal(result.site.photosCompared, false);
  assert.equal(result.site.electricFirst, true);
  assert.equal(options.calls.length, 2);
  assert.ok(options.calls.every(({ options }) => options.method === 'GET' && options.redirect === 'error' && !options.headers.Cookie && !options.headers.Authorization));
  assert.doesNotMatch(JSON.stringify(result), /ireland\.apollo|sourceImage|contact|Renault/);
});

test('ordering is checked on the actual sequence independently of matching stock and source account', async () => {
  const electric = car();
  const hybrid = car('ID8Qhybr1', { fuel: 'Híbrido Plug-in Gasolina', price: 9990 });
  const publishedElectric = siteCar(electric);
  const publishedHybrid = siteCar(hybrid, { fuelGroup: 'hybrid' });
  for (const [source, published, appOrder, siteOrder] of [
    [[electric, hybrid], [publishedHybrid, publishedElectric], true, false],
    [[hybrid, electric], [publishedElectric, publishedHybrid], false, true],
  ]) {
    const result = await inspectChannelSync(fixture(appPayload(source), sitePayload(published)));
    assert.equal(result.site.status, 'synced', 'stock equality and order are separate evidence');
    assert.equal(result.site.matchedCount, 2);
    assert.equal(result.app.electricFirst, appOrder);
    assert.equal(result.site.electricFirst, siteOrder);
    assert.equal(result.app.deviceConfirmed, false);
  }
});

test('equal totals cannot hide a missing car, an extra car or a changed price', async () => {
  const cars = [car(), car('ID8Qapp02'), car('ID8Qapp03')];
  const published = [siteCar(cars[0]), siteCar(cars[1], { price: 11990 }), siteCar(car('ID8Qextra'))];
  const result = await inspectChannelSync(fixture(appPayload(cars), sitePayload(published)));
  assert.equal(result.site.status, 'mismatch');
  assert.equal(result.site.sourceCount, 3);
  assert.equal(result.site.actualCount, 3);
  assert.equal(result.site.missingCount, 1);
  assert.equal(result.site.extraCount, 1);
  assert.equal(result.site.changedCount, 1);
  assert.equal(result.site.matchedCount, 1);
  assert.equal(result.app.status, 'available');
});

test('independent marketplace ads and authorised photo exclusions do not create false stock discrepancies', async () => {
  const result = await inspectChannelSync(fixture(appPayload(), sitePayload([
    siteCar(car(), { photos: ['/media/viaturas/'+car().id+'/0123456789abcdef.webp'] }),
    { id: 'ad_12345678-1234-1234-1234-123456789012', sellerName: 'Outro stand' },
  ])));
  assert.equal(result.site.status, 'synced');
  assert.equal(result.site.actualCount, 1);
  assert.equal(result.site.extraCount, 0);
  assert.equal(result.site.photosCompared, false);
  assert.equal(result.site.electricFirst, null, 'an independent advert without reliable fuel cannot imply a globally ordered portal');
});

test('the site ordering check includes independent sellers even though stock matching is AutoValor-only', async () => {
  const independent = { id: 'ad_12345678-1234-1234-1234-123456789012', fuelGroup: 'hybrid', fuelLabel: 'Híbrido Plug-in' };
  const result = await inspectChannelSync(fixture(appPayload(), sitePayload([independent, siteCar()])));
  assert.equal(result.site.status, 'synced');
  assert.equal(result.site.actualCount, 1);
  assert.equal(result.site.matchedCount, 1);
  assert.equal(result.site.electricFirst, false);
  const sorted = await inspectChannelSync(fixture(appPayload(), sitePayload([siteCar(), independent])));
  assert.equal(sorted.site.electricFirst, true);
});

test('partial, malformed and duplicate site responses never count as a verified sync', async () => {
  const partial = await inspectChannelSync(fixture(appPayload(), sitePayload(undefined, { partial: true })));
  assert.equal(partial.site.status, 'unverified');
  assert.equal(partial.site.reason, 'partial_catalogue');
  assert.equal(partial.site.electricFirst, null);
  for (const payload of [sitePayload(undefined, { partial: 'true' }), sitePayload([siteCar(), siteCar()]),
    sitePayload([siteCar(car(), { price: '12990' })]), { vehicles: [] }]) {
    const result = await inspectChannelSync(fixture(appPayload(), payload));
    assert.equal(result.site.status, 'unavailable');
    assert.equal(result.site.actualCount, null);
    assert.equal(result.site.electricFirst, null);
    assert.equal(result.app.status, 'available');
  }
});

test('each failed destination remains independent and upstream errors stay private', async () => {
  const down = new Error('PRIVATE_ACCESS_TOKEN upstream diagnostic');
  const appDown = await inspectChannelSync(fixture(down));
  assert.equal(appDown.app.status, 'unavailable');
  assert.equal(appDown.app.total, null);
  assert.equal(appDown.app.electricFirst, null);
  assert.equal(appDown.site.status, 'unverified');
  assert.equal(appDown.site.actualCount, 1);
  assert.equal(appDown.site.missingCount, null);
  const siteDown = await inspectChannelSync(fixture(appPayload(), down));
  assert.equal(siteDown.app.status, 'available');
  assert.equal(siteDown.site.status, 'unavailable');
  assert.equal(siteDown.site.sourceCount, 1);
  assert.equal(siteDown.site.actualCount, null);
  assert.equal(siteDown.site.electricFirst, null);
  assert.doesNotMatch(JSON.stringify([appDown, siteDown]), /PRIVATE_ACCESS_TOKEN/);
});

test('old source data stays stale despite a successful comparison and a new check time', async () => {
  const result = await inspectChannelSync(fixture(appPayload(undefined, { updatedAt: '2026-12-02T07:00:00.000Z' })));
  assert.equal(result.app.status, 'stale');
  assert.equal(result.site.status, 'stale');
  assert.equal(result.site.matchedCount, 1);
  assert.equal(result.checkedAt, checkedAt);
  const invalid = await inspectChannelSync(fixture(appPayload(undefined, { updatedAt: '2099-12-04T07:33:00.000Z' })));
  assert.equal(invalid.app.status, 'unavailable');
  assert.equal(invalid.site.status, 'unverified');
});

test('invalid app snapshots, HTML errors and oversize responses do not turn into empty successful catalogues', async () => {
  for (const payload of [appPayload(undefined, { total: 0 }), appPayload([car(), car()]), appPayload(undefined, { revision: ['a'.repeat(64)] }),
    new Response('<html>Sign in</html>', { headers: { 'Content-Type': 'text/html' } }),
    new Response('{}', { headers: { 'Content-Type': 'application/json', 'Content-Length': String(9 * 1024 * 1024) } })]) {
    const result = await inspectChannelSync(fixture(payload));
    assert.equal(result.app.status, 'unavailable');
    assert.equal(result.app.total, null);
    assert.equal(result.site.status, 'unverified');
  }
});

test('dashboard endpoint requires an admin session, accepts only read-only status and never caches private results', async () => {
  const options = fixture();
  const handler = createChannelSyncHandler({ ...options, authorizeAdmin: req => req.admin === true });
  const call = async (overrides = {}) => {
    const res = response();
    await handler({ method: 'GET', query: { action: 'status' }, headers: { cookie: 'PRIVATE_COOKIE' }, admin: true, ...overrides }, res);
    return res;
  };
  assert.equal((await call({ admin: false })).code, 401);
  assert.equal((await call({ method: 'POST' })).code, 405);
  assert.equal((await call({ query: { action: 'sync' } })).code, 400);
  assert.equal(options.calls.length, 0);
  const good = await call();
  assert.equal(good.code, 200);
  assert.equal(good.body.site.status, 'synced');
  assert.match(good.headers['Cache-Control'], /private.*no-store/);
  assert.equal(good.headers['CDN-Cache-Control'], 'no-store');
  assert.ok(options.calls.every(({ options }) => !JSON.stringify(options.headers).includes('PRIVATE_COOKIE')));
  const anonymous = response();
  await stockRoute({ method: 'GET', query: { integration: 'channel-sync', action: 'status' }, headers: {} }, anonymous);
  assert.equal(anonymous.code, 401);
});


test('matching data with missing galleries is a partial sync, not complete', async () => {
  const a=car('ID8Qapp01'), b=car('ID8Qapp02');
  const result=await inspectChannelSync(fixture(appPayload([a,b]),sitePayload([siteCar(a,{photos:[]}),siteCar(b)])));
  assert.equal(result.site.matchedCount,2);
  assert.equal(result.site.dataConfirmed,true);
  assert.equal(result.site.photoReferencesChecked,true);
  assert.equal(result.site.missingPhotoCount,1);
  assert.equal(result.site.unknownPhotoCount,0);
  assert.equal(result.site.status,'unverified');
  assert.equal(result.site.reason,'photos_pending');
});
test('unknown, foreign and duplicate photo references do not count as gallery confirmation', async () => {
  const a=car();
  for(const photos of [undefined,null,['/media/viaturas/ID8Qapp02/0123456789abcdef.webp'],['https://example.invalid/a.jpg'],['/media/viaturas/'+a.id+'/0123456789abcdef.webp','/media/viaturas/'+a.id+'/0123456789abcdef.webp']]){
    const result=await inspectChannelSync(fixture(appPayload([a]),sitePayload([siteCar(a,{photos})])));
    assert.equal(result.site.status,'unverified');
    assert.equal(result.site.unknownPhotoCount,1);
  }
});
test('an authorised shortened gallery does not falsely fail stock synchronization', async () => {
  const a=car();
  a.images=[a.image,'https://ireland.apollo.olxcdn.com/v1/files/additional/image'];
  const result=await inspectChannelSync(fixture(appPayload([a]),sitePayload([siteCar(a)])));
  assert.equal(result.site.status,'synced');
  assert.equal(result.site.shorterGalleryCount,1);
});
