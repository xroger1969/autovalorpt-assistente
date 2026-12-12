import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogMonitoring, withCatalogMonitoring } from '../lib/catalog-monitoring.js';

const secret = 'test-cron-secret-never-return-this-value';
const env = { VERCEL_ENV: 'production', CRON_SECRET: secret };
const now = Date.parse('2026-12-12T12:07:42.000Z');
const waiting = { checkedAt: '2026-12-12T12:02:01.000Z', catalogConfirmed: false,
  pendingReviewIds: ['ID8Q1uYP'], rejectedIds: [] };

test('automatic monitoring is active only with a configured production scheduler', () => {
  for (const [configuration, active] of [
    [env, true],
    [{ VERCEL_ENV: 'production' }, false],
    [{ VERCEL_ENV: 'production', CRON_SECRET: 'too-short' }, false],
    [{ VERCEL_ENV: 'preview', CRON_SECRET: secret }, false],
    [{ VERCEL_ENV: 'development', CRON_SECRET: secret }, false],
    [{ CRON_SECRET: secret }, false],
  ]) {
    const result = catalogMonitoring(waiting, { env: configuration, now });
    assert.equal(result.active, active);
    assert.equal(result.independentOfBrowser, true);
    assert.equal(result.mode, 'automatic');
    assert.equal(result.cadenceMinutes, 15);
    assert.equal(result.lastCheckedAt, waiting.checkedAt);
    assert.equal(result.nextCheckAt, active ? '2026-12-12T12:15:00.000Z' : null);
    assert.doesNotMatch(JSON.stringify(result), /test-cron-secret|too-short|CRON_SECRET|VERCEL_ENV/);
  }
});

test('the next check is the next quarter-hour opportunity, including exact boundaries and midnight', () => {
  for (const [current, expected] of [
    ['2026-12-12T12:14:59.999Z', '2026-12-12T12:15:00.000Z'],
    ['2026-12-12T12:15:00.000Z', '2026-12-12T12:30:00.000Z'],
    ['2026-12-12T23:59:59.999Z', '2026-12-13T00:00:00.000Z'],
  ]) assert.equal(catalogMonitoring(waiting, { env, now: Date.parse(current) }).nextCheckAt, expected);

  const confirmed = catalogMonitoring({ ...waiting, catalogConfirmed: true, pendingReviewIds: [] }, { env, now });
  assert.equal(confirmed.active, true, 'the scheduler remains configured after approval');
  assert.equal(confirmed.nextCheckAt, null, 'a completed review does not promise another pending-review check');
});

test('only rejection or authorization failures require user action; unknown review data continues automatically', () => {
  for (const status of ['pending', 'no_review', 'outdated', 'unverified']) {
    const report = { ...waiting, reviewDetails: [{ id: 'ID8Q1uYP', status, reason: 'missing_status_field' }] };
    const monitoring = catalogMonitoring(report, { env, now });
    assert.equal(monitoring.actionRequired, false, status);
    assert.equal(monitoring.nextCheckAt, '2026-12-12T12:15:00.000Z');
  }
  for (const report of [
    { ...waiting, rejectedIds: ['ID8Q1uYP'] },
    { ...waiting, permissionRequired: true },
    { ...waiting, status: 'authorization_required' },
  ]) assert.equal(catalogMonitoring(report, { env, now }).actionRequired, true);
});

test('status and direct results expose the same safe monitoring summary without inventing a completed check', () => {
  const direct = withCatalogMonitoring(waiting, { env, now });
  const status = withCatalogMonitoring({ connected: true, lastResult: waiting }, { env, now });
  assert.deepEqual(status.monitoring, direct.monitoring);
  assert.deepEqual(status.lastResult.monitoring, direct.monitoring);
  assert.equal(waiting.monitoring, undefined, 'adding the summary does not mutate the saved result');
  assert.equal(status.lastResult.checkedAt, waiting.checkedAt);
  assert.doesNotMatch(JSON.stringify(status), new RegExp(secret));

  const neverChecked = withCatalogMonitoring({ connected: true, lastResult: null }, { env, now });
  assert.equal(neverChecked.lastResult, null);
  assert.equal(neverChecked.monitoring.lastCheckedAt, null);
  assert.equal(neverChecked.monitoring.actionRequired, false);
  assert.equal(catalogMonitoring({ checkedAt: 'not-a-date' }, { env, now }).lastCheckedAt, null);
  assert.equal(catalogMonitoring({ checkedAt: '2026-12-12T13:02:01+01:00' }, { env, now }).lastCheckedAt,
    '2026-12-12T12:02:01.000Z');
  assert.equal(withCatalogMonitoring(null, { env, now }), null);
});
