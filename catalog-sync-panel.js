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
  const stages = [['source', 'Origens'], ['app', 'App iPhone'], ['site', 'Site EletriGO'], ['catalog', 'Catálogo Meta / WhatsApp']];
  const reasons = {
    source_suspicious_drop: 'Redução inesperada do stock; atualização interrompida para proteger as viaturas.',
    stock_source_changed: 'O stock mudou durante a leitura; é necessário voltar a conferir.',
    source_sync_conflict: 'Outra atualização alterou o stock em simultâneo.',
    stock_state_unavailable: 'Não foi possível consultar ou guardar o registo do stock.',
    stock_state_invalid: 'O registo do stock não passou na validação.',
    source_unavailable: 'Não foi possível validar a leitura das origens.',
    source_invalid_inventory: 'Os dados recebidos das origens não passaram na validação.',
    app_snapshot_changed: 'A app apresenta um stock diferente do stock preparado.',
    app_snapshot_unavailable: 'Não foi possível confirmar o catálogo da app.',
    site_sync_verification_failed: 'O stock publicado no site não coincide com o da app.',
    site_sync_unavailable: 'Não foi possível concluir a atualização do site.',
    catalog_sync_unavailable: 'Não foi possível concluir a atualização na Meta.',
    sync_budget_exhausted: 'O tempo disponível terminou antes da confirmação.',
    sync_interrupted: 'A execução foi interrompida antes da confirmação.',
    source_changed_during_sync: 'O stock foi alterado durante a sincronização.'
  };
  function explain(code) {
    if (typeof code !== 'string' || !/^[a-z_]{1,70}$/.test(code)) return '';
    return (Object.hasOwn(reasons, code) ? reasons[code] : 'Motivo registado pelo servidor.') + ' [' + code + ']';
  }
  function diagnostics(data) {
    if (!terminal.has(data.status)) return '';
    return stages.map(([key, title]) => {
      const item = data[key];
      const verified = item?.confirmed === true && (!['app', 'site'].includes(key) || item.electricFirst === true);
      const status = verified ? 'Confirmado' : item?.confirmed === true ? 'Ordem por confirmar' :
        item?.status === 'pending' || !item ? 'Não executado ou sem resultado' :
        item?.status === 'failed' ? 'Falhou' : 'Por confirmar';
      const reason = explain(item?.reason);
      const code = !verified && typeof item?.status === 'string' && /^[a-z_]{1,70}$/.test(item.status) && !['pending', 'failed', 'unverified'].includes(item.status)
        ? ' [' + item.status + ']' : '';
      return title + ': ' + status + code + (reason ? ' — ' + reason : '') + '.';
    }).join('\n');
  }
  function button() {
    $('syncNow').disabled = !request || submitting || running;
    $('syncNow').textContent = submitting || running ? 'A sincronizar…' : 'Sincronizar agora';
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
    $('syncDiagnostics').textContent = diagnostics(data);
    const changes = [];
    if (['failed', 'partial'].includes(data.status)) {
      const reason = explain(data.reason || data.source?.reason || data.app?.reason || data.site?.reason || data.catalog?.reason);
      if (reason) changes.push(reason);
    }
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
      if (data.site?.status !== 'synced') changes.push('Site EletriGO: atualização por confirmar.');
      if (data.catalog?.catalogConfirmed !== true) changes.push('Catálogo Meta / WhatsApp: atualização por confirmar.');
    }
    $('syncChanges').textContent = changes.join(' ');
    if (terminal.has(data.status) && data.jobId && completedJob !== data.jobId) {
      completedJob = data.jobId;
      if (['failed', 'partial'].includes(data.status)) $('stockActionDetails').open = true;
      // Re-read visible counts after the server has committed the new snapshot.
      void onComplete?.();
    }
  }
  function setSession(active, api, onExpiry, afterSync) {
    version++; request = active ? api : null; expire = onExpiry; onComplete = afterSync;
    reading = null; submitting = false; running = false; followUntil = 0; completedJob = '';
    $('syncStatus').textContent = ''; $('syncChanges').textContent = ''; $('syncDiagnostics').textContent = ''; button();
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
    $('syncDiagnostics').textContent = '';
    try {
      const result = await request(endpoint + 'start', { method: 'POST' });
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
  globalThis.AutoValorCatalogSync = { setSession, refresh, poll };
})();
