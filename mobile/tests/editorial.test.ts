import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { mobileEdition } from '../../lib/mobile-editorial.js';

test('bundled edition follows the AutoValorPT editorial selection and preserves dates and sources', () => {
  const offline: typeof mobileEdition = JSON.parse(readFileSync(new URL('../assets/guias.json', import.meta.url), 'utf8'));
  assert.deepEqual(offline, mobileEdition, 'Update the offline edition with node mobile/scripts/refresh-guides.mjs');
  assert.equal(new Set(offline.map(item => item.id)).size, offline.length);
  assert.equal(new Set(offline.map(item => item.topic)).size, 7);
  for (const item of offline) {
    assert.equal(new URL(item.url).protocol, 'https:');
    assert.match(item.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(item.source && item.body && item.title);
  }
});
