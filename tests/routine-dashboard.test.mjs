import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const script = (await Promise.all(['editorial-preview.js', 'extra-editorial.js', 'stock-selection-panel.js', 'catalog-review.js', 'catalog-sync-panel.js', 'rotina.js'].map(file => readFile(new URL('../' + file, import.meta.url), 'utf8')))).join('\n');
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const startedAt = `${today()}T08:00:00Z`;
const response = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data });
const synchronizedDestinations = () => ({ ok: true, checkedAt: startedAt,
  app: { status: 'available', checkedAt: startedAt, updatedAt: startedAt, total: 36, electric: 7, hybrid: 29, revision: 'a'.repeat(64), deviceConfirmed: false, electricFirst: true },
  site: { status: 'synced', url: 'https://eletrigo.pt', checkedAt: startedAt, updatedAt: startedAt,
    sourceCount: 36, actualCount: 36, matchedCount: 36, missingCount: 0, extraCount: 0, changedCount: 0, electricFirst: true }
});

async function dashboard(options = {}) {
  const elements = new Map(); const calls = []; let interval, syncInterval;
  const element = () => ({ textContent: '', className: '', children: [], hidden: false, checked: true, value: '', handlers: {},
    dataset: {}, setAttribute(name, value) { this[name] = String(value); },
    addEventListener(name, callback) { this.handlers[name] = callback; }, replaceChildren() { this.children = []; }, appendChild(child) { this.children.push(child); }, removeAttribute(name) { delete this[name]; }, getAttribute(name) { return this[name] || null; } });
  const document = { hidden: false, getElementById(id) { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); }, createElement: element };
  if (options.historyOpen) document.getElementById('historyPanel').open = true;
  const fetch = async (endpoint, init = {}) => {
    calls.push({ endpoint, init });
    if (options.fetch) { const custom = await options.fetch(endpoint, init); if (custom) return custom; }
    if (endpoint === '/api/admin-session') return response({ authenticated: options.authenticated !== false, configured: true });
    const u = new URL(endpoint, 'https://example.invalid'); const integration = u.searchParams.get('integration');
    if (integration === 'morning-flow') return response(options.cycle || { ok: true, status: 'not_started', day: u.searchParams.get('day') });
    if (integration === 'catalogue-app' && u.searchParams.get('version') === '3' && u.searchParams.get('view') === 'summary')
      return response(options.inventory || { ok: true, total: 36, electric: 7, hybrid: 29 });
    if (integration === 'stock-selection') return response({ ok: true, review: { revision: 'empty', pending: [], defaultIds: [] } });
    if (integration === 'catalog-sync') return response({ ok: true, status: 'idle' });
    if (integration === 'channel-sync') return response(options.destinations || synchronizedDestinations());
    if (integration === 'meta-catalog') return response(options.catalog || { configuration: { enabled: false }, lastResult: { status: 'authorization_required', sourceCount: 9, expectedCount: 9, actualCount: null, checkedAt: startedAt, authorization: { ready: false } } });
    if (integration === 'editorial') return response(options.editorial || {ok:true,enabled:true,configuration:{production:true,tokenConfigured:true,accountConfigured:true,validApi:true,imagesConfigured:true},schedule:{nextRunAt:today()+'T19:00:00Z'},history:[]});
    if (integration === 'whatsapp-status') return response(options.whatsapp || { ok: true, role: 'admin', automation: 'pending_end_to_end_test', device: null, active: null, blocked: false, lastResult: null });
    return response({ configuration: { enabled: true }, lastResult: { status: 'no_new_stock', at: startedAt, published: 0 } });
  };
  vm.runInNewContext(script, { document, fetch, location: { hash: options.hash || '', pathname: options.pathname || '/rotina.html' }, URL, URLSearchParams, Date, Intl, AbortController, setTimeout, clearTimeout, setInterval: (callback, ms) => { if (ms === 5000) syncInterval = callback; else interval = callback; } });
  await new Promise(resolve => setImmediate(resolve));
  return { get: id => document.getElementById(id), calls, document, tick: () => interval(), tickSync: () => syncInterval() };
}

test('private monitor makes no status requests before authentication', async () => {
  const app = await dashboard({ authenticated: false });
  assert.equal(app.get('dashboardView').hidden, true);
  assert.equal(app.get('loginView').hidden, false);
  assert.deepEqual(app.calls.map(call => call.endpoint), ['/api/admin-session']);
  app.tick(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.calls.length, 1);
});

test('counts stay independent and a finished archived cycle does not hide catalog authorization failure', async () => {
  const app = await dashboard({ historyOpen: true, cycle: { status: 'finished', day: today(), startedAt, updatedAt: startedAt, results: {
    source: { status: 'source_matches', ok: true, at: startedAt }, catalog: { status: 'authorization_required', ok: false, catalogConfirmed: false, at: startedAt }, verify: { status: 'checked', ok: true, catalogConfirmed: false, at: startedAt }
  } } });
  assert.equal(app.get('sourceCount').textContent, '9');
  assert.equal(app.get('feedCount').textContent, '9');
  assert.equal(app.get('metaCount').textContent, '—');
  assert.equal(app.get('cycleBadge').textContent, 'Terminada com pendências');
  assert.match(app.get('catalogSummary').textContent, /importação horária.*continuar/);
  assert.match(app.get('catalogAccess').textContent, /por confirmar/);
  assert.ok(app.calls.filter(call => call.endpoint !== '/api/admin-session').every(call => !call.init.method || call.init.method === 'GET'));
});

test('a Story read failure remains visible while the catalog result is shown', async () => {
  const app = await dashboard({ catalog: { configuration: { enabled: true }, lastResult: { catalogConfirmed: true, actualCount: 9, sourceCount: 9, expectedCount: 9, authorization: { ready: true } } },
    fetch: endpoint => endpoint.includes('stories-status') ? response({ error: 'story_state_invalid' }, 503) : null });
  assert.match(app.get('storySummary').textContent, /histórico das Stories precisa de verificação/);
  assert.equal(app.get('catalogBadge').textContent, 'Dados conferidos na Meta');
  assert.equal(app.get('metaCount').textContent, '9');
  assert.match(app.get('dashboardStatus').textContent, /Alguns registos/);
  assert.equal(app.get('dashboardView').hidden, false);
});

test('expired access hides and clears results rather than leaving stale private data', async () => {
  const app = await dashboard({ fetch: endpoint => endpoint.includes('stories-status') ? response({ error: 'private_access_required' }, 401) : null });
  assert.equal(app.get('dashboardView').hidden, true);
  assert.equal(app.get('privateNav').hidden, true);
  assert.equal(app.get('sourceCount').textContent, '—');
  assert.equal(app.get('stepsList').children.length, 0);
  assert.match(app.get('loginStatus').textContent, /sessão terminou/);
});

test('last cycle search stops at a recorded day and never marks today started', async () => {
  let dayReads = 0;
  const app = await dashboard({ fetch: endpoint => {
    if (!endpoint.includes('morning-flow') || endpoint.includes('mode=manual')) return null;
    dayReads++;
    return dayReads === 3 ? response({ status: 'finished', startedAt: '2026-11-12T08:00:00Z' }) : null;
  } });
  assert.equal(dayReads, 0, 'the retired workflow is not read until its archive is opened');
  app.get('historyPanel').open = true;
  await app.get('historyPanel').handlers.toggle();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(dayReads, 3);
  assert.equal(app.get('cycleBadge').textContent, 'Sem registo antigo neste dia');
  assert.match(app.get('latestCycle').textContent, /Último registo da rotina antiga/);
  assert.match(app.get('cycleSummary').textContent, /histórico das sincronizações atuais/);
});

test('hidden page does not poll and rendered provider content is never used as HTML', async () => {
  const app = await dashboard({ historyOpen: true, cycle: { status: 'finished', day: today(), startedAt, results: {} }, catalog: { lastResult: { status: '<img src=x onerror=alert(1)>', actualCount: '9' } } });
  const before = app.calls.length; app.document.hidden = true; app.tick(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.calls.length, before);
  assert.equal(app.get('catalogBadge').textContent, 'Resultado por confirmar');
  assert.equal(app.get('metaCount').textContent, '—');
  assert.equal(app.get('cycleBadge').textContent, 'Terminada com pendências');
  assert.doesNotMatch(script, /innerHTML|localStorage|sessionStorage/);
});

function finishedCycle() {
  return { status: 'finished', day: today(), startedAt, updatedAt: startedAt, results: Object.fromEntries([
    ['source', 'source_matches'], ['catalog', 'catalog_matches'], ['retirements', 'no_retirements'], ['photo', 'no_new_stock'], ['story', 'no_new_stock'], ['verify', 'checked']
  ].map(([key, status]) => [key, { status, ok: true, at: startedAt, catalogConfirmed: true }])), verification: {
    catalog: { status: 'catalog_matches', ok: true, catalogConfirmed: true }, retirements: { status: 'retired', ok: false, active: false },
    photo: { status: 'published', ok: false, active: false }, story: { status: 'published', ok: false, active: false }
  } };
}

test('active catalog import overrides a successful old diagnostic without inventing new counts', async () => {
  const app = await dashboard({ catalog: { active: { phase: 'unknown', startedAt }, configuration: { enabled: true }, lastResult: {
    status: 'catalog_matches', catalogDataConfirmed: true, catalogConfirmed: true, actualCount: 8, sourceCount: 8, expectedCount: 8, checkedAt: '2026-11-13T08:00:00Z'
  } } });
  assert.equal(app.get('catalogBadge').textContent, 'Operação por confirmar');
  assert.equal(app.get('catalogBadge').className, 'badge pending');
  assert.equal(app.get('catalogApprovalBadge').hidden, true);
  assert.equal(app.get('metaCount').textContent, '8');
  assert.match(app.get('catalogSummary').textContent, /último diagnóstico/);
});

test('equal catalog counts with pending images explain the remaining check', async () => {
  const app = await dashboard({ catalog: { lastResult: {
    ok: true, status: 'images_pending', sourceCount: 10, expectedCount: 10, actualCount: 10,
    imagePendingIds: ['ID12345'], checkedAt: startedAt, sourceValid: true, authorization: { ready: true },
  } } });
  assert.equal(app.get('catalogBadge').textContent, 'Fotografias por confirmar na Meta · 1 viatura');
  assert.equal(app.get('catalogBadge').className, 'badge pending');
  assert.equal(app.get('catalogApprovalBadge').hidden, true);
  assert.match(app.get('catalogSummary').textContent, /Viaturas com fotografias por confirmar: 1\. ID12345/);
  assert.match(app.get('checkStatus').textContent, /Catálogo WhatsApp · fotografias por confirmar/);
});

test('confirmed download failures and pending vehicles remain distinct in the WhatsApp summary', async () => {
  const app = await dashboard({ catalog: { lastResult: {
    status: 'images_failed', imageFailedIds: ['ID12345'], imagePendingIds: ['ID45678'],
    imageFetchDetails: [{ id: 'ID12345', title: 'Tesla Model 3' }, { id: 'ID45678', title: 'Porsche Cayenne' }],
  } } });
  assert.equal(app.get('catalogBadge').className, 'badge error');
  assert.match(app.get('catalogSummary').textContent, /Viaturas com falha: 1\. Tesla Model 3/);
  assert.match(app.get('catalogSummary').textContent, /fotografias por confirmar: 1\. Porsche Cayenne/);
  assert.match(app.get('checkStatus').textContent, /falha no carregamento das fotografias/);
});

test('catalog data verification stays distinct from WhatsApp approval and Meta visibility', async () => {
  const lastResult = {
    ok: true, status: 'products_pending', sourceCount: 10, expectedCount: 10, actualCount: 10,
    checkedAt: startedAt, sourceValid: true, catalogDataConfirmed: true, catalogConfirmed: false,
    pendingReviewIds: ['ID12345'], notPublishedIds: [],
  };
  const app = await dashboard({ catalog: { lastResult } });
  assert.equal(app.get('catalogBadge').textContent, 'Dados conferidos na Meta');
  assert.equal(app.get('catalogBadge').className, 'badge good');
  assert.equal(app.get('catalogApprovalBadge').hidden, false);
  assert.equal(app.get('catalogApprovalBadge').textContent, 'WhatsApp: 1 viatura por confirmar');
  assert.equal(app.get('catalogApprovalBadge').className, 'badge pending');
  assert.match(app.get('catalogSummary').textContent, /preços, disponibilidade e fotografias conferidos/);
  assert.match(app.get('checkStatus').textContent, /Catálogo WhatsApp · whatsapp: 1 viatura por confirmar/i);

  lastResult.pendingReviewIds = ['ID12345', 'ID67890'];
  await app.get('refreshButton').handlers.click();
  assert.equal(app.get('catalogApprovalBadge').textContent, 'WhatsApp: 2 viaturas por confirmar');

  lastResult.pendingReviewIds = [];
  lastResult.notPublishedIds = ['ID12345'];
  await app.get('refreshButton').handlers.click();
  assert.equal(app.get('catalogApprovalBadge').textContent, 'Visibilidade na Meta por confirmar');

  lastResult.status = 'products_rejected';
  await app.get('refreshButton').handlers.click();
  assert.equal(app.get('catalogBadge').className, 'badge good');
  assert.equal(app.get('catalogApprovalBadge').textContent, 'Artigos rejeitados pela Meta');
  assert.equal(app.get('catalogApprovalBadge').className, 'badge error');

  lastResult.status = 'catalog_mismatch';
  lastResult.catalogDataConfirmed = false;
  await app.get('refreshButton').handlers.click();
  assert.equal(app.get('metaCount').textContent, '10');
  assert.equal(app.get('catalogBadge').className, 'badge error');
  assert.equal(app.get('catalogApprovalBadge').hidden, true);
});

test('failed final Story verification is visible even after all operations finished', async () => {
  const cycle = finishedCycle(); cycle.verification.story = { status: 'unverified', ok: false };
  const app = await dashboard({ historyOpen: true, cycle });
  assert.equal(app.get('cycleBadge').textContent, 'Terminada com pendências');
  const row = app.get('stepsList').children.at(-1);
  assert.equal(row.children[1].textContent, 'Verificação com pendências');
  assert.match(row.children.at(-1).textContent, /Stories/);
});

test('no retirements and published historical results without ok do not create a false failure', async () => {
  const app = await dashboard({ historyOpen: true, cycle: finishedCycle() });
  assert.equal(app.get('cycleBadge').textContent, 'Etapas do servidor terminadas');
  assert.equal(app.get('stepsList').children[2].children[1].textContent, 'Sem retiradas pendentes');
  assert.equal(app.get('stepsList').children.at(-1).children[1].textContent, 'Verificação terminada');
});

test('active photo configuration does not hide an expired or failed token renewal', async () => {
  for (const authorization of [{ expired: true }, { lastError: 'private provider error text' }]) {
    const app = await dashboard({ fetch: endpoint => endpoint.includes('integration=instagram-sync&action=status') ? response({ configuration: { enabled: true }, authorization, lastResult: { status: 'published', at: startedAt } }) : null });
    assert.match(app.get('photoSummary').textContent, authorization.expired ? /Autorização expirada/ : /renovação do acesso precisa de verificação/);
    assert.doesNotMatch(app.get('photoSummary').textContent, /private provider/);
  }
});

test('a readable final check with unknown outcome remains unconfirmed', async () => {
  const cycle = finishedCycle(); cycle.verification.retirements = { status: 'unknown', ok: true, active: false };
  const app = await dashboard({ historyOpen: true, cycle });
  assert.equal(app.get('cycleBadge').textContent, 'Terminada com pendências');
  assert.match(app.get('stepsList').children.at(-1).children.at(-1).textContent, /retiradas/);
});

test('a Story render timeout names the failed stage alongside the confirmed Instagram photo', async () => {
  const id = 'ID8Q1tsD';
  const photo = { status: 'published', at: startedAt, id };
  const story = { status: 'failed', reason: 'video_render_timeout', at: startedAt, id };
  const app = await dashboard({ fetch: endpoint => {
    if (endpoint.includes('integration=instagram-sync&action=status')) return response({ configuration: { enabled: true }, lastResult: photo });
    if (endpoint.includes('action=stories-status')) return response({ configuration: { enabled: true }, lastResult: story });
  } });
  assert.equal(app.get('instagramBrief').textContent, 'Foto publicada · Story por criar: tempo esgotado');
  assert.equal(app.get('instagramBrief').className, 'badge error');
  assert.match(app.get('photoSummary').textContent, /Publicação confirmada/);
  assert.match(app.get('storySummary').textContent, /Tempo esgotado ao criar o vídeo.*antes do envio ao Instagram/);
  assert.match(app.get('storySummary').textContent, /Viatura ID8Q1tsD/);
  assert.match(app.get('publicationOverview').textContent, /Story por criar: tempo esgotado/);
  assert.doesNotMatch(app.get('checkStatus').textContent, /Story/);
  assert.ok(app.calls.every(call => !call.init.method || call.init.method === 'GET'));
});

test('an active Story cannot hide a failed photo, and an uncertain Story is distinct from rendering', async () => {
  const photo = { configuration: { enabled: true }, lastResult: { status: 'failed', reason: 'meta_request_failed', metaCode: 100 } };
  const story = { configuration: { enabled: true }, active: { phase: 'preparing', id: 'IDnew987', startedAt }, lastResult: { status: 'failed', id: 'IDold123', reason: 'private provider content' } };
  const app = await dashboard({ fetch: endpoint => {
    if (endpoint.includes('integration=instagram-sync&action=status')) return response(photo);
    if (endpoint.includes('action=stories-status')) return response(story);
  } });
  assert.equal(app.get('instagramBrief').textContent, 'Foto com falha na última tentativa · Story em curso');
  assert.equal(app.get('instagramBrief').className, 'badge error');
  assert.match(app.get('photoSummary').textContent, /Código Meta 100/);
  assert.match(app.get('storySummary').textContent, /IDnew987/);
  assert.doesNotMatch(app.get('storySummary').textContent, /IDold123|private provider/);
  story.active.phase = 'unknown';
  await app.get('refreshButton').handlers.click();
  assert.match(app.get('instagramBrief').textContent, /Story por confirmar no Instagram/);
  assert.doesNotMatch(app.get('storySummary').textContent, /operação em curso/);
});

test('WhatsApp observed publication is separate from automatic execution and device access', async () => {
  const app = await dashboard({ whatsapp: { automation: 'pending_end_to_end_test', device: { valid: true, expiresAt: '2027-02-12T08:00:00Z' }, lastResult: { status: 'observed_published', id: 'IDabcde1', observedAt: startedAt, confirmationSource: 'whatsapp_observation', observation: 'Viatura e preço visíveis no meu Estado.' } } });
  assert.equal(app.get('whatsappBadge').textContent, 'Última publicação observada');
  assert.match(app.get('whatsappSummary').textContent, /envio e a verificação em «O meu estado» são feitos no WhatsApp Business/);
  assert.match(app.get('whatsappAccess').textContent, /sessão ligada no WhatsApp é verificada separadamente/);
  assert.match(app.get('whatsappLast').textContent, /IDabcde1.*observada em «O meu estado».*Não é uma confirmação da API/);
  assert.ok(app.calls.some(call => call.endpoint.includes('integration=whatsapp-status&action=status') && !call.init.method));
});

test('uncertain WhatsApp attempt overrides an earlier observed publication and revocation remains explicit', async () => {
  const app = await dashboard({ whatsapp: { automation: 'pending_end_to_end_test', blocked: true, active: { phase: 'unknown', startedAt }, device: { valid: false, revokedAt: startedAt }, lastResult: { status: 'observed_published', id: 'IDabcde1', observedAt: '2026-11-13T08:00:00Z' } } });
  assert.equal(app.get('whatsappBadge').textContent, 'Resultado incerto — não repetir');
  assert.equal(app.get('whatsappBadge').className, 'badge error');
  assert.match(app.get('whatsappAccess').textContent, /revogado.*não termina a sessão no WhatsApp/);
  assert.match(app.get('whatsappTime').textContent, /Tentativa atual:.*Último registo:/);
});

test('closed WhatsApp attempt does not claim publication and read failure does not hide other services', async () => {
  const closed = await dashboard({ whatsapp: { automation: 'pending_end_to_end_test', device: { valid: true, expiresAt: startedAt }, lastResult: { status: 'closed_without_publication_confirmation', id: 'IDabcde1', at: startedAt } } });
  assert.equal(closed.get('whatsappBadge').textContent, 'Tentativa encerrada sem confirmação');
  assert.match(closed.get('whatsappLast').textContent, /sem confirmação de publicação/);
  const unavailable = await dashboard({ fetch: endpoint => endpoint.includes('integration=whatsapp-status') ? response({ error: 'status_state_invalid' }, 503) : null });
  assert.equal(unavailable.get('whatsappBadge').textContent, 'Leitura indisponível');
  assert.equal(unavailable.get('dashboardView').hidden, false);
  assert.equal(unavailable.get('sourceCount').textContent, '9');
});

test('WhatsApp private observation is cleared when authentication expires', async () => {
  let expired = false;
  const app = await dashboard({ whatsapp: { automation: 'pending_end_to_end_test', device: { valid: true }, lastResult: { status: 'observed_published', id: 'IDabcde1', observedAt: startedAt, observation: 'Uma observação privada.' } }, fetch: endpoint => endpoint.includes('mode=manual') ? response({ status: 'finished', results: {} }) : expired && endpoint.includes('integration=whatsapp-status') ? response({ error: 'status_unauthorized' }, 401) : null });
  assert.match(app.get('whatsappLast').textContent, /observação privada/);
  expired = true; await app.get('runNow').handlers.click();
  assert.equal(app.get('dashboardView').hidden, true);
  assert.equal(app.get('whatsappLast').textContent, '');
  assert.equal(app.get('whatsappBadge').textContent, 'Por consultar');
});

test('observed WhatsApp history distinguishes the legacy web observation from the new manual handoff', async () => {
  const app = await dashboard({ whatsapp: { automation: 'publication_observed_scheduled_test_pending', device: { valid: true }, lastResult: { status: 'observed_published', id: 'IDabcde1', observedAt: startedAt } } });
  assert.match(app.get('whatsappLast').textContent, /observada no WhatsApp Web/);
  assert.match(app.get('whatsappSummary').textContent, /verificação em «O meu estado»/);
  assert.doesNotMatch(app.get('whatsappSummary').textContent, /falta concluir o teste no WhatsApp/);
});

test('WhatsApp withdrawal proof and uncertainty remain separate from publication and expiry', async () => {
  const data = { automation: 'publication_observed_scheduled_test_pending', device: { valid: true }, lastResult: { status: 'observed_published', id: 'IDabcde1', observedAt: startedAt }, lastWithdrawalResult: { status: 'observed_removed', id: 'IDabcde1', observedAt: startedAt, observation: 'Eliminei o vídeo exato e deixou de aparecer.' } };
  const removed = await dashboard({ whatsapp: data });
  assert.equal(removed.get('whatsappBadge').textContent, 'Eliminação observada');
  assert.match(removed.get('whatsappLast').textContent, /publicação observada/);
  assert.match(removed.get('whatsappWithdrawal').textContent, /Eliminação de IDabcde1 observada.*Não é uma confirmação da API/);
  const uncertain = await dashboard({ whatsapp: { ...data, active: { kind: 'withdrawal', phase: 'unknown', startedAt }, blocked: true } });
  assert.equal(uncertain.get('whatsappBadge').textContent, 'Retirada incerta — não repetir');
  const closed = await dashboard({ whatsapp: { ...data, lastWithdrawalResult: { status: 'closed_without_removal_confirmation', at: startedAt } } });
  assert.equal(closed.get('whatsappBadge').textContent, 'Retirada encerrada sem confirmação');
  assert.match(closed.get('whatsappWithdrawal').textContent, /sem confirmação de eliminação/);
});

test('the main action submits one manual request, including a double tap and a stale first read', async () => {
  let resolveStart; let state = { status: 'not_started' };
  const app = await dashboard({ fetch: (path, init) => {
    if (path.includes('action=manual-start')) {
      assert.equal(init.method, 'POST');
      return new Promise(resolve => { resolveStart = resolve; });
    }
    if (path.includes('mode=manual')) return response(state);
    return null;
  } });
  assert.equal(app.get('runNow').disabled, false);
  const first = app.get('runNow').handlers.click();
  await app.get('runNow').handlers.click();
  assert.equal(app.get('runNow').disabled, true);
  resolveStart(response({ status: 'queued', day: today() }, 202));
  await first;
  assert.equal(app.get('runNow').disabled, false);
  assert.equal(app.get('runNow').textContent, 'Ver progresso');
  await app.get('runNow').handlers.click();
  assert.equal(app.calls.filter(c => c.init.method === 'POST').length, 1);
  state = { status: 'finished', verification: { catalog: { catalogConfirmed: false } }, results: { photo: { status: 'published' }, story: { status: 'no_new_stock' } } };
  await app.get('runNow').handlers.click();
  assert.equal(app.get('runNow').textContent, 'Verificar tudo');
  await app.get('runNow').handlers.click();
  assert.equal(app.calls.filter(c => c.init.method === 'POST').length, 1);
  assert.match(app.get('manualOutcome').textContent, /Catálogo · Por confirmar/);
  assert.match(app.get('manualOutcome').textContent, /Publicação confirmada/);
  assert.equal(app.calls.filter(c => c.init.method === 'POST').length, 1);
});

test('consultation of stalled manual work is read-only and an explicit continuation uses the original cycle', async () => {
  let resumed = false;
  const app = await dashboard({ fetch: (path, init) => {
    if (path.includes('action=resume')) { resumed = true; assert.equal(init.method, 'POST'); assert.match(path, /mode=manual/); return response({ status: 'queued', day: today() }); }
    if (path.includes('mode=manual')) return response(resumed ? { status: 'running', step: 'catalog' } :
      { status: 'queued', startedAt: new Date(Date.now() - 700000).toISOString(), updatedAt: new Date(Date.now() - 480000).toISOString(), stalled: true });
    return null;
  } });
  await app.get('refreshButton').handlers.click();
  assert.equal(app.get('runNow').textContent, 'Continuar atualização');
  assert.equal(resumed, false);
  await app.get('runNow').handlers.click();
  assert.equal(resumed, true);
  assert.match(app.get('manualStatus').textContent, /catálogo/i);
  assert.equal(app.calls.some(c => c.endpoint.includes('manual-start')), false);
});

test('an unreadable manual state allows only read-only retry without hiding other channels', async () => {
  const app = await dashboard({ fetch: path => path.includes('mode=manual') ? response({ error: 'unavailable' }, 503) : null });
  assert.equal(app.get('runNow').disabled, false);
  assert.equal(app.get('runNow').textContent, 'Verificar tudo');
  assert.match(app.get('manualStatus').textContent, /verificar novamente/);
  assert.equal(app.get('dashboardView').hidden, false);
  assert.equal(app.get('sourceCount').textContent, '9');
  const readsBefore = app.calls.filter(c => c.endpoint.includes('mode=manual')).length;
  await app.get('runNow').handlers.click();
  assert.ok(app.calls.filter(c => c.endpoint.includes('mode=manual')).length > readsBefore);
  assert.equal(app.calls.some(c => c.init.method === 'POST'), false);
});

test('the installed shortcut keeps its URL and resolves the full panel without a static file shadow', async () => {
  const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  const route = config.rewrites.find(rule => rule.source === '/stock-rapido.html');
  assert.equal(route.destination, '/rotina.html');
  assert.equal(config.redirects?.some(rule => rule.source === '/stock-rapido.html') || false, false);
  // Vercel serves a matching filesystem path before applying rewrites.
  await assert.rejects(readFile(new URL('..' + route.source, import.meta.url)), { code: 'ENOENT' });
  await assert.rejects(readFile(new URL('../public' + route.source, import.meta.url)), { code: 'ENOENT' });
  const html = await readFile(new URL('..' + route.destination, import.meta.url), 'utf8');
  assert.match(html, /id="dashboardView"/);
  assert.match(html, /id="brandIdentity"/);
  assert.match(html, /src="\/rotina\.js\?/);
  const policy = config.headers.find(rule => rule.source === '/stock-rapido.html').headers.find(header => header.key === 'Content-Security-Policy').value;
  assert.match(policy, /img-src 'self' https:\/\/ireland\.apollo\.olxcdn\.com https:\/\/www\.samucar\.pt;/);
  assert.match(policy, /media-src 'self';/);
});

test('opening the installed shortcut reads queued publication work and resumes only after a click', async () => {
  for (const entry of [{ pathname: '/stock-rapido.html' }, { hash: '#atalho' }]) {
    let state = 'queued';
    const app = await dashboard({ ...entry, fetch: path => {
      if (path.includes('action=resume')) { state = 'running'; return response({ status: state }); }
      if (path.includes('mode=manual')) return response({ status: state, startedAt: new Date(Date.now() - 180000).toISOString(), updatedAt: new Date(Date.now() - 120000).toISOString() });
      return null;
    } });
    assert.equal(app.calls.filter(c => c.init.method === 'POST').length, 0);
    assert.equal(app.get('runNow').textContent, 'Continuar atualização');
    await app.get('runNow').handlers.click();
    assert.equal(app.calls.filter(c => c.init.method === 'POST').length, 1);
    assert.equal(app.calls.some(c => c.endpoint.includes('manual-start')), false);
  }
});

test('a matching label without explicit Meta confirmation stays unconfirmed', async () => {
  const app = await dashboard({ catalog: { lastResult: { status: 'catalog_matches', catalogConfirmed: false } } });
  assert.equal(app.get('catalogBadge').textContent, 'Catálogo por confirmar');
});

test('idle and unreadable dashboards do not poll Blob automatically', async () => {
  for (const app of [
    await dashboard(),
    await dashboard({ fetch: endpoint => endpoint.includes('mode=manual') ? response({ error: 'unavailable' }, 503) : null })
  ]) {
    const before = app.calls.length;
    for (let i = 0; i < 10; i++) { app.tick(); await new Promise(resolve => setImmediate(resolve)); }
    assert.equal(app.calls.length, before);
  }
});

test('active cycle polls only its own status and refreshes channels once after completion', async () => {
  let state = { status: 'running' };
  const app = await dashboard({ fetch: endpoint => endpoint.includes('mode=manual') ? response(state) : null });
  const before = app.calls.length;
  app.tick(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.calls.length, before + 1);
  assert.match(app.calls.at(-1).endpoint, /mode=manual/);
  state = { status: 'finished', results: {} };
  app.tick(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.calls.length, before + 9);
  assert.equal(app.get('runNow').textContent, 'Verificar tudo');
  const completed = app.calls.length;
  app.tick(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.calls.length, completed);
  assert.ok(app.calls.every(c => !c.init.method || c.init.method === 'GET'));
});

test('unified button reads creative editorial state and never starts its publication', async () => {
  const status = {ok:true,enabled:true,configuration:{production:true,tokenConfigured:true,accountConfigured:true,validApi:true,imagesConfigured:true},schedule:{nextRunAt:today()+'T19:00:00Z'},nextPost:{date:today(),title:'Conteúdo de hoje',caption:'Legenda original.',format:'IMAGE',slideCount:1,images:['/api/stock?integration=editorial-image&version=v1']},lastResult:{status:'published',at:startedAt},history:[{date:today(),status:'published',title:'Histórico',permalink:'https://www.instagram.com/p/ABC/'},{date:today(),status:'published',title:'Inválido',permalink:'https://example.invalid/p/ABC/'}]};
  const app = await dashboard({editorial:status,cycle:{status:'finished',results:{}}});
  assert.match(app.get('editorialBadge').textContent,/Rotina ativa/);
  assert.equal(app.get('editorialTitle').textContent,'Conteúdo de hoje');
  assert.equal(app.get('editorialCaption').textContent,'Legenda original.');
  assert.match(app.get('editorialResult').textContent,/Publicação confirmada/);
  assert.equal(app.get('editorialHistory').children[0].children.at(-1).href,'https://www.instagram.com/p/ABC/');
  assert.equal(app.get('editorialHistory').children[1].children.at(-1).href,undefined);
  assert.equal(app.get('editorialImage').src,undefined);
  app.get('editorialPanel').open=true; app.get('editorialPanel').handlers.toggle();
  assert.ok(app.get('editorialImage').src.startsWith('/api/stock?integration=editorial-image'));
  const before=app.calls.filter(c=>c.endpoint.includes('integration=editorial&action=status')).length;
  await app.get('runNow').handlers.click();
  assert.equal(app.calls.filter(c=>c.endpoint.includes('integration=editorial&action=status')).length,before+1);
  assert.ok(app.calls.filter(c=>c.endpoint.includes('integration=editorial')).every(c=>!c.init.method || c.init.method==='GET'));
  assert.ok(app.calls.every(c=>!c.endpoint.includes('action=run')));
});
test('editorial failures and pause remain visible without hiding the catalogue', async () => {
  const failure=await dashboard({fetch:path=>path.includes('integration=editorial&action=status')?response({error:'unavailable'},503):null});
  assert.equal(failure.get('editorialBadge').textContent,'Leitura indisponível');
  assert.equal(failure.get('sourceCount').textContent,'9');
  const paused=await dashboard({editorial:{ok:true,enabled:false,configuration:{production:true,tokenConfigured:true,accountConfigured:true,validApi:true,imagesConfigured:true},history:[]}});
  assert.equal(paused.get('editorialBadge').textContent,'Rotina pausada');
  assert.equal(paused.get('editorialSchedule').textContent,'Rotina pausada.');
});
test('editorial private details are cleared on session expiry',async()=>{
  let expired=false;
  const app=await dashboard({cycle:{status:'finished',results:{}},editorial:{ok:true,enabled:true,nextPost:{date:today(),format:'IMAGE',slideCount:1,title:'Privado',caption:'Legenda privada'},history:[]},fetch:path=>expired&&path.includes('integration=editorial&action=status')?response({error:'private_access_required'},401):null});
  assert.equal(app.get('editorialCaption').textContent,'Legenda privada');
  expired=true; await app.get('runNow').handlers.click();
  assert.equal(app.get('dashboardView').hidden,true); assert.equal(app.get('editorialCaption').textContent,''); assert.equal(app.get('editorialHistory').children.length,0);
});

test('extra publication previews artwork and full caption, cancel is safe, double confirm sends the reviewed digest once', async () => {
  const state = { ok: true, enabled: true, configuration: { production: true, tokenConfigured: true, accountConfigured: true, validApi: true, imagesConfigured: true }, extra: { available: true } };
  const date = today(), id = 'editorial-extra-' + date + '-new', fingerprint = '1'.repeat(64);
  const post = { id, date, fingerprint, extra: true, copyOrigin: 'ai', copyModel: 'gpt-6.2-astra', format: 'IMAGE', slideCount: 1, title: 'Nova pergunta', caption: 'Legenda completa.\n\n#AutoValorPT',
    images: ['/api/stock?integration=editorial-image&date=' + date + '&slide=1&v=v3&extra=1'] };
  let sent = 0, previews = 0;
  const app = await dashboard({ editorial: state, fetch: (path, init) => {
    if (path.includes('action=extra-preview')) { previews++; assert.equal(init.method, 'GET'); return response({ ok: true, mode: 'publish', post }); }
    if (path.includes('action=extra-run')) {
      assert.equal(init.method, 'POST'); assert.deepEqual(JSON.parse(init.body), { confirmation: { id, fingerprint } });
      sent++; state.extra = { available: false, usedToday: true }; return response({ ok: true, status: 'published' });
    }
    return null;
  } });
  await app.get('refreshButton').handlers.click(); assert.equal(sent, 0); assert.equal(previews, 0);
  await app.get('extraButton').handlers.click(); assert.equal(previews, 1); assert.equal(sent, 0);
  assert.equal(app.get('extraReviewCaption').textContent, post.caption);
  assert.equal(app.get('extraCopyOrigin').textContent, 'Legenda preparada com GPT-6.2 Astra.');
  assert.match(app.get('extraArtwork').children[0].src, /v=v3&extra=1$/);
  await app.get('extraConfirm').handlers.click(); assert.equal(sent, 0);
  app.get('extraArtwork').children[0].handlers.load(); assert.equal(app.get('extraConfirm').disabled, false);
  app.get('extraBack').handlers.click(); assert.equal(app.get('extraCopyOrigin').hidden, true); assert.equal(app.get('extraReview').hidden, true); assert.equal(sent, 0);
  await app.get('extraButton').handlers.click(); app.get('extraArtwork').children[0].handlers.load();
  await Promise.all([app.get('extraConfirm').handlers.click(), app.get('extraConfirm').handlers.click()]);
  assert.equal(previews, 2); assert.equal(sent, 1); assert.equal(app.get('extraButton').disabled, true);
  assert.match(app.get('extraStatus').textContent, /confirmada pelo Instagram/);
});

test('the panel opens the exact corrected edition and accepts only its approved static image', async () => {
  const id = 'extra-2026-11-27-custo-100km-r2';
  const asset = '/assets/editorial/custo-100km-20261126-r2.jpg';
  const post = { id, date: '2026-11-27', version: 'custo-100km-r2', extra: true, fingerprint: '2'.repeat(64),
    format: 'IMAGE', slideCount: 1, title: 'Quanto custa percorrer 100 km?', caption: '13 kWh × 0,14 € = 1,82 €.', images: [asset] };
  const state = { configuration: { production: true, tokenConfigured: true, accountConfigured: true, validApi: true, imagesConfigured: true },
    extra: { available: false, usedToday: true, correctionId: id, correctionMode: 'publish' } };
  const app = await dashboard({ editorial: state, fetch: (endpoint, init) => {
    if (!endpoint.includes('action=extra-preview')) return null;
    assert.equal(new URL(endpoint, 'https://example.invalid').searchParams.get('edition'), id);
    assert.equal(init.method, 'GET');
    return response({ ok: true, mode: 'publish', post });
  } });
  const button = app.get('publishCostRevision');
  assert.equal(button.hidden, false);
  assert.equal(button.disabled, false);
  assert.equal(app.get('extraButton').disabled, true);
  await button.handlers.click();
  assert.equal(app.get('extraArtwork').children[0].src, asset);
  assert.equal(app.get('extraConfirm').disabled, true);
  app.get('extraArtwork').children[0].handlers.load();
  assert.equal(app.get('extraConfirm').disabled, false);
  app.get('extraBack').handlers.click();
  post.images = ['https://outside.example' + asset];
  await button.handlers.click();
  assert.equal(app.get('extraReview').hidden, true);
  assert.equal(app.get('extraConfirm').disabled, true);
});

test('intentional preservation of Instagram posts is not an outstanding retirement',async()=>{
  const cycle=finishedCycle();
  cycle.results.retirements={status:'preserved',ok:true,retired:0,at:startedAt};
  cycle.verification.retirements={status:'preserved',ok:true,retired:0,active:false};
  const app=await dashboard({historyOpen:true,cycle});
  assert.equal(app.get('cycleBadge').textContent,'Etapas do servidor terminadas');
  assert.equal(app.get('stepsList').children[2].children[1].textContent,'Publicações preservadas');
});

const manualStockAction = 'action=stories-manual-stock';
const dualInventory = { ok: true, items: [
  { id: 'IDstock01', sources: ['Samucar', 'AutoValorPT'] },
  { id: 'IDstock02', sources: ['Samucar'] },
  { id: 'IDstock03', sources: ['Samucar'] }
] };
const readOnly = calls => calls.every(({ init }) => !init.method || init.method === 'GET');
const settle = () => new Promise(resolve => setImmediate(resolve));

test('full check shows progress, deduplicates clicks and waits for the synchronized catalogue before reporting results', async () => {
  const stock = Promise.withResolvers();
  const app = await dashboard({ cycle: finishedCycle(), fetch: path => path.includes(manualStockAction) ? stock.promise : null });
  assert.equal(app.calls.some(c => c.endpoint.includes(manualStockAction)), false);
  const start = app.calls.length;
  const button = app.get('runNow');
  const check = button.handlers.click();
  const second = button.handlers.click();
  try {
    await settle();
    assert.equal(button.disabled, true);
    assert.match(app.get('checkStatus').textContent, /verific|consult/i);
    const calls = app.calls.slice(start);
    assert.equal(calls.length, 10);
    assert.equal(new Set(calls.map(c => c.endpoint)).size, 10);
    assert.ok(readOnly(calls));
  } finally { stock.resolve(response(dualInventory)); }
  await Promise.all([check, second]);
  assert.match(app.get('checkStatus').textContent, /\d{2}:\d{2}:\d{2}/);
  assert.doesNotMatch(app.get('checkStatus').textContent, /Samucar/);
  assert.ok(!app.get('stockActionDetails').open);
  assert.equal(app.get('manualStatus').textContent, '');
  assert.match(app.get('manualHint').textContent, /terminou/);
  const result = app.get('checkDetails').textContent;
  assert.match(result, /Catálogo sincronizado das três origens: 3 viaturas/);
  assert.match(result, /Samucar\D{0,8}3|3\D{0,8}Samucar/i);
  assert.match(result, /AutoValorPT\D{0,8}1|1\D{0,8}AutoValorPT/i);
  assert.equal(button.disabled, false);
});

test('full check accepts the combined catalogue and a Standvirtual account fallback without claiming a raw inventory check', async () => {
  const catalogue = { ok: true, items: [
    { id: 'IDstock01', sources: ['Samucar', 'AutoValorPT'] },
    { id: 'SAM' + 'a'.repeat(32), sources: ['Samucar · site'] },
    { id: 'IDstock03', sources: ['Standvirtual'] }
  ] };
  const app = await dashboard({ cycle: finishedCycle(),
    fetch: path => path.includes(manualStockAction) ? response(catalogue) : null });
  await app.get('runNow').handlers.click();
  assert.equal(app.get('checkDetails').textContent,
    'Catálogo sincronizado das três origens: 3 viaturas. Por origem: Standvirtual Samucar · 1; Standvirtual AutoValorPT · 1; Site Samucar · 1; Standvirtual (conta por confirmar) · 1.');
  assert.doesNotMatch(app.get('checkDetails').textContent, /Antes da seleção|inventário bruto|consulta direta/i);
  assert.doesNotMatch(app.get('checkStatus').textContent, /Catálogo das três origens por consultar|Montras do Standvirtual/);
  assert.match(app.get('checkStatus').textContent, /^36 viaturas · 7 elétricos · 29 híbridos/);
  assert.equal(app.get('runNow').disabled, false);
  assert.ok(readOnly(app.calls));
});

test('full check keeps an unknown catalogue source unconfirmed without reporting an empty stock', async () => {
  const app = await dashboard({ cycle: finishedCycle(), fetch: path => path.includes(manualStockAction)
    ? response({ ok: true, items: [{ id: 'IDstock01', sources: ['Samucar', 'Origem desconhecida'] }] }) : null });
  await app.get('runNow').handlers.click();
  assert.match(app.get('checkStatus').textContent, /Catálogo das três origens por consultar/);
  assert.equal(app.get('checkDetails').textContent, '');
  assert.doesNotMatch(app.get('checkStatus').textContent, /0 viaturas/);
  assert.ok(readOnly(app.calls));
});

test('full check joins the initial channel reads and waits for the last slow channel without a duplicate GET', async () => {
  const catalog = Promise.withResolvers();
  const app = await dashboard({ cycle: finishedCycle(), fetch: path => {
    if (path.includes(manualStockAction)) return response(dualInventory);
    if (path.includes('integration=meta-catalog&action=status')) return catalog.promise;
    return null;
  } });
  const button = app.get('runNow');
  const check = button.handlers.click();
  try {
    await settle(); assert.equal(button.disabled, true);
    assert.equal(app.calls.filter(c => c.endpoint.includes('integration=meta-catalog&action=status')).length, 1);
    assert.equal(app.calls.filter(c => c.endpoint.includes(manualStockAction)).length, 1);
  } finally { catalog.resolve(response({ configuration: { enabled: true } })); }
  await check;
  assert.match(app.get('checkDetails').textContent, /Samucar/i);
  assert.equal(button.disabled, false);
  assert.ok(readOnly(app.calls));
});

test('full check exposes a failed Meta lookup and a failed synchronized catalogue lookup beside the button', async () => {
  let rejectReads = false;
  const app = await dashboard({ cycle: finishedCycle(), fetch: path => {
    if (rejectReads && path.includes('integration=meta-catalog&action=status')) return response({ error: 'unavailable' }, 503);
    if (path.includes(manualStockAction)) return response({ error: 'source_timeout' }, 503);
    return null;
  } });
  rejectReads = true;
  await app.get('runNow').handlers.click();
  const result = app.get('checkStatus').textContent;
  assert.match(result, /catálogo/i);
  assert.match(result, /Catálogo das três origens por consultar/);
  assert.match(result, /incomplet|por consultar|parcial|indisponíve|sem resposta|não foi possível|por confirmar|falh/i);
  assert.doesNotMatch(result, /0 viaturas/);
  assert.ok(readOnly(app.calls));
});

test('checking results from the installed shortcut cannot resume a cycle that changes state during the check', async () => {
  for (const entry of [{ pathname: '/stock-rapido.html' }, { hash: '#atalho' }]) {
  let state = finishedCycle();
  const app = await dashboard({ ...entry, fetch: path => {
    if (path.includes('mode=manual')) return response(state);
    if (path.includes(manualStockAction)) return response(dualInventory);
    return null;
  } });
  state = { ok: true, status: 'queued', stalled: true, day: today(), startedAt: new Date(Date.now() - 180000).toISOString() };
  await app.get('runNow').handlers.click();
  assert.ok(readOnly(app.calls));
  assert.equal(app.get('runNow').textContent, 'Continuar atualização');
  }
});

test('creative details show source links and select electric or extra artwork without publishing', async () => {
  const post = { date: today(), format: 'IMAGE', slideCount: 1, title: 'Novidades', provisional: true, simulatorUrl: 'https://carregador.vercel.app/',
    sources: [{ label: 'ACP', url: 'https://www.acp.pt/novidades' }, { label: 'Inválido', url: 'https://www.acp.pt.example.org' }],
    images: ['/api/stock?integration=editorial-image&v=v2'] };
  const app = await dashboard({ editorial: {ok: true, nextPost: post} });
  assert.equal(app.get('editorialSimulator').href, post.simulatorUrl);
  assert.equal(app.get('editorialCreditSimulator').hidden, true);
  assert.equal(app.get('editorialSourceList').children.length, 1);
  assert.equal(app.get('editorialSourceList').children[0].children[0].href, 'https://www.acp.pt/novidades');
  assert.equal(app.get('editorialImage').src, undefined);
  app.get('editorialPanel').open = true; app.get('editorialPanel').handlers.toggle();
  assert.match(app.get('editorialImage').src, /&v=v2$/);
  assert.match(app.get('editorialDate').textContent, /fontes e a legenda serão preparadas/);
  post.images = ['/api/stock?integration=editorial-image&version=v1&extra=1']; post.sources = []; delete post.simulatorUrl;
  post.creditSimulatorUrl = 'https://credicarros.vercel.app/simulador-ano.html';
  await app.get('refreshButton').handlers.click();
  assert.match(app.get('editorialImage').src, /&v=v1&extra=1$/);
  assert.equal(app.get('editorialSimulator').href, undefined);
  assert.equal(app.get('editorialCreditSimulator').href, post.creditSimulatorUrl);
  assert.equal(app.get('editorialSources').hidden, true);
  assert.ok(app.calls.every(call => !call.init.method || call.init.method === 'GET'));
});

test('stock remains verified while a separate publication overview reports a live Story warning', async () => {
  let story = { configuration: { enabled: true }, lastResult: { status: 'published', at: startedAt } };
  const app = await dashboard({ cycle: finishedCycle(), whatsapp: { device: { valid: true } },
    catalog: { lastResult: { checkedAt: startedAt, catalogConfirmed: true, sourceCount: 9 } },
    fetch: path => path.includes('action=stories-status') ? response(story) : null });
  assert.equal(app.get('checkStatus').textContent, '36 viaturas · 7 elétricos · 29 híbridos · EletriGO · 36 anúncios visíveis · 0 anúncios retidos · Verificação concluída');
  assert.ok(!app.get('stockActionDetails').open);
  story = { ...story, active: { phase: 'unknown' } };
  await app.get('refreshButton').handlers.click();
  assert.equal(app.get('checkStatus').textContent, '36 viaturas · 7 elétricos · 29 híbridos · EletriGO · 36 anúncios visíveis · 0 anúncios retidos · Verificação concluída');
  assert.match(app.get('publicationOverview').textContent, /Story por confirmar/);
  assert.doesNotMatch(app.get('checkStatus').className, /attention/);
});

test('compact stock overview uses current counts, distinguishes zero from a missing count and flags diverging catalog numbers', async () => {
  const catalog = { lastResult: { checkedAt: startedAt, catalogConfirmed: true, sourceCount: 9, actualCount: 9 } };
  let inventory = response({ ok: false }, 503);
  const app = await dashboard({ cycle: finishedCycle(), catalog, whatsapp: { device: { valid: true } },
    fetch: path => path.includes('view=summary') ? inventory : path.includes(manualStockAction) ? response(dualInventory) : null });
  assert.match(app.get('checkStatus').textContent, /Stock das três origens por consultar/);
  assert.doesNotMatch(app.get('checkStatus').textContent, /9 viaturas|0 viaturas|concluída/);
  inventory = response({ ok: true, total: 0, electric: 0, hybrid: 0 });
  await app.get('runNow').handlers.click();
  assert.match(app.get('checkStatus').textContent, /0 viaturas · 0 elétricos · 0 híbridos · Contagem do catálogo WhatsApp por atualizar/);
});

test('an uncertain archived Story cannot override the current publication results', async () => {
  const cycle = finishedCycle();
  cycle.verification.story = { status: 'unverified', ok: false };
  const app = await dashboard({ cycle });
  assert.doesNotMatch(app.get('checkStatus').textContent, /Story por confirmar/);
  assert.doesNotMatch(app.get('publicationOverview').textContent, /Story por confirmar/);
  assert.equal(app.get('cycleBadge').textContent, 'Arquivo');
  assert.ok(!app.get('stockActionDetails').open);
  assert.doesNotMatch(app.get('checkStatus').textContent, /concluída/);
});

function selectionDashboard(review, submit, options = {}) {
  const posts = [];
  const make = dashboard({ ...options, fetch: async (endpoint, init) => {
    if (endpoint.includes('integration=stock-selection')) {
      if (init.method === 'POST') {
        const body = JSON.parse(init.body);
        posts.push(body);
        assert.equal(init.credentials, 'same-origin');
        return submit ? submit(body) : response({ ok: true, whatsapp: { status: 'import_requested' } });
      }
      return response({ ok: true, review });
    }
    return options.fetch?.(endpoint, init);
  } });
  return make.then(app => ({ ...app, posts }));
}
function candidate(id, source, fields = {}) {
  return { id, title: 'Renault ZOE', sources: [source], fuel: 'Elétrico', fuelPriority: 0, price: '12990.00 EUR', year: 2021, mileage: 48200,
    link: 'https://www.standvirtual.com/carros/anuncio/' + id, duplicateIds: [], possibleDuplicateIds: [], ...fields };
}
test('website candidates open on demand and a single explicit reviewed choice includes acknowledged Standvirtual matches', async () => {
  const posts = [];
  const primary = {id:'ID8ABCDE',title:'Tesla Model Y Long Range',year:2021,mileage:126000,price:29990,sources:['autovalorpt'],url:'https://www.standvirtual.com/carros/anuncio/tesla-ID8ABCDE.html'};
  const website = {id:'SAM'+'a'.repeat(32),title:'Tesla Model Y LR',fuel:'Elétrico',year:2021,mileage:127000,price:29990,
    images:['https://www.samucar.pt/api/images/migrated/1/1.jpg'],url:'https://www.samucar.pt/viaturas/tesla-aabbcc',possibleDuplicates:[primary]};
  const app = await dashboard({fetch: (endpoint,init) => {
    if (!endpoint.includes('source=samucar-website')) return;
    if (init.method === 'POST') { posts.push(JSON.parse(init.body)); return response({ok:true,id:website.id,sync:{status:'queued'}}); }
    return response({ok:true,review:{revision:'c'.repeat(64),pending:posts.length ? [] : [website],approvedCount:posts.length}});
  }});
  assert.equal(app.calls.some(c => c.endpoint.includes('source=samucar-website')),false);
  app.get('samucarPick').open = true; await app.get('samucarPick').handlers.toggle();
  const row = app.get('samucarPickRows').children[0];
  assert.equal(row.children[0].href,website.url); assert.equal(row.children[2].children[0].href,primary.url);
  assert.match(row.children[2].children[0].textContent,/AutoValorPT/);
  const check = row.children[3].children[0], button = row.children[4];
  assert.equal(button.disabled,true); await button.handlers.click(); assert.deepEqual(posts,[]);
  check.checked = true; check.handlers.change();
  assert.equal(button.disabled,false); await button.handlers.click();
  assert.deepEqual(posts,[{revision:'c'.repeat(64),id:website.id,photosConfirmed:true,distinctFrom:[primary.id]}]);
  assert.equal(app.get('samucarPickRows').children.length,0);
  assert.match(app.get('samucarPickResult').textContent,/atualização.*iniciada/);
});
test('stock decision shows both accounts, prevents choosing confirmed duplicates twice and posts only on confirmation', async () => {
  const review = { revision: 'revision-a', defaultIds: ['A'], pending: [
    candidate('A','samucar',{duplicateIds:['B']}), candidate('B','autovalorpt',{duplicateIds:['A']})] };
  const app = await selectionDashboard(review);
  assert.match(app.get('stockPickStatus').textContent,/2 anúncios.*inclui 1 viatura/);
  assert.equal(app.get('stockPickActions').hidden,false);
  app.get('stockPickChoose').handlers.click();
  const [group] = app.get('stockPickRows').children;
  assert.equal(group.children[0].textContent,'100% elétricos');
  const [, first, second] = group.children;
  assert.match(first.children[0].children[1].children[1].textContent,/Samucar/);
  assert.match(second.children[0].children[1].children[1].textContent,/AutoValorPT/);
  const a = first.children[0].children[0], b = second.children[0].children[0];
  assert.equal(a.checked,false); assert.equal(b.checked,false);
  a.checked=true; a.handlers.change();
  b.checked=true; b.handlers.change();
  assert.equal(a.checked,false); assert.equal(b.checked,true);
  assert.equal(app.posts.length,0);
  await Promise.all([app.get('stockPickSave').handlers.click(),app.get('stockPickSave').handlers.click()]);
  assert.deepEqual(app.posts,[{revision:'revision-a',mode:'choose',selectedIds:['B']}]);
  assert.match(app.get('stockPickResult').textContent,/Meta está a processar/);
});

test('stock selection keeps all electrics above hybrids even when both accounts contain both fuels', async () => {
  const review = { revision: 'fuel-groups', defaultIds: ['A', 'B', 'C', 'D'], pending: [
    candidate('A', 'samucar', { fuel: 'Híbrido-Gasolina', fuelPriority: 1 }),
    candidate('B', 'samucar'),
    candidate('C', 'autovalorpt', { fuel: 'Gasolina / Elétrico', fuelPriority: 1 }),
    candidate('D', 'autovalorpt'),
  ] };
  const app = await selectionDashboard(review);
  app.get('stockPickChoose').handlers.click();
  const groups = app.get('stockPickRows').children;
  assert.deepEqual(groups.map(group => group.children[0].textContent), ['100% elétricos', 'Híbridos']);
  assert.deepEqual(groups.map(group => group.children.slice(1).map(row => row.children[1].href.split('/').at(-1))),
    [['B', 'D'], ['A', 'C']]);
  assert.equal(app.posts.length, 0);
});

test('including all new vehicles approves only the pending batch without restoring older exclusions', async () => {
  const review = { revision: 'suggestion', defaultIds: ['A'], pending: [candidate('A','samucar',{possibleDuplicateIds:['B']})],
    related:[candidate('B','autovalorpt',{title:'Renault ZOE Intens'})] };
  const app = await selectionDashboard(review);
  app.get('stockPickChoose').handlers.click();
  assert.equal(app.posts.length,0);
  assert.match(app.get('stockPickHelp').textContent,/até pedires a reposição/);
  const note = app.get('stockPickRows').children[0].children[1].children.at(-1);
  assert.match(note.textContent,/Possível duplicado/);
  assert.match(note.children[0].textContent,/AutoValorPT.*ZOE Intens/);
  assert.match(note.children[0].href,/\/B$/);
  await app.get('stockPickAll').handlers.click();
  assert.deepEqual(app.posts,[{revision:'suggestion',mode:'all'}]);
  assert.deepEqual(app.calls.filter(call => call.init.method === 'POST').map(call => call.endpoint),
    ['/api/stock?integration=stock-selection']);
});

test('an explicit empty decision is supported and a stale list reloads before another submission',async () => {
  const review = { revision:'batch-1', defaultIds:['A'], pending:[candidate('A','samucar')] };
  const app = await selectionDashboard(review, () => {
    review.revision='batch-2'; review.pending=[]; review.defaultIds=[];
    return response({error:'stock_selection_changed'},409);
  });
  app.get('stockPickChoose').handlers.click();
  assert.equal(app.get('stockPickSave').textContent,'Ignorar estes anúncios');
  await app.get('stockPickSave').handlers.click();
  assert.deepEqual(app.posts,[{revision:'batch-1',mode:'choose',selectedIds:[]}]);
  assert.match(app.get('stockPickResult').textContent,/lista mudou/);
  assert.equal(app.get('stockPickActions').hidden,true);
  assert.equal(app.get('stockPickRows').children.length,0);
});

test('catalogue source details never replace the current combined app and WhatsApp stock count', async () => {
  const review = { revision: 'counts', pending: [], defaultIds: [], sourceCount: 9, approvedCount: 7 };
  const app = await selectionDashboard(review, null, { cycle: finishedCycle(), whatsapp: { device: { valid: true } },
    catalog: { lastResult: { checkedAt: startedAt, catalogConfirmed: true, sourceCount: 36, actualCount: 36 } },
    fetch: path => path.includes(manualStockAction) ? response(dualInventory) : null });
  assert.match(app.get('checkStatus').textContent, /^36 viaturas · 7 elétricos · 29 híbridos/);
  await app.get('runNow').handlers.click();
  assert.match(app.get('checkStatus').textContent, /^36 viaturas · 7 elétricos · 29 híbridos/);
  assert.doesNotMatch(app.get('checkStatus').textContent, /Contagem do catálogo WhatsApp por atualizar/);
  assert.match(app.get('checkDetails').textContent, /Catálogo sincronizado das três origens: 3 viaturas/);
});

test('site and App Store results expose verified stock separately from installed iPhone state', async () => {
  const app = await dashboard();
  assert.equal(app.get('siteSyncBadge').textContent, 'Stock conferido no site');
  assert.equal(app.get('siteSyncBadge').className, 'badge good');
  assert.equal(app.get('siteSourceCount').textContent, '36');
  assert.equal(app.get('siteActualCount').textContent, '36');
  assert.equal(app.get('siteMatchedCount').textContent, '36');
  assert.match(app.get('siteSyncSummary').textContent, /Viaturas, preços e dados principais/);
  assert.match(app.get('siteSyncTime').textContent, /Dados do site atualizados em.*Verificação de/);
  assert.equal(app.get('appSyncBadge').textContent, 'Catálogo disponível para a app');
  assert.equal(app.get('appSyncBadge').className, 'badge good');
  assert.equal(app.get('appSyncCount').textContent, '36');
  assert.equal(app.get('appElectricCount').textContent, '7');
  assert.equal(app.get('appHybridCount').textContent, '29');
  for (const id of ['siteOrderBadge', 'appOrderBadge']) {
    assert.equal(app.get(id).textContent, '100% elétricos primeiro');
    assert.equal(app.get(id).className, 'badge good');
  }
  assert.doesNotMatch(app.get('appSyncSummary').textContent, /iPhones? sincronizado|instalações? atualizada/i);
  assert.match(app.get('appSyncTime').textContent, /Stock atualizado em.*Verificação de/);
  assert.equal(app.calls.filter(call => call.endpoint.includes('integration=channel-sync')).length, 1);
  assert.ok(readOnly(app.calls));
  const html = await readFile(new URL('../rotina.html', import.meta.url), 'utf8');
  assert.match(html, /id="siteSyncPanel"/);
  assert.match(html, /id="appSyncPanel"/);
  assert.match(html, /cada iPhone faz a sua própria atualização/);
  assert.doesNotMatch(html, /Ordem no WhatsApp por confirmar/);
  assert.match(html, /atualizações automáticas e manuais/);
});

test('matching counts cannot imply electric-first ordering and malformed order evidence stays unconfirmed', async () => {
  const destinations = synchronizedDestinations();
  destinations.app.electricFirst = false;
  destinations.site.electricFirst = false;
  const app = await dashboard({ destinations });
  for (const id of ['siteOrderBadge', 'appOrderBadge']) {
    assert.equal(app.get(id).textContent, 'Ordem a corrigir');
    assert.equal(app.get(id).className, 'badge error');
  }
  assert.match(app.get('checkStatus').textContent, /Site EletriGO · ordem a corrigir/);
  assert.match(app.get('checkStatus').textContent, /App iPhone · ordem a corrigir/);
  assert.doesNotMatch(app.get('appSyncSummary').textContent, /elétricos em primeiro/);
  destinations.app.electricFirst = 'true';
  delete destinations.site.electricFirst;
  await app.get('refreshButton').handlers.click();
  for (const id of ['siteOrderBadge', 'appOrderBadge']) {
    assert.equal(app.get(id).textContent, 'Ordem por confirmar');
    assert.equal(app.get(id).className, 'badge pending');
  }
});

test('confirmed withdrawals explain the difference between source and public stock', async () => {
  const destinations = synchronizedDestinations();
  Object.assign(destinations.site, { sourceCount: 30, actualCount: 27, matchedCount: 27, moderatedCount: 3 });
  const app = await dashboard({ destinations });
  assert.equal(app.get('siteSyncBadge').className, 'badge pending');
  assert.equal(app.get('siteSyncBadge').textContent, '3 anúncios retidos');
  assert.equal(app.get('siteSourceCount').textContent, '30');
  assert.equal(app.get('siteActualCount').textContent, '27');
  assert.match(app.get('siteSyncSummary').textContent, /3 anúncios retidos por retirada registada/);
  assert.match(app.get('checkStatus').textContent, /3 anúncios retidos/);
  destinations.site.moderatedCount = 2;
  await app.get('refreshButton').handlers.click();
  assert.equal(app.get('siteSyncBadge').textContent, 'Sincronização por confirmar');
});

test('site discrepancies remain visible alongside a healthy app and are included in verify-all', async () => {
  const destinations = synchronizedDestinations();
  destinations.site = { ...destinations.site, status: 'mismatch', sourceCount: 36, actualCount: 35, matchedCount: 33, missingCount: 2, extraCount: 1, changedCount: 1 };
  const app = await dashboard({ cycle: finishedCycle(), destinations });
  assert.equal(app.get('siteSyncBadge').className, 'badge error');
  assert.match(app.get('siteSyncSummary').textContent, /Em falta no site: 2.*A mais no site: 1.*Com dados diferentes: 1/);
  assert.equal(app.get('appSyncBadge').className, 'badge good');
  assert.match(app.get('checkStatus').textContent, /Site EletriGO · diferenças no stock/);
  const initialReads = app.calls.filter(call => call.endpoint.includes('integration=channel-sync')).length;
  await app.get('runNow').handlers.click();
  assert.equal(app.calls.filter(call => call.endpoint.includes('integration=channel-sync')).length, initialReads + 1);
  assert.ok(readOnly(app.calls));
});

test('a missing site gallery remains pending without hiding the verified electric-first order', async () => {
  const destinations = synchronizedDestinations();
  destinations.site = { ...destinations.site, status: 'unverified', reason: 'photos_pending', noPhotoCount: 1 };
  const app = await dashboard({ destinations });
  assert.equal(app.get('siteSyncBadge').textContent, '1 viatura sem fotografias');
  assert.equal(app.get('siteSyncBadge').className, 'badge pending');
  assert.match(app.get('siteSyncSummary').textContent, /viaturas e os preços coincidem.*galeria por rever/);
  assert.equal(app.get('siteOrderBadge').textContent, '100% elétricos primeiro');
  assert.equal(app.get('siteOrderBadge').className, 'badge good');
  destinations.site.reason = 'partial_catalogue';
  destinations.site.electricFirst = null;
  await app.get('refreshButton').handlers.click();
  assert.equal(app.get('siteOrderBadge').textContent, 'Ordem por confirmar');
  assert.ok(readOnly(app.calls));
});

test('stale or malformed destination evidence never produces a green synchronization badge', async () => {
  const destinations = synchronizedDestinations();
  destinations.app.status = 'stale';
  destinations.site.missingCount = 1;
  const app = await dashboard({ destinations });
  assert.equal(app.get('appSyncBadge').textContent, 'Stock por atualizar');
  assert.equal(app.get('appSyncBadge').className, 'badge pending');
  assert.equal(app.get('appSyncCount').textContent, '36');
  assert.equal(app.get('siteSyncBadge').textContent, 'Sincronização por confirmar');
  assert.equal(app.get('siteSyncBadge').className, 'badge pending');
  assert.match(app.get('checkStatus').textContent, /App iPhone · stock por atualizar/);
  destinations.app = { ...destinations.app, status: 'available', total: '36', revision: 'not-a-revision' };
  destinations.site = { ...destinations.site, missingCount: 0, checkedAt: '' };
  await app.get('refreshButton').handlers.click();
  assert.equal(app.get('appSyncBadge').className, 'badge error');
  assert.equal(app.get('appSyncCount').textContent, '—');
  assert.notEqual(app.get('siteSyncBadge').className, 'badge good');
  assert.match(app.get('checkStatus').textContent, /App iPhone · catálogo por confirmar/);
});

test('destination read failures replace prior success while other channel results remain available', async () => {
  let fail = false;
  const app = await dashboard({ fetch: endpoint => fail && endpoint.includes('integration=channel-sync') ? response({ error: 'channel_sync_unavailable' }, 503) : null });
  assert.equal(app.get('appSyncBadge').className, 'badge good');
  fail = true;
  await app.get('refreshButton').handlers.click();
  assert.equal(app.get('siteSyncBadge').textContent, 'Leitura indisponível');
  assert.equal(app.get('appSyncBadge').textContent, 'Catálogo por confirmar');
  for (const id of ['siteSourceCount', 'siteActualCount', 'siteMatchedCount', 'appSyncCount', 'appElectricCount', 'appHybridCount']) assert.equal(app.get(id).textContent, '—');
  assert.equal(app.get('appSyncTime').textContent, '');
  assert.equal(app.get('siteSyncTime').textContent, '');
  for (const id of ['siteOrderBadge', 'appOrderBadge']) assert.equal(app.get(id).textContent, 'Ordem por confirmar');
  assert.match(app.get('dashboardStatus').textContent, /Alguns registos/);
  assert.equal(app.get('dashboardView').hidden, false);
  assert.notEqual(app.get('catalogBadge').textContent, 'Por consultar');
});

test('destination authorization loss clears app and site status and closes private result panels', async () => {
  let expired = false;
  const app = await dashboard({ fetch: endpoint => expired && endpoint.includes('integration=channel-sync') ? response({ error: 'private_access_required' }, 401) : null });
  app.get('siteSyncPanel').open = true;
  app.get('appSyncPanel').open = true;
  expired = true;
  await app.get('refreshButton').handlers.click();
  assert.equal(app.get('dashboardView').hidden, true);
  for (const id of ['siteSyncBadge', 'appSyncBadge']) assert.equal(app.get(id).textContent, 'Por consultar');
  for (const id of ['siteOrderBadge', 'appOrderBadge']) assert.equal(app.get(id).textContent, 'Ordem por consultar');
  for (const id of ['siteSyncPanel', 'appSyncPanel']) assert.equal(app.get(id).open, false);
  for (const id of ['siteSourceCount', 'siteActualCount', 'siteMatchedCount', 'appSyncCount', 'appElectricCount', 'appHybridCount']) assert.equal(app.get(id).textContent, '—');
  for (const id of ['siteSyncSummary', 'siteSyncTime', 'appSyncSummary', 'appSyncTime']) assert.equal(app.get(id).textContent, '');
});

test('synchronize now runs again after a finished daily cycle and reports the removed Zoe without social posts', async () => {
  let runs = 0;
  const result = () => ({ ok: true, status: 'finished', jobId: 'sync-' + runs, updatedAt: new Date().toISOString(),
    source: { confirmed: true, beforeCount: runs === 1 ? 26 : 25, afterCount: 25, removed: runs === 1 ? [{ id: 'ID8Q1pLS', title: 'Renault Zoe' }] : [], added: [] },
    app: { confirmed: true, electricFirst: true }, site: { status: 'synced', confirmed: true, electricFirst: true }, catalog: { confirmed: true, catalogConfirmed: true } });
  const app = await dashboard({ cycle: finishedCycle(), fetch: (endpoint, init) => {
    if (!endpoint.includes('integration=catalog-sync')) return null;
    if (init.method === 'POST') { runs++; return response(result(), 202); }
    return response(runs ? result() : { ok: true, status: 'idle' });
  } });
  assert.equal(app.get('syncNow').textContent, 'Sincronizar tudo');
  await app.get('syncNow').handlers.click();
  assert.equal(runs, 1);
  assert.match(app.get('syncChanges').textContent, /26 → 25.*Retiradas: Renault Zoe/);
  assert.match(app.get('syncStatus').textContent, /Última sincronização concluída/);
  assert.equal(app.get('syncNow').disabled, false);
  await app.get('syncNow').handlers.click();
  assert.equal(runs, 2);
  assert.equal(app.get('syncNow').textContent, 'Sincronização concluída');
  assert.equal(app.get('syncNow').dataset.syncState, 'success');
  assert.equal(app.calls.filter(call => call.init.method === 'POST').length, 2);
  assert.ok(app.calls.filter(call => call.init.method === 'POST').every(call => call.endpoint === '/api/stock?integration=catalog-sync&action=start'));
});

test('synchronize now deduplicates taps, polls only active work and refreshes counts after completion', async () => {
  let accept; let active = false; let finished = false;
  const app = await dashboard({ cycle: finishedCycle(), fetch: (endpoint, init) => {
    if (endpoint.includes('integration=catalogue-app') && finished) return response({ ok: true, total: 25, electric: 4, hybrid: 21 });
    if (!endpoint.includes('integration=catalog-sync')) return null;
    if (init.method === 'POST') return new Promise(resolve => { accept = () => { active = true; resolve(response({ ok: true, status: 'running', jobId: 'one', step: 'source' }, 202)); }; });
    return response(!active ? { ok: true, status: 'idle' } : finished
      ? { ok: true, status: 'finished', jobId: 'one', updatedAt: new Date().toISOString(), source: { confirmed: true, beforeCount: 26, afterCount: 25 }, app: { confirmed: true, electricFirst: true }, site: { status: 'synced', confirmed: true, electricFirst: true }, catalog: { confirmed: true, catalogConfirmed: true } }
      : { ok: true, status: 'running', jobId: 'one', step: 'site' });
  } });
  const before = app.calls.length;
  app.tickSync(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.calls.length, before);
  const first = app.get('syncNow').handlers.click();
  await app.get('syncNow').handlers.click();
  assert.equal(app.calls.filter(call => call.init.method === 'POST').length, 1);
  accept(); await first;
  assert.equal(app.get('syncNow').disabled, true);
  assert.match(app.get('syncStatus').textContent, /site EletriGO agora/);
  const runningReads = app.calls.length;
  app.document.hidden = true; app.tickSync(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.calls.length, runningReads);
  app.document.hidden = false; finished = true; app.tickSync(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.get('syncNow').disabled, false);
  assert.match(app.get('checkStatus').textContent, /25 viaturas · 4 elétricos · 21 híbridos/);
  const done = app.calls.length;
  app.tickSync(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.calls.length, done);
});

test('completed synchronization reads fresh counts after an older dashboard request finally returns', async () => {
  const oldCatalogRead = Promise.withResolvers();
  let committed = false, catalogReads = 0, summaryReads = 0;
  const completed = { ok: true, status: 'finished', jobId: 'fresh-after-old-read', updatedAt: new Date().toISOString(),
    source: { confirmed: true, beforeCount: 26, afterCount: 25, removed: [{ title: 'Renault Zoe' }] },
    app: { confirmed: true, electricFirst: true }, site: { status: 'synced', confirmed: true, electricFirst: true }, catalog: { confirmed: true, catalogConfirmed: true } };
  const app = await dashboard({ cycle: finishedCycle(), fetch: (endpoint, init) => {
    if (endpoint.includes('integration=meta-catalog&action=status') && ++catalogReads === 1) return oldCatalogRead.promise;
    if (endpoint.includes('integration=catalogue-app') && endpoint.includes('view=summary')) {
      summaryReads++;
      return response({ ok: true, total: committed ? 25 : 26, electric: committed ? 4 : 5, hybrid: 21 });
    }
    if (!endpoint.includes('integration=catalog-sync')) return null;
    if (init.method === 'POST') committed = true;
    return response(committed ? completed : { ok: true, status: 'idle' });
  } });
  try {
    assert.equal(summaryReads, 1);
    await app.get('syncNow').handlers.click();
    assert.match(app.get('syncStatus').textContent, /Última sincronização concluída/);
    assert.equal(summaryReads, 1, 'completion waits for the old dashboard read before issuing its new read');
  } finally { oldCatalogRead.resolve(response({ configuration: { enabled: true } })); }
  await settle();
  assert.equal(summaryReads, 2, 'the completed job must not reuse a response requested before the stock changed');
  assert.equal(catalogReads, 2);
  assert.match(app.get('checkStatus').textContent, /25 viaturas · 4 elétricos · 21 híbridos/);
  assert.doesNotMatch(app.get('checkStatus').textContent, /26 viaturas/);
  assert.equal(app.calls.filter(call => call.init.method === 'POST').length, 1);
});

test('partial synchronization does not claim destination success and expired sessions clear its private result', async () => {
  let expired = false;
  const app = await dashboard({ fetch: endpoint => {
    if (!endpoint.includes('integration=catalog-sync')) return null;
    return expired ? response({ error: 'private_access_required' }, 401)
      : response({ ok: false, status: 'partial', jobId: 'partial', source: { confirmed: true, beforeCount: 26, afterCount: 25, removed: [{ title: 'Renault Zoe' }] },
        site: { status: 'unverified' }, catalog: { status: 'import_pending', catalogConfirmed: false } });
  } });
  assert.match(app.get('syncStatus').textContent, /destinos por confirmar/);
  assert.doesNotMatch(app.get('syncStatus').textContent, /Sincronização concluída/);
  assert.match(app.get('syncChanges').textContent, /Site EletriGO: atualização por confirmar.*Meta \/ WhatsApp: atualização por confirmar/);
  assert.equal(app.get('syncNow').disabled, false);
  expired = true; await app.get('refreshButton').handlers.click();
  assert.equal(app.get('dashboardView').hidden, true);
  assert.equal(app.get('syncNow').disabled, true);
  assert.equal(app.get('syncStatus').textContent, '');
  assert.equal(app.get('syncChanges').textContent, '');
});

test('a lost start response checks the active sync instead of submitting a second import', async () => {
  let posted = false;
  const app = await dashboard({ fetch: (endpoint, init) => {
    if (!endpoint.includes('integration=catalog-sync')) return null;
    if (init.method === 'POST') { posted = true; throw Error('connection_lost'); }
    return response(posted ? { ok: true, status: 'running', jobId: 'accepted', step: 'catalog' } : { ok: true, status: 'idle' });
  } });
  await app.get('syncNow').handlers.click();
  assert.equal(app.calls.filter(call => call.init.method === 'POST').length, 1);
  assert.equal(app.get('syncNow').disabled, true);
  assert.match(app.get('syncStatus').textContent, /catálogo Meta/);
});

test('an expired sync before source confirmation never claims that the stock was updated', async () => {
  const app = await dashboard({ fetch: endpoint => endpoint.includes('integration=catalog-sync')
    ? response({ ok: false, status: 'partial', reason: 'sync_interrupted', jobId: 'interrupted',
      source: { status: 'pending', confirmed: false }, site: { status: 'pending' }, catalog: { status: 'pending' } }) : null });
  assert.match(app.get('syncStatus').textContent, /sincronização ficou por confirmar/);
  assert.doesNotMatch(app.get('syncStatus').textContent, /stock foi atualizado|Sincronização concluída/);
  assert.equal(app.get('syncNow').disabled, false);
});

test('a verified recovered Story replaces the old timeout in the live dashboard without claiming publication', async () => {
  const id = 'ID8Q1tsD';
  const story = { status: 'failed', reason: 'video_render_timeout', at: startedAt, id };
  const recovered = { status: 'preview_ready', id, checkedAt: startedAt, publicationConfirmed: false };
  const app = await dashboard({ fetch: endpoint => {
    if (endpoint.includes('integration=instagram-sync&action=status')) return response({ configuration: { enabled: true }, lastResult: { status: 'published', at: startedAt, id } });
    if (endpoint.includes('action=stories-status')) return response({ configuration: { enabled: true }, lastResult: story, recovery: recovered });
  } });
  assert.equal(app.get('instagramBrief').textContent, 'Foto publicada · Story com vídeo pronto (publicação manual)');
  assert.equal(app.get('instagramBrief').className, 'badge good');
  assert.match(app.get('storySummary').textContent, /Vídeo recuperado.*publicação manual/);
  assert.match(app.get('storySummary').textContent, /Última falha histórica/);
  assert.doesNotMatch(app.get('checkStatus').textContent, /Story por criar: tempo esgotado/);
  assert.ok(app.calls.every(call => !call.init.method || call.init.method === 'GET'));
  recovered.id = 'ID8other1';
  await app.get('refreshButton').handlers.click();
  assert.match(app.get('instagramBrief').textContent, /tempo esgotado/);
});

test('uma falha temporária de leitura do stock é recuperada sem avisos nem novos envios', async () => {
  let reads = 0;
  const app = await dashboard({ fetch: endpoint => {
    if (endpoint.includes('integration=catalogue-app') && endpoint.includes('view=summary') && ++reads === 1)
      return response({ ok: false, error: 'catalogue_unavailable' }, 503);
    return null;
  } });
  assert.equal(reads, 2);
  assert.equal(app.get('dashboardStatus').textContent, '');
  assert.match(app.get('checkStatus').textContent, /36 viaturas/);
  assert.ok(app.calls.every(call => !call.init.method || call.init.method === 'GET'));
});

test('uma falha persistente identifica o serviço e limita a repetição a uma leitura', async () => {
  let reads = 0;
  const app = await dashboard({ fetch: endpoint => {
    if (endpoint.includes('integration=catalogue-app') && endpoint.includes('view=summary')) {
      reads++;
      return response({ ok: false, error: 'catalogue_unavailable' }, 503);
    }
    return null;
  } });
  assert.equal(reads, 2);
  assert.match(app.get('dashboardStatus').textContent, /stock do catálogo/);
  assert.match(app.get('checkStatus').textContent, /Stock das três origens por consultar/);
  assert.equal(app.get('appSyncBadge').className, 'badge good');
  assert.ok(app.calls.every(call => !call.init.method || call.init.method === 'GET'));
});

test('Story à espera da decisão manual é um estado normal, sem publicação automática', async () => {
  const app = await dashboard({ fetch: endpoint => {
    if (endpoint.includes('integration=instagram-sync&action=status')) return response({ configuration: { enabled: true }, lastResult: { status: 'published', at: startedAt } });
    if (endpoint.includes('stories-status')) return response({ configuration: { enabled: true }, lastResult: { status: 'reset', at: startedAt } });
    return null;
  } });
  assert.equal(app.get('instagramBrief').textContent, 'Foto publicada · Story a aguardar escolha manual');
  assert.equal(app.get('instagramBrief').className, 'badge good');
  assert.doesNotMatch(app.get('checkStatus').textContent, /Story a aguardar escolha manual/);
  assert.ok(app.calls.every(call => !call.init.method || call.init.method === 'GET'));
});

test('a missing retired routine never raises a current stock warning or starts publications', async () => {
  const app = await dashboard({ historyOpen: true, cycle: { status: 'not_started', day: today() },
    catalog: { lastResult: { checkedAt: startedAt, catalogConfirmed: true, sourceCount: 36, actualCount: 36 } },
    editorial: { ok: true, enabled: false, configuration: { production: true, tokenConfigured: true, accountConfigured: true, validApi: true, imagesConfigured: true }, history: [] } });
  assert.equal(app.get('cycleBadge').textContent, 'Sem registo antigo neste dia');
  assert.equal(app.get('checkStatus').textContent, '36 viaturas · 7 elétricos · 29 híbridos · EletriGO · 36 anúncios visíveis · 0 anúncios retidos · Verificação concluída');
  assert.doesNotMatch(app.get('checkStatus').textContent, /08h00|sem registo|Story|Estado WhatsApp|pausada/);
  assert.equal(app.get('editorialBadge').textContent, 'Rotina pausada');
  assert.ok(readOnly(app.calls));
});

test('a newer failed catalogue diagnostic is identified separately from the last successful synchronization', async () => {
  const successAt = new Date(Date.now() - 300000).toISOString();
  const checkedAt = new Date().toISOString();
  const completed = { ok: true, status: 'finished', jobId: 'earlier-success', trigger: 'manual', updatedAt: successAt,
    source: { confirmed: true, beforeCount: 26, afterCount: 26 },
    app: { confirmed: true, electricFirst: true }, site: { status: 'synced', confirmed: true, electricFirst: true },
    catalog: { status: 'catalog_matches', confirmed: true, catalogConfirmed: true } };
  const app = await dashboard({
    catalog: { lastResult: { status: 'source_invalid', reason: 'stock_source_changed', checkedAt, catalogConfirmed: false } },
    fetch: endpoint => endpoint.includes('integration=catalog-sync') ? response(completed) : null });
  assert.match(app.get('syncStatus').textContent, /Última sincronização concluída/);
  assert.match(app.get('syncCurrentNotice').textContent, /verificação posterior.*pontos por confirmar/);
  assert.match(app.get('checkStatus').textContent, /Catálogo WhatsApp por confirmar/);
  assert.equal(app.get('catalogBadge').textContent, 'Origem por confirmar');
  assert.ok(readOnly(app.calls));
});

test('closing a session clears the new current and automatic evidence along with publication notes', async () => {
  let expired = false;
  const app = await dashboard({ fetch: endpoint => expired && endpoint.includes('integration=catalog-sync')
    ? response({ error: 'private_access_required' }, 401) : null });
  expired = true;
  await app.get('refreshButton').handlers.click();
  assert.equal(app.get('dashboardView').hidden, true);
  for (const id of ['syncStatus', 'syncCurrentNotice', 'syncAutomaticStatus', 'syncHistoryNote', 'publicationOverview'])
    assert.equal(app.get(id).textContent, '');
  assert.equal(app.get('syncHistoryList').children.length, 0);
  assert.equal(app.get('syncDestinationSummary').children.length, 0);
  assert.equal(app.get('syncRestore').disabled, true);
});

test('a later site discrepancy uses its own timestamp even when the Meta diagnostic is older', async () => {
  const successAt = new Date(Date.now() - 300000).toISOString();
  const checkedAt = new Date().toISOString();
  const destinations = synchronizedDestinations();
  destinations.site = { ...destinations.site, status: 'mismatch', checkedAt, matchedCount: 35, missingCount: 1 };
  const completed = { ok: true, status: 'finished', jobId: 'earlier-site-success', trigger: 'manual', updatedAt: successAt,
    source: { confirmed: true, beforeCount: 36, afterCount: 36 },
    app: { confirmed: true, electricFirst: true }, site: { status: 'synced', confirmed: true, electricFirst: true },
    catalog: { status: 'catalog_matches', confirmed: true, catalogConfirmed: true } };
  const app = await dashboard({ destinations,
    catalog: { lastResult: { status: 'catalog_matches', checkedAt: startedAt, catalogConfirmed: true, sourceCount: 36, actualCount: 36 } },
    fetch: endpoint => endpoint.includes('integration=catalog-sync') ? response(completed) : null });
  assert.match(app.get('syncCurrentNotice').textContent, /verificação posterior/);
  assert.match(app.get('checkStatus').textContent, /Site EletriGO · diferenças no stock/);
  assert.equal(app.get('catalogBadge').textContent, 'Dados conferidos na Meta');
});

test('a disabled publishing service is not labelled as available merely because publication is manual', async () => {
  const app = await dashboard({ fetch: endpoint => endpoint.includes('integration=instagram-sync&action=stories-status')
    ? response({ configuration: { enabled: false } }) : null });
  assert.match(app.get('storySummary').textContent, /Publicação manual indisponível/);
  assert.match(app.get('publicationOverview').textContent, /Story com publicação desativada ou por configurar/);
  assert.doesNotMatch(app.get('checkStatus').textContent, /Story/);
});

function monitoredCatalogue() {
  const monitoring = { active: true, independentOfBrowser: true, mode: 'automatic', cadenceMinutes: 15,
    lastCheckedAt: startedAt, nextCheckAt: `${today()}T08:15:00Z`, actionRequired: false };
  return { ok: true, monitoring, lastResult: { ok: true, status: 'products_pending', checkedAt: startedAt,
    sourceCount: 2, expectedCount: 2, actualCount: 2, sourceValid: true, imagesVerified: true,
    catalogDataConfirmed: true, catalogConfirmed: false, pendingReviewIds: ['ID12345'], rejectedIds: [], notPublishedIds: [],
    reviewDetails: [
      { id: 'ID12345', title: 'Renault Zoe', status: 'pending', reason: 'whatsapp_pending' },
      { id: 'ID67890', title: 'Peugeot e-2008', status: 'approved', reason: 'whatsapp_approved' },
    ], monitoring } };
}
const monitorOptions = catalog => ({ catalog, cycle: finishedCycle(), whatsapp: { device: { valid: true } },
  inventory: { ok: true, total: 2, electric: 2, hybrid: 0 } });

test('real WhatsApp review is followed automatically without becoming a general failure or a success claim', async () => {
  const catalog = monitoredCatalogue();
  const app = await dashboard(monitorOptions(catalog));
  assert.equal(app.get('catalogApprovalBadge').textContent, 'WhatsApp: 1 viatura em análise');
  assert.match(app.get('catalogMonitoring').textContent, /Acompanhamento automático ativo.*página fechada/);
  assert.match(app.get('catalogMonitoringTime').textContent, /Próxima verificação prevista/);
  assert.match(app.get('checkStatus').textContent, /WhatsApp em acompanhamento automático; aprovação ainda por confirmar/);
  assert.equal(app.get('checkStatus').className, 'status');
  assert.doesNotMatch(app.get('checkStatus').textContent, /Verificação concluída|Tudo confirmado/);
  assert.match(app.get('catalogReviewDetails').children[0].textContent, /Renault Zoe.*Em análise/);
  assert.ok(app.calls.every(call => !call.init.method || call.init.method === 'GET'));
  catalog.lastResult.reviewDetails[0] = { id: 'ID12345', title: 'Renault Zoe', status: 'unverified', reason: 'missing_whatsapp_status' };
  await app.get('refreshButton').handlers.click();
  assert.equal(app.get('catalogApprovalBadge').textContent, 'WhatsApp: 1 viatura por confirmar');
  assert.match(app.get('catalogReviewDetails').children[0].textContent, /Estado por confirmar.*não inclui o estado específico do WhatsApp/);
  assert.doesNotMatch(app.get('catalogReviewDetails').children[0].textContent, /Em análise|aprovar manualmente/);
});

test('automatic follow-up never hides rejections, missing evidence or unavailable Meta publication', async () => {
  for (const change of [
    c => { c.lastResult.status = 'products_rejected'; c.lastResult.rejectedIds = ['ID12345']; c.monitoring.actionRequired = true; },
    c => { c.lastResult.reviewDetails = []; },
    c => { c.lastResult.notPublishedIds = ['ID12345']; },
    c => { c.monitoring.active = false; },
  ]) {
    const catalog = monitoredCatalogue(); change(catalog);
    const app = await dashboard(monitorOptions(catalog));
    assert.equal(app.get('checkStatus').className, 'status attention');
    assert.doesNotMatch(app.get('checkStatus').textContent, /WhatsApp em acompanhamento automático;/);
    assert.doesNotMatch(app.get('checkStatus').textContent, /Verificação concluída/);
  }
});

test('synchronization awaiting only monitored WhatsApp approval needs no repeated import', async () => {
  const catalog = monitoredCatalogue();
  const result = { ok: false, status: 'partial', jobId: 'monitor-only', updatedAt: startedAt,
    source: { confirmed: true, beforeCount: 2, afterCount: 2 }, app: { confirmed: true, electricFirst: true }, site: { status: 'synced', confirmed: true, electricFirst: true }, catalog: catalog.lastResult };
  const app = await dashboard({ ...monitorOptions(catalog), fetch: endpoint => endpoint.includes('integration=catalog-sync') ? response(result) : null });
  assert.equal(app.get('syncStatus').className, 'status');
  assert.match(app.get('syncStatus').textContent, /Dados sincronizados.*acompanhamento automático/);
  assert.doesNotMatch(app.get('syncStatus').textContent, /tenta novamente|Sincronização concluída/);
  assert.match(app.get('syncChanges').textContent, /servidor continua a consultar.*página fechada/);
  assert.ok(app.calls.every(call => !call.init.method || call.init.method === 'GET'));
  result.site = { status: 'unverified' }; await app.get('refreshButton').handlers.click();
  assert.equal(app.get('syncStatus').className, 'status attention');
  assert.match(app.get('syncChanges').textContent, /Site EletriGO: atualização por confirmar/);
});

test('WhatsApp monitoring cannot hide an unconfirmed site or electric-first ordering failure', async () => {
  for (const [channel,field,value] of [['app','electricFirst',false],['app','electricFirst',undefined],['site','confirmed',false],['site','confirmed',undefined],['site','electricFirst',false],['site','electricFirst',undefined]]) {
    const catalog = monitoredCatalogue();
    const result = { status: 'partial', source: { confirmed: true }, app: { confirmed: true, electricFirst: true },
      site: { status: 'synced', confirmed: true, electricFirst: true }, catalog: catalog.lastResult };
    result[channel][field] = value;
    const app = await dashboard({ ...monitorOptions(catalog), fetch: endpoint => endpoint.includes('integration=catalog-sync') ? response(result) : null });
    assert.equal(app.get('syncStatus').className, 'status attention', `${channel}.${field}=${value}`);
    assert.match(app.get('syncStatus').textContent, /destinos por confirmar/);
    assert.doesNotMatch(app.get('syncStatus').textContent, /Dados sincronizados/);
    if (field==='electricFirst'&&value===false) assert.match(app.get('syncChanges').textContent, /ordem das viaturas a corrigir/);
  }
});

test('routine distinguishes the recent Meta check from the older saved source snapshot', async () => {
  const catalog = monitoredCatalogue();
  catalog.lastResult.comparisonBasis = 'saved_snapshot';
  catalog.lastResult.sourceCheckedAt = `${today()}T07:30:00Z`;
  const app = await dashboard(monitorOptions(catalog));
  assert.match(app.get('catalogMonitoring').textContent, /Meta comparada com o último stock guardado/);
  const formatted = value => new Intl.DateTimeFormat('pt-PT', { timeZone: 'Europe/Lisbon', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
  assert.ok(app.get('catalogMonitoringTime').textContent.includes('Última verificação: ' + formatted(startedAt)));
  assert.ok(app.get('catalogMonitoringTime').textContent.includes('stock de origem: ' + formatted(catalog.lastResult.sourceCheckedAt)));
  delete catalog.lastResult.sourceCheckedAt; await app.get('refreshButton').handlers.click();
  assert.doesNotMatch(app.get('catalogMonitoringTime').textContent, /stock de origem/);
  catalog.lastResult.comparisonBasis = 'live_source'; await app.get('refreshButton').handlers.click();
  assert.doesNotMatch(app.get('catalogMonitoring').textContent, /último stock guardado/);
});

test('private review names and monitoring dates are cleared after session expiry', async () => {
  let expired = false;
  const app = await dashboard({ ...monitorOptions(monitoredCatalogue()), fetch: endpoint => expired && endpoint.includes('integration=meta-catalog') ? response({ error: 'private_access_required' }, 401) : null });
  assert.equal(app.get('catalogReviewDetails').children.length, 2);
  expired = true; await app.get('refreshButton').handlers.click();
  assert.equal(app.get('catalogReviewDetails').children.length, 0);
  assert.equal(app.get('catalogReviewPanel').hidden, true);
  assert.equal(app.get('catalogMonitoring').textContent, '');
  assert.equal(app.get('catalogMonitoringTime').textContent, '');
});

test('a monitored import with prior count does not raise duplicate WhatsApp warnings',async()=>{
 const catalog=monitoredCatalogue();
 Object.assign(catalog.lastResult,{status:'import_pending',actualCount:1,catalogDataConfirmed:false});
 const app=await dashboard(monitorOptions(catalog));
 assert.match(app.get('checkStatus').textContent,/WhatsApp a importar/);
 assert.doesNotMatch(app.get('checkStatus').textContent,/por confirmar|por atualizar|Verificação concluída/);
 catalog.lastResult.status='import_unknown';
 await app.get('refreshButton').handlers.click();
 assert.equal(app.get('checkStatus').className,'status attention');
});
