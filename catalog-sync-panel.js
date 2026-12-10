(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const endpoint = '/api/stock?integration=catalog-sync&action=';
  const terminal = new Set(['finished', 'partial', 'failed']);
  const progress = {
    source: 'A procurar alterações nas duas contas Standvirtual e no site Samucar…',
    app: 'A atualizar e conferir o catálogo da app…',
    site: 'A atualizar o site EletriGO agora…',
    catalog: 'A atualizar o catálogo Meta / WhatsApp…',
    verify: 'A confirmar o resultado da sincronização…',
  };
  let request, expire, onComplete, version = 0, reading = null, submitting = false;
  let running = false, followUntil = 0, completedJob = '';
  const validCount = n => Number.isSafeInteger(n) && n >= 0 && n <= 5000;
  function button() {
    $('syncNow').disabled = !request || submitting || running;
    $('syncNow').textContent = submitting || running ? 'A sincronizar…' : 'Sincronizar tudo';
  }
  function render(data) {
    if (!data || !['idle', 'running', ...terminal, 'production_only'].includes(data.status)) throw Error('sync_status_invalid');
    running = data.status === 'running';
    if (running && !followUntil) followUntil = Date.now() + 7 * 60_000;
    if (!running) followUntil = 0;
    button();
    $('syncStatus').className = 'status' + (['partial', 'failed'].includes(data.status) ? ' attention' : '');
    let message = '';
    if (running) message = progress[data.step] || 'Pedido aceite. A iniciar a sincronização…';
    else if (data.status === 'finished') message = 'Sincronização concluída: app, site e catálogo Meta conferidos.';
    else if (data.status === 'partial') message = data.source?.confirmed === true
      ? 'O stock foi atualizado, mas há destinos por confirmar. Consulta os resultados abaixo.'
      : 'A sincronização ficou por confirmar. Consulta os resultados abaixo e tenta novamente.';
    else if (data.status === 'failed') message = 'A sincronização não ficou concluída. Consulta os resultados abaixo e tenta novamente.';
    else if (data.status === 'production_only') message = 'A sincronização está disponível no painel de produção.';
    if (terminal.has(data.status) && Number.isFinite(Date.parse(data.updatedAt))) {
      message += ' ' + new Intl.DateTimeFormat('pt-PT', { timeZone: 'Europe/Lisbon', dateStyle: 'short', timeStyle: 'medium' }).format(new Date(data.updatedAt)) + '.';
    }
    $('syncStatus').textContent = message;
    const changes = [];
    const source = data.source;
    if (validCount(source?.beforeCount) && validCount(source?.afterCount)) {
      changes.push(source.beforeCount === source.afterCount ? source.afterCount + ' viaturas no catálogo.'
        : 'Catálogo: ' + source.beforeCount + ' → ' + source.afterCount + ' viaturas.');
    }
    for (const [field, label] of [['removed', 'Retiradas'], ['added', 'Adicionadas']]) {
      const entries = Array.isArray(source?.[field]) ? source[field] : [];
      const names = entries.map(item => typeof item?.title === 'string' ? item.title.trim().slice(0, 250) : '').filter(Boolean);
      if (names.length) changes.push(label + ': ' + names.slice(0, 8).join('; ') + (names.length > 8 ? '; e mais ' + (names.length - 8) : '') + '.');
    }
    if (data.status === 'partial') {
      if (data.site?.reason === 'photos_pending' && validCount(data.site.noPhotoCount)) changes.push('Site EletriGO: '+data.site.noPhotoCount+' viatura(s) sem fotografias. A revisão/importação de fotografias está pendente; repetir a sincronização de stock não resolve.');
      else if (data.site?.reason!=='photos_review_pending' && data.site?.status !== 'synced') changes.push('Site EletriGO: atualização por confirmar.');
      if(Number.isSafeInteger(data.site?.photoReviewPending)&&data.site.photoReviewPending>0) changes.push(data.site.photoReviewPending+' fotografia(s) novas por preparar/rever no EletriGO. Abre Administração → Qualidade do catálogo → Fotografias de stock por rever.');
      if(Number.isSafeInteger(data.site?.photoReviewFailed)&&data.site.photoReviewFailed>0) changes.push(data.site.photoReviewFailed+' descarga(s) de fotografias falharam neste ciclo.');
      if (data.catalog?.catalogConfirmed !== true) changes.push('Catálogo Meta / WhatsApp: atualização por confirmar.');
    }
    $('syncChanges').textContent = changes.join(' ');
    if (terminal.has(data.status) && data.jobId && completedJob !== data.jobId) {
      completedJob = data.jobId;
      // Re-read visible counts after the server has committed the new snapshot.
      void onComplete?.();
    }
  }
  function setSession(active, api, onExpiry, afterSync) {
    version++; request = active ? api : null; expire = onExpiry; onComplete = afterSync;
    reading = null; submitting = false; running = false; followUntil = 0; completedJob = '';
    $('syncStatus').textContent = ''; $('syncChanges').textContent = ''; button();
  }
  function refresh() {
    if (!request || submitting) return;
    if (reading) return reading;
    const current = version;
    reading = request(endpoint + 'status').then(data => {
      if (current === version) render(data);
    }).catch(error => {
      if (current !== version) return;
      if (error.status === 401) { expire(); return; }
      $('syncStatus').textContent = running
        ? 'A consulta do progresso falhou. O pedido continua no servidor; volta a consultar os resultados.'
        : 'Não foi possível consultar a última sincronização. Podes pedir uma nova sincronização agora.';
    }).finally(() => { if (current === version) { reading = null; button(); } });
    return reading;
  }
  async function start() {
    if (!request || submitting || running || $('syncNow').disabled) return;
    const current = ++version;
    reading = null; submitting = true; button();
    $('syncStatus').className = 'status';
    $('syncStatus').textContent = 'A pedir uma leitura atual das origens…';
    $('syncChanges').textContent = '';
    try {
      const result = await request(endpoint + 'start-full', { method: 'POST' });
      if (current === version) render(result);
    } catch (error) {
      if (current !== version) return;
      if (error.status === 401) { expire(); return; }
      // A lost response does not imply the server rejected the request. The
      // status read and server lease prevent a second concurrent import.
      $('syncStatus').textContent = 'Pedido por confirmar. A consultar se a sincronização começou…';
    } finally { if (current === version) { submitting = false; button(); } }
    if (current === version) await refresh();
  }
  async function poll() {
    if (document.hidden || !request || !running || submitting || reading) return;
    if (Date.now() >= followUntil) {
      running = false; button();
      $('syncStatus').textContent = 'A confirmação demorou mais do que o previsto. Consulta os resultados ou volta a sincronizar.';
      return;
    }
    await refresh();
  }
  $('syncNow').addEventListener('click', start);
  globalThis.AutoValorCatalogSync = { setSession, refresh, poll, start };
})();
