import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createHash } from 'node:crypto';

test('bundled edition preserves the full dated EletriGO article copy and its source links', () => {
  const offline = JSON.parse(readFileSync(new URL('../assets/guias.json', import.meta.url), 'utf8')) as Array<{
    id: string; topic: string; date: string; title: string; body: string; source: string; url: string;
    cachedAt: string; links: Array<{ title: string; url: string }>;
  }>;
  const report = JSON.parse(readFileSync(new URL('../docs/qa/editorial-offline-20261211.json', import.meta.url), 'utf8'));
  assert.equal(offline.length, report.articles);
  assert.equal(report.source, 'https://eletrigo.pt/atualidade');
  assert.equal(new Set(offline.map(item => item.id)).size, offline.length);
  for (const item of offline) {
    assert.equal(new URL(item.url).origin, 'https://eletrigo.pt');
    assert.match(item.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(Number.isFinite(Date.parse(item.cachedAt)));
    assert.ok(item.source && item.body && item.title);
    const source = report.evidence.find((entry: { url: string }) => entry.url === item.url);
    assert.ok(source, 'Every article has a retrieved public-page reference.');
    assert.equal(createHash('sha256').update(item.body).digest('hex'), source.textSha256);
    assert.equal(item.links.length, source.links);
    for (const link of item.links) { assert.ok(link.title); assert.equal(new URL(link.url).protocol, 'https:'); }
  }
});
