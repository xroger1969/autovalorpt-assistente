(() => {
  'use strict';
  const { imageUrl, renderPreviewLinks, appendHistoryCaptions } = globalThis.AutoValorEditorialPreview;
  const $ = id => document.getElementById(id);
  const review = globalThis.AutoValorCatalogReview;
  const STEPS = [['source', 'Standvirtual Samucar e AutoValorPT + site Samucar'], ['catalog', 'Catálogo Meta / WhatsApp'], ['retirements', 'Histórico Instagram'], ['photo', 'Fotografia Instagram'], ['story', 'Vídeo e Story Instagram'], ['verify', 'Verificação final']];
  const LABELS = { source_matches: 'Stock conferido', source_waiting: 'A aguardar o ficheiro', catalog_matches: 'Catálogo conferido', matched: 'Catálogo conferido', synced: 'Catálogo conferido', published: 'Publicação confirmada', mapped: 'Publicação confirmada', no_new_stock: 'Sem novas viaturas', retired: 'Retirada confirmada', canceled: 'Cancelado', checked: 'Verificação terminada', disabled: 'Desativado', authorization_required: 'Autorização pendente', sync_disabled: 'Correção desativada', import_requested: 'Importação pedida', import_pending: 'Importação em curso', upload_requested: 'Importação pedida', upload_pending: 'Importação em curso', preparing: 'Em processamento', busy: 'Em curso', mapping_pending: 'Confirmação em curso', baseline_initialized: 'Registo inicial criado', review_required: 'Precisa de atenção', source_invalid: 'Origem por confirmar', source_blocked: 'Origem por confirmar', mismatch: 'Diferença encontrada', catalog_mismatch: 'Diferença encontrada', check_failed: 'Verificação por concluir', check_deferred: 'Verificação adiada', deferred: 'Adiado', unknown: 'Resultado por confirmar', publish_unknown: 'Publicação por confirmar', import_unknown: 'Importação por confirmar', ready: 'Vídeo pronto', preview_ready: 'Vídeo pronto', expired: 'Story expirado', products_pending: 'Aprovação pendente', products_rejected: 'Artigos rejeitados', unverified: 'Por confirmar' };
  Object.assign(LABELS, { preserved: 'Publicações preservadas', daily_limit_reached: 'Limite diário atingido', other_cycle_in_progress: 'Outra atualização em curso', no_retirements: 'Sem retiradas pendentes', partial: 'Concluído parcialmente', failed: 'Operação não concluída', upload_unknown: 'Importação por confirmar' });
  Object.assign(LABELS, { images_pending: 'Fotografias por confirmar na Meta', images_failed: 'Falha no carregamento das fotografias', source_changed: 'Origem alterada durante a verificação', import_rejected: 'Importação rejeitada pela Meta' });
  const GOOD = new Set(['source_matches', 'catalog_matches', 'matched', 'synced', 'published', 'mapped', 'no_new_stock', 'retired', 'canceled', 'expired']);
  const ISSUES = new Set(['review_required', 'source_invalid', 'source_blocked', 'mismatch', 'catalog_mismatch', 'check_failed', 'unknown', 'publish_unknown', 'import_unknown', 'products_rejected']);
  LABELS.reset = 'Diagnóstico reiniciado';
  GOOD.add('no_retirements'); GOOD.add('preserved'); for (const code of ['partial', 'failed', 'upload_unknown', 'unverified', 'import_rejected', 'images_failed']) ISSUES.add(code);
  const ERRORS = { story_state_invalid: 'O histórico das Stories precisa de verificação. Não foi possível consultar o resultado.', story_provider_binding_changed: 'A ligação das Stories precisa de verificação.', morning_flow_unavailable: 'Não foi possível consultar esta execução.', catalog_permission_required: 'Falta acesso de servidor ao catálogo.' };
  let authenticated = false; let busy = false; let closing = false; let generation = 0; let followingToday = true;
  let manualRead = 0; let manualAction = ''; let submitting = false; let acceptedDay = '';
  let verifying = false, manualTitle = 'Atualizar tudo', manualRequest = null, dashboardRequest = null;
  let followRequest = false; let lastResume = 0;
  let manualInProgress = false; let manualPollingUntil = 0; let pollingManual = false; let lastDashboardRead = 0;
  let viewedCycle = null; let historyVersion = 0; let lastSearch = null;
  let editorialPost = null;
  let channelCheck = null, stockCheck = null, currentCycle = null, pendingManualStories = 0, calendarState = '';
  const count = value => Number.isSafeInteger(value) && value >= 0 && value <= 5000 ? String(value) : '—';
  const validDay = value => /^\d{4}-\d{2}-\d{2}$/.test(value || '') && Number.isFinite(Date.parse(`${value}T12:00:00Z`)) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;
  const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit' });
  function lisbonDay(value) {
    const parts = Object.fromEntries(dayFormat.formatToParts(value).map(part => [part.type, part.value]));
    return [parts.year, parts.month, parts.day].join('-');
  }
  const today = () => lisbonDay(new Date());
  function date(value) { const d = new Date(value || ''); return Number.isFinite(d.getTime()) ? new Intl.DateTimeFormat('pt-PT', { timeZone: 'Europe/Lisbon', dateStyle: 'medium', timeStyle: 'short' }).format(d) : 'Data não registada'; }
  function text(id, value) { $(id).textContent = value; }
  function badge(id, value, kind = 'pending') { text(id, value); $(id).className = `badge ${kind}`; }
  function node(tag, value, className) { const el = document.createElement(tag); el.textContent = value; if (className) el.className = className; return el; }
  function videoTimedOut(result) {
    return ['failed', 'review_required', 'preview_failed'].includes(result?.status) &&
      ['video_render_timeout', 'video_budget_exhausted'].includes(result.reason);
  }
  function label(result) {
    if (videoTimedOut(result)) return 'Tempo esgotado ao criar o vídeo';
    return LABELS[result?.status] || 'Resultado por confirmar';
  }
  function kind(result) { return ISSUES.has(result?.status) ? 'error' : result?.remaining > 0 ? 'pending' : (GOOD.has(result?.status) || result?.status === 'checked' && result?.catalogConfirmed === true) && result?.ok !== false ? 'good' : 'pending'; }
  function catalogApprovalLabel(result) {
    return review.approvalLabel(result);
  }
  function finalIssues(data) {
    if (!data?.verification) return data?.status === 'finished' ? ['verificação final sem registo'] : [];
    return [['catalog', 'catálogo'], ['retirements', 'retiradas'], ['photo', 'fotografias'], ['story', 'Stories']].filter(([key]) => {
      const r = data.verification[key];
      // The coordinator summarises older lastResult entries without an `ok`
      // field as false. A known published/retired result remains evidence.
      return !r || r.active || ['mapping_pending', 'preparing', 'busy', 'disabled', 'authorization_required', 'sync_disabled', 'import_requested', 'import_pending', 'upload_requested', 'upload_pending', 'check_deferred', 'deferred', 'products_pending'].includes(r.status) || ISSUES.has(r.status) || r.ok === false && !GOOD.has(r.status) || key === 'catalog' && r.catalogConfirmed !== true;
    }).map(([, name]) => name);
  }
  function errorText(error) { return ERRORS[error?.code] || 'Leitura indisponível. O resultado fica por confirmar.'; }
  function url(integration, action, day) { const q = new URLSearchParams({ integration, action }); if (validDay(day)) q.set('day', day); return `/api/stock?${q}`; }
  async function api(endpoint, options = {}, timeoutMs = 30000) {
    const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(endpoint, { ...options, credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: controller.signal, headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}) } });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data) throw Object.assign(new Error('Consulta indisponível'), { status: response.status, code: typeof data?.error === 'string' ? data.error : '' });
      return data;
    } finally { clearTimeout(timer); }
  }
  function sessionView(value, message = '') {
    authenticated = value; generation++;
    const expire = () => sessionView(false, 'A sessão terminou. Volta a entrar.');
    globalThis.AutoValorStockSelection.setSession(value, api, expire, refresh);
    globalThis.AutoValorCatalogSync.setSession(value, api, expire, async () => {
      const current = generation;
      // An older dashboard read may have begun before the stock was committed.
      // Finish it, then fetch the new counts instead of joining stale work.
      if (dashboardRequest) await dashboardRequest;
      if (authenticated && current === generation) await Promise.all([refresh(), globalThis.AutoValorStockSelection.refresh()]);
    }, showCheckOverview);
    globalThis.AutoValorRoutineCalendar?.setSession(value, expire, refresh);
    globalThis.AutoValorWhatsappEditorial?.setSession(value, expire);
    globalThis.AutoValorExtraEditorial.setSession(value, expire, refreshAll);
    globalThis.AutoValorManualStories?.setSession(value, expire, pending => {
      pendingManualStories = pending;
      showCheckOverview();
    });
    $('dashboardView').hidden = !value; $('privateNav').hidden = !value; $('loginView').hidden = value;
    $('accessCode').value = ''; $('loginButton').disabled = false; text('loginStatus', message);
    if (!value) {
      channelCheck = null; stockCheck = null; currentCycle = null; pendingManualStories = 0; calendarState = '';
      viewedCycle = null; lastSearch = null; historyVersion++; followingToday = true;
      verifying = false; manualRequest = null; dashboardRequest = null; setBusy(false); text('checkStatus', ''); text('publicationOverview', ''); text('syncCurrentNotice', '');
      $('stockActionDetails').open = false; text('manualHint', ''); text('checkDetails', '');
      manualRead++; manualAction = ''; acceptedDay = ''; submitting = false; followRequest = false; lastResume = 0;
      manualInProgress = false; manualPollingUntil = 0; lastDashboardRead = 0;
      $('runNow').disabled = true; text('runNow', 'Atualizar publicações'); text('manualStatus', ''); text('manualOutcome', '');
      badge('instagramBrief', 'Por consultar'); $('historyPanel').open = false;
      clearChannelSync();
      clearEditorial(); badge('editorialBadge', 'Por consultar'); $('editorialPanel').open = false; $('editorialHistoryPanel').open = false;
      for (const id of ['readAt', 'dashboardStatus', 'cycleSummary', 'cycleTime', 'latestCycle', 'catalogSummary', 'catalogTime', 'catalogAccess', 'photoSummary', 'storySummary', 'whatsappSummary', 'whatsappAccess', 'whatsappLast', 'whatsappTime', 'whatsappWithdrawal']) text(id, '');
      for (const id of ['sourceCount', 'feedCount', 'metaCount']) text(id, '—');
      badge('cycleBadge', 'Por consultar'); badge('catalogBadge', 'Por consultar'); badge('whatsappBadge', 'Por consultar'); $('stepsList').replaceChildren();
      $('catalogApprovalBadge').hidden = true; text('catalogApprovalBadge', '');
      text('catalogMonitoring', ''); text('catalogMonitoringTime', ''); $('catalogReviewDetails').replaceChildren(); $('catalogReviewPanel').hidden = true;
    }
  }
  function setBusy(value) { busy = value; for (const id of ['refreshButton', 'todayButton', 'cycleDay']) $(id).disabled = value; }
  const progressText = { source: 'A verificar as duas contas Standvirtual e o site da Samucar.', catalog: 'A sincronizar o catálogo da Meta.', retirements: 'A preservar o histórico do Instagram.', photo: 'A verificar a fotografia do Instagram.', story: 'A preparar o vídeo e o Story do Instagram.', verify: 'A confirmar os resultados.' };
  function showManualButton() {
    text('runNow', verifying ? 'A verificar…' : manualTitle);
    $('runNow').disabled = verifying || submitting || !manualAction;
  }
  function renderManual(data, message = '') {
    manualAction = 'verify';
    const state = data?.status;
    const wasInProgress = manualInProgress;
    manualInProgress = ['queued', 'running', 'already_started'].includes(state) || state === 'not_started' && acceptedDay === today();
    if (data?.stalled && state !== 'queued') manualInProgress = false;
    if (!manualInProgress) manualPollingUntil = 0;
    else if (!wasInProgress) manualPollingUntil = Date.now() + 15 * 60_000;
    const age = Date.now() - Date.parse(data?.startedAt);
    const idle = Date.now() - Date.parse(data?.updatedAt);
    const resumable = state === 'queued' && age >= 0 && age < 3600000 && (data.stalled || idle > 60000);
    let title = 'Verificar tudo';
    let hint = 'Não foi possível consultar a atualização. Toca no botão para verificar novamente.';
    let result = '';
    if (state === 'not_started' && acceptedDay !== today()) {
      manualAction = 'manual-start'; title = 'Atualizar publicações';
      hint = 'Stock, catálogo WhatsApp e Instagram, incluindo consulta das publicações criativas. Uma atualização extra por dia.';
    } else if (resumable) {
      manualAction = 'resume'; title = 'Continuar atualização';
      hint = 'O pedido ficou em fila. Podes continuar a partir da etapa onde parou.';
    } else if (state === 'blocked' || state === 'interrupted' || data?.stalled || state === 'queued' && age >= 3600000) {
      manualAction = 'refresh'; title = 'Verificar atualização';
      hint = 'A atualização não foi confirmada. O botão consulta o resultado sem repetir publicações.';
    } else if (['queued', 'running', 'already_started'].includes(state) || state === 'not_started' && acceptedDay === today()) {
      manualAction = 'refresh'; title = 'Ver progresso'; hint = progressText[data?.step] || 'Atualização em curso. O painel acompanha o progresso.';
    } else if (state === 'finished') {
      title = 'Verificar tudo';
      hint = 'A atualização extra de hoje terminou. Podes consultar o stock atual e os últimos resultados dos canais. O site e o catálogo WhatsApp continuam a atualizar automaticamente.';
      const catalog = data.verification?.catalog;
      const confirmed = catalog?.catalogConfirmed === true && !catalog.active && !ISSUES.has(catalog.status);
      const detail = [['photo', 'Fotografia'], ['story', 'Story']].map(([key, name]) => {
        const value = data.results?.[key];
        const status = value?.ok === false && GOOD.has(value.status) ? 'Por confirmar' : value ? label(value) : 'Por confirmar';
        return name + ' · ' + status;
      });
      result = ['Catálogo · ' + (confirmed ? 'Confirmado na Meta' : 'Por confirmar'), ...detail].join('\n');
    } else if (state === 'production_only') {
      hint = 'A atualização só está disponível no painel de produção.';
    }
    manualTitle = title; showManualButton();
    const routineHint = state === 'finished' || manualAction === 'manual-start';
    text('manualHint', routineHint ? hint : '');
    text('manualStatus', message || (routineHint ? '' : hint));
    text('manualOutcome', result);
  }
  function readManualStatus() {
    if (manualRequest) return manualRequest;
    const request = ++manualRead;
    const version = generation;
    manualRequest = api(url('morning-flow', 'status') + '&mode=manual').then(data => {
      if (request !== manualRead || version !== generation) return false;
      if (stockCheck) stockCheck.manualMissing = false;
      renderManual(data); return true;
    }).catch(error => {
      if (request === manualRead && version === generation) {
        if (error.status === 401) sessionView(false, 'A sessão terminou. Volta a entrar.');
        else renderManual(null);
      }
      return false;
    }).finally(() => { if (request === manualRead) manualRequest = null; });
    return manualRequest;
  }
  async function refreshManual() {
    if (!authenticated || submitting) return;
    const version = generation;
    const success = await readManualStatus();
    if (success && version === generation && !verifying && followRequest &&
        manualAction === 'resume' && Date.now() - lastResume > 90000) await submitManual();
  }
  function catalogueStockSummary(data) {
    // This endpoint returns the committed catalogue, including the Samucar site,
    // rather than the raw Standvirtual inventories before the user's selection.
    const sources = [
      ['Samucar', 'Standvirtual Samucar'], ['AutoValorPT', 'Standvirtual AutoValorPT'],
      ['Samucar · site', 'Site Samucar'], ['Standvirtual', 'Standvirtual (conta por confirmar)']
    ];
    const allowed = new Set(sources.map(([name]) => name));
    if (data?.ok !== true || !Array.isArray(data.items) || !data.items.every(item =>
      Array.isArray(item?.sources) && item.sources.length && item.sources.every(name => allowed.has(name)))) {
      throw new Error('stock_unavailable');
    }
    const counts = sources.map(([name, label]) => ({ name, label, count: data.items.filter(item => item.sources.includes(name)).length }))
      .filter(source => source.name !== 'Standvirtual' || source.count > 0)
      .map(source => source.label + ' · ' + source.count);
    const total = data.items.length;
    return 'Catálogo sincronizado das três origens: ' + total + (total === 1 ? ' viatura' : ' viaturas') +
      '. Por origem: ' + counts.join('; ') + '.';
  }
  function showCheckOverview() {
    if (!authenticated || verifying || !channelCheck) return;
    const current = stockCheck?.day === today() ? stockCheck : null;
    const alerts = [...channelCheck.alerts];
    if (current?.unavailable) alerts.unshift('Catálogo das três origens por consultar');
    const sync = globalThis.AutoValorCatalogSync.getState?.();
    if (sync?.status === 'failed') alerts.push('Última sincronização não concluída');
    else if (sync?.status === 'partial' && !review.syncFollowupOnly(sync) && !review.background(sync)) alerts.push('Última sincronização com resultados por confirmar');
    text('syncCurrentNotice', sync?.status === 'finished' && alerts.length && channelCheck.checkedAt > Date.parse(sync.updatedAt)
      ? 'Uma verificação posterior à última sincronização encontrou pontos por confirmar. Consulta o resumo atual abaixo.' : '');
    const publicationAlerts = [...(channelCheck.publicationAlerts || [])];
    if (current?.manualMissing) publicationAlerts.push('Atualização manual por consultar');
    if (pendingManualStories > 0) publicationAlerts.unshift(pendingManualStories === 1 ? 'Story manual por confirmar' : 'Stories manuais por confirmar');
    text('publicationOverview', publicationAlerts.length
      ? 'Publicações manuais · A rever: ' + [...new Set(publicationAlerts)].join(' · ') + '.'
      : 'As publicações ficam à tua escolha. O catálogo WhatsApp é atualizado pela sincronização; os Estados são partilhados manualmente.');
    const inventory = channelCheck.inventory;
    const line = [];
    if (inventory) {
      line.push(inventory.total + (inventory.total === 1 ? ' viatura' : ' viaturas'),
        inventory.electric + (inventory.electric === 1 ? ' elétrico' : ' elétricos'),
        inventory.hybrid + (inventory.hybrid === 1 ? ' híbrido' : ' híbridos'));
    } else alerts.unshift('Stock das três origens por consultar');
    if (channelCheck.siteTotals) line.push(channelCheck.siteTotals);
    text('checkDetails', current?.detail || '');
    if (alerts.length) line.push(...new Set(alerts));
    else if (sync?.status === 'running') line.push('Sincronização em curso');
    else if (channelCheck.importing) line.push('WhatsApp a importar o catálogo · Contagem em atualização');
    else if (!channelCheck.catalogFollowup && !review.background(sync)) line.push('Verificação concluída');
    if (channelCheck.catalogFollowup) line.push('WhatsApp em acompanhamento automático; aprovação ainda por confirmar');
    if (current?.time) line.push(current.time);
    const element = $('checkStatus');
    element.className = 'status' + (alerts.length ? ' attention' : '');
    text('checkStatus', line.join(' · '));
  }
  function storyVideoRecovered(data) {
    const last = data?.lastResult;
    return !data?.active && videoTimedOut(last) && data?.recovery?.status === 'preview_ready' &&
      data.recovery.id === last.id && data.recovery.publicationConfirmed === false;
  }
  function publicationState(data) {
    if (!data || data.ok === false) return { text: 'por consultar', tone: 'error' };
    if (data.authorization?.expired || data.authorization?.lastError) return { text: 'com acesso por renovar', tone: 'error' };
    if (data.active) return data.active.phase === 'unknown'
      ? { text: 'por confirmar no Instagram', tone: 'error' } : { text: 'em curso', tone: 'pending' };
    const result = data.lastResult;
    // An intentional reset awaits the owner's choice, not a failed publication.
    if (result?.status === 'reset') return { text: 'a aguardar escolha manual', tone: 'good' };
    if (storyVideoRecovered(data)) return { text: 'com vídeo pronto (publicação manual)', tone: 'good' };
    if (videoTimedOut(result)) return { text: 'por criar: tempo esgotado', tone: 'error' };
    if (result?.status === 'failed') return { text: 'com falha na última tentativa', tone: 'error' };
    if (result?.status === 'preview_failed') return { text: 'com falha na preparação do vídeo', tone: 'error' };
    if (ISSUES.has(result?.status) || result?.ok === false && !GOOD.has(result?.status))
      return { text: 'por confirmar no Instagram', tone: 'error' };
    if (data.configuration?.enabled !== true) return { text: 'com publicação desativada ou por configurar', tone: 'pending' };
    const good = ['published', 'mapped', 'no_new_stock', 'expired', 'daily_limit_reached', 'canceled'].includes(result?.status);
    const title = result?.status === 'published' || result?.status === 'mapped' ? 'publicada' :
      result?.status === 'no_new_stock' ? 'sem novidades' : result ? label(result).toLowerCase() : 'por confirmar';
    return { text: title, tone: good ? 'good' : 'pending' };
  }
  function publicationAttention(name, data) {
    const state = publicationState(data);
    return state.tone === 'good' || !data?.active && data?.lastResult?.status === 'reset' && state.text === 'a aguardar escolha manual' ? '' : name + ' ' + state.text;
  }
  function updateCheckOverview({ inventory, catalog, photos, stories, editorial, whatsapp, destinations }) {
    const alerts = [];
    const publicationAlerts = [publicationAttention('Story', stories), publicationAttention('Fotografia', photos)];
    const diagnostic = catalog?.lastResult;
    const stamp = Date.parse(diagnostic?.checkedAt || diagnostic?.at);
    const currentDiagnostic = Number.isFinite(stamp) && lisbonDay(new Date(stamp)) === today();
    const importing = catalog?.ok === true && (!catalog.active || catalog.active.phase === 'submitted') &&
      review.importing(diagnostic, catalog.monitoring || diagnostic?.monitoring);
    const catalogFollowup = !catalog?.active && catalog?.ok !== false && review.automaticFollowup(diagnostic, catalog?.monitoring || diagnostic?.monitoring);
    if (destinations?.site !== 'synced') alerts.push('Site EletriGO · ' + (destinations?.site === 'mismatch' ? 'diferenças no stock' : destinations?.site === 'stale' ? 'stock por atualizar' : 'sincronização por confirmar'));
    const siteTotals = destinations?.site === 'synced' && inventory?.total === destinations.sourceCount
      ? 'EletriGO · ' + destinations.visible + (destinations.visible === 1 ? ' anúncio visível' : ' anúncios visíveis') +
        ' · ' + (destinations.withdrawalLabel || '0 anúncios retidos') : '';
    if (!siteTotals && destinations?.withdrawalLabel) alerts.push('Site EletriGO · ' + destinations.withdrawalLabel);
    if (destinations?.app !== 'available') alerts.push('App iPhone · ' + (destinations?.app === 'stale' ? 'stock por atualizar' : 'catálogo por confirmar'));
    if (destinations?.site === 'synced' && destinations.siteOrder !== 'verified') alerts.push('Site EletriGO · ' + (destinations.siteOrder === 'mismatch' ? 'ordem a corrigir' : 'ordem por confirmar'));
    if (destinations?.app === 'available' && destinations.appOrder !== 'verified') alerts.push('App iPhone · ' + (destinations.appOrder === 'mismatch' ? 'ordem a corrigir' : 'ordem por confirmar'));
    if (!catalog || catalog.ok === false) alerts.push('Catálogo WhatsApp por consultar');
    else if (importing) { /* Meta still reports the previous count during import. */ }
    else if (!catalog.active && diagnostic?.status === 'images_failed') alerts.push('Catálogo WhatsApp · falha no carregamento das fotografias');
    else if (!catalog.active && diagnostic?.status === 'images_pending') alerts.push('Catálogo WhatsApp · fotografias por confirmar');
    else if (!catalog.active && diagnostic?.catalogDataConfirmed === true && diagnostic.catalogConfirmed !== true && !catalogFollowup)
      alerts.push('Catálogo WhatsApp · ' + catalogApprovalLabel(diagnostic).toLowerCase());
    else if (catalog.active || !catalogFollowup && diagnostic?.catalogConfirmed !== true || diagnostic?.ok === false) alerts.push('Catálogo WhatsApp por confirmar');
    if (inventory && currentDiagnostic && !importing && !catalog.active && Number.isSafeInteger(diagnostic.actualCount) &&
        diagnostic.actualCount !== inventory.total) alerts.push('Contagem do catálogo WhatsApp por atualizar');
    const wa = whatsapp?.active;
    if (!whatsapp || whatsapp.ok === false) publicationAlerts.push('Estado WhatsApp por consultar');
    else if (wa || whatsapp.blocked ||
        ['closed_without_publication_confirmation', 'unknown'].includes(whatsapp.lastResult?.status))
      publicationAlerts.push('Estado WhatsApp por confirmar');
    if (!editorial || editorial.ok === false) publicationAlerts.push('Publicações criativas por consultar');
    else if ($('editorialBadge').className !== 'badge good') publicationAlerts.push('Publicações criativas · ' + $('editorialBadge').textContent.toLowerCase());
    // The retired morning workflow is an archive. Its missing or failed runs
    // cannot describe today's independently verified stock or publications.
    const alertTimes = [
      alerts.some(item => /catálogo WhatsApp/i.test(item)) ? stamp : NaN,
      alerts.some(item => item.startsWith('Site EletriGO')) ? Date.parse(destinations?.siteCheckedAt) : NaN,
      alerts.some(item => item.startsWith('App iPhone')) ? Date.parse(destinations?.appCheckedAt) : NaN,
    ].filter(Number.isFinite);
    channelCheck = { inventory, siteTotals, checkedAt: alertTimes.length ? Math.max(...alertTimes) : null,
      alerts: alerts.filter(Boolean), publicationAlerts: publicationAlerts.filter(Boolean), importing, catalogFollowup };
    showCheckOverview();
  }
  async function verifyPanel(checkStock) {
    if (verifying) return;
    const version = generation;
    verifying = true; showManualButton(); text('checkDetails', '');
    $('checkStatus').className = 'status';
    text('checkStatus', checkStock ? 'A consultar o catálogo sincronizado das três origens e os registos dos canais…' : 'A consultar o progresso da atualização…');
    try {
      const stock = checkStock ? api(url('instagram-sync', 'stories-manual-stock')).then(catalogueStockSummary) : null;
      const [manual, channels, inventory] = await Promise.allSettled([readManualStatus(), refresh(), stock, globalThis.AutoValorStockSelection.refresh()]);
      if (version !== generation) return;
      if (inventory.status === 'rejected' && inventory.reason?.status === 401) {
        sessionView(false, 'A sessão terminou. Volta a entrar.'); return;
      }
      if (channels.status !== 'fulfilled' || !Array.isArray(channels.value)) channelCheck = { inventory: null, alerts: ['Registos dos canais por consultar'] };
      const time = new Intl.DateTimeFormat('pt-PT', { timeZone: 'Europe/Lisbon', timeStyle: 'medium' }).format(new Date());
      const prior = stockCheck?.day === today() ? stockCheck : null;
      stockCheck = { ...prior, day: today(), time, manualMissing: manual.status !== 'fulfilled' || !manual.value };
      if (checkStock) {
        stockCheck.unavailable = inventory.status !== 'fulfilled';
        stockCheck.detail = stockCheck.unavailable ? '' : inventory.value;
      }
    } finally { if (version === generation) { verifying = false; showManualButton(); showCheckOverview(); } }
  }
  async function submitManual() {
    if (!authenticated || submitting || !manualAction || $('runNow').disabled) return;
    const version = generation;
    const action = manualAction;
    if (action === 'verify' || action === 'refresh') { await verifyPanel(action === 'verify'); return; }
    manualRead++; manualRequest = null; stockCheck = null; text('checkStatus', ''); text('checkDetails', ''); manualAction = ''; submitting = true; $('runNow').disabled = true;
    if (action === 'resume') lastResume = Date.now();
    text('manualStatus', action === 'resume' ? 'A retomar o pedido…' : 'A registar o pedido…');
    try {
      const endpoint = url('morning-flow', action) + (action === 'resume' ? '&mode=manual' : '');
      const result = await api(endpoint, { method: 'POST' });
      if (version !== generation) return;
      if (['queued', 'running', 'finished', 'already_started', 'blocked', 'interrupted'].includes(result.status)) {
        acceptedDay = validDay(result.day) ? result.day : today();
        followRequest = true;
      }
      renderManual(result);
    } catch (error) {
      if (version !== generation) return;
      if (error.status === 401) { sessionView(false, 'A sessão terminou. Volta a entrar.'); return; }
      followRequest = false;
      renderManual(null, 'Pedido por confirmar. Toca em «Verificar tudo» para saber se chegou ao servidor.');
      return;
    } finally { if (version === generation) { submitting = false; $('runNow').disabled = !manualAction; } }
    if (authenticated) await refreshAll();
  }
  function showCycle(data, error) {
    const list = $('stepsList'); list.replaceChildren();
    if (!error && data?.status === 'archive') {
      badge('cycleBadge', 'Arquivo', 'neutral');
      text('cycleSummary', 'Abre este arquivo para consultar uma execução da rotina antiga.');
      text('cycleTime', '');
      return;
    }
    const verificationIssues = error ? [] : finalIssues(data);
    if (error) { badge('cycleBadge', 'Leitura indisponível', 'error'); text('cycleSummary', errorText(error)); text('cycleTime', ''); }
    else {
      const pending = verificationIssues.length > 0 || STEPS.some(([key]) => { const r = data.results?.[key]; return !r || r.ok === false || r.remaining > 0 || !GOOD.has(r.status) && !(r.status === 'checked' && r.catalogConfirmed === true); });
      const title = data.stalled ? 'Execução sem avanço confirmado' : ({ not_started: 'Sem registo antigo neste dia', queued: 'Próxima etapa em fila', running: 'Em execução', finished: pending ? 'Terminada com pendências' : 'Etapas do servidor terminadas', blocked: 'Execução bloqueada', interrupted: 'Execução interrompida', production_only: 'Disponível em produção' }[data.status] || 'Resultado por confirmar');
      badge('cycleBadge', title, data.status === 'not_started' ? 'neutral' : ['blocked', 'interrupted'].includes(data.status) || data.stalled ? 'error' : 'pending');
      text('cycleSummary', data.status === 'not_started' ? 'Não há um registo da rotina antiga neste dia. Consulta o histórico das sincronizações atuais para verificar a app, o site e o catálogo WhatsApp.' : data.status === 'finished' ? 'Resultado histórico de cada etapa da rotina antiga. Os Estados WhatsApp são acompanhados separadamente.' : data.stalled ? 'É necessário confirmar esta operação antiga antes de repetir qualquer publicação.' : `Dia da execução antiga: ${data.day || $('cycleDay').value}.`);
      if (data.status === 'finished' && !pending) badge('cycleBadge', title, 'good');
      text('cycleTime', data.startedAt ? `Início: ${date(data.startedAt)} · Último registo: ${date(data.updatedAt)}.` : '');
    }
    for (const [key, name] of STEPS) {
      const result = !error && data.results?.[key]; const current = !error && data.step === key && ['queued', 'running'].includes(data.status);
      const item = document.createElement('li'); item.appendChild(node('strong', name));
      item.appendChild(node('span', key === 'verify' && verificationIssues.length ? 'Verificação com pendências' : result ? label(result) : current ? data.status === 'running' ? 'Em execução' : 'Em fila' : error ? 'Por confirmar' : 'Sem registo', `badge ${key === 'verify' && verificationIssues.length ? 'error' : result ? kind(result) : 'pending'}`));
      if (result) {
        const detail = [date(result.at)];
        if (Number.isSafeInteger(result.published)) detail.push(`${result.published} publicação(ões)`);
        if (Number.isSafeInteger(result.retired)) detail.push(`${result.retired} retirada(s)`);
        if (result.remaining > 0) detail.push(`${result.remaining} por tratar`);
        if (result.catalogConfirmed === false) detail.push('Catálogo por confirmar nesta execução');
        if (result.reason && ERRORS[result.reason]) detail.push(ERRORS[result.reason]);
        item.appendChild(node('small', detail.join(' · ')));
      }
      if (key === 'verify' && verificationIssues.length) item.appendChild(node('small', `Por confirmar: ${verificationIssues.join(', ')}.`));
      list.appendChild(item);
    }
  }
  function showCatalog(data, error) {
    const r = data?.lastResult || {};
    const active = !error && data?.active;
    const confirmed = !error && !active && r.ok !== false && r.catalogConfirmed === true;
    const dataConfirmed = !error && !active && r.ok !== false && r.catalogDataConfirmed === true;
    for (const [id, key] of [['sourceCount', 'sourceCount'], ['feedCount', 'expectedCount'], ['metaCount', 'actualCount']]) text(id, error ? '—' : count(r[key]));
    const approvalPending = dataConfirmed && !confirmed;
    $('catalogApprovalBadge').hidden = !approvalPending;
    badge('catalogApprovalBadge', approvalPending ? catalogApprovalLabel(r) : '', r.status === 'products_rejected' ? 'error' : 'pending');

    let title = ['catalog_matches', 'matched', 'synced'].includes(r.status) ? 'Catálogo por confirmar' : label(r);
    let tone = ISSUES.has(r.status) ? 'error' : 'pending';
    let summary = 'O diagnóstico ainda não confirma a correspondência do catálogo com o ficheiro.';
    if (error) {
      title = 'Leitura indisponível'; tone = 'error'; summary = errorText(error);
    } else if ((!active || active.phase === 'submitted') && review.importing(r, data?.monitoring || r.monitoring)) {
      title = 'Importação em curso'; tone = 'pending';
      summary = 'A Meta está a importar o catálogo. A contagem anterior mantém-se até à próxima verificação automática.';
    } else if (active) {
      title = 'Operação por confirmar'; tone = 'pending';
      summary = `Existe uma operação iniciada em ${date(active.startedAt)} ainda sem conclusão confirmada. As contagens apresentadas pertencem ao último diagnóstico, não ao resultado desta operação.`;
    } else if (confirmed || dataConfirmed) {
      title = 'Dados conferidos na Meta'; tone = 'good';
      summary = dataConfirmed ? 'Viaturas, preços, disponibilidade e fotografias conferidos na Meta.' : 'Identificadores, preços e disponibilidade conferidos na Meta.';
      if (confirmed) summary += ' A apresentação no WhatsApp é uma verificação separada.';
    } else if (r.authorization?.ready === false) {
      summary = 'A verificação e correção pelo servidor aguardam acesso ao catálogo. A importação horária configurada na Meta pode continuar a funcionar.';
    } else if (r.status === 'images_pending' || r.status === 'images_failed') {
      summary = r.status === 'images_failed' ? 'A Meta comunicou uma falha ao carregar fotografias.' : 'A Meta ainda não confirmou o carregamento de todas as fotografias.';
      const details = Array.isArray(r.imageFetchDetails) ? r.imageFetchDetails : [];
      const titles = new Map(details.filter(entry => typeof entry?.title === 'string').map(entry => [entry.id, entry.title]));
      for (const [ids, description] of [[r.imageFailedIds, 'Viaturas com falha'], [r.imagePendingIds, 'Viaturas com fotografias por confirmar']]) {
        const vehicles = Array.isArray(ids) ? ids.filter(id => /^(?:ID[A-Za-z0-9]{5,30}|SAM[a-f0-9]{32})$/.test(id)) : [];
        if (vehicles.length) summary += `\n${description}: ${vehicles.length}. ${vehicles.map(id => titles.get(id) || id).join(' · ')}.`;
      }
      const affected = r.status === 'images_failed' ? r.imageFailedIds : r.imagePendingIds;
      if (Array.isArray(affected) && affected.length) title += ` · ${affected.length} ${affected.length === 1 ? 'viatura' : 'viaturas'}`;
    }
    badge('catalogBadge', title, tone);
    text('catalogSummary', summary);
    text('catalogTime', r.checkedAt || r.at ? `Diagnóstico: ${date(r.checkedAt || r.at)}.` : 'Ainda sem diagnóstico datado.');
    text('catalogAccess', error ? 'Acesso e configuração por confirmar.' : `Correção automática: ${data?.configuration?.enabled === true ? 'ativa' : 'desativada ou ainda não configurada'}. Acesso de servidor: ${r.authorization?.ready === true ? 'validado no diagnóstico' : 'por confirmar'}.`);
    const monitor = review.monitoring(error ? null : data?.monitoring || r.monitoring, error ? {} : r);
    text('catalogMonitoring', monitor.label + (monitor.text ? '. ' + monitor.text : '.'));
    text('catalogMonitoringTime', monitor.time);
    const entries = error ? [] : review.details(r), list = $('catalogReviewDetails'); list.replaceChildren();
    for (const entry of entries) list.appendChild(node('li', review.detailLine(entry)));
    $('catalogReviewPanel').hidden = !entries.length;
  }
  function showPublication(id, title, data, error) {
    if (error) { text(id, `${title}: ${errorText(error)}`); return; }
    const r = data?.lastResult;
    const access = data?.authorization?.expired === true ? ' Autorização expirada; novas publicações por confirmar.' : data?.authorization?.lastError ? ' A renovação do acesso precisa de verificação.' : '';
    const active = data?.active;
    const reference = active || r;
    const reason = {
      video_render_timeout: 'A tentativa terminou antes do envio ao Instagram.',
      video_budget_exhausted: 'A tentativa terminou antes do envio ao Instagram.',
      meta_request_failed: 'A Meta devolveu um erro ao processar o pedido.',
      story_provider_rejected: 'A Meta devolveu um erro ao processar o pedido.',
      carousel_child_not_ready: 'A Meta não conseguiu preparar pelo menos uma fotografia do carrossel.',
      container_not_ready: 'A Meta não conseguiu preparar a publicação.',
      story_container_not_ready: 'A Meta não conseguiu preparar o vídeo.',
      story_render_failed: 'A criação do vídeo falhou.',
      image_unavailable: 'A fotografia de origem estava indisponível.',
      meta_transport_unknown: 'A resposta da Meta não chegou.',
      story_transport_unknown: 'A resposta da Meta não chegou.'
    };
    if (storyVideoRecovered(data)) {
      text(id, `${title}: Vídeo recuperado e confirmado para a viatura ${r.id}. Disponível para revisão e publicação manual. Nenhum envio ao Instagram confirmado por esta recuperação.\nÚltima falha histórica: ${date(r.at)} · tempo esgotado antes do envio.${access}`);
      return;
    }
    const outcome = active?.phase === 'unknown' ? 'a aguardar confirmação no Instagram' : active ? 'operação em curso'
      : r?.status === 'preview_failed' && !videoTimedOut(r) ? 'falhou a preparação do vídeo' : r ? label(r) : 'ainda sem resultado registado';
    const showReason = r && (!active || active.phase === 'unknown' && active.id === r.id && r.status === 'publish_unknown');
    const detail = showReason && Object.hasOwn(reason, r.reason) ? ' ' + reason[r.reason] : '';
    const metaCode = showReason && Number.isSafeInteger(r.metaCode) && r.metaCode > 0 ? ` Código Meta ${r.metaCode}.` : '';
    const stamp = active?.startedAt || (!active && r?.at);
    text(id, `${title}: ${outcome}.${detail}${metaCode}\nPublicação manual ${data?.configuration?.enabled === true ? 'disponível' : 'indisponível ou por configurar'}.${access}${stamp ? ` ${active ? 'Início' : 'Último resultado'}: ${date(stamp)}.` : ''}${/^ID[A-Za-z0-9]{5,30}$/.test(reference?.id || '') ? ` Viatura ${reference.id}.` : ''}`);
  }
  function showWhatsapp(data, error) {
    if (error) {
      badge('whatsappBadge', 'Leitura indisponível', 'error');
      text('whatsappSummary', 'Não foi possível consultar o registo dos Estados. A publicação e o acesso ficam por confirmar.');
      for (const id of ['whatsappAccess', 'whatsappLast', 'whatsappTime', 'whatsappWithdrawal']) text(id, '');
      return;
    }
    const device = data?.device; const active = data?.active; const last = data?.lastResult; const removal = data?.lastWithdrawalResult;
    const observed = last?.status === 'observed_published';
    const closed = last?.status === 'closed_without_publication_confirmation';
    const vehicle = /^ID[A-Za-z0-9]{5,30}$/.test(last?.id || '') ? last.id : 'Viatura';
    let title = 'Ainda sem publicação observada'; let stateKind = 'pending';
    if (active || data?.blocked) {
      title = active?.kind === 'withdrawal' ? ({ reserved: 'Retirada reservada', deleting: 'Eliminação por confirmar', unknown: 'Retirada incerta — não repetir' }[active.phase] || 'Retirada por concluir') : ({ reserved: 'Vídeo reservado', publishing: 'Publicação por confirmar', unknown: 'Resultado incerto — não repetir' }[active?.phase] || 'Tentativa por concluir');
      if (active?.phase === 'unknown') stateKind = 'error';
    } else if (!device) { title = 'Partilha manual'; stateKind = 'good'; }
    else if (!device.valid) { title = device.revokedAt ? 'Acesso aos vídeos revogado' : 'Acesso aos vídeos expirado ou inválido'; stateKind = 'error'; }
    else if (removal?.status === 'observed_removed') { title = 'Eliminação observada'; stateKind = 'good'; }
    else if (removal?.status === 'closed_without_removal_confirmation') title = 'Retirada encerrada sem confirmação';
    else if (observed) { title = 'Última publicação observada'; stateKind = 'good'; }
    else if (closed) title = 'Tentativa encerrada sem confirmação';
    badge('whatsappBadge', title, stateKind);
    text('whatsappSummary', 'A aplicação prepara o conteúdo. O envio e a verificação em «O meu estado» são feitos no WhatsApp Business.');
    text('whatsappAccess', !device ? 'Ainda não existe autorização desta aplicação para obter os vídeos.' : device.revokedAt ? `Acesso aos vídeos revogado em ${date(device.revokedAt)}. Isto não termina a sessão no WhatsApp.` : device.valid ? `Acesso aos vídeos válido até ${date(device.expiresAt)}. A sessão ligada no WhatsApp é verificada separadamente.` : `Acesso aos vídeos expirado ou invalidado. Validade registada: ${date(device.expiresAt)}.`);
    text('whatsappLast', observed ? `${vehicle}: publicação observada ${last.confirmationSource === 'whatsapp_observation' ? 'em «O meu estado»' : 'no WhatsApp Web'}.${typeof last.observation === 'string' ? ` ${last.observation.slice(0, 300)}` : ''} Não é uma confirmação da API da Meta.` : closed ? `${vehicle}: tentativa encerrada sem confirmação de publicação. Este carro não será repetido automaticamente.` : 'Ainda não existe uma publicação observada neste registo.');
    text('whatsappWithdrawal', removal?.status === 'observed_removed' ? `Eliminação de ${/^ID[A-Za-z0-9]{5,30}$/.test(removal.id || '') ? removal.id : 'viatura'} observada em ${date(removal.observedAt)}.${typeof removal.observation === 'string' ? ` ${removal.observation.slice(0, 300)}` : ''} Não é uma confirmação da API da Meta.` : removal?.status === 'closed_without_removal_confirmation' ? `Retirada encerrada sem confirmação de eliminação em ${date(removal.at)}. Não será repetida automaticamente.` : 'Ainda sem eliminação observada. O fim da janela de 24 horas não comprova uma eliminação.');
    text('whatsappTime', active?.startedAt ? `Tentativa atual: ${date(active.startedAt)}.${last?.observedAt || last?.at ? ` Último registo: ${date(last.observedAt || last.at)}.` : ''}` : last?.observedAt || last?.at ? `Último registo: ${date(last.observedAt || last.at)}.` : '');
  }
  async function loadHistory() {
    if (!authenticated || !$('historyPanel').open || !viewedCycle) return;
    const { day, current } = viewedCycle;
    if (current?.status === 'archive') return;
    const currentDay = today();
    if (day !== currentDay || !current || current.startedAt) {
      text('latestCycle', day !== currentDay ? 'Os outros resultados mostram a verificação mais recente de cada canal.'
        : current?.startedAt ? 'Último registo da rotina antiga: ' + date(current.startedAt) + '.' : 'Último registo antigo por confirmar.');
      return;
    }
    if (lastSearch?.day === day) { text('latestCycle', lastSearch.message); return; }
    const version = ++historyVersion;
    const session = generation;
    const relevant = () => session === generation && version === historyVersion && viewedCycle?.day === day && $('historyPanel').open;
    let message = 'A procurar a última execução…';
    lastSearch = { day, message }; text('latestCycle', message);
    try {
      message = 'Sem execução registada nos últimos sete dias.';
      for (let offset = 1; offset <= 7; offset++) {
        const prior = new Date(day + 'T12:00:00Z'); prior.setUTCDate(prior.getUTCDate() - offset);
        const previousDay = prior.toISOString().slice(0, 10);
        const previous = await api(url('morning-flow', 'status', previousDay));
        if (!relevant()) return;
        if (previous.startedAt) { message = 'Último registo da rotina antiga: ' + date(previous.startedAt) + '. Escolhe ' + previousDay + ' para ver as etapas.'; break; }
      }
      lastSearch = { day, message }; text('latestCycle', message);
    } catch (error) {
      if (!relevant()) return;
      lastSearch = null;
      if (error.status === 401) sessionView(false, 'A sessão terminou. Volta a entrar.');
      else text('latestCycle', 'A procura do último dia ficou indisponível. Podes voltar a consultar.');
    }
  }
  function showInstagram(photos, stories) {
    const photo = publicationState(photos), story = publicationState(stories);
    const tones = [photo.tone, story.tone];
    badge('instagramBrief', 'Foto ' + photo.text + ' · Story ' + story.text,
      tones.includes('error') ? 'error' : tones.includes('pending') ? 'pending' : 'good');
  }

  function clearEditorial() {
    renderPreviewLinks();
    text('editorialLead', ''); text('calendarHeading', 'Conteúdos da semana');
    editorialPost = null; globalThis.AutoValorExtraEditorial.setStatus(null);
    for (const id of ['editorialSchedule','editorialResult','editorialTitle','editorialDate','editorialCaption','editorialPreviewNote']) text(id, '');
    $('editorialNext').hidden = true; $('editorialImage').hidden = true;
    $('editorialImage').removeAttribute('src'); $('editorialImage').alt = '';
    $('editorialHistory').replaceChildren();
  }
  function postLink(value) {
    try {
      const url = new URL(value);
      if (url.protocol !== 'https:' || !['instagram.com', 'www.instagram.com'].includes(url.hostname) || url.username || url.password || url.port) return null;
      if (!/^\/(?:autovalorpt\/)?(?:p|reel)\/[A-Za-z0-9_-]+\/?$/.test(url.pathname)) return null;
      url.search = ''; url.hash = ''; return url.href;
    } catch { return null; }
  }


  function editorialImageUrl(post) {
    if (!validDay(post?.date) || post?.format === 'REELS' || !Number.isSafeInteger(post?.slideCount) || post.slideCount < 1 || post.slideCount > 10) return null;
    return imageUrl(post, 0);
  }
  function loadEditorialPreview() {
    if (!authenticated || !$('editorialPanel').open) return;
    const src = editorialImageUrl(editorialPost); const image = $('editorialImage');
    if (!src) return;
    if (image.getAttribute('src') !== src) image.src = src;
    image.alt = typeof editorialPost.title === 'string' ? editorialPost.title : 'Conteúdo AutoValorPT';
    image.hidden = false;
  }
  function editorialResultLabel(result) {
    return ({published:'Publicação confirmada',already_published:'Publicação já confirmada',not_due:'A aguardar o horário',before_start:'A aguardar o início',disabled:'Rotina pausada',paused:'Rotina pausada',publishing:'A confirmar publicação',failed:'Publicação não concluída',authorization_required:'Ligação por verificar'})[result?.status] || label(result);
  }
  function showEditorial(data, error) {
    if (!error && data?.ok !== false && data) {
      const revision = [data.enabled, data.nextPost?.id, data.nextPost?.date, data.lastResult?.at, data.active?.phase].join('|');
      if (calendarState && revision !== calendarState) globalThis.AutoValorRoutineCalendar?.invalidate();
      calendarState = revision;
    }
    if (error || !data || data.ok === false) {
      clearEditorial(); badge('editorialBadge','Leitura indisponível','error'); text('editorialResult','Não foi possível consultar as publicações criativas.'); return;
    }
    const config = data.configuration || {}; const auth = data.authorization || {};
    const configured = config.tokenConfigured === true && config.accountConfigured === true && config.validApi === true && config.imagesConfigured === true && config.production !== false;
    const last = data.lastResult;
    const paused = data.enabled === false;
    text('editorialLead', paused ? ' · Publicação manual das dicas' : data.enabled === true ? ' · Publicações criativas a partir das 19h00' : '');
    text('calendarHeading', paused ? '7 sugestões de publicação' : data.enabled === true ? 'Próximas 7 publicações' : 'Conteúdos da semana');
    text('editorialNextLabel', paused ? 'Sugestão de publicação' : 'Próxima publicação das 19h00');
    globalThis.AutoValorExtraEditorial.setStatus(data);
    if (data.active) {
      const uncertain = /unknown|uncertain/.test(data.active.phase || '');
      badge('editorialBadge', uncertain ? 'Publicação por confirmar' : 'Publicação em curso', uncertain ? 'error' : 'pending');
    } else if (auth.expired || auth.lastError || !configured || ['publish_unknown','unknown','review_required','failed','authorization_required'].includes(last?.status)) {
      badge('editorialBadge','Precisa de atenção','error');
    } else if (paused) badge('editorialBadge','Rotina pausada','good');
    else if (data.enabled === true) badge('editorialBadge','Rotina ativa · 19h00','good');
    else badge('editorialBadge','Rotina por confirmar','pending');
    text('editorialSchedule', data.enabled === false ? 'Rotina pausada.' : data.enabled === true && data.schedule?.nextRunAt ? 'Próxima publicação prevista: ' + date(data.schedule.nextRunAt) + '.' : 'Próxima publicação por confirmar.');
    text('editorialResult', data.active ? 'Existe uma tentativa em curso ou por confirmar. Não repetir.' : last ? 'Último resultado: ' + editorialResultLabel(last) + (last.at ? ' · ' + date(last.at) : '') + '.' : 'Ainda sem publicação registada.');
    const post = data.nextPost;
    const valid = validDay(post?.date) && (post.format === 'REELS' || Number.isSafeInteger(post.slideCount) && post.slideCount >= 1 && post.slideCount <= 10);
    editorialPost = valid ? post : null;
    globalThis.AutoValorRoutineCalendar?.setNextPost(editorialPost);
    renderPreviewLinks(editorialPost);
    $('editorialNext').hidden = !valid;
    const image = $('editorialImage'); const src = editorialImageUrl(editorialPost);
    if (!src || image.getAttribute('src') !== src) { image.removeAttribute('src'); image.hidden = true; image.alt = ''; }
    text('editorialTitle', valid && typeof post.title === 'string' ? post.title : 'Conteúdo por confirmar');
    const previewDay = valid ? new Intl.DateTimeFormat('pt-PT', { timeZone: 'Europe/Lisbon', dateStyle: 'medium' }).format(new Date(post.date + 'T12:00:00Z')) : '';
    text('editorialDate', !valid || paused ? '' : post.provisional === true ? 'Previsto para ' + previewDay +
      '. As fontes e a legenda serão preparadas mais perto da publicação.' : 'Preparado para ' + previewDay + '.');
    text('editorialCaption', valid && typeof post.caption === 'string' ? post.caption : '');
    text('editorialPreviewNote', !valid ? '' : post.format === 'REELS' ? 'Reel preparado. Abre a pré-visualização completa para ver o vídeo.' : post.slideCount > 1 ? 'Primeira imagem do carrossel. Abre a pré-visualização completa para ver todas.' : '');
    loadEditorialPreview();
    const history = $('editorialHistory'); history.replaceChildren();
    const rows = Array.isArray(data.history) ? data.history.slice(0,14) : [];
    if (!rows.length) history.appendChild(node('li','Ainda sem histórico consultado.'));
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      const item = node('li',''); item.appendChild(node('small',(validDay(row.date) ? row.date : date(row.at)) + (row.extra === true ? ' · Extra' : '')));
      item.appendChild(node('strong',typeof row.title === 'string' ? row.title : 'Conteúdo AutoValorPT'));
      const published = ['published','already_published'].includes(row.status);
      item.appendChild(node('span',editorialResultLabel(row),'badge ' + (published ? 'good' : ISSUES.has(row.status) ? 'error' : 'pending')));
      const link = published ? postLink(row.permalink) : null;
      if (link) { const a = node('a','Ver publicação'); a.href=link; a.target='_blank'; a.rel='noopener noreferrer'; item.appendChild(a); }
      appendHistoryCaptions(item, row);
      history.appendChild(item);
    }
  }
  function clearChannelSync() {
    for (const id of ['siteSyncBadge', 'appSyncBadge']) badge(id, 'Por consultar');
    for (const id of ['siteOrderBadge', 'appOrderBadge']) badge(id, 'Ordem por consultar');
    for (const id of ['siteSourceCount', 'siteActualCount', 'siteMatchedCount', 'appSyncCount', 'appElectricCount', 'appHybridCount']) text(id, '—');
    for (const id of ['siteSyncSummary', 'siteSyncTime', 'appSyncSummary', 'appSyncTime']) text(id, '');
    $('siteSyncPanel').open = false; $('appSyncPanel').open = false;
  }
  function showChannelSync(data, error) {
    const validCount = value => Number.isSafeInteger(value) && value >= 0 && value <= 5000;
    const validTime = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
    const available = !error && data?.ok === true;
    const app = available ? data.app : null;
    const site = available ? data.site : null;
    const appCounts = app && [app.total, app.electric, app.hybrid].every(validCount) && app.electric + app.hybrid === app.total;
    const appEvidence = appCounts && validTime(app.checkedAt) && validTime(app.updatedAt) && /^[a-f0-9]{64}$/.test(app.revision || '');
    const appStatus = appEvidence && ['available', 'stale'].includes(app.status) ? app.status : 'unavailable';
    const moderatedCount = site?.moderatedCount === undefined ? 0 : site.moderatedCount;
    const siteCounts = site && [site.sourceCount, site.actualCount, site.matchedCount, site.missingCount, site.extraCount, site.changedCount, moderatedCount].every(validCount) && moderatedCount <= site.sourceCount;
    const siteEvidence = siteCounts && validTime(site.checkedAt);
    const siteMatches = siteEvidence && site.sourceCount === site.actualCount + moderatedCount && site.matchedCount === site.actualCount &&
      site.missingCount === 0 && site.extraCount === 0 && site.changedCount === 0;
    let siteStatus = site?.status === 'partial' ? 'unverified' : site && ['synced', 'mismatch', 'stale', 'unverified', 'unavailable'].includes(site.status) ? site.status : 'unavailable';
    if ((siteStatus === 'synced' && !siteMatches) || (siteStatus === 'mismatch' && !siteEvidence)) siteStatus = 'unverified';
    badge('appSyncBadge', appStatus === 'available' ? 'Catálogo disponível para a app' : appStatus === 'stale' ? 'Stock por atualizar' : 'Catálogo por confirmar',
      appStatus === 'available' ? 'good' : appStatus === 'stale' ? 'pending' : 'error');
    text('appSyncCount', appCounts ? count(app.total) : '—'); text('appElectricCount', appCounts ? count(app.electric) : '—'); text('appHybridCount', appCounts ? count(app.hybrid) : '—');
    text('appSyncSummary', appStatus === 'available' ? 'O catálogo atualizado está disponível para a app da App Store.'
      : appStatus === 'stale' ? 'O catálogo está disponível, mas a última atualização do stock precisa de ser confirmada.'
      : 'Não foi possível confirmar o catálogo disponível para a app. Volta a verificar o estado.');
    const times = (result, reference = 'Stock atualizado em ') => [validTime(result?.updatedAt) ? reference + date(result.updatedAt) + '.' : '',
      validTime(result?.checkedAt) ? 'Verificação de ' + date(result.checkedAt) + '.' : ''].filter(Boolean).join(' ');
    text('appSyncTime', times(app));
    const siteLabels = { synced: 'Stock conferido no site', mismatch: 'Diferenças no stock', stale: 'Stock por atualizar', unverified: 'Sincronização por confirmar', unavailable: 'Leitura indisponível' };
    const missingSitePhotos = siteStatus === 'unverified' && siteMatches && site.reason === 'photos_pending' && validCount(site.noPhotoCount) && site.noPhotoCount > 0;
    const withdrawalLabel = siteEvidence && moderatedCount > 0
      ? count(moderatedCount) + (moderatedCount === 1 ? ' anúncio retido' : ' anúncios retidos') : '';
    const syncedWithWithdrawals = siteStatus === 'synced' && Boolean(withdrawalLabel);
    const siteBadge = syncedWithWithdrawals ? withdrawalLabel : siteLabels[siteStatus];
    badge('siteSyncBadge', missingSitePhotos ? count(site.noPhotoCount) + (site.noPhotoCount === 1 ? ' viatura sem fotografias' : ' viaturas sem fotografias') : siteBadge, siteStatus === 'synced' && !syncedWithWithdrawals ? 'good' : ['mismatch', 'unavailable'].includes(siteStatus) ? 'error' : 'pending');
    text('siteSourceCount', count(site?.sourceCount)); text('siteActualCount', count(site?.actualCount)); text('siteMatchedCount', count(site?.matchedCount));
    const siteSummary = siteStatus === 'synced' ? 'Viaturas, preços e dados principais conferidos para todos os anúncios previstos no site.'
      : siteStatus === 'mismatch' ? 'Em falta no site: ' + count(site.missingCount) + '. A mais no site: ' + count(site.extraCount) + '. Com dados diferentes: ' + count(site.changedCount) + '.'
      : siteStatus === 'stale' ? 'A última atualização do stock precisa de ser confirmada antes de dar a sincronização como concluída.'
      : missingSitePhotos ? 'As viaturas e os preços coincidem. ' + count(site.noPhotoCount) + (site.noPhotoCount === 1 ? ' viatura ainda tem a galeria por rever no site.' : ' viaturas ainda têm as galerias por rever no site.')
      : siteStatus === 'unverified' && site.reason === 'photo_coverage_unverified' ? 'Não foi possível verificar as referências de fotografias do site.'
      : siteStatus === 'unverified' ? 'O resultado ainda não permite confirmar a correspondência das viaturas e dos preços no site.'
      : 'Não foi possível consultar o stock do site. A sincronização fica por confirmar.';
    const withdrawals = withdrawalLabel ? ' Há ' + withdrawalLabel + ' por retirada registada. A reposição requer nova aprovação.' : '';
    text('siteSyncSummary', siteSummary + withdrawals);
    text('siteSyncTime', times(site, 'Dados do site atualizados em '));
    const showOrder = (id, value, evidence) => {
      const state = evidence && value === true ? 'verified' : evidence && value === false ? 'mismatch' : 'unverified';
      badge(id, state === 'verified' ? '100% elétricos primeiro' : state === 'mismatch' ? 'Ordem a corrigir' : 'Ordem por confirmar',
        state === 'verified' ? 'good' : state === 'mismatch' ? 'error' : 'pending');
      return state;
    };
    const appOrder = showOrder('appOrderBadge', app?.electricFirst, appEvidence && appStatus === 'available');
    // A missing gallery does not invalidate the independently checked sequence
    // of a complete, matching catalogue. Keep the gallery pending separately.
    const siteOrder = showOrder('siteOrderBadge', site?.electricFirst, siteEvidence && (['synced', 'mismatch'].includes(siteStatus) ||
      siteMatches && ['photos_pending', 'photo_coverage_unverified'].includes(site?.reason)));
    return { app: appStatus, site: siteStatus, appOrder, siteOrder, withdrawalLabel, visible: site?.actualCount, sourceCount: site?.sourceCount,
      appCheckedAt: app?.checkedAt || data?.checkedAt, siteCheckedAt: site?.checkedAt || data?.checkedAt };
  }
  function refresh() {
    if (!authenticated) return;
    if (dashboardRequest) return dashboardRequest;
    const version = generation;
    dashboardRequest = readDashboard().finally(() => {
      if (version === generation) { dashboardRequest = null; setBusy(false); }
    });
    return dashboardRequest;
  }
  async function readDashboard() {
    $('cycleDay').max = today(); if (followingToday) $('cycleDay').value = today();
    const day = $('cycleDay').value; if (!validDay(day)) return;
    setBusy(true); lastDashboardRead = Date.now(); const version = generation; text('dashboardStatus', 'A consultar os registos…');
    // Dashboard status endpoints are read-only. Recheck only transient failures
    // once, without restarting stock synchronisation or publishing any content.
    const sections = [
      ['arquivo da rotina antiga', () => $('historyPanel').open
        ? api(url('morning-flow', 'status', day)) : Promise.resolve({ ok: true, status: 'archive', day })],
      ['catálogo WhatsApp', () => api(url('meta-catalog', 'status'))],
      ['fotografias do Instagram', () => api(url('instagram-sync', 'status'))],
      ['Stories do Instagram', () => api(url('instagram-sync', 'stories-status'))],
      ['Estado WhatsApp', () => api(url('whatsapp-status', 'status'))],
      ['publicações criativas', () => api(url('editorial', 'status'))],
      ['stock do catálogo', () => api('/api/stock?integration=catalogue-app&version=3&view=summary').then(data => {
        if (data.ok !== true || [data.total, data.electric, data.hybrid].some(n => !Number.isSafeInteger(n) || n < 0) ||
            data.electric + data.hybrid !== data.total) throw new Error('stock_unavailable');
        return data;
      })],
      ['sincronização do site e da app', () => api(url('channel-sync', 'status'))]
    ];
    const results = await Promise.allSettled(sections.map(([, read]) => read()));
    if (version !== generation) return;
    if (!results.some(result => result.status === 'rejected' && result.reason?.status === 401)) {
      const retryable = result => result.status === 'rejected' &&
        (!result.reason?.status || result.reason.status >= 500) &&
        !['story_state_invalid', 'story_provider_binding_changed'].includes(result.reason?.code);
      await Promise.all(results.map(async (result, index) => {
        if (retryable(result)) {
          [results[index]] = await Promise.allSettled([sections[index][1]()]);
        }
      }));
    }
    if (version !== generation) return;
    if (results.some(r => r.status === 'rejected' && r.reason.status === 401)) { sessionView(false, 'A sessão terminou. Volte a entrar para consultar os resultados.'); return; }
    const value = index => results[index].status === 'fulfilled' ? results[index].value : null;
    const error = index => results[index].status === 'rejected' ? results[index].reason : null;
    showCycle(value(0), error(0)); showCatalog(value(1), error(1)); showPublication('photoSummary', 'Fotografias', value(2), error(2)); showPublication('storySummary', 'Stories', value(3), error(3)); showWhatsapp(value(4), error(4));
    showInstagram(value(2), value(3)); showEditorial(value(5), error(5));
    const destinations = showChannelSync(value(7), error(7));
    const currentDay = today();
    if (day === currentDay) currentCycle = { day, value: value(0), error: error(0) };
    updateCheckOverview({ inventory: value(6), catalog: value(1), photos: value(2), stories: value(3), whatsapp: value(4), editorial: value(5), destinations,
      cycle: currentCycle?.day === currentDay ? currentCycle.value : null,
      cycleError: currentCycle?.day !== currentDay || currentCycle.error });
    text('readAt', 'Consulta de ' + date(new Date().toISOString()) + '.');
    const unavailable = sections.filter((_, index) => error(index)).map(([name]) => name);
    text('dashboardStatus', unavailable.length ? 'Alguns registos não puderam ser consultados: ' + unavailable.join('; ') + '. Usa Atualizar para voltar a consultar.' : '');
    if (!viewedCycle || viewedCycle.day !== day || viewedCycle.current?.startedAt !== value(0)?.startedAt) {
      historyVersion++; lastSearch = null; text('latestCycle', '');
    }
    viewedCycle = { day, current: value(0) };
    void loadHistory();
    return unavailable;
  }
  function refreshAll() { return Promise.all([refreshManual(), refresh(), globalThis.AutoValorStockSelection.refresh(), globalThis.AutoValorCatalogSync.refresh()]); }
  $('runNow').addEventListener('click', submitManual);
  $('editorialPanel').addEventListener('toggle', loadEditorialPreview);
  $('historyPanel').addEventListener('toggle', async () => {
    if ($('historyPanel').open) {
      const version = generation;
      if (dashboardRequest) await dashboardRequest;
      if (authenticated && version === generation && $('historyPanel').open) await refresh();
    }
    else { historyVersion++; lastSearch = null; }
  });
  $('loginForm').addEventListener('submit', async event => {
    event.preventDefault(); const access = $('accessCode').value.trim(); if (!access) return;
    $('loginButton').disabled = true; text('loginStatus', 'A verificar o acesso…');
    try { await api('/api/admin-session', { method: 'POST', body: JSON.stringify({ access }) }); sessionView(true); await refreshAll(); }
    catch (error) { $('accessCode').value = ''; text('loginStatus', error.status === 401 ? 'Código de acesso inválido.' : error.status === 429 ? 'Demasiadas tentativas. Aguarde antes de voltar a tentar.' : 'Não foi possível entrar. Tente novamente.'); }
    finally { $('loginButton').disabled = false; }
  });
  $('logoutButton').addEventListener('click', async () => {
    if (closing) return; closing = true; $('logoutButton').disabled = true;
    try { await api('/api/admin-session', { method: 'POST', body: JSON.stringify({ action: 'logout' }) }); sessionView(false, 'Sessão terminada.'); }
    catch { text('dashboardStatus', 'Não foi possível terminar a sessão. Tente novamente.'); }
    finally { closing = false; $('logoutButton').disabled = false; }
  });
  $('refreshButton').addEventListener('click', refreshAll);
  $('cycleDay').value = today(); $('cycleDay').max = today();
  $('cycleDay').addEventListener('change', () => { followingToday = false; refresh(); });
  $('todayButton').addEventListener('click', () => { followingToday = true; refresh(); });
  // Idle dashboards never poll Blob: each channel is read on explicit request,
  // initial load, or return to the page after a one-minute cooldown.
  document.addEventListener?.('visibilitychange', () => {
    if (!document.hidden && authenticated && Date.now() - lastDashboardRead >= 60_000) void refreshAll();
  });
  // Only an active manual cycle is followed, with a bounded read budget.
  // The scheduled routine continues on the server independently of the panel.
  async function pollActive() {
    if (document.hidden || !authenticated || !manualInProgress || Date.now() >= manualPollingUntil || pollingManual || submitting || busy) return;
    pollingManual = true;
    const version = generation;
    try {
      await refreshManual();
      if (authenticated && generation === version && !manualInProgress) await refresh();
    } finally { pollingManual = false; }
  }
  setInterval(() => { void globalThis.AutoValorCatalogSync.poll(); }, 5_000);
  setInterval(() => { void pollActive(); }, 60_000);
  api('/api/admin-session').then(async session => {
    sessionView(session.authenticated === true, session.configured === false ? 'O acesso privado ainda está a ser configurado.' : '');
    if (session.configured === false) $('loginButton').disabled = true;
    if (authenticated) await refreshAll();
  }).catch(() => sessionView(false, 'Não foi possível verificar a sessão. Tente entrar novamente.'));
})();
