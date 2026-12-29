(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const review = globalThis.AutoValorCatalogReview;
  const endpoint = '/api/stock?integration=catalog-sync&action=';
  const terminal = new Set(['finished', 'partial', 'failed']);
  const progress = {
    source: 'A procurar alterações nas duas contas Standvirtual e no site Samucar…',
    app: 'A atualizar e conferir o catálogo da app…',
    site: 'A atualizar o site EletriGO agora…',
    catalog: 'A atualizar o catálogo Meta / WhatsApp…',
    verify: 'A confirmar o resultado da sincronização…',
  };
  const resultLabels = { finished: 'concluída', partial: 'com verificações por concluir', failed: 'não concluída', running: 'em curso' };
  const dateFormat = new Intl.DateTimeFormat('pt-PT', { timeZone: 'Europe/Lisbon', dateStyle: 'short', timeStyle: 'medium' });
  let request, expire, onComplete, onState, version = 0, reading = null, submitting = false;
  let running = false, followUntil = 0, completedJob = '', observedJob = '', observedRunning = false, initialized = false;
  let state = null;
  let statusUncertain = false;
  let unconfirmedStart = null;
  const validCount = n => Number.isSafeInteger(n) && n >= 0 && n <= 5000;
  const validPhotoCount = n => Number.isSafeInteger(n) && n >= 0 && n <= 200000;
  const validTime = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
  const date = value => validTime(value) ? dateFormat.format(new Date(value)) : 'data por confirmar';
  const origin = value => value === 'scheduled' ? 'Automática' : value === 'manual' ? 'Manual' : 'Tipo de execução não registado';
  const text = (id, value) => { if ($(id)) $(id).textContent = value; };
  function freeze(value) {
    if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
    for (const child of Object.values(value)) freeze(child);
    return Object.freeze(value);
  }
  function updateState(value) {
    state = value ? freeze(JSON.parse(JSON.stringify(value))) : null;
    if (value) {
      statusUncertain = false;
      if (unconfirmedStart && (value.status === 'running' ||
          (typeof value.jobId === 'string' && value.jobId !== unconfirmedStart.previousJob &&
            (unconfirmedStart.previousJob || Date.parse(value.startedAt) >= unconfirmedStart.startedAt - 5000)))) {
        unconfirmedStart = null;
      }
    }
    onState?.(state);
  }
  function button() {
    const unavailable = !request || submitting || running || state?.status === 'production_only';
    const control = $('syncNow');
    control.disabled = unavailable;
    let visualState = 'idle', label = 'Sincronizar tudo';
    if (request) {
      if (submitting) {
        visualState = 'running'; label = 'A sincronizar…';
      } else if (statusUncertain || unconfirmedStart) {
        visualState = 'error'; label = 'Estado por confirmar';
      } else if (running) {
        visualState = 'running'; label = 'A sincronizar…';
      } else if (state?.status === 'finished' && confirmed(state)) {
        visualState = 'success'; label = 'Sincronização concluída';
      } else if (state?.status === 'partial' && review.syncFollowupOnly(state)) {
        visualState = 'running'; label = 'A aguardar confirmação…';
      } else if (review.background(state)) {
        visualState = 'running';
        label = review.importing(state.catalog, state.catalog?.monitoring || state.monitoring)
          ? 'A importar no WhatsApp…' : 'Stock atualizado';
      } else if (state?.status === 'partial') {
        visualState = 'error'; label = 'Sincronização incompleta';
      } else if (state?.status === 'failed') {
        visualState = 'error'; label = 'Erro — tentar novamente';
      }
    }
    control.dataset.syncState = visualState;
    control.textContent = label;
    control.title = unavailable ? label : label === 'Sincronizar tudo' ? label : label + ' — toca para sincronizar novamente';
    control.setAttribute('aria-busy', String(submitting || running));
    if ($('syncRestore')) $('syncRestore').disabled = unavailable || $('syncRestoreConfirm')?.checked !== true;
    if ($('syncRestoreConfirm')) $('syncRestoreConfirm').disabled = !request || submitting || running;
  }
  function append(parent, tag, message) {
    const element = document.createElement(tag);
    element.textContent = message;
    parent.appendChild(element);
  }
  function confirmed(data) {
    return data.source?.confirmed === true && data.app?.confirmed === true && data.app?.electricFirst === true &&
      data.site?.confirmed === true && data.site?.electricFirst === true &&
      data.catalog?.confirmed === true && data.catalog?.catalogConfirmed === true;
  }
  function siteWithdrawals(site) {
    if (!validCount(site?.moderatedCount) || !site.moderatedCount) return '';
    const withheld = site.moderatedCount === 1 ? '1 anúncio retido' : site.moderatedCount + ' anúncios retidos';
    const visible = validCount(site.count) ? site.count + (site.count === 1 ? ' anúncio visível, ' : ' anúncios visíveis, ') : '';
    return 'Site EletriGO · ' + visible + withheld + ' por retirada registada.';
  }
  function automaticStale(run, data) {
    if (!validTime(run?.updatedAt)) return false;
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Lisbon', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date()).map(part => [part.type, part.value]));
    const minutes = Number(parts.hour) * 60 + Number(parts.minute);
    const sourceTimes = [];
    if (data.source?.confirmed === true && validTime(data.sourceStartedAt)) sourceTimes.push(Date.parse(data.sourceStartedAt));
    if (data.lastSuccess?.status === 'finished' && confirmed(data.lastSuccess) && validTime(data.lastSuccess.sourceStartedAt))
      sourceTimes.push(Date.parse(data.lastSuccess.sourceStartedAt));
    // A verified manual source refresh legitimately postpones the next hourly
    // automatic import. A recent failed attempt is not evidence of fresh stock.
    const recentSource = sourceTimes.some(at => Date.now() - at <= 90 * 60_000);
    return minutes >= 9 * 60 + 30 && minutes <= 20 * 60 && !recentSource && Date.now() - Date.parse(run.updatedAt) > 90 * 60_000;
  }
  function renderAutomatic(data) {
    const recorded = data.lastScheduled?.trigger === 'scheduled' ? data.lastScheduled :
      data.trigger === 'scheduled' ? data : null;
    const element = $('syncAutomaticStatus');
    if (!element) return;
    element.className = 'hint';
    if (!recorded || !resultLabels[recorded.status]) {
      element.textContent = 'Execução automática por confirmar: ainda não há um registo identificado como automático neste histórico.';
      return;
    }
    const verifiedResult = recorded.status !== 'finished' || confirmed(recorded);
    const following = review.syncFollowupOnly(recorded) || review.background(recorded);
    const result = typeof following === 'string' && following ? following : following ? 'dados conferidos; aprovação WhatsApp em acompanhamento automático' : verifiedResult ? resultLabels[recorded.status] : 'resultado por confirmar';
    let message = 'Última execução automática registada: ' + date(recorded.updatedAt || recorded.startedAt) + ' — ' + result + '.';
    const withdrawals = siteWithdrawals(recorded.site);
    if (withdrawals) message += ' ' + withdrawals;
    if (automaticStale(recorded, data)) {
      message += ' Não há uma execução automática recente registada no horário de atualização.';
      element.className = 'hint attention';
    } else if (withdrawals || !verifiedResult || ['failed', 'partial'].includes(recorded.status) && !following) element.className = 'hint attention';
    element.textContent = message;
  }
  function renderDestinations(data) {
    const list = $('syncDestinationSummary');
    if (!list) return;
    list.replaceChildren();
    if (!['running', ...terminal].includes(data.status)) return;
    for (const [key, name] of [['source', 'Origens'], ['app', 'App'], ['site', 'Site EletriGO'], ['catalog', 'Catálogo WhatsApp']]) {
      const value = data[key];
      const checked = value?.confirmed === true && (key !== 'catalog' || value.catalogConfirmed === true) &&
        (!['app', 'site'].includes(key) || value.electricFirst === true);
      let outcome = checked ? (key === 'catalog' ? 'conferido na Meta' : 'conferido') :
        data.status === 'running' && data.step === key ? 'em atualização' : 'por confirmar';
      if (key === 'site' && review.background(data) && value.reason === 'photos_review_pending') outcome = 'stock conferido';
      if (key === 'catalog' && review.importing(value, value?.monitoring || data.monitoring)) outcome = 'importação em curso';
      if (key === 'catalog' && review.automaticFollowup(value, value?.monitoring || data.monitoring)) outcome = 'dados conferidos; aprovação WhatsApp em acompanhamento automático';
      if (key === 'site' && validCount(value?.noPhotoCount) && value.noPhotoCount > 0) outcome += ' · ' + value.noPhotoCount + ' viatura(s) sem fotografias';
      if (key === 'site' && validPhotoCount(value?.photoReviewPending) && value.photoReviewPending > 0) outcome += ' · ' + value.photoReviewPending + (value.photoReviewAutomatic?' fotografia(s) em processamento automático':' fotografia(s) por rever');
      if (key === 'site' && validPhotoCount(value?.photoReviewFailed) && value.photoReviewFailed > 0) outcome += ' · ' + value.photoReviewFailed + ' descarga(s) de fotografias falharam';
      append(list, 'li', name + ': ' + outcome + '.');
    }
  }
  function renderHistory(data) {
    const list = $('syncHistoryList');
    if (!list) return;
    list.replaceChildren();
    const entries = Array.isArray(data.history) ? data.history.filter(item => item && terminal.has(item.status) && validTime(item.updatedAt)) : [];
    if (terminal.has(data.status) && validTime(data.updatedAt) && !entries.some(item => item.jobId === data.jobId)) entries.push(data);
    const seen = new Set();
    const recent = entries.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).filter(item => {
      if (typeof item.jobId !== 'string' || seen.has(item.jobId)) return false;
      seen.add(item.jobId); return true;
    }).slice(0, 20);
    for (const item of recent) {
      const count = validCount(item.sourceCount) ? item.sourceCount : item.source?.afterCount;
      const total = validCount(count) ? ' · ' + count + ' viaturas' : '';
      const result = review.syncFollowupOnly(item) ? 'dados conferidos; aprovação WhatsApp em acompanhamento automático' :
        review.background(item) || (item.status === 'finished' && !confirmed(item) ? 'resultado por confirmar' : resultLabels[item.status]);
      const withdrawals = siteWithdrawals(item.site);
      append(list, 'li', date(item.updatedAt) + ' · ' + origin(item.trigger) + ' · ' + result + total + '.' + (withdrawals ? ' ' + withdrawals : ''));
    }
    text('syncHistoryNote', recent.length ? 'Até 20 execuções guardadas, da mais recente para a mais antiga. Execuções antigas sem registo disponível não são reconstruídas.' :
      'Ainda não há sincronizações atuais registadas neste histórico. Os novos resultados aparecem aqui após a execução.');
  }
  function clearEvidence(message = '') {
    statusUncertain = Boolean(message);
    updateState(null);
    text('syncAutomaticStatus', message);
    if ($('syncAutomaticStatus')) $('syncAutomaticStatus').className = 'hint' + (message ? ' attention' : '');
    $('syncDestinationSummary')?.replaceChildren();
    $('syncHistoryList')?.replaceChildren();
    text('syncHistoryNote', '');
  }
  function render(data) {
    if (data?.status === 'failed' && data.reason === 'production_only') data = { ...data, status: 'production_only' };
    // A readable outcome can have ok:false: partial/failed describes the job,
    // not a transport failure. Keep those results and their destination evidence.
    if (!data || data.ok === false && !['partial', 'failed', 'production_only'].includes(data.status) ||
        !['idle', 'running', ...terminal, 'production_only'].includes(data.status) ||
        data.status === 'finished' && !confirmed(data)) throw Error('sync_status_invalid');
    const notifyCompletion = terminal.has(data.status) && data.jobId && completedJob !== data.jobId &&
      (submitting || observedRunning || initialized && observedJob && observedJob !== data.jobId);
    running = data.status === 'running';
    if (running && !followUntil) followUntil = Date.now() + 7 * 60_000;
    if (!running) followUntil = 0;
    observedRunning = running;
    if (typeof data.jobId === 'string') observedJob = data.jobId;
    initialized = true;
    updateState(data);
    button();
    const following = review.syncFollowupOnly(data);
    const background = review.background(data);
    const withdrawals = siteWithdrawals(data.site);
    $('syncStatus').className = 'status' + (withdrawals || ['partial', 'failed'].includes(data.status) && !following && !background ? ' attention' : '');
    let message = '';
    if (running) message = progress[data.step] || 'Pedido aceite. A iniciar a sincronização…';
    else if (data.status === 'finished') message = 'Última sincronização concluída: app, site e catálogo Meta conferidos.';
    else if (following) message = 'Dados sincronizados. A aprovação WhatsApp continua em acompanhamento automático.';
    else if (background) message = 'Stock atualizado na app e no site. ' + background + '. Não precisas de repetir a sincronização.';
    else if (data.status === 'partial') message = data.source?.confirmed === true
      ? 'O stock foi atualizado, mas há destinos por confirmar. Consulta os resultados abaixo.'
      : 'A sincronização ficou por confirmar. Consulta os resultados abaixo e tenta novamente.';
    else if (data.status === 'failed') message = 'A sincronização não ficou concluída. Consulta os resultados abaixo e tenta novamente.';
    else if (data.status === 'production_only') message = 'A sincronização está disponível no painel de produção.';
    else message = 'Ainda não há uma sincronização atual registada.';
    if (withdrawals) message += ' ' + withdrawals;
    if (['running', ...terminal].includes(data.status)) message += ' ' + origin(data.trigger) + '.';
    if (terminal.has(data.status) && validTime(data.updatedAt)) message += ' ' + date(data.updatedAt) + '.';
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
      if (data.app?.electricFirst === false) changes.push('App EletriGO: ordem das viaturas a corrigir.');
      if (data.site?.electricFirst === false) changes.push('Site EletriGO: ordem das viaturas a corrigir.');
      if (data.site?.reason === 'photos_pending' && !data.site.photoReviewAutomatic && validCount(data.site.noPhotoCount)) changes.push('Site EletriGO: ' + data.site.noPhotoCount + ' viatura(s) sem fotografias. A revisão/importação de fotografias está pendente; repetir a sincronização de stock não resolve.');
      else if (data.site?.reason !== 'photos_review_pending' && data.site?.confirmed !== true) changes.push('Site EletriGO: atualização por confirmar.');
      if (validPhotoCount(data.site?.photoReviewPending) && data.site.photoReviewPending > 0) changes.push(data.site.photoReviewAutomatic ? data.site.photoReviewPending+' fotografia(s) em processamento automático.' : data.site.photoReviewPending + ' fotografia(s) novas por preparar/rever no EletriGO. Abre Administração → Qualidade do catálogo → Fotografias de stock por rever.');
      if (validPhotoCount(data.site?.photoReviewFailed) && data.site.photoReviewFailed > 0) changes.push(data.site.photoReviewFailed + ' descarga(s) de fotografias falharam neste ciclo.');
      if (following) changes.push('Catálogo Meta: dados conferidos. O servidor continua a consultar a aprovação WhatsApp, mesmo com esta página fechada.');
      else if (review.importing(data.catalog, data.catalog?.monitoring || data.monitoring)) changes.push('Importação em curso na Meta. A contagem será verificada automaticamente.');
      else if (data.catalog?.catalogConfirmed !== true && !background) changes.push('Catálogo Meta / WhatsApp: atualização por confirmar.');
    }
    $('syncChanges').textContent = changes.join(' ');
    renderAutomatic(data); renderDestinations(data); renderHistory(data);
    if (notifyCompletion) {
      completedJob = data.jobId;
      // Initial page load already reads the dashboard. Only re-read it when
      // a newly observed operation finishes; repeated status reads cost no extra channel reads.
      void Promise.resolve().then(() => onComplete?.()).catch(() => {});
    }
  }
  function setSession(active, api, onExpiry, afterSync, stateChanged) {
    version++; request = active ? api : null; expire = onExpiry; onComplete = afterSync; onState = stateChanged;
    reading = null; submitting = false; running = false; followUntil = 0; completedJob = ''; observedJob = ''; observedRunning = false; initialized = false;
    statusUncertain = false; unconfirmedStart = null;
    $('syncStatus').textContent = ''; $('syncChanges').textContent = '';
    if ($('syncRestoreConfirm')) $('syncRestoreConfirm').checked = false;
    clearEvidence(); button();
  }
  function refresh() {
    if (!request || submitting) return;
    if (reading) return reading;
    const current = version;
    reading = request(endpoint + 'status').then(data => {
      if (current === version) render(data);
    }).catch(error => {
      if (current !== version) return;
      if (error.status === 401) {
        version++; request = null; running = false; clearEvidence(); button(); expire?.(); return;
      }
      clearEvidence('Não foi possível verificar o registo da execução automática.');
      $('syncStatus').className = 'status attention';
      $('syncStatus').textContent = running
        ? 'A consulta do progresso falhou. O pedido continua no servidor; volta a consultar os resultados.'
        : 'Não foi possível consultar a última sincronização. Consulta novamente o estado ou pede uma nova sincronização.';
    }).finally(() => { if (current === version) { reading = null; button(); } });
    return reading;
  }
  async function startOperation(action) {
    if (!request || submitting || running || $('syncNow').disabled) return;
    if (action === 'start-full' && $('syncRestoreConfirm')?.checked !== true) return;
    const current = ++version;
    const attempt = { previousJob: observedJob, startedAt: Date.now() };
    unconfirmedStart = null;
    reading = null; submitting = true;
    if ($('syncRestoreConfirm')) $('syncRestoreConfirm').checked = false;
    button();
    $('syncStatus').className = 'status';
    $('syncStatus').textContent = 'A pedir uma leitura atual das origens…';
    $('syncChanges').textContent = '';
    try {
      const result = await request(endpoint + action, { method: 'POST' });
      if (current === version) render(result);
    } catch (error) {
      if (current !== version) return;
      if (error.status === 401) {
        version++; request = null; running = false; clearEvidence(); button(); expire?.(); return;
      }
      // A lost response does not imply the server rejected the request. The
      // status read and server lease prevent a second concurrent import.
      unconfirmedStart = attempt;
      clearEvidence('O resultado da execução automática fica por confirmar até à próxima consulta.');
      $('syncStatus').className = 'status attention';
      $('syncStatus').textContent = 'Pedido por confirmar. A consultar se a sincronização começou…';
    } finally { if (current === version) { submitting = false; button(); } }
    if (current === version) await refresh();
  }
  const start = () => startOperation('start');
  const restore = () => startOperation('start-full');
  let nextBackgroundRead = 0;
  async function poll() {
    if (!document.hidden && request && !running && !submitting && !reading && review.background(state) && Date.now() >= nextBackgroundRead) {
      nextBackgroundRead = Date.now() + 120000;
      return refresh();
    }
    if (document.hidden || !request || !running || submitting || reading) return;
    if (Date.now() >= followUntil) {
      running = false;
      clearEvidence('A consulta do progresso terminou sem confirmação recente.');
      button();
      $('syncStatus').className = 'status attention';
      $('syncStatus').textContent = 'A confirmação demorou mais do que o previsto. Consulta os resultados antes de repetir o pedido.';
      return;
    }
    await refresh();
  }
  $('syncNow').addEventListener('click', start);
  $('syncRestore')?.addEventListener('click', restore);
  $('syncRestoreConfirm')?.addEventListener('change', button);
  globalThis.AutoValorCatalogSync = { setSession, refresh, poll, start, restore, getState: () => state };
})();
