import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPrioritySyncChecks, verifyPrioritySyncDeployment } from '../scripts/validate-priority-sync-deployment.mjs';

const production = { VERCEL_ENV: 'production', META_CATALOG_SYNC_ENABLED: 'true' };
const checkedAt = '2026-12-11T18:35:00.000Z';
const now = () => Date.parse(checkedAt);
const readyCatalog = () => ({ status: 'catalog_matches', checkedAt, catalogDataConfirmed: true, catalogConfirmed: true,
  sourceCount: 28, expectedCount: 28, actualCount: 28, pendingReviewIds: [], notPublishedIds: [], rejectedIds: [],
  missingIds: [], extraIds: [], imageFailedIds: [], import: { pending: false, unverified: false, latest: null } });
const readySite = () => ({ checkedAt, site: { status: 'synced', sourceCount: 28, actualCount: 28,
  matchedCount: 28, missingCount: 0, extraCount: 0, changedCount: 0, noPhotoCount: 0 } });
const logger = () => {
  const entries = [];
  return { entries, log: { info: (event, text) => entries.push({ event, data: JSON.parse(text), text }) } };
};

test('deployment diagnosis skips previews and disabled Meta without loading services, accessing storage or fetching', async () => {
  for (const env of [{ ...production, VERCEL_ENV: 'preview' }, { ...production, META_CATALOG_SYNC_ENABLED: 'false' }, {}]) {
    let loaded = 0; let fetched = 0; const logs = logger();
    const result = await verifyPrioritySyncDeployment({ env, ...logs, createChecks: async () => { loaded++; throw Error('should not load'); },
      fetchImpl: async () => { fetched++; throw Error('should not fetch'); } });
    assert.equal(result.status, 'skipped'); assert.equal(loaded, 0); assert.equal(fetched, 0); assert.deepEqual(logs.entries, []);
  }
});

test('default production wiring passes source.audit to Meta.check and only reads the public site', async () => {
  const calls = []; const logs = logger(); let sourceOptions;
  const source = { audit: async () => { calls.push('audit'); return { valid: true }; },
    sync: () => { throw Error('source mutation'); }, prepare: () => { throw Error('photo preparation'); } };
  const result = await verifyPrioritySyncDeployment({ env: production, now, ...logs,
    createChecks: settings => createPrioritySyncChecks(settings, {
      blob: { get: async () => null, head: async () => ({}), put: async () => ({ etag: 'synthetic' }) },
      createPreparedCatalogSource: options => { sourceOptions = options; return source; },
      createMetaCatalog: options => {
        assert.equal(options.auditSource, source.audit); assert.equal(options.env, production); assert.equal(options.runBudgetMs, 90000);
        return { check: async () => { calls.push('check'); await options.auditSource(); return readyCatalog(); },
          run: () => { throw Error('Meta upload'); }, sync: () => { throw Error('Meta mutation'); } };
      },
      inspectChannelSync: async () => { calls.push('site'); return readySite(); },
    }) });
  assert.equal(result.status, 'confirmed');
  assert.deepEqual(calls, ['check', 'audit', 'site']);
  assert.equal(typeof sourceOptions.storage.get, 'function');
  assert.equal(logs.entries.length, 1); assert.equal(logs.entries[0].event, 'priority_sync_deployment_check');
  assert.equal(result.catalog.catalogDataConfirmed, true); assert.equal(result.catalog.pendingReviewCount, 0);
});

test('provider reports are summarized as bounded counts and safe import timestamps without IDs, arrays, URLs or token payloads', async () => {
  const logs = logger(); const secret = 'never-copy-provider-secret';
  const result = await verifyPrioritySyncDeployment({ env: production, now, ...logs, createChecks: async () => ({
    catalog: async () => ({ ...readyCatalog(), status: 'import_pending', catalogDataConfirmed: false, catalogConfirmed: false,
      sourceCount: 5001, expectedCount: -1, actualCount: '28', reason: `https://private.example/${secret}`,
      pendingReviewIds: [secret, 'ID8synthetic'], notPublishedIds: [], rejectedIds: new Array(5001).fill(secret),
      access_token: secret, imageFetchDetails: [{ id: secret, title: secret }],
      import: { pending: true, unverified: false, requestedId: secret,
        latest: { id: secret, status: 'processing', startedAt: '2026-12-11T18:01:00+00:00', completedAt: secret,
          persistedCount: 28, errorCount: 0, invalidCount: 0, url: `https://private.example/${secret}`, token: secret } } }),
    site: async () => ({ ...readySite(), url: secret, site: { ...readySite().site, noPhotoIds: [secret], unexpected: secret } }),
  }) });
  assert.equal(result.status, 'pending'); assert.equal(result.catalog.pendingReviewCount, 2);
  assert.equal(result.catalog.rejectedCount, null); assert.equal(result.catalog.sourceCount, null);
  assert.equal(result.catalog.expectedCount, null); assert.equal(result.catalog.actualCount, null);
  assert.equal(result.catalog.code, 'priority_sync_unavailable');
  assert.deepEqual(result.catalog.import, { pending: true, unverified: false,
    latest: { status: 'processing', startedAt: '2026-12-11T18:01:00.000Z', completedAt: null, persistedCount: 28, errorCount: 0, invalidCount: 0 } });
  const text = JSON.stringify(result);
  assert.equal(text.includes(secret), false); assert.equal(text.includes('https:'), false);
  assert.ok(text.length < 2000); assert.equal(logs.entries.length, 1);
  assert.equal(logs.entries[0].text.includes(secret), false);
});

test('failed or pending checks never reject the deployment and exception messages are not logged', async () => {
  const logs = logger();
  const result = await verifyPrioritySyncDeployment({ env: production, now, ...logs, createChecks: async () => ({
    catalog: async () => { throw Object.assign(new Error('secret graph URL and token'), { code: 'https://private.example/token' }); },
    site: async () => readySite(),
  }) });
  assert.equal(result.status, 'pending'); assert.equal(result.catalog.status, 'unavailable');
  assert.equal(result.catalog.code, 'priority_sync_unavailable'); assert.equal(result.site.status, 'synced');
  assert.equal(JSON.stringify(logs.entries).includes('secret'), false);
  const loadingFailure = await verifyPrioritySyncDeployment({ env: production, now, ...logger(),
    createChecks: async () => { throw new Error('module secret'); } });
  assert.equal(loadingFailure.status, 'unavailable');
});

test('one global deadline bounds loading and both checks even when a provider ignores its timeout', async () => {
  const logs = logger(); let settings;
  const started = Date.now();
  const result = await verifyPrioritySyncDeployment({ env: production, now, timeoutMs: 20, ...logs,
    createChecks: async options => { settings = options; return { catalog: () => new Promise(() => {}), site: async () => readySite() }; } });
  assert.ok(Date.now() - started < 1000);
  assert.equal(settings.signal.aborted, true);
  assert.equal(result.catalog.code, 'priority_sync_timeout'); assert.equal(result.site.status, 'synced');
  const loadTimeout = await verifyPrioritySyncDeployment({ env: production, now, timeoutMs: 20, ...logger(),
    createChecks: () => new Promise(() => {}) });
  assert.equal(loadTimeout.code, 'priority_sync_timeout');
});

test('shared deadline reaches fetch and private audit storage while remote mutations are blocked', async () => {
  let fetches = 0; const signals = []; const writes = [];
  const result = await verifyPrioritySyncDeployment({ env: production, now, timeoutMs: 90001, ...logger(),
    fetchImpl: async (_url, init) => { fetches++; signals.push(init.signal); return new Response('{}'); },
    createChecks: settings => {
      assert.equal(settings.timeoutMs, 90000);
      return createPrioritySyncChecks(settings, {
        blob: {
          get: async (_path, options) => { signals.push(options.abortSignal); return null; },
          head: async (_path, options) => { signals.push(options.abortSignal); return {}; },
          put: async (path, _text, options) => { signals.push(options.abortSignal); writes.push(path); return { etag: 'synthetic' }; },
        },
        createPreparedCatalogSource: options => ({ audit: async () => {
          await options.storage.get('audit.json'); await options.storage.head('audit.json');
          await options.storage.put('audit.json', '{}', { ifMatch: 'previous' });
          return { valid: true };
        } }),
        createMetaCatalog: options => ({ check: async () => {
          await options.auditSource();
          await options.fetchImpl('https://graph.example/read', { method: 'GET', signal: AbortSignal.timeout(1000) });
          await assert.rejects(options.fetchImpl('https://graph.example/uploads', { method: 'POST' }), { code: 'priority_sync_read_only' });
          return readyCatalog();
        } }),
        inspectChannelSync: async () => readySite(),
      });
    } });
  assert.equal(result.status, 'confirmed'); assert.equal(fetches, 1);
  assert.deepEqual(writes, ['audit.json']); assert.equal(signals.length, 4);
  assert.ok(signals.every(signal => signal instanceof AbortSignal && signal.aborted));
});

test('production build runs the bounded check after its existing validation steps', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.match(pkg.scripts['vercel-build'], /validate-editorial-deployment\.mjs.*reset-operations-20261207\.mjs && node scripts\/validate-priority-sync-deployment\.mjs$/);
});
