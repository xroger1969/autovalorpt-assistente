import { EDIT_FIELDS, possibleDuplicateGroups, validStockId, createEditDraft, changeDraft, draftFieldIsManual, validateEditDraft, moveDraftPhoto, stockEditPayload, availabilitySyncPayload, batchAvailabilityPayload, excludeCataloguePayload } from './stock-edit-model.js?v=20261218-titulo';
import { assessEditSync } from './stock-edit-sync-state.js?v=20261204-editor1';
import './catalog-review.js?v=20261212-acompanhamento';

const $ = id => document.getElementById(id);
const formFields = EDIT_FIELDS.filter(field => field !== 'images');
const ENDPOINT = '/api/stock?integration=stock-edit';
const SYNC = '/api/stock?integration=catalog-sync&action=';
const money = new Intl.NumberFormat('pt-PT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 });
const number = new Intl.NumberFormat('pt-PT');
const date = new Intl.DateTimeFormat('pt-PT', { timeZone: 'Europe/Lisbon', dateStyle: 'short', timeStyle: 'short' });
let authenticated = false, generation = 0, busy = false, uploading = false, syncing = false, polling = false;
let possibleDuplicates = new Map();
const bulkSelected = new Set();
let revision = '', items = [], draft = null, syncJob = '', followUntil = 0;
let lastSeenJob = '', lastSavedAt = null, syncIntent = null, startingSync = false;
let selectedId = new URL(location.href).searchParams.get('id');
if (!validStockId(selectedId)) selectedId = '';

function node(tag, text, className) {
  const result = document.createElement(tag);
  if (text !== undefined) result.textContent = text;
  if (className) result.className = className;
  return result;
}
function status(id, text, kind = '') {
  const element = $(id);
  element.textContent = text;
  element.className = 'status' + (kind ? ' ' + kind : '');
  if (id === 'saveStatus') {
    // Keep the result visible beside the shortcut, with just one live region.
    const feedback = $('titleSaveStatus');
    feedback.textContent = !$('saveTitle').hidden || feedback.textContent ? text : '';
    feedback.className = element.className;
  }
}
function normalizeText(text) { return String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-PT'); }
function hasChanges() { return Boolean(draft && Object.keys(draft.changes).length); }
function fieldValue(field) {
  if (field === 'price' || field === 'mileage') return $(field).value.trim() ? Number($(field).value.replace(',', '.')) : NaN;
  return $(field).value;
}
function safePhoto(value, id) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash) return '';
    if (url.hostname === 'ireland.apollo.olxcdn.com' || url.hostname === 'www.samucar.pt') return url.href;
    if (url.origin !== 'https://autovalorpt-assistente.vercel.app' || url.pathname !== '/api/stock' ||
      url.searchParams.get('integration') !== 'stock-edit-image' || url.searchParams.get('id') !== id ||
      !/^[a-f0-9]{64}$/.test(url.searchParams.get('photo') || '') || [...url.searchParams].length !== 3) return '';
    return url.href;
  } catch { return ''; }
}
function image(url, id, alt) {
  const element = node('img');
  element.alt = alt;
  element.loading = 'lazy';
  element.referrerPolicy = 'no-referrer';
  const safe = safePhoto(url, id);
  if (safe) element.src = safe;
  return element;
}
async function api(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.upload ? 45000 : 25000);
  const { upload: _upload, ...request } = options;
  try {
    const res = await fetch(url, { ...request, credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: controller.signal,
      headers: { Accept: 'application/json', ...(request.body ? { 'Content-Type': 'application/json' } : {}) } });
    const value = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error('Pedido indisponível.'), { status: res.status, code: value.error });
    return value;
  } finally { clearTimeout(timeout); }
}
function errorText(error) {
  if (error.status === 409) return 'Os dados mudaram noutro separador ou numa sincronização. Atualiza a lista e volta a rever a viatura antes de guardar.';
  if (error.status === 413) return 'A fotografia é demasiado grande. Escolhe uma imagem mais pequena.';
  if (error.status === 400) return 'Não foi possível guardar estes dados. Confirma os campos e as fotografias.';
  if (error.status === 404) return 'Esta viatura já não está disponível na origem. Atualiza a lista.';
  if (error.status === 429) return 'Há demasiados pedidos em curso. Aguarda um momento e tenta novamente.';
  return 'Não foi possível concluir o pedido. A alteração pode ter chegado ao servidor; consulta os dados antes de repetir.';
}
function expire(message = 'A sessão terminou. Volta a entrar para continuar.') {
  authenticated = false; generation++; items = []; draft = null; revision = ''; syncing = false; syncJob = ''; followUntil = 0;
  lastSeenJob = ''; lastSavedAt = null; syncIntent = null; startingSync = false;
  uploading = false; polling = false; bulkSelected.clear(); setBusy(false);
  $('syncView').hidden = true; status('bulkStatus', ''); $('excludedCount').textContent = '';
  $('privateView').hidden = true; $('logout').hidden = true; $('loginView').hidden = false;
  possibleDuplicates.clear(); $('duplicateNotice').replaceChildren(); $('duplicateNotice').hidden = true;
  $('vehicleList').replaceChildren(); $('photoList').replaceChildren(); $('unusedPhotos').replaceChildren();
  $('editForm').reset(); $('titleOrigin').textContent = ''; $('vehicleCover').removeAttribute('src');
  $('access').value = ''; $('loginButton').disabled = false; status('loginStatus', message);
}
function setBusy(value) {
  busy = value; $('editFields').disabled = value; $('backToList').disabled = value; $('resetAll').disabled = value;
  $('confirmReset').disabled = value; $('refreshList').disabled = value; updateSaveButton();
}
function updateSaveButton() {
  const blocked = busy || uploading || syncing || startingSync;
  $('saveButton').disabled = blocked;
  $('saveTitle').disabled = blocked;
  const availability = draft?.item.effective.availability;
  $('withdrawSync').disabled = blocked || availability !== 'available';
  $('restoreSync').disabled = blocked || availability !== 'hidden';
  $('deleteSync').disabled = blocked || !['available','hidden'].includes(availability);
  $('quickSyncState').textContent = availability === 'hidden' ? 'Retirada da sincronização · podes repor esta viatura' :
    availability === 'available' ? 'Incluída na sincronização' : '';
  updateBulkControls();
  $('saveButton').textContent = busy ? 'A guardar…' : syncing || startingSync ? 'Sincronização em curso…' : 'Guardar e sincronizar tudo';
  $('saveTitle').textContent = $('saveButton').textContent;
}
function selectedItems() { return items.filter(item => bulkSelected.has(item.id)); }
function updateBulkControls() {
  const blocked = busy || uploading || syncing || startingSync;
  const chosen = selectedItems();
  const valid = chosen.length > 0 && chosen.length <= 100;
  $('bulkCount').textContent = chosen.length + ' selecionadas';
  $('bulkSelection').textContent = chosen.map(item => item.effective.title + ' · ' + money.format(item.effective.price)).join('; ');
  $('bulkWithdraw').disabled = blocked || !valid || !chosen.every(item => item.effective.availability === 'available');
  $('bulkRestore').disabled = blocked || !valid || !chosen.every(item => item.effective.availability === 'hidden');
  $('bulkDelete').disabled = blocked || !valid || !chosen.every(item => ['available','hidden'].includes(item.effective.availability));
  $('bulkClear').disabled = blocked || !chosen.length;
  for (const checkbox of document.querySelectorAll('#vehicleList input[data-stock-select]')) {
    checkbox.disabled = blocked;
    checkbox.checked = bulkSelected.has(checkbox.value);
  }
}
function acceptData(data) {
  if (data?.ok !== true || !/^[a-f0-9]{64}$/.test(data.revision || '') || !Array.isArray(data.items) ||
    data.items.some(item => !validStockId(item?.id) || !item.source || !item.effective || item.source.id !== item.id || item.effective.id !== item.id))
    throw new Error('invalid_response');
  revision = data.revision;
  items = data.items;
  possibleDuplicates = possibleDuplicateGroups(items);
  $('excludedCount').textContent = Number.isSafeInteger(data.excludedCount) && data.excludedCount > 0 ?
    data.excludedCount + ' viatura(s) apagada(s) dos catálogos até à próxima sincronização integral.' : '';
  bulkSelected.clear();
}
function renderList() {
  const term = normalizeText($('search').value);
  const mode = $('visibility').value;
  const visible = items.filter(item => (!term || normalizeText(`${item.effective.title} ${item.effective.brand} ${item.effective.year}`).includes(term) ||
    normalizeText(item.source.title).includes(term)) &&
    (mode === 'all' || mode === 'duplicates' && possibleDuplicates.has(item.id) || mode === 'edited' && Object.keys(item.overrides || {}).length > 0 || mode === item.effective.availability));
  const fragment = document.createDocumentFragment();
  for (const item of visible) {
    const value = item.effective;
    const card = node('article', undefined, 'card vehicle-card');
    card.append(image(value.image || value.images?.[0], item.id, value.title));
    const details = node('div');
    details.append(node('h2', value.title), node('p', `${value.year || 'Ano por confirmar'} · ${Number.isFinite(value.mileage) ? number.format(value.mileage) + ' km' : 'Km por confirmar'}`, 'vehicle-meta'),
      node('p', Number.isFinite(value.price) ? money.format(value.price) : 'Preço por confirmar', 'vehicle-price'));
    card.append(details);
    const badges = node('div', undefined, 'card-badges');
    badges.append(node('span', value.fuel || 'Motorização por confirmar', 'badge'));
    if (possibleDuplicates.has(item.id)) badges.append(node('span', 'Possível duplicado', 'badge hidden-car'));
    if (value.availability === 'hidden') badges.append(node('span', 'Retirada da sincronização', 'badge hidden-car'));
    if (Object.keys(item.overrides || {}).length) badges.append(node('span', 'Alterações manuais', 'badge manual'));
    card.append(badges);
    const edit = node('a', 'Editar viatura', 'secondary edit-link');
    edit.href = '/stock-editar.html?' + new URLSearchParams({ id: item.id });
    edit.addEventListener('click', event => { event.preventDefault(); if (!busy && !startingSync) openVehicle(item.id); });
    const selection = node('label', undefined, 'stock-select');
    const checkbox = node('input');
    checkbox.type = 'checkbox'; checkbox.value = item.id; checkbox.dataset.stockSelect = '1';
    checkbox.setAttribute('aria-label', 'Selecionar ' + value.title + ' · ' + money.format(value.price));
    checkbox.checked = bulkSelected.has(item.id);
    checkbox.addEventListener('change', () => {
      if (busy || syncing || uploading || startingSync) { updateBulkControls(); return; }
      if (checkbox.checked && bulkSelected.size >= 100) {
        status('bulkStatus', 'Seleciona no máximo 100 viaturas por operação.', 'error');
      } else {
        if (checkbox.checked) bulkSelected.add(item.id); else bulkSelected.delete(item.id);
        status('bulkStatus', '');
      }
      updateBulkControls();
    });
    selection.append(checkbox, node('span', 'Selecionar viatura'));
    card.append(selection, edit); fragment.append(card);
  }
  $('vehicleList').replaceChildren(fragment); $('emptyList').hidden = visible.length > 0;
  status('listStatus', `${visible.length} de ${items.length} viaturas. Os 100% elétricos aparecem primeiro.`);
  updateBulkControls();
}
function renderFieldState(field) {
  const element = $(field === 'images' ? 'photosState' : field + 'State');
  const manual = draftFieldIsManual(draft, field);
  if (field === 'title') {
    const invalid = validateEditDraft(draft);
    $('titleError').textContent = invalid?.field === 'title' ? invalid.message : '';
    $('title').setAttribute('aria-invalid', String(invalid?.field === 'title'));
    $('titleOrigin').textContent = manual ? 'Origem: ' + draft.item.source.title : '';
    $('saveTitle').hidden = !Object.hasOwn(draft.changes, 'title');
  }
  element.textContent = manual ? 'Definido por ti · mantém-se nas próximas sincronizações' : 'Atualiza a partir da origem';
}
function photoButton(label, title, action, disabled = false) {
  const button = node('button', label); button.type = 'button'; button.title = title; button.setAttribute('aria-label', title); button.disabled = disabled;
  button.addEventListener('click', action); return button;
}
function changedPhotos(images) {
  draft = changeDraft(draft, 'images', images); status('saveStatus', 'Tens alterações por guardar.'); renderPhotos();
}
function renderPhotos() {
  if (!draft) return;
  const selected = draft.values.images;
  const fragment = document.createDocumentFragment();
  selected.forEach((url, index) => {
    const card = node('div', undefined, 'photo-card'); card.append(image(url, draft.item.id, `Fotografia ${index + 1}`));
    card.append(node('div', index === 0 ? 'Capa do anúncio' : `Fotografia ${index + 1}`, 'photo-label'));
    const actions = node('div', undefined, 'photo-actions');
    actions.append(photoButton('←', `Mover a fotografia ${index + 1} para antes`, () => { draft = moveDraftPhoto(draft, index, -1); renderPhotos(); status('saveStatus', 'Tens alterações por guardar.'); }, index === 0),
      photoButton('→', `Mover a fotografia ${index + 1} para depois`, () => { draft = moveDraftPhoto(draft, index, 1); renderPhotos(); status('saveStatus', 'Tens alterações por guardar.'); }, index === selected.length - 1),
      photoButton('Retirar', `Retirar a fotografia ${index + 1} do anúncio`, () => changedPhotos(selected.filter((_, n) => n !== index)), selected.length === 1));
    card.append(actions); fragment.append(card);
  });
  $('photoList').replaceChildren(fragment); $('photoCount').textContent = `${selected.length} fotografias`; renderFieldState('images');
  const options = new Set([...(draft.item.photoOptions || []).map(option => option.url), ...(draft.item.source.images || []), ...(draft.item.effective.images || [])]);
  const unused = [...options].filter(url => !selected.includes(url) && safePhoto(url, draft.item.id));
  $('photoLibrary').hidden = !unused.length;
  $('unusedPhotos').replaceChildren(...unused.map(url => {
    const card = node('div', undefined, 'photo-card'); card.append(image(url, draft.item.id, 'Fotografia disponível para incluir'));
    card.append(photoButton('Incluir no anúncio', 'Incluir esta fotografia no anúncio', () => changedPhotos([...draft.values.images, url]), selected.length >= 100)); return card;
  }));
}
function renderVehicle() {
  const item = draft.item;
  $('vehicleSubtitle').textContent = `${item.effective.year || ''}${item.updatedAt ? ' · Última edição: ' + date.format(new Date(item.updatedAt)) : ''}`;
  $('vehicleType').textContent = item.effective.fuel || 'Viatura sincronizada';
  const peers = (possibleDuplicates.get(item.id) || []).filter(id => id !== item.id);
  const notice = $('duplicateNotice');
  notice.hidden = !peers.length;
  notice.replaceChildren();
  if (peers.length) {
    notice.append('Possível duplicado. Compara as fotografias e os dados da viatura. ');
    for (const [index, id] of peers.entries()) {
      if (index) notice.append(' · ');
      const peer = node('a', `Ver ficha ${id.slice(-6)}`);
      peer.href = '/stock-editar.html?' + new URLSearchParams({ id });
      peer.target = '_blank'; peer.rel = 'noopener';
      notice.append(peer);
    }
  }
  const cover = safePhoto(draft.values.images[0], item.id);
  if (cover) $('vehicleCover').src = cover; else $('vehicleCover').removeAttribute('src');
  $('vehicleCover').alt = item.effective.title;
  for (const field of formFields) {
    $(field).value = draft.values[field] ?? '';
    if (['price', 'mileage'].includes(field)) $(field).required = draft.values[field] !== null;
    renderFieldState(field);
  }
  $('priceOrigin').textContent = Number.isFinite(item.source.price) ? 'Origem: ' + money.format(item.source.price) : '';
  $('mileageOrigin').textContent = Number.isFinite(item.source.mileage) ? 'Origem: ' + number.format(item.source.mileage) + ' km' : '';
  renderPhotos(); updateSaveButton();
}
function openVehicle(id, { push = true } = {}) {
  if (hasChanges() && draft.item.id !== id && !confirm('Tens alterações por guardar. Queres sair desta viatura sem as guardar?')) return false;
  const item = items.find(value => value.id === id);
  if (!item) { showList({ push: false }); status('listStatus', 'A viatura pedida já não está disponível nesta lista. Escolhe outra viatura.', 'error'); return; }
  selectedId = id; draft = createEditDraft(item);
  $('listView').hidden = true; $('editView').hidden = false; $('resetConfirmation').hidden = true;
  status('saveStatus', ''); status('uploadStatus', ''); status('quickSyncStatus', ''); renderVehicle();
  if (push) history.pushState({ id }, '', '/stock-editar.html?' + new URLSearchParams({ id }));
  $('vehicleTitle').focus({ preventScroll: true }); window.scrollTo({ top: 0, behavior: 'instant' });
  return true;
}
function showList({ push = true, discard = false } = {}) {
  if (!discard && hasChanges() && !confirm('Tens alterações por guardar. Queres voltar à lista sem as guardar?')) return false;
  draft = null; selectedId = ''; $('editView').hidden = true; $('listView').hidden = false; renderList();
  if (push) history.pushState({}, '', '/stock-editar.html');
  return true;
}
async function loadList() {
  const version = generation;
  status('listStatus', 'A consultar as viaturas…');
  const data = await api(ENDPOINT);
  if (!authenticated || version !== generation) return;
  acceptData(data);
  if (selectedId) openVehicle(selectedId, { push: false }); else renderList();
}
async function signedIn() {
  authenticated = true; generation++; $('access').value = ''; $('loginView').hidden = true; $('privateView').hidden = false; $('logout').hidden = false;
  try { await loadList(); await readSync(); }
  catch (error) { if (error.status === 401) expire(); else status('listStatus', 'Não foi possível consultar as viaturas. Usa «Atualizar lista» para voltar a tentar.', 'error'); }
}
function renderSync(data) {
  const terminal = ['finished', 'partial', 'failed'].includes(data?.status);
  if (!data || !['idle', 'running', 'production_only', 'finished', 'partial', 'failed'].includes(data.status)) throw new Error('invalid_sync');
  const assessment = assessEditSync(data, syncIntent);
  if (data.jobId) lastSeenJob = data.jobId;
  if (assessment.mode === 'current') syncJob = assessment.jobId;
  if (assessment.mode === 'waiting') syncIntent.waitingJobId = assessment.jobId;
  if (['waiting', 'pending', 'restart'].includes(assessment.mode)) {
    syncing = assessment.mode === 'waiting';
    if (syncing && !followUntil) followUntil = Date.now() + 8 * 60000;
    $('syncView').hidden = false; $('syncTitle').textContent = 'Sincronização destas alterações';
    status('syncStatus', assessment.mode === 'waiting'
      ? 'As alterações estão guardadas. A aguardar que a sincronização anterior termine para iniciar a atualização destes dados.'
      : assessment.mode === 'restart' ? 'A sincronização anterior terminou. A iniciar a atualização das tuas alterações…'
      : 'As alterações estão guardadas. Ainda não foi confirmada uma sincronização posterior à gravação.');
    $('syncDestinations').replaceChildren(...['App EletriGO', 'Site EletriGO', 'Catálogo WhatsApp'].map(label => {
      const row = node('li'); row.append(node('strong', label), node('span', 'Atualização pendente', 'destination-state')); return row;
    }));
    $('retrySync').hidden = assessment.mode !== 'pending'; updateSaveButton();
    if (assessment.mode === 'restart' && !startingSync) void startSync();
    return;
  }
  syncing = data.status === 'running'; updateSaveButton();
  if (syncing && !followUntil) followUntil = Date.now() + 8 * 60000;
  if (!syncing) followUntil = 0;
  if (data.status === 'idle' || data.status === 'production_only') return;
  $('syncView').hidden = false;
  $('syncTitle').textContent = syncJob ? 'Resultado desta sincronização' : 'Última sincronização';
  const progress = { source: 'A atualizar o catálogo central…', app: 'A confirmar o catálogo da app…', site: 'A atualizar o site EletriGO…', catalog: 'A atualizar o catálogo WhatsApp…', verify: 'A confirmar os três destinos…' };
  const syncTime = !syncing && Number.isFinite(Date.parse(data.updatedAt)) ? ' ' + date.format(new Date(data.updatedAt)) + '.' : '';
  const review = globalThis.AutoValorCatalogReview, following = review.syncFollowupOnly(data);
  status('syncStatus', (syncing ? progress[data.step] || 'A iniciar a sincronização…' : data.status === 'finished'
    ? 'Sincronização concluída. App, site e catálogo Meta conferidos.' : following ? 'Dados sincronizados. A aprovação WhatsApp continua em acompanhamento automático.' : 'Há destinos por confirmar; consulta o resultado abaixo.') + syncTime, data.status === 'finished' ? 'good' : '');
  const states = [
    ['App EletriGO', data.app?.confirmed === true, data.app?.confirmed === true ? 'Catálogo atualizado' : 'Por confirmar'],
    ['Site EletriGO', data.site?.status === 'synced', data.site?.status === 'synced' ? 'Atualizado' : 'Por confirmar'],
    ['Catálogo WhatsApp', data.catalog?.catalogConfirmed === true, data.catalog?.catalogConfirmed === true ? 'Confirmado na Meta' : following ? 'Dados conferidos; WhatsApp em acompanhamento automático' : 'Por confirmar'],
  ];
  $('syncDestinations').replaceChildren(...states.map(([label, good, text]) => {
    const row = node('li'); row.append(node('strong', label), node('span', syncing && !good ? 'A sincronizar…' : text, 'destination-state' + (good ? ' good' : ''))); return row;
  }));
  $('retrySync').hidden = syncing || data.status === 'finished' || following;
  if (terminal && syncJob && data.jobId === syncJob) {
    syncJob = ''; syncIntent = null;
    status('saveStatus', data.status === 'finished' ? 'Alterações guardadas e sincronizadas.' : following ? 'Alterações guardadas e dados sincronizados. A aprovação WhatsApp será acompanhada automaticamente.' : 'Alterações guardadas. Falta confirmar a sincronização de todos os destinos.', data.status === 'finished' ? 'good' : '');
  }
}
async function readSync() {
  if (!authenticated || polling) return;
  const version = generation; polling = true;
  try { const data = await api(SYNC + 'status'); if (version === generation) renderSync(data); }
  catch (error) { if (version !== generation) return; if (error.status === 401) expire(); else if (syncing) status('syncStatus', 'A consulta do progresso falhou. A sincronização continua no servidor; podes consultar o painel.'); }
  finally { polling = false; }
}
async function startSync() {
  if (!authenticated || startingSync) return;
  startingSync = true;
  syncIntent = { savedAt: syncIntent?.savedAt || lastSavedAt, baselineJobId: lastSeenJob, waitingJobId: null };
  syncJob = ''; updateSaveButton();
  $('syncView').hidden = false; status('syncStatus', 'A iniciar a sincronização…'); $('retrySync').hidden = true;
  $('syncDestinations').replaceChildren();
  const version = generation;
  try {
    const data = await api(SYNC + 'start', { method: 'POST' });
    if (version !== generation) return;
    renderSync(data);
  } catch (error) {
    if (version !== generation) return;
    if (error.status === 401) { expire(); return; }
    status('syncStatus', 'As alterações estão guardadas. Não foi possível confirmar o início da sincronização. A consultar o servidor…');
    await readSync(); if (!syncing) $('retrySync').hidden = false;
  } finally { if (version === generation) { startingSync = false; updateSaveButton(); } }
}
async function save(reset = false, availabilityAction = null) {
  if (!draft || busy || uploading || syncing || startingSync) return;
  const invalid = !reset && !availabilityAction && validateEditDraft(draft);
  if (invalid) { status('saveStatus', invalid.message, 'error'); $(invalid.field)?.focus(); return; }
  const id = draft.item.id; const version = generation;
  const body = availabilityAction ? availabilitySyncPayload(draft.item, revision, availabilityAction) :
    reset ? { action: 'reset', id, revision } : stockEditPayload(draft, revision);
  setBusy(true); status('saveStatus', 'A guardar as alterações…');
  if (availabilityAction) status('quickSyncStatus', 'A guardar a disponibilidade…');
  try {
    if (reset || availabilityAction || hasChanges()) {
      const data = await api(ENDPOINT, { method: 'POST', body: JSON.stringify(body) });
      if (version !== generation) return;
      acceptData(data);
      if (!Number.isFinite(Date.parse(data.updatedAt))) throw new Error('invalid_save_time');
      lastSavedAt = data.updatedAt;
      syncIntent = { savedAt: data.updatedAt, baselineJobId: lastSeenJob, waitingJobId: null };
      syncJob = ''; followUntil = 0;
      const current = items.find(item => item.id === id);
      if (current) { draft = createEditDraft(current); renderVehicle(); } else { draft = null; showList({ discard: true }); }
    }
    $('resetConfirmation').hidden = true;
    status('saveStatus', reset ? 'Valores da origem repostos. A sincronizar os destinos…' : 'Alterações guardadas. A sincronizar os destinos…', 'good');
    if (availabilityAction) status('quickSyncStatus', availabilityAction === 'withdraw' ?
      'Retirada guardada. A atualização dos três destinos é confirmada no resultado da sincronização.' :
      'Reposição guardada. A atualização dos três destinos é confirmada no resultado da sincronização.');
    await startSync();
    if (availabilityAction && version === generation) $('syncView').scrollIntoView({ block: 'nearest' });
  } catch (error) { if (version === generation) { if (error.status === 401) expire(); else {
    status('saveStatus', errorText(error), 'error');
    if (availabilityAction) status('quickSyncStatus', errorText(error), 'error');
  } } }
  finally { if (version === generation) setBusy(false); }
}
async function changeBulkAvailability(action) {
  if (!authenticated || busy || uploading || syncing || startingSync || draft) return;
  const chosen = selectedItems();
  let body;
  try { body = batchAvailabilityPayload(chosen, revision, action); }
  catch { status('bulkStatus', 'Escolhe apenas viaturas disponíveis para retirar ou apenas retiradas para repor.', 'error'); return; }
  const names = chosen.map(item => item.effective.title + ' · ' + money.format(item.effective.price)).join('\n');
  const verb = action === 'withdraw' ? 'Retirar' : 'Repor';
  if (!confirm(verb + ' ' + chosen.length + ' viatura(s) da/na sincronização?\n\n' + names +
      '\n\nOs anúncios originais do Standvirtual e da Samucar serão preservados.')) return;
  const version = generation;
  setBusy(true); status('bulkStatus', 'A guardar a seleção…');
  try {
    const data = await api(ENDPOINT, { method: 'POST', body: JSON.stringify(body) });
    if (version !== generation) return;
    if (!Number.isFinite(Date.parse(data.updatedAt))) throw new Error('invalid_save_time');
    acceptData(data);
    lastSavedAt = data.updatedAt;
    syncIntent = { savedAt: data.updatedAt, baselineJobId: lastSeenJob, waitingJobId: null };
    syncJob = ''; followUntil = 0;
    renderList();
    status('bulkStatus', chosen.length + ' viatura(s) ' + (action === 'withdraw' ? 'retiradas' : 'repostas') +
      ' no catálogo central. Consulta o resultado da sincronização dos três destinos.', 'good');
    await startSync();
    if (version === generation) $('syncView').scrollIntoView({ block: 'nearest' });
  } catch (error) {
    if (version === generation) {
      if (error.status === 401) expire(); else status('bulkStatus', errorText(error), 'error');
    }
  } finally { if (version === generation) setBusy(false); }
}

async function deleteFromCatalogues(single = false) {
  if (!authenticated || busy || uploading || syncing || startingSync) return;
  if (single && (!draft || hasChanges())) {
    status('quickSyncStatus', 'Guarda ou descarta outras alterações antes de apagar esta viatura.', 'error'); return;
  }
  if (!single && draft) return;
  const chosen = single ? [draft.item] : selectedItems();
  const statusId = single ? 'quickSyncStatus' : 'bulkStatus';
  let body;
  try { body = excludeCataloguePayload(chosen, revision); }
  catch { status(statusId, 'Seleciona as viaturas que pretendes apagar.', 'error'); return; }
  const names = chosen.map(item => item.effective.title + ' · ' + money.format(item.effective.price)).join('\n');
  if (!confirm('APAGAR DOS CATÁLOGOS ' + chosen.length + ' viatura(s) da app, do site e do catálogo WhatsApp?\n\n' +
    names + '\n\nOs anúncios do Standvirtual e da Samucar e as publicações no Instagram não serão alterados. ' +
    'As fichas ativas na origem voltarão na próxima sincronização integral.')) return;
  const version = generation;
  setBusy(true); status(statusId, 'A retirar dos catálogos…');
  try {
    const data = await api(ENDPOINT, {method:'POST',body:JSON.stringify(body)});
    if (version !== generation) return;
    if (!Number.isFinite(Date.parse(data.updatedAt))) throw new Error('invalid_save_time');
    acceptData(data);
    lastSavedAt = data.updatedAt;
    syncIntent = {savedAt:data.updatedAt, baselineJobId:lastSeenJob, waitingJobId:null};
    syncJob = ''; followUntil = 0;
    if (single) showList({discard:true}); else renderList();
    status('bulkStatus', chosen.length + ' viatura(s) apagada(s) do catálogo central até à próxima sincronização integral. ' +
      'A remoção nos destinos é confirmada pelo resultado da sincronização.', 'good');
    await startSync();
    if (version === generation) $('syncView').scrollIntoView({block:'nearest'});
  } catch (error) {
    if (version === generation) {
      if (error.status === 401) expire(); else status(statusId, errorText(error), 'error');
    }
  } finally { if (version === generation) setBusy(false); }
}

async function changeAvailability(action) {
  if (!draft || busy || uploading || syncing || startingSync) return;
  if (hasChanges()) {
    status('quickSyncStatus', 'Tens outras alterações por guardar. Guarda-as ou volta à lista e abre novamente a ficha antes de continuar.', 'error');
    return;
  }
  const expected = action === 'withdraw' ? 'available' : 'hidden';
  if (draft.item.effective.availability !== expected) return;
  const title = draft.item.effective.title;
  const message = action === 'withdraw' ? 'Retirar ' + title + ' da app, do site e do catálogo WhatsApp? O anúncio original será preservado.' :
    'Repor ' + title + ' na app, no site e no catálogo WhatsApp?';
  if (confirm(message)) await save(false, action);
}

async function base64File(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader(); reader.onerror = () => reject(new Error('file_unavailable'));
    reader.onload = () => resolve(String(reader.result).split(',')[1] || ''); reader.readAsDataURL(file);
  });
}
async function uploadPhotos(event) {
  const files = [...event.target.files]; event.target.value = '';
  if (!draft || busy || uploading || !files.length) return;
  if (draft.values.images.length + files.length > 100) { status('uploadStatus', 'O anúncio pode ter até 100 fotografias.', 'error'); return; }
  if (files.some(file => !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 3 * 1024 * 1024)) {
    status('uploadStatus', 'Usa fotografias JPEG, PNG ou WebP, até 3 MB cada.', 'error'); return;
  }
  uploading = true; setBusy(true); const version = generation; const id = draft.item.id;
  let uploaded = 0;
  try {
    for (const file of files) {
      status('uploadStatus', `A preparar fotografia ${uploaded + 1} de ${files.length}…`);
      const data = await api(ENDPOINT, { method: 'POST', upload: true, body: JSON.stringify({ action: 'upload', id, revision, mime: file.type, data: await base64File(file) }) });
      if (version !== generation || draft?.item.id !== id) return;
      if (!/^[a-f0-9]{64}$/.test(data.revision || '') || !safePhoto(data.url, id)) throw new Error('invalid_photo_response');
      revision = data.revision;
      draft.item.photoOptions ||= [];
      if (!draft.item.photoOptions.some(option => option.url === data.url)) draft.item.photoOptions.push({ url: data.url, kind: 'upload' });
      if (!draft.values.images.includes(data.url)) draft = changeDraft(draft, 'images', [...draft.values.images, data.url]);
      uploaded++; renderPhotos();
    }
    status('uploadStatus', `${uploaded} fotografia${uploaded === 1 ? '' : 's'} preparada${uploaded === 1 ? '' : 's'}. Revê a galeria e carrega em «Guardar e sincronizar tudo» para publicar.`, 'good');
    status('saveStatus', 'Tens alterações por guardar.');
  } catch (error) {
    if (version === generation) { if (error.status === 401) expire(); else status('uploadStatus', `${uploaded ? uploaded + ' fotografia(s) preparada(s). ' : ''}${errorText(error)}`, 'error'); }
  } finally { if (version === generation) { uploading = false; setBusy(false); } }
}

$('loginForm').addEventListener('submit', async event => {
  event.preventDefault(); const access = $('access').value.trim(); if (!access) return;
  $('loginButton').disabled = true; status('loginStatus', 'A verificar acesso…');
  try { await api('/api/admin-session', { method: 'POST', body: JSON.stringify({ access }) }); await signedIn(); }
  catch (error) { status('loginStatus', error.status === 401 ? 'Código de acesso inválido.' : errorText(error), 'error'); }
  finally { $('access').value = ''; $('loginButton').disabled = false; }
});
$('logout').addEventListener('click', async () => {
  try { await api('/api/admin-session', { method: 'POST', body: JSON.stringify({ action: 'logout' }) }); expire('Sessão terminada.'); }
  catch { expire('A vista foi fechada, mas não foi possível terminar a sessão no servidor. Carrega novamente em «Sair».'); $('logout').hidden = false; }
});
for (const field of formFields) $(field).addEventListener('input', () => {
  if (!draft) return; draft = changeDraft(draft, field, fieldValue(field));
  if (['price', 'mileage'].includes(field)) $(field).required = true;
  renderFieldState(field); status('saveStatus', 'Tens alterações por guardar.');
});
document.querySelectorAll('[data-reset]').forEach(button => button.addEventListener('click', () => {
  if (!draft) return; const field = button.dataset.reset; draft = changeDraft(draft, field, null); $(field).value = draft.values[field] ?? '';
  if (['price', 'mileage'].includes(field)) $(field).required = draft.values[field] !== null;
  renderFieldState(field); status('saveStatus', 'Tens alterações por guardar.');
}));
$('restorePhotos').addEventListener('click', () => { if (!draft) return; draft = changeDraft(draft, 'images', null); renderPhotos(); status('saveStatus', 'Tens alterações por guardar.'); });
$('photoUpload').addEventListener('change', uploadPhotos);
$('editForm').addEventListener('submit', event => { event.preventDefault(); void save(); });
$('backToList').addEventListener('click', () => showList());
$('search').addEventListener('input', renderList); $('visibility').addEventListener('change', renderList);
$('refreshList').addEventListener('click', async () => {
  if (hasChanges() && !confirm('Atualizar a lista vai descartar as alterações que ainda não guardaste. Queres continuar?')) return;
  try { await loadList(); } catch (error) { if (error.status === 401) expire(); else status('listStatus', errorText(error), 'error'); }
});
$('bulkWithdraw').addEventListener('click', () => { void changeBulkAvailability('withdraw'); });
$('bulkRestore').addEventListener('click', () => { void changeBulkAvailability('restore'); });
$('bulkDelete').addEventListener('click', () => { void deleteFromCatalogues(); });
$('deleteSync').addEventListener('click', () => { void deleteFromCatalogues(true); });
$('bulkClear').addEventListener('click', () => { bulkSelected.clear(); status('bulkStatus', ''); updateBulkControls(); });
$('withdrawSync').addEventListener('click', () => { void changeAvailability('withdraw'); });
$('restoreSync').addEventListener('click', () => { void changeAvailability('restore'); });
$('resetAll').addEventListener('click', () => { $('resetConfirmation').hidden = false; });
$('cancelReset').addEventListener('click', () => { $('resetConfirmation').hidden = true; });
$('confirmReset').addEventListener('click', () => { void save(true); });
$('retrySync').addEventListener('click', () => { if (!syncing && !busy) void startSync(); });
window.addEventListener('popstate', () => {
  if (busy || uploading || startingSync) {
    history.pushState(draft ? { id: draft.item.id } : {}, '', draft ? '/stock-editar.html?' + new URLSearchParams({ id: draft.item.id }) : '/stock-editar.html');
    return;
  }
  const id = new URL(location.href).searchParams.get('id');
  const accepted = validStockId(id) ? openVehicle(id, { push: false }) : showList({ push: false });
  if (accepted === false && draft) history.replaceState({ id: draft.item.id }, '', '/stock-editar.html?' + new URLSearchParams({ id: draft.item.id }));
});
window.addEventListener('beforeunload', event => { if (hasChanges() || uploading) { event.preventDefault(); event.returnValue = ''; } });
document.addEventListener('visibilitychange', () => { if (!document.hidden && authenticated) void readSync(); });
setInterval(() => {
  if (!authenticated || !syncing || document.hidden || polling) return;
  if (followUntil && Date.now() > followUntil) { syncing = false; updateSaveButton(); status('syncStatus', 'A confirmação demorou mais do que o previsto. Consulta o painel antes de repetir.'); $('retrySync').hidden = false; return; }
  void readSync();
}, 5000);
api('/api/admin-session').then(data => data.authenticated === true ? signedIn() : expire(data.configured === false ? 'O acesso privado ainda não está configurado.' : ''))
  .catch(() => expire('Não foi possível verificar a sessão. Entra com o teu código de gestão.'));
