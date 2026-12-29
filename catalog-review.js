(() => {
  'use strict';
  const validId = id => typeof id === 'string' && /^(?:ID[A-Za-z0-9]{5,30}|SAM[a-f0-9]{32})$/.test(id);
  const states = {
    approved: 'Aprovado para WhatsApp', rejected: 'Rejeitado para WhatsApp', pending: 'Em análise na Meta',
    no_review: 'Sem avaliação comunicada pela Meta', outdated: 'Avaliação desatualizada', unverified: 'Estado por confirmar',
  };
  const reasons = {
    whatsapp_approved: 'A Meta confirmou a aprovação para este canal.',
    whatsapp_rejected: 'A Meta indicou rejeição para este canal.',
    whatsapp_pending: 'A Meta ainda não concluiu a análise para WhatsApp.',
    whatsapp_no_review: 'Ainda não foi comunicada uma avaliação para este canal.',
    whatsapp_outdated: 'A Meta indica que a análise anterior está desatualizada.',
    missing_status_field: 'A resposta da Meta não inclui o estado de aprovação.',
    missing_whatsapp_status: 'A resposta da Meta não inclui o estado específico do WhatsApp.',
    malformed_review_status: 'A Meta devolveu um estado que não foi possível interpretar.',
    ambiguous_whatsapp_status: 'A Meta devolveu estados contraditórios para WhatsApp.',
    unrecognized_whatsapp_status: 'A Meta devolveu um estado ainda não reconhecido.',
    product_missing: 'O artigo não foi encontrado nesta consulta à Meta.',
  };
  const validCount = n => Number.isSafeInteger(n) && n >= 0 && n <= 5000;
  const ids = list => Array.isArray(list) && list.every(validId) ? [...new Set(list)] : null;
  const stamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value))
    ? new Intl.DateTimeFormat('pt-PT', { timeZone: 'Europe/Lisbon', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '';
  function details(report = {}) {
    const seen = new Set();
    return (Array.isArray(report.reviewDetails) ? report.reviewDetails : []).filter(item => {
      if (!item || !validId(item.id) || !Object.hasOwn(states, item.status) || seen.has(item.id)) return false;
      seen.add(item.id); return true;
    }).map(item => ({
      id: item.id, title: typeof item.title === 'string' ? item.title.trim().slice(0, 250) : '', status: item.status,
      label: states[item.status], reasonCode: item.reason, reason: reasons[item.reason] || 'Sem informação adicional nesta consulta.',
    }));
  }
  function completeDetails(report) {
    const list = details(report);
    return validCount(report.expectedCount) && list.length === report.expectedCount &&
      Array.isArray(report.reviewDetails) && list.length === report.reviewDetails.length ? list : null;
  }
  function approvalLabel(report = {}) {
    const list = details(report), pending = ids(report.pendingReviewIds), unpublished = ids(report.notPublishedIds);
    if (report.status === 'products_rejected' || list.some(item => item.status === 'rejected') || ids(report.rejectedIds)?.length)
      return 'Artigos rejeitados pela Meta';
    const unconfirmed = list.filter(item => item.status !== 'approved');
    const count = pending?.length || unconfirmed.length;
    if (count && unpublished?.length) return 'Aprovação e visibilidade por confirmar';
    if (count) {
      const all = completeDetails(report);
      const realPending = all && unconfirmed.length === count && unconfirmed.every(item => item.status === 'pending');
      return `WhatsApp: ${count} ${count === 1 ? 'viatura' : 'viaturas'} ${realPending ? 'em análise' : 'por confirmar'}`;
    }
    if (unpublished?.length) return 'Visibilidade na Meta por confirmar';
    return 'Publicação no catálogo por confirmar';
  }
  function monitoring(value, report = {}) {
    const active = value?.active === true && value.independentOfBrowser === true;
    const last = stamp(value?.lastCheckedAt || report.checkedAt || report.at);
    const next = active ? stamp(value?.nextCheckAt) : '';
    const savedSnapshot = report.comparisonBasis === 'saved_snapshot';
    const source = savedSnapshot ? stamp(report.sourceCheckedAt) : '';
    return {
      active,
      label: active ? 'Acompanhamento automático ativo' : value?.active === false ? 'Acompanhamento automático desativado' : 'Acompanhamento automático por confirmar',
      text: [active ? 'O servidor volta a consultar a Meta automaticamente, mesmo com esta página fechada.' : '',
        savedSnapshot ? 'Meta comparada com o último stock guardado.' : ''].filter(Boolean).join(' '),
      time: [last ? `Última verificação: ${last}.` : '', next ? `Próxima verificação prevista: ${next}.` : '',
        source ? `Última verificação do stock de origem: ${source}.` : ''].filter(Boolean).join(' '),
    };
  }
  function automaticFollowup(report = {}, value) {
    const list = completeDetails(report);
    const pending = ids(report.pendingReviewIds);
    return monitoring(value, report).active && value?.actionRequired !== true && report.status === 'products_pending' && report.catalogDataConfirmed === true &&
      report.imagesVerified === true && report.ok !== false && ids(report.rejectedIds)?.length === 0 &&
      ids(report.notPublishedIds)?.length === 0 && !!list?.length && list.some(item => item.status !== 'approved') &&
      list.every(item => item.status !== 'rejected' && item.reasonCode !== 'product_missing') &&
      !!pending?.length && pending.every(id => list.some(item => item.id === id && item.status !== 'approved'));
  }
  function detailLine(item) {
    return `${item.title ? item.title + ' (' + item.id + ')' : item.id} — ${item.label}. ${item.reason}`;
  }
  function syncFollowupOnly(data = {}) {
    return data.status === 'partial' && data.source?.confirmed === true && data.app?.confirmed === true && data.app.electricFirst === true &&
      data.site?.status === 'synced' && data.site.confirmed === true && data.site.electricFirst === true &&
      !(data.site.photoReviewPending > 0) && !(data.site.photoReviewFailed > 0) &&
      automaticFollowup(data.catalog, data.catalog?.monitoring || data.monitoring);
  }
  function importing(report, monitor) {
    return ['import_pending','import_requested'].includes(report?.status) &&
      report.ok !== false && report.authorization?.ready !== false && !report.permissionRequired && !report.rejectedIds?.length &&
      !report.imageFailedIds?.length && !(Array.isArray(report.reviewDetails) && report.reviewDetails.some(item => item?.status === 'rejected')) &&
      monitor?.active === true && monitor.independentOfBrowser === true && !monitor.actionRequired;
  }
  function background(data) {
    if (data?.status !== 'partial' || data.reason || !data.source?.confirmed ||
        data.app?.confirmed !== true || data.app.electricFirst !== true || data.site?.electricFirst !== true) return '';
    const {site, catalog} = data;
    const held = site.moderatedCount ?? 0;
    if (held !== 0 && (!Number.isSafeInteger(held) || held < 0 || !Number.isSafeInteger(site.count) ||
        site.count < 0 || site.count + held !== data.source.afterCount ||
        site.status !== 'synced' || site.confirmed !== true)) return '';
    if (!catalog || site.photoReviewFailed > 0 || site.noPhotoCount > 0 ||
        catalog.permissionRequired || catalog.rejectedIds?.length || catalog.ok === false) return '';
    const photos = site.reason === 'photos_review_pending' && site.status === 'unverified' &&
      site.photoReviewAutomatic === true && Number.isSafeInteger(site.photoReviewPending) &&
      site.photoReviewPending > 0 && site.photoReviewPending <= 200000;
    if (!photos && (site.status !== 'synced' || !site.confirmed || site.photoReviewPending > 0)) return '';
    const monitor = catalog.monitoring || data.monitoring;
    const importingNow = importing(catalog, monitor);
    const reviewing = automaticFollowup(catalog, monitor);
    if (!importingNow && !reviewing && !(photos && catalog.catalogConfirmed && catalog.confirmed)) return '';
    return [photos ? site.photoReviewPending + ' foto(s) em processamento no site' : '',
      importingNow ? 'WhatsApp a importar o catálogo' : reviewing ? 'Aprovação WhatsApp em acompanhamento automático' : '']
      .filter(Boolean).join(' · ');
  }
  globalThis.AutoValorCatalogReview = { importing, background, details, approvalLabel, monitoring, automaticFollowup, syncFollowupOnly, detailLine };
})();
