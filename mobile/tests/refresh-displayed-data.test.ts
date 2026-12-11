import assert from 'node:assert/strict';
import test from 'node:test';
import { refreshDisplayedData } from '../src/refresh-displayed-data.ts';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

test('refresh waits for the account favorites after the catalogue has completed', async () => {
  const catalogue = deferred(), account = deferred();
  const calls: string[] = [];
  let complete = false, favorites = ['old-favorite'];
  const request = refreshDisplayedData(
    () => { calls.push('catalogue'); return catalogue.promise; },
    async () => { calls.push('account'); await account.promise; favorites = ['website-favorite']; },
  ).then(() => { complete = true; });
  await Promise.resolve();
  assert.deepEqual(calls, ['catalogue', 'account']);
  catalogue.resolve();
  await Promise.resolve();
  assert.equal(complete, false);
  assert.deepEqual(favorites, ['old-favorite']);
  account.resolve();
  await request;
  assert.equal(complete, true);
  assert.deepEqual(favorites, ['website-favorite']);
});

test('account or catalogue failures do not cancel the successful peer refresh', async () => {
  let accountUpdated = false, catalogueUpdated = false;
  await refreshDisplayedData(
    () => { throw new Error('Stock temporarily unavailable'); },
    async () => { accountUpdated = true; },
  );
  await refreshDisplayedData(
    async () => { catalogueUpdated = true; },
    async () => { throw new Error('Account expired'); },
  );
  assert.equal(accountUpdated, true);
  assert.equal(catalogueUpdated, true);
});

test('an unlinked or pending account refreshes only the public catalogue', async () => {
  let catalogueReads = 0;
  await refreshDisplayedData(async () => { catalogueReads += 1; });
  assert.equal(catalogueReads, 1);
});
