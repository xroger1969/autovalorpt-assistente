(() => {
  'use strict';
  const endpoint = '/api/stock?integration=stock-selection';
  const samucarEndpoint = endpoint + '&source=samucar-website';
  const $ = id => document.getElementById(id);
  const names = { samucar: 'Samucar', autovalorpt: 'AutoValorPT' };
  const fuelGroups = ['100% elétricos', 'Híbridos', 'Outras viaturas'];
  const priority = row => row.fuelPriority === 0 ? 0 : row.fuelPriority === 1 ? 1 : 2;
  const numbers = new Intl.NumberFormat('pt-PT');
  let request, expire, refreshDashboard, version = 0, review = null, mode = '', submitting = false, read = null;
  let websiteReview = null, websiteRead = null;
  const selected = new Set(), inputs = new Map();
  function element(tag, value, style) {
    const node = document.createElement(tag);
    if (value) node.textContent = value;
    if (style) node.className = style;
    return node;
  }
  function url(value, image = false) {
    try {
      const u = new URL(value);
      if (u.protocol !== 'https:' || u.username || u.password || u.port) return '';
      return (image ? u.hostname === 'ireland.apollo.olxcdn.com' && u.pathname.startsWith('/v1/files/') :
        ['standvirtual.com', 'www.standvirtual.com'].includes(u.hostname)) ? u.href : '';
    } catch { return ''; }
  }
  function source(row) { return row.sources.map(key => names[key]).filter(Boolean).join(' e ') || 'Standvirtual'; }
  function description(row) {
    const price = /^(\d+(?:\.\d+)?) EUR$/.exec(row.price);
    return [row.fuel, row.year, Number.isFinite(row.mileage) && numbers.format(row.mileage) + ' km',
      price && numbers.format(Number(price[1])) + ' €', row.id].filter(Boolean).join(' · ');
  }
  function listingLink(row, text, website = false) {
    const link = website ? (/^https:\/\/www\.samucar\.pt\/viaturas\/[a-z0-9-]+$/.test(row.url) ? row.url : '') : url(row.link);
    const el = element(link ? 'a' : 'span', text);
    if (link) { el.href = link; el.target = '_blank'; el.rel = 'noopener noreferrer'; }
    return el;
  }
  function controls() {
    const pending = review?.pending || [];
    $('stockPickActions').hidden = !pending.length;
    $('stockPickAll').disabled = submitting;
    $('stockPickChoose').disabled = submitting;
    $('stockPickChoose').setAttribute?.('aria-expanded', String(mode === 'choose'));
    $('stockPickBody').hidden = !mode;
    $('stockPickSave').disabled = submitting || !mode;
    $('stockPickSave').textContent = mode === 'all' ? 'Confirmar todas' : selected.size
      ? 'Sincronizar seleção (' + selected.size + ')' : 'Ignorar estes anúncios';
    $('stockPickBack').disabled = submitting;
    for (const [id, entry] of inputs) {
      entry.box.checked = selected.has(id);
      entry.box.disabled = submitting || mode === 'all' || entry.row.alreadyRepresented;
    }
  }
  function edit(nextMode) {
    mode = nextMode; inputs.clear(); selected.clear();
    if (mode === 'all') for (const id of review.defaultIds) selected.add(id);
    const list = $('stockPickRows'); list.replaceChildren();
    if (!mode) { controls(); return; }
    $('stockPickHelp').textContent = mode === 'all'
      ? 'Os anúncios assinalados como possíveis duplicados serão incluídos. Se forem o mesmo carro, toca em «Escolher viaturas» e marca só um. Nas viaturas confirmadas como repetidas, usamos o anúncio da tua conta AutoValorPT.'
      : 'Marca os anúncios que queres incluir. Os que deixares por marcar ficam de fora até pedires a reposição das viaturas retiradas. Nas viaturas confirmadas como repetidas, usamos o anúncio da tua conta AutoValorPT.';
    const related = review.related || [], inCatalog = new Set(related.map(row => row.id));
    const allRows = new Map([...related, ...review.pending].map(row => [row.id, row]));
    const groups = new Map();
    for (const row of [...review.pending].sort((a, b) => priority(a) - priority(b))) {
      const group = priority(row);
      if (!groups.has(group)) {
        const box = element('fieldset', '', 'stock-pick-group');
        box.appendChild(element('legend', fuelGroups[group])); groups.set(group, box); list.appendChild(box);
      }
      const entry = element('div', '', 'stock-pick-row'), label = element('label'), box = element('input');
      box.type = 'checkbox'; label.appendChild(box);
      const image = url(row.image, true);
      if (image) {
        const photo = element('img'); photo.src = image; photo.alt = ''; photo.loading = 'lazy';
        photo.width = 66; photo.height = 50; label.appendChild(photo);
      }
      const info = element('span');
      info.appendChild(element('strong', row.title));
      info.appendChild(element('small', [source(row), description(row)].filter(Boolean).join(' · ')));
      label.appendChild(info); entry.appendChild(label);
      if (url(row.link)) entry.appendChild(listingLink(row, 'Ver anúncio'));
      if (row.alreadyRepresented) entry.appendChild(element('p','Esta viatura já está no catálogo.','hint'));
      for (const [ids, prefix] of [[row.duplicateIds, 'Mesma viatura'], [row.possibleDuplicateIds, 'Possível duplicado']]) {
        for (const id of ids || []) {
          const other = allRows.get(id);
          if (!other || id === row.id) continue;
          const note = element('p', prefix + (inCatalog.has(id) ? ' já no catálogo · ' : ' · '), 'stock-pick-match');
          note.appendChild(listingLink(other, [source(other), other.title, description(other)].join(' · ')));
          entry.appendChild(note);
        }
      }
      groups.get(group).appendChild(entry);
      inputs.set(row.id, { box, row });
      box.addEventListener('change', () => {
        if (mode !== 'choose' || submitting || row.alreadyRepresented) return;
        if (box.checked) {
          for (const id of row.duplicateIds || []) selected.delete(id);
          selected.add(row.id);
        } else selected.delete(row.id);
        controls();
      });
    }
    controls();
  }
  function render(next) {
    if (!next || typeof next.revision !== 'string' || !Array.isArray(next.pending) || !Array.isArray(next.defaultIds)) throw Error('missing_review');
    const previous = review; review = next;
    if (previous?.revision !== next.revision) edit('');
    const n = next.pending.length;
    let summary = n ? (n === 1 ? '1 anúncio novo aguarda' : n + ' anúncios novos aguardam') +
      ' a tua escolha para a app, o site EletriGO e o catálogo WhatsApp.' : 'Sem anúncios novos por escolher.';
    const included = next.defaultIds.length;
    if (n > included) summary += included ? ' «Incluir todas as novas» inclui ' + included +
      (included === 1 ? ' viatura' : ' viaturas') + ' após retirar duplicados confirmados.' : 'Estas viaturas já constam do catálogo.';
    $('stockPickStatus').textContent = summary;
    controls();
  }
  function setSession(active, api, onExpiry, onDecision) {
    version++; request = active ? api : null; expire = onExpiry; refreshDashboard = onDecision; read = null; submitting = false; review = null;
    websiteReview = null; websiteRead = null; $('samucarPick').open = false;
    $('samucarPickRows').replaceChildren(); $('samucarPickStatus').textContent = ''; $('samucarPickResult').textContent = '';
    edit(''); $('stockPickResult').textContent = ''; $('stockPickStatus').textContent = active ? 'A consultar as duas contas…' : '';
  }
  function refresh() {
    if (!request || submitting) return;
    if (read) return read;
    const current = version;
    read = request(endpoint).then(result => {
      if (current === version) render(result.review);
    }).catch(error => {
      if (current !== version) return;
      if (error.status === 401) { expire(); return; }
      review = null; edit(''); $('stockPickStatus').textContent = 'Não foi possível consultar as duas contas. Volta a tocar em «Verificar tudo».';
    }).finally(() => { if (current === version) read = null; });
    return read;
  }
  function resultText(result) {
    if (result.sync?.status === 'queued')
      return 'Escolha guardada. A atualização da app, do site EletriGO e do catálogo WhatsApp foi iniciada. Acompanha o resultado em «O meu stock».';
    if (result.sync?.status === 'pending')
      return result.sync.reason === 'sync_in_progress'
        ? 'Escolha guardada. Já há uma sincronização em curso. Confirma o resultado e volta a sincronizar se a seleção ainda não aparecer nos destinos.'
        : 'Escolha guardada para a app. A atualização do site EletriGO e do catálogo WhatsApp ficou por confirmar. Toca em «Sincronizar tudo» para concluir.';
    switch (result.whatsapp?.status) {
      case 'catalog_matches': case 'matched': case 'synced': return 'Escolha guardada. O catálogo WhatsApp foi conferido.';
      case 'import_requested': case 'upload_requested': case 'import_pending': case 'upload_pending':
        return 'Escolha guardada. A Meta está a processar a atualização do catálogo WhatsApp.';
      default: return 'Escolha guardada para a app iOS. Consulta o resultado da sincronização em «Catálogo WhatsApp».';
    }
  }
  async function save(decision, candidate) {
    if (!request || submitting) return;
    const batch = candidate ? websiteReview : review;
    if (!batch?.pending.length || candidate && !batch.pending.includes(candidate)) return;
    submitting = true; const current = ++version; read = null; websiteRead = null;
    const body = candidate ? { revision: batch.revision, id: candidate.id, photosConfirmed: true,
      distinctFrom: candidate.possibleDuplicates.map(match => match.id) } : { revision: batch.revision, mode: decision };
    if (!candidate && decision === 'choose') body.selectedIds = [...selected];
    const status = $(candidate ? 'samucarPickResult' : 'stockPickResult');
    let outcome;
    controls(); status.textContent = 'A guardar a escolha…';
    try {
      const result = await request(candidate ? samucarEndpoint : endpoint, { method: 'POST', body: JSON.stringify(body) }, 290000);
      if (version !== current) return;
      if (!result.ok) throw Error('selection_unconfirmed');
      outcome = resultText(result);
    } catch (error) {
      if (version !== current) return;
      if (error.status === 401) { expire(); return; }
      outcome = error.code === 'stock_sync_in_progress' ? 'Há uma sincronização em curso. Aguarda que termine e confirma novamente a escolha.' :
        error.status === 409 ? 'A lista mudou. Revê os anúncios atuais antes de confirmar.' :
        'O pedido ficou por confirmar. Consulta a lista atualizada antes de repetir.';
    }
    if (version !== current) return;
    review = null; edit(''); submitting = false;
    status.textContent = outcome;
    await Promise.all([refresh(), refreshSamucar(), refreshDashboard?.(), globalThis.AutoValorCatalogSync?.refresh()]);
  }
  function renderSamucar(next) {
    if (!Array.isArray(next?.pending) || typeof next.revision !== 'string') throw Error('missing_review');
    websiteReview = next;
    const rows = $('samucarPickRows'); rows.replaceChildren();
    $('samucarPickStatus').textContent = next.pending.length ? next.pending.length + (next.pending.length === 1 ? ' viatura por rever.' : ' viaturas por rever.') : 'Sem viaturas do site Samucar por rever.';
    for (const candidate of next.pending) {
      const row = element('div', '', 'stock-pick-row');
      row.appendChild(listingLink(candidate, candidate.title, true));
      row.appendChild(element('small', [candidate.fuel, candidate.year, numbers.format(candidate.mileage) + ' km', numbers.format(candidate.price) + ' €',
        candidate.images.length + (candidate.images.length === 1 ? ' fotografia' : ' fotografias')].join(' · ')));
      for (const match of candidate.possibleDuplicates) {
        const note = element('p', 'Possível correspondência no Standvirtual · ', 'stock-pick-match');
        note.appendChild(listingLink({link: match.url}, [source(match), match.title, match.year, numbers.format(match.mileage) + ' km',
          numbers.format(match.price) + ' €'].join(' · '))); row.appendChild(note);
      }
      const label = element('label'), check = element('input');
      check.type = 'checkbox'; check.checked = false;
      label.appendChild(check); label.appendChild(element('span', 'Conferi a ficha e as fotografias desta viatura.'));
      row.appendChild(label);
      const button = element('button', candidate.possibleDuplicates.length ? 'É diferente das viaturas indicadas · Incluir' : 'Incluir esta viatura', 'secondary');
      button.type = 'button'; button.disabled = true;
      check.addEventListener('change', () => { button.disabled = !check.checked || submitting; });
      button.addEventListener('click', () => { if (check.checked) return save('samucar', candidate); });
      row.appendChild(button); rows.appendChild(row);
    }
  }
  function refreshSamucar() {
    if (!request || !$('samucarPick').open || submitting) return;
    if (websiteRead) return websiteRead;
    const current = version;
    websiteReview = null; $('samucarPickRows').replaceChildren(); $('samucarPickStatus').textContent = 'A conferir as viaturas…';
    websiteRead = request(samucarEndpoint).then(result => {
      if (current === version && $('samucarPick').open) renderSamucar(result.review);
    }).catch(error => {
      if (current !== version) return;
      if (error.status === 401) { expire(); return; }
      $('samucarPickStatus').textContent = 'Não foi possível conferir o stock. Fecha e volta a abrir esta lista para tentar novamente.';
    }).finally(() => { if (current === version) websiteRead = null; });
    return websiteRead;
  }
  $('samucarPick').addEventListener('toggle', refreshSamucar);
  $('stockPickAll').addEventListener('click', () => {
    if (submitting || !review?.pending.length) return;
    // Include only this reviewed batch. Old exclusions and manual hides are
    // restored solely by the separate, explicitly labelled restore action.
    return save('all');
  });
  $('stockPickChoose').addEventListener('click', () => { if (!submitting && review?.pending.length) edit('choose'); });
  $('stockPickBack').addEventListener('click', () => { if (!submitting) edit(''); });
  $('stockPickSave').addEventListener('click', () => { if (mode) return save(mode); });
  function counts() {
    return Number.isSafeInteger(review?.approvedCount) && Number.isSafeInteger(review?.sourceCount) ? review : null;
  }
  globalThis.AutoValorStockSelection = { setSession, refresh, counts };
})();
