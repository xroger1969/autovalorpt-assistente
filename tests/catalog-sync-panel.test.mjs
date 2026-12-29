import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const script = (await Promise.all(['catalog-review.js', 'catalog-sync-panel.js'].map(file => readFile(new URL('../' + file, import.meta.url), 'utf8')))).join('\n');
const time = '2026-12-12T10:08:26Z';
const result = (overrides = {}) => ({
  ok: true, jobId: 'run-one', status: 'finished', trigger: 'manual', startedAt: time, updatedAt: time,
  source: { status: 'source_matches', confirmed: true, beforeCount: 26, afterCount: 26 },
  app: { status: 'available', confirmed: true, electricFirst: true, count: 26 },
  site: { status: 'synced', confirmed: true, electricFirst: true, count: 26 },
  catalog: { status: 'catalog_matches', confirmed: true, catalogConfirmed: true, actualCount: 26 },
  history: [], lastScheduled: null, lastSuccess: null, ...overrides,
});
function panel(options = {}) {
  const elements = new Map(), calls = [], states = [];
  let now = Date.parse(options.now || '2026-12-12T10:15:00Z'), completions = 0, expiries = 0;
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const element = () => ({
    value: '', className: '', checked: false, disabled: false, children: [], events: {}, content: '',
    dataset: {}, attributes: {}, setAttribute(name, value) { this.attributes[name] = String(value); },
    get textContent() { return this.content + this.children.map(child => child.textContent).join(' '); },
    set textContent(value) { this.content = String(value); this.children = []; },
    addEventListener(name, callback) { this.events[name] = callback; },
    replaceChildren() { this.content = ''; this.children = []; },
    appendChild(child) { this.children.push(child); },
  });
  const document = { hidden: false, createElement: element, getElementById(id) { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); } };
  const context = { document, Date: Clock, Intl };
  vm.runInNewContext(script, context);
  const request = async (endpoint, init = {}) => {
    calls.push({ endpoint, init });
    return options.request ? options.request(endpoint, init, calls) : result();
  };
  const api = context.AutoValorCatalogSync;
  const begin = active => api.setSession(active, request, () => { expiries++; }, () => { completions++; }, value => states.push(value));
  begin(options.active !== false);
  return { api, calls, states, document, get: id => document.getElementById(id), begin,
    advance: ms => { now += ms; }, completions: () => completions, expiries: () => expiries };
}

test('loading a successful current status is read-only and does not repeat all dashboard reads', async () => {
  const app = panel();
  await app.api.refresh();
  await app.api.refresh();
  assert.equal(app.completions(), 0);
  assert.equal(app.calls.length, 2);
  assert.ok(app.calls.every(call => call.endpoint.endsWith('action=status') && !call.init.method));
  assert.match(app.get('syncStatus').textContent, /Última sincronização concluída.*Manual/);
  assert.match(app.get('syncAutomaticStatus').textContent, /automática por confirmar/);
  assert.equal(app.get('syncDestinationSummary').children.length, 4);
  assert.equal(Object.isFrozen(app.api.getState()), true);
  assert.equal(Object.isFrozen(app.api.getState().site), true);
});

test('the main action preserves removals and never invokes restoration', async () => {
  const app = panel();
  await app.api.start();
  assert.equal(app.calls[0].endpoint, '/api/stock?integration=catalog-sync&action=start');
  assert.equal(app.calls[0].init.method, 'POST');
  assert.equal(app.calls.filter(call => call.init.method === 'POST').length, 1);
  assert.equal(app.completions(), 1);
  assert.ok(!app.calls.some(call => call.endpoint.includes('start-full')));
});

test('a completed sync reports source withdrawals beside the public count in current and past runs', async () => {
  const updated = result({ trigger: 'scheduled', site: { status: 'synced', confirmed: true, electricFirst: true, count: 23, moderatedCount: 3 } });
  const app = panel({ request: async () => updated });
  await app.api.refresh();
  for (const id of ['syncStatus', 'syncAutomaticStatus', 'syncHistoryList']) {
    assert.match(app.get(id).textContent, /23 anúncios visíveis, 3 anúncios retidos/);
  }
  assert.equal(app.get('syncStatus').className, 'status attention');
  assert.equal(app.get('syncAutomaticStatus').className, 'hint attention');
  assert.equal(app.api.getState().status, 'finished');
});

test('restoration requires an explicit checked confirmation and consumes it once used', async () => {
  const app = panel();
  assert.equal(app.get('syncRestore').disabled, true);
  await app.api.restore();
  assert.equal(app.calls.length, 0);
  app.get('syncRestoreConfirm').checked = true;
  app.get('syncRestoreConfirm').events.change();
  assert.equal(app.get('syncRestore').disabled, false);
  await app.api.restore();
  assert.equal(app.calls[0].endpoint, '/api/stock?integration=catalog-sync&action=start-full');
  assert.equal(app.get('syncRestoreConfirm').checked, false);
  await app.api.restore();
  assert.equal(app.calls.filter(call => call.init.method === 'POST').length, 1);
});

test('manual completion retains separate evidence of the automatic run', async () => {
  const automatic = result({ jobId: 'automatic', trigger: 'scheduled', updatedAt: '2026-12-12T09:00:31Z' });
  const app = panel({ request: async () => result({ lastScheduled: automatic, history: [automatic] }) });
  await app.api.refresh();
  assert.match(app.get('syncStatus').textContent, /Manual/);
  assert.match(app.get('syncAutomaticStatus').textContent, /09:00:31.*concluída/);
  assert.doesNotMatch(app.get('syncAutomaticStatus').textContent, /10:08:26/);
  assert.equal(app.get('syncHistoryList').children.length, 2);
  assert.match(app.get('syncHistoryList').children[0].textContent, /Manual/);
  assert.match(app.get('syncHistoryList').children[1].textContent, /Automática/);
});

test('missing historical provenance is never invented as a manual or automatic execution', async () => {
  const app = panel({ request: async () => result({ trigger: undefined }) });
  await app.api.refresh();
  assert.match(app.get('syncStatus').textContent, /Tipo de execução não registado/);
  assert.doesNotMatch(app.get('syncStatus').textContent, /Manual|Automática/);
  assert.match(app.get('syncAutomaticStatus').textContent, /ainda não há um registo/);
});

test('failed status reads remove stale success evidence and notify the dashboard', async () => {
  let fail = false;
  const automatic = result({ trigger: 'scheduled' });
  const app = panel({ request: async () => { if (fail) throw Object.assign(new Error('offline'), { status: 503 }); return result({ lastScheduled: automatic }); } });
  await app.api.refresh();
  assert.ok(app.api.getState());
  fail = true;
  await app.api.refresh();
  assert.equal(app.api.getState(), null);
  assert.equal(app.states.at(-1), null);
  assert.match(app.get('syncStatus').textContent, /Não foi possível consultar/);
  assert.match(app.get('syncAutomaticStatus').textContent, /Não foi possível verificar/);
  assert.equal(app.get('syncHistoryList').children.length, 0);
  assert.equal(app.get('syncDestinationSummary').children.length, 0);
});

test('an incomplete success response cannot turn destination verification green', async () => {
  const app = panel({ request: async () => result({ site: { status: 'synced', confirmed: false, electricFirst: true } }) });
  await app.api.refresh();
  assert.equal(app.api.getState(), null);
  assert.doesNotMatch(app.get('syncStatus').textContent, /sincronização concluída/i);
  assert.match(app.get('syncStatus').className, /attention/);
});

test('new completed operations refresh downstream results once and duplicates never do', async () => {
  let current = result({ status: 'running', jobId: 'in-progress' });
  const app = panel({ request: async () => current });
  await app.api.refresh();
  assert.equal(app.get('syncNow').disabled, true);
  current = result({ jobId: 'in-progress' });
  await app.api.poll();
  await app.api.refresh();
  assert.equal(app.completions(), 1);
  current = result({ jobId: 'next-job' });
  await app.api.refresh();
  assert.equal(app.completions(), 2);
});

test('history output is bounded, deduplicated and uses safe text for untrusted provider content', async () => {
  const entries = Array.from({ length: 25 }, (_, index) => result({
    jobId: 'history-' + index, trigger: '<img src=x onerror=alert(1)>',
    updatedAt: new Date(Date.parse(time) - (index + 1) * 60000).toISOString(),
  }));
  const app = panel({ request: async () => result({ history: [...entries, entries[0]], source: {
    status: 'source_matches', confirmed: true, beforeCount: 26, afterCount: 26,
    added: [{ title: '<script>danger()</script>' }],
  } }) });
  await app.api.refresh();
  assert.equal(app.get('syncHistoryList').children.length, 20);
  assert.ok(app.get('syncHistoryList').children.every(row => !row.textContent.includes('<img')));
  assert.match(app.get('syncChanges').textContent, /<script>danger\(\)<\/script>/);
  assert.doesNotMatch(script, /innerHTML|localStorage|sessionStorage/);
});

test('automatic staleness is marked only during its daytime window after a reasonable interval', async () => {
  const automatic = result({ trigger: 'scheduled', updatedAt: '2026-12-12T08:00:00Z' });
  const app = panel({ request: async () => result({ lastScheduled: automatic }), now: '2026-12-12T10:15:00Z' });
  await app.api.refresh();
  assert.match(app.get('syncAutomaticStatus').textContent, /Não há uma execução automática recente/);
  const early = panel({ request: async () => result({ lastScheduled: automatic }), now: '2026-12-13T07:30:00Z' });
  await early.api.refresh();
  assert.doesNotMatch(early.get('syncAutomaticStatus').textContent, /Não há uma execução automática recente/);
});

test('hidden and expired polling never starts work or continues indefinitely', async () => {
  const app = panel({ request: async () => result({ status: 'running' }) });
  await app.api.refresh();
  app.document.hidden = true;
  await app.api.poll();
  assert.equal(app.calls.length, 1);
  app.document.hidden = false;
  app.advance(7 * 60000 + 1);
  await app.api.poll();
  await app.api.poll();
  assert.equal(app.calls.length, 1);
  assert.equal(app.api.getState(), null);
  assert.match(app.get('syncStatus').textContent, /antes de repetir o pedido/);
});

test('session expiry clears evidence and cannot keep actions enabled', async () => {
  const app = panel({ request: async () => { throw Object.assign(new Error('expired'), { status: 401 }); } });
  await app.api.refresh();
  assert.equal(app.expiries(), 1);
  assert.equal(app.api.getState(), null);
  assert.equal(app.get('syncNow').disabled, true);
  assert.equal(app.get('syncRestore').disabled, true);
});

test('a stale response from a previous session never restores private results', async () => {
  let respond;
  const app = panel({ request: () => new Promise(resolve => { respond = resolve; }) });
  const reading = app.api.refresh();
  app.begin(false);
  respond(result());
  await reading;
  assert.equal(app.api.getState(), null);
  assert.equal(app.get('syncStatus').textContent, '');
  assert.equal(app.get('syncHistoryList').children.length, 0);
});


test('preview-only backend status disables both mutation actions with a clear explanation', async () => {
  const app = panel({ request: async () => ({ ok: false, status: 'failed', reason: 'production_only' }) });
  await app.api.refresh();
  assert.equal(app.api.getState().status, 'production_only');
  assert.match(app.get('syncStatus').textContent, /disponível no painel de produção/);
  assert.equal(app.get('syncNow').disabled, true);
  app.get('syncRestoreConfirm').checked = true;
  app.get('syncRestoreConfirm').events.change();
  await app.api.start();
  await app.api.restore();
  assert.equal(app.calls.length, 1);
});


test('backend partial outcomes use ok:false but preserve explicit successful and pending destinations', async () => {
  const dto = result({ ok: false, status: 'partial', reason: 'site_sync_verification_failed',
    site: { status: 'unverified', confirmed: false, reason: 'site_sync_verification_failed' } });
  const app = panel({ request: async () => dto });
  await app.api.refresh();
  assert.equal(app.api.getState().status, 'partial');
  assert.equal(app.api.getState().ok, false);
  assert.match(app.get('syncStatus').textContent, /stock foi atualizado.*destinos por confirmar/);
  assert.match(app.get('syncDestinationSummary').textContent, /Origens: conferido.*App: conferido.*Site EletriGO: por confirmar.*WhatsApp: conferido na Meta/);
  assert.match(app.get('syncChanges').textContent, /Site EletriGO: atualização por confirmar/);
  assert.doesNotMatch(app.get('syncStatus').textContent, /Não foi possível consultar|sincronização concluída/i);
  assert.equal(app.get('syncNow').disabled, false);
});

test('failed and interrupted backend outcomes do not claim a stock update or become generic read failures', async () => {
  for (const status of ['partial', 'failed']) {
    const dto = { ok: false, status, reason: 'sync_interrupted', jobId: 'interrupted',
      source: { status: 'pending', confirmed: false }, app: { status: 'pending', confirmed: false },
      site: { status: 'pending', confirmed: false }, catalog: { status: 'pending', confirmed: false, catalogConfirmed: false } };
    const app = panel({ request: async () => dto });
    await app.api.refresh();
    assert.equal(app.api.getState().status, status);
    assert.match(app.get('syncStatus').textContent, status === 'partial' ? /sincronização ficou por confirmar/ : /sincronização não ficou concluída/);
    assert.doesNotMatch(app.get('syncStatus').textContent, /stock foi atualizado|sincronização concluída|Não foi possível consultar/i);
    assert.equal(app.get('syncNow').disabled, false);
  }
});

test('an inconsistent failed flag with a finished label is still treated as unverified', async () => {
  const app = panel({ request: async () => result({ ok: false }) });
  await app.api.refresh();
  assert.equal(app.api.getState(), null);
  assert.doesNotMatch(app.get('syncStatus').textContent, /sincronização concluída/i);
});


test('a verified manual source refresh postpones the next automatic tick without a false stale warning', async () => {
  const automatic = result({ jobId: 'auto-nine', trigger: 'scheduled', updatedAt: '2026-12-12T09:00:31Z', sourceStartedAt: '2026-12-12T09:00:00Z' });
  const manual = result({ jobId: 'manual-ten-thirty', trigger: 'manual', sourceStartedAt: '2026-12-12T10:30:00Z',
    updatedAt: '2026-12-12T10:30:40Z', lastScheduled: automatic });
  const app = panel({ request: async () => manual, now: '2026-12-12T11:15:00Z' });
  await app.api.refresh();
  assert.match(app.get('syncAutomaticStatus').textContent, /09:00:31/);
  assert.doesNotMatch(app.get('syncAutomaticStatus').textContent, /Não há uma execução automática recente/);
  assert.equal(app.get('syncAutomaticStatus').className, 'hint');
  app.advance(60 * 60000);
  await app.api.refresh();
  assert.match(app.get('syncAutomaticStatus').textContent, /Não há uma execução automática recente/);
});

test('recent failed source attempts cannot suppress a stale automatic warning but a verified last success can', async () => {
  const automatic = result({ trigger: 'scheduled', updatedAt: '2026-12-12T09:00:31Z', sourceStartedAt: '2026-12-12T09:00:00Z' });
  const failure = result({ ok: false, status: 'failed', sourceStartedAt: '2026-12-12T11:10:00Z',
    source: { status: 'failed', confirmed: false }, lastScheduled: automatic });
  const app = panel({ request: async () => failure, now: '2026-12-12T11:15:00Z' });
  await app.api.refresh();
  assert.match(app.get('syncAutomaticStatus').textContent, /Não há uma execução automática recente/);
  failure.lastSuccess = result({ sourceStartedAt: '2026-12-12T10:30:00Z', updatedAt: '2026-12-12T10:30:40Z' });
  await app.api.refresh();
  assert.doesNotMatch(app.get('syncAutomaticStatus').textContent, /Não há uma execução automática recente/);
  assert.match(app.get('syncStatus').textContent, /não ficou concluída/);
});

test('history notes describe bounded recorded evidence without promising reconstruction', async () => {
  const app = panel();
  await app.api.refresh();
  assert.match(app.get('syncHistoryNote').textContent, /Até 20 execuções guardadas/);
  assert.match(app.get('syncHistoryNote').textContent, /sem registo disponível não são reconstruídas/);
});

test('a monitored WhatsApp review keeps automatic execution, destinations and history informative without claiming approval', async () => {
  const monitoring = { active: true, independentOfBrowser: true, actionRequired: false };
  const dto = result({ ok: false, status: 'partial', trigger: 'scheduled',
    catalog: { ok: true, status: 'products_pending', confirmed: false, catalogConfirmed: false,
      catalogDataConfirmed: true, imagesVerified: true, expectedCount: 1,
      pendingReviewIds: ['ID12345'], rejectedIds: [], notPublishedIds: [], monitoring,
      reviewDetails: [{ id: 'ID12345', title: 'Renault Zoe', status: 'pending', reason: 'whatsapp_pending' }] } });
  const app = panel({ request: async () => dto });
  await app.api.refresh();
  assert.equal(app.get('syncNow').dataset.syncState, 'running');
  assert.equal(app.get('syncNow').textContent, 'A aguardar confirmação…');
  assert.equal(app.get('syncStatus').className, 'status');
  assert.match(app.get('syncStatus').textContent, /Dados sincronizados.*acompanhamento automático.*Automática/);
  assert.equal(app.get('syncAutomaticStatus').className, 'hint');
  assert.match(app.get('syncAutomaticStatus').textContent, /Última execução automática registada:.*aprovação WhatsApp em acompanhamento automático/);
  assert.match(app.get('syncDestinationSummary').textContent, /Catálogo WhatsApp: dados conferidos; aprovação WhatsApp em acompanhamento automático/);
  assert.match(app.get('syncHistoryList').textContent, /Automática.*aprovação WhatsApp em acompanhamento automático/);
  assert.doesNotMatch(app.get('syncStatus').textContent, /concluída|tenta novamente/);
  assert.ok(app.calls.every(call => !call.init.method));

  dto.app.electricFirst = false;
  await app.api.refresh();
  assert.equal(app.get('syncStatus').className, 'status attention');
  assert.equal(app.get('syncAutomaticStatus').className, 'hint attention');
  assert.doesNotMatch(app.get('syncAutomaticStatus').textContent, /aprovação WhatsApp em acompanhamento automático/);
  assert.match(app.get('syncChanges').textContent, /App EletriGO: ordem das viaturas a corrigir/);
});

test('main button shows the four real states immediately and preserves the existing click guard', async () => {
  let current = { ok: true, status: 'idle' }, reply;
  const app = panel({ request: (endpoint, init) => init.method === 'POST'
    ? new Promise(resolve => { reply = resolve; }) : Promise.resolve(current) });
  const button = app.get('syncNow');
  await app.api.refresh();
  assert.equal(button.dataset.syncState, 'idle');
  assert.equal(button.textContent, 'Sincronizar tudo');
  assert.equal(button.disabled, false);
  const started = app.api.start();
  assert.equal(button.dataset.syncState, 'running');
  assert.equal(button.textContent, 'A sincronizar…');
  assert.equal(button.attributes['aria-busy'], 'true');
  assert.equal(button.disabled, true);
  await app.api.start();
  current = result({ status: 'running', jobId: 'new-run' });
  reply(current);
  await started;
  assert.equal(button.dataset.syncState, 'running');
  assert.equal(app.calls.filter(call => call.init.method === 'POST').length, 1);
  current = result({ jobId: 'new-run' });
  await app.api.poll();
  assert.equal(button.dataset.syncState, 'success');
  assert.equal(button.textContent, 'Sincronização concluída');
  assert.equal(button.attributes['aria-busy'], 'false');
  assert.equal(button.disabled, false);
  current = result({ ok: false, status: 'failed', jobId: 'failed-run' });
  await app.api.refresh();
  assert.equal(button.dataset.syncState, 'error');
  assert.equal(button.textContent, 'Erro — tentar novamente');
  assert.equal(button.disabled, false);
  app.begin(false);
  assert.equal(button.dataset.syncState, 'idle');
  assert.equal(button.disabled, true);
  app.begin(true);
  await app.api.refresh();
  assert.equal(button.dataset.syncState, 'error');
});

test('partial and unverified outcomes cannot color the button green', async () => {
  let current = result();
  let offline = false;
  const app = panel({ request: async () => { if (offline) throw Error('offline'); return current; } });
  const button = app.get('syncNow');
  await app.api.refresh();
  assert.equal(button.dataset.syncState, 'success');
  current = result({ ok: false, status: 'partial', site: { confirmed: false } });
  await app.api.refresh();
  assert.equal(button.dataset.syncState, 'error');
  assert.equal(button.textContent, 'Sincronização incompleta');
  current = result({ site: { confirmed: false } });
  await app.api.refresh();
  assert.equal(button.dataset.syncState, 'error');
  assert.equal(button.textContent, 'Estado por confirmar');
  current = result();
  await app.api.refresh();
  assert.equal(button.dataset.syncState, 'success');
  offline = true;
  await app.api.refresh();
  assert.equal(button.dataset.syncState, 'error');
  assert.equal(button.textContent, 'Estado por confirmar');
});

test('lost start response cannot recycle the old green success as a new confirmation', async () => {
  let current = result();
  const app = panel({ request: async (endpoint, init) => {
    if (init.method === 'POST') throw Error('lost response');
    return current;
  } });
  const button = app.get('syncNow');
  await app.api.refresh();
  assert.equal(button.dataset.syncState, 'success');
  await app.api.start();
  assert.equal(button.dataset.syncState, 'error');
  assert.equal(button.textContent, 'Estado por confirmar');
  current = result({ jobId: 'new-confirmed-run' });
  await app.api.refresh();
  assert.equal(button.dataset.syncState, 'success');
});

test('polling deadline never leaves the previous running color or claims success', async () => {
  const app = panel({ request: async () => result({ status: 'running' }) });
  await app.api.refresh();
  assert.equal(app.get('syncNow').dataset.syncState, 'running');
  app.advance(7 * 60000 + 1);
  await app.api.poll();
  assert.equal(app.get('syncNow').dataset.syncState, 'error');
  assert.equal(app.get('syncNow').textContent, 'Estado por confirmar');
});

test('31 cars, 19 automatic photos and a Meta import are in progress, not a failed sync', async () => {
  const dto = result({ok:false,status:'partial',
    source:{confirmed:true,afterCount:31},app:{confirmed:true,electricFirst:true,count:31},
    site:{status:'unverified',reason:'photos_review_pending',electricFirst:true,count:31,photoReviewAutomatic:true,photoReviewPending:19,noPhotoCount:0},
    catalog:{status:'import_pending',actualCount:30,expectedCount:31,monitoring:{active:true,independentOfBrowser:true}}});
  const app = panel({request:async()=>dto});
  await app.api.refresh();
  assert.equal(app.get('syncNow').dataset.syncState,'running');
  assert.match(app.get('syncStatus').textContent,/19 foto.*WhatsApp a importar/);
  assert.equal(app.get('syncStatus').className,'status');
  for(const [object,key,value] of [[dto.site,'photoReviewFailed',1],[dto.catalog,'rejectedIds',['ID12345']],[dto.catalog,'status','import_unknown'],[dto.app,'electricFirst',false]]){
    const old=object[key];object[key]=value;await app.api.refresh();
    assert.equal(app.get('syncNow').dataset.syncState,'error');object[key]=old;
  }
});
test('read-only background refresh follows the import through WhatsApp review to a verified result',async()=>{
 const monitoring={active:true,independentOfBrowser:true};
 let dto=result({status:'partial',ok:false,catalog:{status:'import_requested',monitoring}});
 const app=panel({request:async()=>dto});
 await app.api.refresh();
 assert.equal(app.get('syncNow').dataset.syncState,'running');
 dto=result({jobId:'second',status:'partial',ok:false,catalog:{status:'products_pending',monitoring,catalogDataConfirmed:true,imagesVerified:true,expectedCount:1,
  pendingReviewIds:['ID12345'],rejectedIds:[],notPublishedIds:[],reviewDetails:[{id:'ID12345',status:'pending',reason:'whatsapp_pending'}]}});
 await app.api.poll();
 assert.match(app.get('syncStatus').textContent,/acompanhamento automático/);
 dto=result({jobId:'third'});
 app.advance(121000);await app.api.poll();
 assert.equal(app.get('syncNow').dataset.syncState,'success');
 assert.ok(app.calls.every(call=>!call.init.method));
});


test('confirmed withdrawals allow monitored import only when visible and held counts reconcile', async () => {
  const dto = result({ status: 'partial', ok: false, source: { confirmed: true, afterCount: 58 },
    app: { confirmed: true, electricFirst: true, count: 58 },
    site: { status: 'synced', confirmed: true, electricFirst: true, count: 53, moderatedCount: 5 },
    catalog: { status: 'import_pending', monitoring: { active: true, independentOfBrowser: true } } });
  const app = panel({ request: async () => dto });
  await app.api.refresh();
  assert.equal(app.get('syncNow').dataset.syncState, 'running');
  assert.match(app.get('syncNow').textContent, /A importar no WhatsApp/);
  assert.match(app.get('syncStatus').textContent, /53 anúncios visíveis, 5 anúncios retidos/);
  dto.site.count = 52;
  await app.api.refresh();
  assert.equal(app.get('syncNow').dataset.syncState, 'error');
});
