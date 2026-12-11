/** Copy/check the current public EletriGO editorial pages for offline reading.
 * Requires jsdom in a QA-only environment. No product dependency or site write.
 * ELETRIGO_QA_REQUIRE_FROM=/absolute/path/to/qa/package.json node qa/sync-offline-editorial.mjs [--write]
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
const require = createRequire(process.env.ELETRIGO_QA_REQUIRE_FROM || import.meta.url);
const { JSDOM } = require('jsdom');
const origin = 'https://eletrigo.pt';
const checkedAt = new Date().toISOString();
const digest = value => createHash('sha256').update(value).digest('hex');
async function get(url) {
  assert.equal(new URL(url).origin, origin);
  const response = await fetch(url, { method: 'GET', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(25000) });
  assert.equal(response.status, 200, url);
  const html = await response.text();
  return { html, document: new JSDOM(html).window.document };
}
const index = await get(origin + '/atualidade');
const cards = [...index.document.querySelectorAll('.editorial-card')];
assert.ok(cards.length > 0 && cards.length <= 100, 'The public article index must load completely.');
const evidence = [];
const articles = await Promise.all(cards.map(async card => {
  const link = card.querySelector('h2 a');
  assert.ok(link, 'Article link');
  const url = new URL(link.getAttribute('href'), origin).href;
  const { html, document } = await get(url);
  const title = document.querySelector('main article h1')?.textContent.trim();
  const body = document.querySelector('main article .article-body');
  assert.equal(title, link.textContent.trim(), 'Article title matches index.');
  assert.ok(body && body.querySelectorAll('p').length, 'Full article body is present.');
  const date = document.querySelector('main article header time')?.getAttribute('datetime')?.slice(0, 10);
  assert.match(date || '', /^\d{4}-\d{2}-\d{2}$/);
  const text = [document.querySelector('main article .article-lead')?.textContent.trim(),
    ...[...body.querySelectorAll('h2, h3, p, li')].map(node => node.textContent.trim())].filter(Boolean).join('\n\n');
  const links = [...body.querySelectorAll('a[href]'), ...document.querySelectorAll('main article .editorial-sources a[href]')].map(node => {
    const target = new URL(node.getAttribute('href'), origin);
    assert.equal(target.protocol, 'https:');
    assert.ok(!target.username && !target.password);
    return { title: node.textContent.trim(), url: target.href };
  });
  const meta = card.querySelector('.edit-meta')?.textContent.split('·').map(part => part.trim());
  evidence.push({ url, sha256: digest(html), textSha256: digest(text), links: links.length });
  return { id: new URL(url).pathname.split('/').pop(), topic: meta?.slice(0, 2).join(' · ') || card.dataset.tipo,
    date, title, body: text, source: 'Artigo original no EletriGO', url, links, cachedAt: checkedAt };
}));
const target = new URL('../assets/guias.json', import.meta.url);
if (process.argv.includes('--write')) await writeFile(target, JSON.stringify(articles, null, 2) + '\n');
else {
  const current = JSON.parse(await readFile(target, 'utf8'));
  const comparable = list => list.map(({ cachedAt, ...record }) => record);
  assert.deepEqual(comparable(current), comparable(articles), 'Offline copy differs from current public editorial content.');
}
const report = { checkedAt, mode: process.argv.includes('--write') ? 'copied-from-live-public-pages' : 'compared-with-live-public-pages',
  source: origin + '/atualidade', indexSha256: digest(index.html), articles: articles.length, failures: 0, evidence: evidence.sort((a,b) => a.url.localeCompare(b.url)),
  limitation: 'Offline content is a dated copy. Notícias e guias always opens the current website.' };
await writeFile(new URL('../docs/qa/editorial-offline-20261211.json', import.meta.url), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ checkedAt, articles: articles.length, failures: 0, mode: report.mode }));
