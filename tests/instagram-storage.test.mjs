import test from 'node:test';
import assert from 'node:assert/strict';
import { BlobPreconditionFailedError } from '@vercel/blob';
import { readInstagramBlob, instagramStorageConflict } from '../lib/instagram-storage.js';

test('compressed download validator is bound to a matching strong storage version', async () => {
  const storage = {
    async get(path, options) {
      assert.equal(options.useCache, false);
      assert.equal(options.headers['Accept-Encoding'], 'identity');
      return { statusCode: 200, stream: new Response('{}').body, blob: { etag: 'W/"version1"' } };
    },
    async head() { return { etag: '"version1"' }; },
  };
  assert.equal((await readInstagramBlob(storage, 'state.json')).blob.etag, '"version1"');
});

test('a concurrent change discards the old body and rereads a coherent snapshot', async () => {
  let reads = 0, canceled = 0;
  const signals = [];
  const storage = {
    async get(path, options) {
      signals.push(options.abortSignal);
      if (++reads === 1) return { statusCode: 200, blob: { etag: 'W/"old"' },
        stream: { cancel: async () => { canceled++; } } };
      return { statusCode: 200, blob: { etag: 'W/"new"' }, stream: new Response('{"value":"new"}').body };
    },
    async head(path, options) { signals.push(options.abortSignal); return { etag: '"new"' }; },
  };
  const result = await readInstagramBlob(storage, 'state.json');
  assert.equal(result.blob.etag, '"new"');
  assert.deepEqual(await new Response(result.stream).json(), { value: 'new' });
  assert.equal(reads, 2);
  assert.equal(canceled, 1);
  assert.equal(new Set(signals).size, 1, 'all attempts share the original timeout');
});

test('persistent concurrent changes stop after three reads and never attach a newer version to an old snapshot', async () => {
  let canceled = 0, reads = 0;
  const storage = {
    async get() { reads++; return { statusCode: 200, blob: { etag: 'W/"old"' }, stream: { cancel: async () => { canceled++; } } }; },
    async head() { return { etag: '"new"' }; },
  };
  await assert.rejects(readInstagramBlob(storage, 'state.json'), { code: 'blob_read_version_changed' });
  assert.equal(reads, 3);
  assert.equal(canceled, 3);
});

test('metadata failures cancel the body and are not retried or replaced with a version conflict', async () => {
  let reads = 0, canceled = 0;
  const failure = new Error('metadata unavailable');
  const storage = {
    async get() { reads++; return { statusCode: 200, blob: { etag: '"version1"' }, stream: { cancel: async () => { canceled++; } } }; },
    async head() { throw failure; },
  };
  await assert.rejects(readInstagramBlob(storage, 'state.json'), error => error === failure);
  assert.equal(reads, 1);
  assert.equal(canceled, 1);
});

test('a missing or weak metadata version remains a hard failure', async () => {
  for (const etag of [undefined, 'W/"version1"']) {
    let reads = 0, canceled = 0;
    const storage = {
      async get() { reads++; return { statusCode: 200, blob: { etag: 'W/"version1"' }, stream: { cancel: async () => { canceled++; } } }; },
      async head() { return { etag }; },
    };
    await assert.rejects(readInstagramBlob(storage, 'state.json'), { code: 'blob_read_version_changed' });
    assert.equal(reads, 1);
    assert.equal(canceled, 1);
  }
});

test('missing blobs remain missing and do not trigger metadata reads', async () => {
  assert.equal(await readInstagramBlob({ get: async () => null, head: async () => { assert.fail(); } }, 'new.json'), null);
});

test('the real SDK precondition error is recognized despite its generic Error name', () => {
  const error = new BlobPreconditionFailedError();
  assert.equal(error.name, 'Error');
  assert.equal(instagramStorageConflict(error), true);
  assert.equal(instagramStorageConflict(new Error('unrelated failure')), false);
});
