import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APP_STORE_ID, APP_STORE_LOOKUP, APP_STORE_URL, availableUpdate,
  compareVersions, fetchStoreRelease, parseStoreRelease,
} from '../src/app-store-update.ts';

const row = { trackId: APP_STORE_ID, bundleId: 'pt.autovalor.catalogo', kind: 'software',
  version: '1.2.0', minimumOsVersion: '16.4' };
const json = { resultCount: 1, results: [row] };
const release = parseStoreRelease(json)!;

test('compares public marketing versions numerically, not as text', () => {
  assert.equal(compareVersions('1.10.0', '1.9.9'), 1);
  assert.equal(compareVersions('1.2', '1.2.0'), 0);
  assert.equal(compareVersions('1.9.9', '2.0'), -1);
  assert.equal(compareVersions('1.2.0-beta.1', '1.2'), null);
  assert.equal(compareVersions('1.2.0 (18)', '1.2'), null);
});

test('parses only the matching public EletriGO listing', () => {
  assert.deepEqual(release, { version: '1.2.0', minimumOsVersion: '16.4' });
  assert.equal(parseStoreRelease({ resultCount: 0, results: [] }), null);
  assert.equal(parseStoreRelease({ resultCount: 1, results: [{ ...row, trackId: 1 }] }), null);
  assert.equal(parseStoreRelease({ resultCount: 1, results: [{ ...row, bundleId: 'other.app' }] }), null);
  assert.equal(parseStoreRelease({ resultCount: 1, results: [{ ...row, kind: 'mac-software' }] }), null);
  assert.equal(parseStoreRelease({ resultCount: 1, results: [{ ...row, minimumOsVersion: null }] }), null);
  assert.equal(parseStoreRelease({ resultCount: 1, results: [{ ...row, version: '../../../wrong' }] }), null);
});

test('only offers a newer version the installed iOS can run', () => {
  assert.equal(availableUpdate(release, '1.1.3', '16.4', null), '1.2.0');
  assert.equal(availableUpdate(release, '1.2.0', '18.0', null), null);
  assert.equal(availableUpdate(release, '1.3.0', '18.0', null), null);
  assert.equal(availableUpdate(release, '1.1.3', '16.3.9', null), null);
  assert.equal(availableUpdate(release, null, '16.4', null), null);
  assert.equal(availableUpdate(release, '1.1.3', null, null), null);
  assert.equal(availableUpdate(null, '1.1.3', '16.4', null), null);
});

test('remembers a dismissed version without suppressing a later update', () => {
  assert.equal(availableUpdate(release, '1.1.3', '16.4', '1.2.0'), null);
  assert.equal(availableUpdate(release, '1.1.3', '16.4', '1.1.4'), '1.2.0');
  assert.equal(availableUpdate(release, '1.1.3', '16.4', '1.3.0'), null);
});

test('lookup checks Portugal and the action goes to the fixed App Store product', async () => {
  const controller = new AbortController();
  const result = await fetchStoreRelease(controller.signal, async (url, opts) => {
    assert.equal(typeof url, 'string');
    assert.ok(String(url).startsWith(APP_STORE_LOOKUP + '&_t='));
    assert.equal(opts?.signal, controller.signal);
    assert.equal(opts?.credentials, 'omit');
    return Response.json(json);
  });
  assert.deepEqual(result, release);
  assert.equal(APP_STORE_URL, 'https://apps.apple.com/pt/app/eletrigo/id6839660385');
});

test('no alert on offline, unsuccessful, invalid or cancelled requests', async () => {
  const controller = new AbortController();
  assert.equal(await fetchStoreRelease(controller.signal, async () => { throw new Error('offline'); }), null);
  assert.equal(await fetchStoreRelease(controller.signal, async () => new Response('', { status: 429 })), null);
  assert.equal(await fetchStoreRelease(controller.signal, async () => new Response('invalid json')), null);
  assert.equal(await fetchStoreRelease(controller.signal, async () => {
    controller.abort();
    return Response.json(json);
  }), null);
});
