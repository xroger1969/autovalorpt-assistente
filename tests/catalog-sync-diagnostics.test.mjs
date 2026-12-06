import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const script = readFileSync(new URL('../catalog-sync-panel.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../rotina.html', import.meta.url), 'utf8');
function panel(data) {
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, { textContent: '', open: false, addEventListener() {} });
    return elements.get(id);
  };
  const ctx = { document: { getElementById: element }, Intl, Date };
  runInNewContext(script, ctx);
  ctx.AutoValorCatalogSync.setSession(true, async () => data, () => {}, () => {});
  return { element, refresh: () => ctx.AutoValorCatalogSync.refresh(), logout: () => ctx.AutoValorCatalogSync.setSession(false) };
}
test('source failure exposes reason and does not imply destination completion', async () => {
  const p = panel({ status: 'failed', jobId: 'failed-job', reason: 'stock_source_changed',
    source: { status: 'failed', confirmed: false, reason: 'stock_source_changed' },
    app: { status: 'pending', confirmed: false },
    site: { status: 'pending', confirmed: false },
    catalog: { status: 'pending', confirmed: false } });
  await p.refresh();
  assert.match(p.element('syncChanges').textContent, /stock_source_changed/);
  assert.match(p.element('syncDiagnostics').textContent, /Origens: Falhou/);
  assert.match(p.element('syncDiagnostics').textContent, /Site EletriGO: Não executado/);
  assert.equal(p.element('stockActionDetails').open, true);
  p.logout();
  assert.equal(p.element('syncDiagnostics').textContent, '');
});
test('partial result keeps Meta and ordering unconfirmed', async () => {
  const p = panel({ status: 'partial', jobId: 'partial-job', source: { status: 'refreshed', confirmed: true, beforeCount: 27, afterCount: 27 },
    app: { status: 'available', confirmed: true, electricFirst: true },
    site: { status: 'synced', confirmed: true, electricFirst: false },
    catalog: { status: 'import_pending', confirmed: false, catalogConfirmed: false } });
  await p.refresh();
  assert.match(p.element('syncDiagnostics').textContent, /Site EletriGO: Ordem por confirmar/);
  assert.match(p.element('syncDiagnostics').textContent, /Catálogo Meta \/ WhatsApp: Por confirmar \[import_pending\]/);
  assert.match(p.element('syncStatus').textContent, /destinos por confirmar/);
  assert.doesNotMatch(p.element('syncStatus').textContent, /Sincronização concluída/);
});
test('unknown safe reason is visible; unsafe reason is not rendered', async () => {
  const p = panel({ status: 'failed', jobId: 'unknown-job',
    reason: 'future_source_error', source: { status: 'failed', reason: '<secret>' } });
  await p.refresh();
  assert.match(p.element('syncChanges').textContent, /future_source_error/);
  assert.doesNotMatch(p.element('syncDiagnostics').textContent, /<secret>/);
});
test('successful sync preserves confirmation and diagnostic container exists', async () => {
  const ok = { status: 'synced', confirmed: true, electricFirst: true, catalogConfirmed: true };
  const p = panel({ status: 'finished', jobId: 'finished-job', source: ok, app: ok, site: ok, catalog: ok });
  await p.refresh();
  assert.match(p.element('syncStatus').textContent, /Sincronização concluída/);
  assert.equal(p.element('stockActionDetails').open, false);
  assert.match(html, /id="syncDiagnostics"/);
  assert.match(html, /catalog-sync-panel\.js\?v=20261206-diagnostics/);
});
