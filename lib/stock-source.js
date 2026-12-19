import { fallbackPrimaryRows, samucarApprovalIdentity, validFallbackPrimary } from './samucar-stock-selection.js';
import { stockSelectionReview, applyStockSelection } from './stock-selection.js';
import { createHash } from 'node:crypto';
import { BlobError, get, head, put } from '@vercel/blob';
import { fetchInstagramFeed, parseInstagramFeed } from './instagram-publisher.js';
import { META_CATALOG_SOURCE_URLS, readStockInventories, readCompleteStockDetails, validateFeed } from './meta-catalog-source.js';
import { readInstagramBlob, instagramStorageConflict } from './instagram-storage.js';
import { STOCK_INVENTORIES } from './stock-inventories.js';
import { applyStockSourcePolicy, confirmedStockSourceGroups, normalizeConfirmedStockGroups, stockVehicleIdentifiers,
  STOCK_SOURCE_POLICY_VERSION, AUTHORIZED_RESTORED_IDS } from './stock-source-policy.js';
import { originalPhotoGallery, additionalStockPhotos, MAX_CATALOG_ADDITIONAL_PHOTOS } from './stock-photos.js';
import { createStockOwnerEdits, stockOwnerOrigins } from './stock-owner-edits.js';
import { advertisedTechnicalText } from './advertised-technical-data.js';

const ORIGIN = 'https://autovalorpt-assistente.vercel.app';
const ROOT = 'stock-source/v1/production';
const STATE_PATH = `${ROOT}/state.json`;
const COLUMNS = ['id', 'title', 'description', 'availability', 'condition', 'price', 'link', 'image_link', 'brand'];
const HASH = /^[a-f0-9]{64}$/;
const ID = /^ID[A-Za-z0-9]{5,30}$/;
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_FEED_BYTES = 2 * 1024 * 1024;
const fail = code => Object.assign(new Error(code), { code });
const hash = value => createHash('sha256').update(value).digest('hex');
const timestamp = value => new Date(value).toISOString();
const snapshotPath = fingerprint => `${ROOT}/snapshots/${fingerprint}.csv`;
const SOURCE_IDS = STOCK_INVENTORIES.map(source => source.id);
const DROP_MIN_AGE_MS = 10 * 60_000;
const DROP_MAX_AGE_MS = 24 * 60 * 60_000;
const membershipHash = raw => hash(JSON.stringify(raw.sources.map(source => [source.id, source.ids])));
const reason = error => /^(?:stock_|source_|feed_|catalog_)[a-z_]{1,65}$/.test(error?.code || '') ? error.code :
  ['AbortError', 'TimeoutError'].includes(error?.name) ? 'source_timeout' : 'stock_source_unavailable';

export function stockSnapshotUrl(fingerprint) {
  if (!HASH.test(fingerprint || '')) throw fail('stock_snapshot_invalid');
  return `${ORIGIN}/api/stock?integration=stock-feed&snapshot=${fingerprint}`;
}

export function stockFeedCsv(items) {
  // Preserve legacy snapshot bytes exactly. New snapshots append the optional
  // gallery column without changing the original nine field meanings.
  const columns = items.some(item => Object.hasOwn(item, 'additional_image_link')) ? [...COLUMNS, 'additional_image_link'] : COLUMNS;
  return [columns, ...items.map(item => columns.map(key => item[key] ?? ''))]
    .map(row => row.map(value => `"${String(value).replaceAll('"', '""')}"`).join(','))
    .join('\r\n') + '\r\n';
}

// This exact header is emitted only for a verified, intentionally empty selection.
export function parseCatalogStockCsv(csv) {
  return csv === stockFeedCsv([]) ? [] : parseInstagramFeed(csv);
}

export function stockFeedRow(item) {
  const mileage = String(item.mileage).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const technical = advertisedTechnicalText(item);
  return { id: item.id, title: `${item.title} | ${item.year} | ${mileage} km`,
    description: `${item.title}. ${item.fuel}. ${item.year}. ${mileage} km.${technical ? ` ${technical}` : ''}`,
    availability: 'in stock', condition: 'used', price: item.price, link: item.link,
    image_link: item.image, brand: item.brand,
    ...(item.photos ? { additional_image_link: item.photos.slice(1, MAX_CATALOG_ADDITIONAL_PHOTOS + 1).join(',') } : {}) };
}

function checkedGalleries(galleries, items) {
  const active = activeRows(items);
  if (!galleries || typeof galleries !== 'object' || Array.isArray(galleries) || Object.keys(galleries).length !== active.length)
    throw fail('stock_gallery_invalid');
  return Object.fromEntries(active.map(item => {
    const photos = originalPhotoGallery(galleries[item.id], item.image_link);
    if (!photos || JSON.stringify(photos) !== JSON.stringify(galleries[item.id]) ||
        JSON.stringify(photos.slice(1, MAX_CATALOG_ADDITIONAL_PHOTOS + 1)) !== JSON.stringify(additionalStockPhotos(item)))
      throw fail('stock_gallery_invalid');
    return [item.id, photos];
  }));
}

const galleryHash = galleries => hash(JSON.stringify(Object.entries(galleries).sort(([a], [b]) => a.localeCompare(b))));

function activeRows(items) { return items.filter(item => item.availability === 'in stock').sort((a, b) => a.id.localeCompare(b.id)); }

// Keep only explicit observations for currently selected Standvirtual IDs.
// The historical CSV is immutable and never carries an advert's free text.
function checkStandvirtualStates(states, active, checkedAt) {
  if (!states || typeof states !== 'object' || Array.isArray(states)) throw fail('stock_state_invalid');
  const ids = new Set(active.map(row => row.id));
  for (const [id, observation] of Object.entries(states)) {
    const since = observation?.since;
    if (!ID.test(id) || !ids.has(id) || !['available', 'reserved', 'sold'].includes(observation?.state) ||
        Object.keys(observation).length !== 2 || typeof since !== 'string' ||
        !Number.isFinite(Date.parse(since)) || timestamp(since) !== since || Date.parse(since) > Date.parse(checkedAt))
      throw fail('stock_state_invalid');
  }
}

function observedStates(current, previous, checkedAt) {
  const states = {};
  for (const { id } of current.items) {
    const state = current.states?.[id];
    if (state) states[id] = { state, since: previous?.[id]?.state === state ? previous[id].since : checkedAt };
  }
  checkStandvirtualStates(states, current.items, checkedAt);
  return Object.keys(states).length ? { standvirtualStates: states } : {};
}

function legacyProvenance(items) {
  const ids = activeRows(items).map(item => item.id);
  return { sources: [{ ...STOCK_INVENTORIES[0], count: ids.length, ids }],
    itemSources: Object.fromEntries(items.map(item => [item.id, ['samucar']])) };
}

function checkedProvenance(state, items) {
  if (!Array.isArray(state.sources) || state.sources.length !== STOCK_INVENTORIES.length ||
      !state.itemSources || typeof state.itemSources !== 'object' || Array.isArray(state.itemSources) ||
      Object.keys(state.itemSources).length !== items.length) throw fail('stock_state_invalid');
  const byId = new Map(items.map(item => [item.id, item]));
  for (const [id, sources] of Object.entries(state.itemSources)) {
    if (!byId.has(id) || !Array.isArray(sources) || !sources.length || new Set(sources).size !== sources.length ||
        sources.some(source => !SOURCE_IDS.includes(source))) throw fail('stock_state_invalid');
  }
  const active = new Set();
  const sources = STOCK_INVENTORIES.map((definition, index) => {
    const source = state.sources[index];
    if (!source || source.id !== definition.id || source.name !== definition.name || source.url !== definition.url ||
        !Array.isArray(source.ids) || !Number.isSafeInteger(source.count) || source.count < (state.selection ? 0 : 1) || source.count > 2000 ||
        source.count !== source.ids.length || new Set(source.ids).size !== source.ids.length) throw fail('stock_state_invalid');
    for (const id of source.ids) {
      if (byId.get(id)?.availability !== 'in stock' || !state.itemSources[id]?.includes(source.id)) throw fail('stock_state_invalid');
      active.add(id);
    }
    return { ...definition, count: source.count, ids: [...source.ids].sort((a, b) => a.localeCompare(b)) };
  });
  if (active.size !== activeRows(items).length) throw fail('stock_state_invalid');
  return { sources, itemSources: Object.fromEntries(items.map(item =>
    [item.id, SOURCE_IDS.filter(id => state.itemSources[item.id].includes(id))])) };
}

function suspiciousDrop(current, historical, previous, state) {
  const priorSources = state?.sources || legacyProvenance(historical).sources;
  // A v1 state and the original Sheet describe Samucar only. Check that source
  // before adding AutoValorPT, whose new cars must not conceal a Samucar outage.
  for (const source of current.sources) {
    let prior = state?.selection?.sourceCounts[source.id] ?? priorSources.find(value => value.id === source.id)?.count ?? 0;
    if ((!state || state.version === 1) && source.id === 'samucar') prior = Math.max(prior, previous);
    if (source.count * 2 < prior) return Object.assign(fail('source_suspicious_drop'), { sourceId: source.id });
  }
  const confirmed = state?.selection?.confirmedDrop;
  const priorCount = confirmed?.signature === membershipHash(current) && previous <= confirmed.previousCount ? 0 : previous;
  return current.count * 2 < Math.max(priorCount, activeRows(historical).length) ? fail('source_suspicious_drop') : null;
}

function mergedProvenance(previous, current, items) {
  const itemSources = Object.fromEntries(items.map(item => [item.id, new Set(previous[item.id] || [])]));
  for (const source of current.sources) for (const id of source.ids) itemSources[id].add(source.id);
  return Object.fromEntries(items.map(item => [item.id, SOURCE_IDS.filter(id => itemSources[item.id].has(id))]));
}

function mergeStockHistory(historical, liveItems) {
  const live = new Map(liveItems.map(item => [item.id, item]));
  const priorIds = new Set(historical.map(item => item.id));
  return [
    ...historical.map(item => live.get(item.id) || { ...item, availability: 'out of stock' }),
    ...liveItems.filter(item => !priorIds.has(item.id))
  ];
}

// Identity evidence stays private. A change to it must also invalidate a social
// read, even when price/title/photo URLs have not changed.
const rawFingerprint = inventory => hash(JSON.stringify([STOCK_SOURCE_POLICY_VERSION, inventory.sources,
  inventory.items.map(item => [stockFeedRow(item), stockVehicleIdentifiers(item)])]));

function sourcePolicy(inventory, selectedIds, ignoredIds, selection) {
  return applyStockSourcePolicy(inventory, selectedIds, ignoredIds, {
    confirmedGroups: selection?.sourcePolicyGroups || [],
    restoreAuthorizedIds: selection?.sourcePolicyVersion === STOCK_SOURCE_POLICY_VERSION ? [] : AUTHORIZED_RESTORED_IDS,
  });
}

function socialPolicy(inventory, confirmedGroups) {
  // Catalogue exclusions do not exclude unrelated vehicles from the editorial
  // stock. Only confirmed aliases lose to the preferred account in both flows.
  return applyStockSourcePolicy(inventory, inventory.items.map(item => item.id), [], { confirmedGroups });
}

function checkedItems(items) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 2000) throw fail('stock_state_invalid');
  if (items.some(item => !item || typeof item !== 'object' || COLUMNS.some(key => typeof item[key] !== 'string'))) throw fail('stock_state_invalid');
  validateFeed(items, 'stock');
  // Round-trip through the existing strict CSV parser as well as the stricter
  // catalogue validation: inherited historical rows receive the same scrutiny.
  const parsed = parseInstagramFeed(stockFeedCsv(items));
  validateFeed(parsed, 'stock');
  return parsed;
}

function expectedCount(input) {
  const count = input.previousExpectedCount;
  const ids = input.previousExpectedIds;
  if (count !== undefined && count !== null && (!Number.isSafeInteger(count) || count < 0 || count > 2000)) throw fail('source_invalid_previous_count');
  if (ids !== undefined && ids !== null && (!Array.isArray(ids) || ids.length > 2000 || ids.some(id => !ID.test(id)) || new Set(ids).size !== ids.length)) throw fail('source_invalid_previous_count');
  if (count != null && ids != null && count !== ids.length) throw fail('source_invalid_previous_count');
  return count ?? ids?.length ?? 0;
}

export function createStockSource(options = {}) {
  const env = options.env || process.env;
  const storage = options.storage || { get, head, put };
  const fetchImpl = options.fetchImpl || fetch;
  const now = options.now || Date.now;
  const ownerEdits = options.ownerEdits || createStockOwnerEdits(options);
  const production = () => { if (env.VERCEL_ENV !== 'production') throw fail('stock_production_required'); };
  const storageOptions = { access: 'private', addRandomSuffix: false, cacheControlMaxAge: 60 };

  async function readText(path, maximum) {
    const blob = await readInstagramBlob(storage, path);
    if (!blob) return null;
    if (blob.statusCode !== 200 || !blob.blob?.etag || !blob.stream) throw fail('stock_state_unavailable');
    const reader = blob.stream.getReader(); const chunks = []; let bytes = 0;
    try {
      while (true) {
        const chunk = await reader.read(); if (chunk.done) break;
        bytes += chunk.value.length;
        if (bytes > maximum) throw fail('stock_state_invalid');
        chunks.push(chunk.value);
      }
    } finally { await reader.cancel().catch(() => {}); }
    const content = Buffer.concat(chunks); let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(content); }
    catch { throw fail('stock_state_invalid'); }
    return { text, etag: blob.blob.etag, byteHash: hash(content) };
  }

  async function read() {
    const stored = await readText(STATE_PATH, MAX_BYTES);
    if (!stored) return null;
    let state;
    try { state = JSON.parse(stored.text); } catch { throw fail('stock_state_invalid'); }
    if (!state || typeof state !== 'object' || Array.isArray(state) || ![1, 2, 3].includes(state.version) ||
        (state.version === 1 && state.inventoryUrl !== META_CATALOG_SOURCE_URLS.inventory) ||
        state.seedUrl !== META_CATALOG_SOURCE_URLS.stock || !HASH.test(state.feedHash || '') ||
        !Number.isFinite(Date.parse(state.checkedAt)) || !Number.isFinite(Date.parse(state.initializedAt))) throw fail('stock_state_invalid');
    const items = checkedItems(state.items);
    const active = activeRows(items);
    if (state.standvirtualStates !== undefined) {
      if (state.version !== 3) throw fail('stock_state_invalid');
      checkStandvirtualStates(state.standvirtualStates, active, state.checkedAt);
    }
    if (state.selection !== undefined) {
      const selection = state.selection;
      if (state.version !== 3 || !selection || !Array.isArray(selection.ignoredIds) ||
          selection.ignoredIds.length > 2000 || new Set(selection.ignoredIds).size !== selection.ignoredIds.length ||
          selection.ignoredIds.some(id => !ID.test(id)) || !selection.sourceCounts ||
          SOURCE_IDS.some(id => !Number.isSafeInteger(selection.sourceCounts[id]) ||
            selection.sourceCounts[id] < 0 || selection.sourceCounts[id] > 2000 ||
            selection.sourceCounts[id] < (state.sources?.find(source => source.id === id)?.count ?? 0)) ||
          !HASH.test(selection.rawRevision || '') || !Array.isArray(selection.socialItems) ||
          active.some(item => selection.ignoredIds.includes(item.id))) throw fail('stock_state_invalid');
      if (selection.confirmedDrop !== undefined && (!HASH.test(selection.confirmedDrop?.signature || '') ||
          !Number.isSafeInteger(selection.confirmedDrop.previousCount) || selection.confirmedDrop.previousCount < 0 ||
          selection.confirmedDrop.previousCount > 2000)) throw fail('stock_state_invalid');
      if (selection.fallbackPrimary !== undefined &&
          !validFallbackPrimary(selection.fallbackPrimary, selection.sourceCounts)) throw fail('stock_state_invalid');
      if (selection.sourcePolicyVersion !== undefined) {
        if (selection.sourcePolicyVersion !== STOCK_SOURCE_POLICY_VERSION ||
            !Number.isFinite(Date.parse(selection.sourcePolicyAppliedAt)) || !Array.isArray(selection.sourcePolicyGroups))
          throw fail('stock_state_invalid');
        const groups = normalizeConfirmedStockGroups(selection.sourcePolicyGroups);
        if (JSON.stringify(groups) !== JSON.stringify(selection.sourcePolicyGroups)) throw fail('stock_state_invalid');
      } else if (selection.sourcePolicyAppliedAt !== undefined || selection.sourcePolicyGroups !== undefined) throw fail('stock_state_invalid');
    }
    if (state.selection?.socialItems.length) checkedItems([...items, ...state.selection.socialItems]);
    if ((!state.selection && !active.length) || state.sourceCount !== active.length || hash(stockFeedCsv(active)) !== state.feedHash) throw fail('stock_state_invalid');
    const provenance = state.version === 1 ? legacyProvenance(items) : checkedProvenance(state, items);
    let galleries;
    if (state.version === 3) {
      galleries = checkedGalleries(state.galleries, items);
      if (!HASH.test(state.galleryRevision || '') || galleryHash(galleries) !== state.galleryRevision) throw fail('stock_gallery_invalid');
    }
    return { state: { ...state, ...provenance, items, ...(galleries ? { galleries } : {}) }, etag: stored.etag };
  }

  function inventory() {
    return readStockInventories({ fetchImpl, now, timeoutMs: 15000, maxInventoryBytes: MAX_BYTES,
      withPhotoGallery: true, withSelectionIdentity: true, allowVerifiedEmpty: true });
  }

  async function selectedInventory(raw, ids) {
    const allowed = new Set(ids);
    const vehicles = raw.items.filter(item => allowed.has(item.id));
    const sources = raw.sources.map(source => {
      const selected = source.ids.filter(id => allowed.has(id));
      return { ...source, ids: selected, count: selected.length };
    });
    const { galleries, technicalData, states } = await readCompleteStockDetails({ items: vehicles, sources }, { fetchImpl, timeoutMs: 15000, maxInventoryBytes: MAX_BYTES });
    const items = vehicles.length ? checkedItems(vehicles.map(item => stockFeedRow({ ...item, ...technicalData[item.id], photos: galleries[item.id] }))) : [];
    return { count: items.length, items, sources, states, galleries: checkedGalleries(galleries, items) };
  }

  async function seed() {
    // Only the first sync uses the pre-existing public historical sheet. A
    // missing/invalid seed is never replaced with an empty publication baseline.
    const initial = META_CATALOG_SOURCE_URLS.stock;
    const seedFetch = async (url, init) => {
      if (url !== initial) throw fail('feed_redirect_not_allowed');
      let target = initial;
      for (let redirects = 0; redirects <= 4; redirects++) {
        const response = await fetchImpl(target, { ...init, method: 'GET', cache: 'no-store', redirect: 'manual' });
        if (response.url && response.url !== target) {
          await response.body?.cancel().catch(() => {}); throw fail('feed_redirect_not_allowed');
        }
        if (![301, 302, 303, 307, 308].includes(response.status)) return response;
        const location = response.headers.get('location');
        await response.body?.cancel().catch(() => {});
        let next;
        try { next = new URL(location || '', target); } catch { throw fail('feed_redirect_not_allowed'); }
        if (!location || next.protocol !== 'https:' || next.username || next.password || next.port || next.hash ||
            !(next.href === initial || /^doc-[a-z0-9-]+-sheets\.googleusercontent\.com$/.test(next.hostname) && next.pathname.startsWith('/export/'))) throw fail('feed_redirect_not_allowed');
        target = next.href;
      }
      throw fail('feed_redirect_limit');
    };
    return checkedItems(await fetchInstagramFeed(initial, seedFetch, 25000));
  }

  function summary(state) {
    const items = activeRows(state.items);
    return { valid: true, status: 'source_matches', sourceCount: items.length, expectedCount: items.length,
      checkedAt: state.checkedAt, feedHash: state.feedHash, feedUrl: stockSnapshotUrl(state.feedHash),
      snapshotUrl: stockSnapshotUrl(state.feedHash), items, sources: state.sources,
      sourceOrigins: stockOwnerOrigins(state.sources),
      ...(state.standvirtualStates ? { standvirtualStates: state.standvirtualStates } : {}),
      ...(state.selection?.fallbackPrimary ? {fallbackPrimary:state.selection.fallbackPrimary} : {}),
      ...(state.galleries ? { galleries: state.galleries } : {}),
      ...(state.selection && !items.length ? { selectionEmpty: true } : {}),
      outOfStockIds: state.items.filter(item => item.availability === 'out of stock').map(item => item.id).sort() };
  }

  async function feed(fingerprint) {
    production();
    let checkedAt; let galleries; let galleryRevision; let sourceOrigins; let fallbackPrimary; let standvirtualStates;
    // The stable catalogue URL resolves only the last committed snapshot.
    // It never refreshes inventory or mutates state on a public GET.
    if (fingerprint === 'latest') {
      const record = await read();
      if (!record) throw fail('stock_not_synchronized');
      fingerprint = record.state.feedHash;
      checkedAt = record.state.checkedAt;
      sourceOrigins = stockOwnerOrigins(record.state.sources);
      fallbackPrimary = record.state.selection?.fallbackPrimary;
      standvirtualStates = record.state.standvirtualStates;
      if (record.state.version === 3) {
        galleries = record.state.galleries;
        galleryRevision = record.state.galleryRevision;
      }
    }
    if (!HASH.test(fingerprint || '')) throw fail('stock_snapshot_invalid');
    const stored = await readText(snapshotPath(fingerprint), MAX_FEED_BYTES);
    if (!stored) throw fail('stock_snapshot_not_found');
    if (stored.byteHash !== fingerprint || hash(stored.text) !== fingerprint) throw fail('stock_snapshot_invalid');
    const items = parseCatalogStockCsv(stored.text); validateFeed(items, 'catalog');
    return { csv: stored.text, fingerprint, count: items.length, contentType: 'text/csv; charset=utf-8',
      ...(standvirtualStates ? { standvirtualStates } : {}),
      ...(checkedAt ? { checkedAt, sourceOrigins } : {}), ...(fallbackPrimary ? { fallbackPrimary } : {}), ...(galleries ? { galleries, galleryRevision } : {}) };
  }

  async function matchingSnapshot(csv, fingerprint) {
    try {
      if ((await feed(fingerprint)).csv !== csv) throw fail('stock_snapshot_invalid');
      return true;
    } catch (error) {
      // Only a confirmed absence permits creation. Failed, stale or corrupt
      // reads must never authorize a write over an existing immutable object.
      if (error?.code === 'stock_snapshot_not_found') return false;
      throw error;
    }
  }

  async function saveSnapshot(csv, fingerprint) {
    if (await matchingSnapshot(csv, fingerprint)) return;
    try {
      await storage.put(snapshotPath(fingerprint), csv, { ...storageOptions, allowOverwrite: false,
        contentType: 'text/csv; charset=utf-8', abortSignal: AbortSignal.timeout(8000) });
    } catch (error) {
      // SDK 2.6.1 can return a plain BlobError for a duplicate PUT, without a
      // conflict status/name. It is not proof that the snapshot exists: accept
      // that race only after an independent, byte-verified read of the same CSV.
      if (!instagramStorageConflict(error) && error?.constructor !== BlobError) throw error;
      if (!await matchingSnapshot(csv, fingerprint)) throw error;
    }
  }

  async function writeState(state, record) {
    const body = JSON.stringify(state);
    if (Buffer.byteLength(body) > MAX_BYTES) throw fail('stock_state_too_large');
    try {
      const saved = await storage.put(STATE_PATH, body, { ...storageOptions,
        allowOverwrite: Boolean(record), ...(record ? { ifMatch: record.etag } : {}),
        contentType: 'application/json', abortSignal: AbortSignal.timeout(8000) });
      if (!saved.etag) throw fail('stock_state_unavailable');
    } catch (error) {
      if (instagramStorageConflict(error)) throw fail('source_sync_conflict');
      throw error;
    }
  }

  // Both Standvirtual accounts can genuinely sell out. Require a still-approved,
  // owner-visible vehicle also present in a fresh, complete secondary inventory.
  async function hasSecondaryStock(primary) {
    const { createSamucarStockCache } = await import('./samucar-stock-cache.js');
    const { readSamucarStock } = await import('./samucar-stock.js');
    const cache = options.samucar || createSamucarStockCache(options);
    const [saved, live] = await Promise.all([
      cache.latest({ fallbackPrimary: primary }), readSamucarStock({ fetchImpl, now }),
    ]);
    const identities = new Set(live.map(samucarApprovalIdentity));
    const remaining = (saved?.items || []).filter(car => identities.has(samucarApprovalIdentity(car)));
    return (await ownerEdits.project(remaining)).items.length > 0;
  }

  async function discovery(previous, canConfirm = false) {
    production();
    const record = await read();
    const [raw, historical] = await Promise.all([inventory(), record ? record.state.items : seed()]);
    const problem = suspiciousDrop(raw, historical, previous, record?.state);
    const signature = membershipHash(raw);
    let confirmedDrop = record?.state.selection?.confirmedDrop;
    if (confirmedDrop?.signature !== signature) confirmedDrop = undefined;
    if (!raw.count && !record) throw fail('source_empty_inventory');
    if (problem) {
      if (!canConfirm || !record || !raw.dealersVerified) throw problem;
      const pending = record.state.pendingDrop;
      const age = now() - Date.parse(pending?.observedAt);
      if (pending?.signature !== signature || !Number.isFinite(age) || age < 0 || age > DROP_MAX_AGE_MS) {
        // CAS binds the proof to the checked snapshot. Concurrent readers cannot
        // acknowledge their own first read; a successful normal sync clears it.
        await writeState({ ...record.state, pendingDrop: { signature, observedAt: timestamp(now()) } }, record);
        throw problem;
      }
      if (age < DROP_MIN_AGE_MS) throw problem;
      const priorCounts = Object.values(record.state.selection?.sourceCounts || {});
      confirmedDrop = { signature, previousCount: Math.max(previous, historical.filter(row => row.availability === 'in stock').length,
        Math.min(2000, priorCounts.reduce((sum, count) => sum + count, 0))) };
    }
    const existing = activeRows(historical).map(item => item.id);
    const ignored = record?.state.selection?.ignoredIds || [];
    return { record, raw, historical, existing, ignored, confirmedDrop };
  }

  async function review() {
    const { record, raw, existing, ignored } = await discovery(0);
    return stockSelectionReview(raw, existing, ignored, { confirmedGroups: record?.state.selection?.sourcePolicyGroups || [] });
  }

  async function synchronize(input, decision) {
    const checkedAt = timestamp(now());
    try {
      const { record, raw, historical, existing, ignored, confirmedDrop } = await discovery(expectedCount(input), decision === undefined);
      const options={confirmedGroups:record?.state.selection?.sourcePolicyGroups || []};
      let choice={selectedIds:[],ignoredIds:[]};
      if(decision!==undefined){
        choice=applyStockSelection(stockSelectionReview(raw,existing,ignored,options),decision);
      }else if(input?.includeNewStock && !input.fullImport){
        const review=stockSelectionReview(raw,existing,ignored,options);
        const defaults=new Set(review.defaultIds);
        const omitted=new Set(ignored);
        for(const group of confirmedStockSourceGroups(raw,options).groups){
          if(group.ids.some(id=>omitted.has(id)))for(const id of group.ids)defaults.delete(id);
        }
        const available=new Set(raw.items.filter(row=>row.availability!=='out of stock' &&
          !/\breservad[oa]\b/i.test(row.title)).map(row=>row.id));
        choice.selectedIds=review.pending.filter(row=>defaults.has(row.id)&&available.has(row.id)&&
          row.fuelPriority<2&&!row.possibleDuplicateIds.length).map(row=>row.id);
      }
      // An explicit full synchronization starts from the complete live inventory,
      // not the old selection. The verified source policy still resolves exact duplicates.
      const fullImport = input?.fullImport === true;
      const selected = sourcePolicy(raw, fullImport ? raw.items.map(item => item.id) : [...new Set([...existing, ...choice.selectedIds])],
        fullImport ? [] : [...new Set([...ignored, ...choice.ignoredIds])], record?.state.selection);
      const current = await selectedInventory(raw, selected.selectedIds);
      if (!raw.count || confirmedDrop && record?.state.pendingDrop) {
        const { catalogueCandidates } = await import('./catalogue-app-feed.js');
        const remaining = await ownerEdits.project(catalogueCandidates(current.items, [], current.galleries),
          { sourceOrigins: stockOwnerOrigins(current.sources) });
        if (!remaining.items.length && !await hasSecondaryStock(fallbackPrimaryRows(raw))) throw fail('source_empty_inventory');
      }
      const liveIds = new Set(raw.items.map(item => item.id));
      const ignoredIds = selected.ignoredIds.filter(id => liveIds.has(id)).sort();
      const items = checkedItems(mergeStockHistory(historical, current.items));
      // Social routines keep their existing, complete stock history outside the catalogue.
      // Full galleries for an unselected car are needed only when a social routine reads it.
      const catalogIds = new Set(items.map(item => item.id));
      const socialIds = new Set(socialPolicy(raw, selected.confirmedGroups).selectedIds);
      const otherRows = raw.items.filter(item => socialIds.has(item.id) && !catalogIds.has(item.id)).map(stockFeedRow);
      const socialItems = mergeStockHistory(record?.state.selection?.socialItems || [], otherRows)
        .filter(item => !catalogIds.has(item.id));
      if (socialItems.length) checkedItems([...items, ...socialItems]);
      const csv = stockFeedCsv(activeRows(items)); const fingerprint = hash(csv);
      const provenance = record?.state.itemSources || legacyProvenance(historical).itemSources;
      const state = { version: 3, seedUrl: META_CATALOG_SOURCE_URLS.stock, sources: current.sources,
        ...observedStates(current, record?.state.standvirtualStates, checkedAt),
        itemSources: mergedProvenance(provenance, current, items),
        selection: { ignoredIds, socialItems, rawRevision: rawFingerprint(raw), fallbackPrimary: fallbackPrimaryRows(raw),
          ...(confirmedDrop ? { confirmedDrop } : {}),
          sourcePolicyVersion: STOCK_SOURCE_POLICY_VERSION,
          sourcePolicyAppliedAt: record?.state.selection?.sourcePolicyAppliedAt || checkedAt,
          sourcePolicyGroups: selected.confirmedGroups,
          sourceCounts: Object.fromEntries(raw.sources.map(source => [source.id, source.count])) },
        galleries: current.galleries, galleryRevision: galleryHash(current.galleries),
        initializedAt: record?.state.initializedAt || checkedAt, checkedAt, sourceCount: current.count, feedHash: fingerprint, items };
      checkedProvenance(state, items);
      // The complete gallery is larger than the Meta CSV. Refuse an unreadable
      // state before either write, preserving the last usable catalogue.
      const serializedState = JSON.stringify(state);
      if (Buffer.byteLength(serializedState) > MAX_BYTES) throw fail('stock_state_too_large');
      await saveSnapshot(csv, fingerprint);
      await writeState(state, record);
      // Private corrections are deliberately outside the immutable raw CSV.
      // Remove bindings for withdrawn/replaced source identities only after a
      // complete source commit; a later advert must not inherit stale edits.
      const { catalogueVehicles } = await import('./catalogue-app-feed.js');
      await ownerEdits.reconcile(catalogueVehicles(current.items, [], current.galleries), {
        namespace: 'ID', sourceOrigins: stockOwnerOrigins(current.sources),
        isCurrent: async () => {
          const latest = (await read())?.state;
          return latest?.feedHash === fingerprint && latest.galleryRevision === state.galleryRevision &&
            JSON.stringify(latest.sources) === JSON.stringify(state.sources);
        },
      });
      return { ...summary(state), status: 'source_synced' };
    } catch (error) { return { valid: false, status: 'source_waiting', reason: reason(error), checkedAt,
      ...(SOURCE_IDS.includes(error?.sourceId) ? { sourceId: error.sourceId } : {}) }; }
  }

  const sync = (input = {}) => synchronize(input);
  const decide = decision => synchronize({}, decision ?? null);

  async function inspected(input = {}, social = false) {
    production(); const previous = expectedCount(input);
    const record = await read();
    if (!record) throw fail('stock_not_synchronized');
    const raw = await inventory();
    const problem = suspiciousDrop(raw, record.state.items, previous, record.state);
    if (problem) throw problem;
    if (!raw.count && !await hasSecondaryStock([])) throw fail('source_empty_inventory');
    const selected = sourcePolicy(raw, activeRows(record.state.items).map(item => item.id),
      record.state.selection?.ignoredIds || [], record.state.selection);
    const current = await selectedInventory(raw, selected.selectedIds);
    const fingerprint = hash(stockFeedCsv(activeRows(current.items)));
    if (fingerprint !== record.state.feedHash || record.state.version !== 3 || galleryHash(current.galleries) !== record.state.galleryRevision ||
        current.items.some(({ id }) => current.states?.[id] !== record.state.standvirtualStates?.[id]?.state) ||
        JSON.stringify(current.sources) !== JSON.stringify(record.state.sources)) throw fail('stock_source_changed');
    await feed(fingerprint);
    if (social && record.state.selection) {
      if (record.state.selection.rawRevision !== rawFingerprint(raw)) throw fail('stock_source_changed');
      const catalogIds = new Set(current.items.map(item => item.id));
      const socialIds = new Set(socialPolicy(raw, selected.confirmedGroups).selectedIds);
      const unselected = raw.items.filter(item => socialIds.has(item.id) && !catalogIds.has(item.id));
      const remaining = await selectedInventory(raw, unselected.map(item => item.id));
      const history = [...record.state.items, ...record.state.selection.socialItems];
      return { ...record.state, items: checkedItems(mergeStockHistory(history, [...current.items, ...remaining.items])) };
    }
    if (social && raw.count !== current.count) throw fail('stock_source_changed');
    return { ...record.state, checkedAt: timestamp(now()) };
  }

  async function audit(input = {}) {
    try { return summary(await inspected(input)); }
    catch (error) { return { valid: false, status: 'source_waiting', reason: reason(error), checkedAt: timestamp(now()),
      ...(SOURCE_IDS.includes(error?.sourceId) ? { sourceId: error.sourceId } : {}) }; }
  }

  async function loadFeed() {
    const state = await inspected({}, true);
    const { catalogueVehicles } = await import('./catalogue-app-feed.js');
    const projected = await ownerEdits.project(catalogueVehicles(activeRows(state.items), [], state.galleries), {
      sourceOrigins: stockOwnerOrigins(state.sources),
    });
    const edited = new Map(projected.items.filter(item => item.ownerEdits).map(item => [item.id, item]));
    const hidden = new Set(projected.ownerHidden.map(item => item.id));
    return state.items.map(row => {
      if (hidden.has(row.id)) return { ...row, availability: 'out of stock' };
      const vehicle = edited.get(row.id);
      if (!vehicle) return row;
      const next = stockFeedRow({ ...vehicle, link: vehicle.url, price: `${vehicle.price.toFixed(2)} EUR`, photos: vehicle.images });
      if (vehicle.description) next.description = vehicle.description;
      return next;
    });
  }

  async function fallbackPrimary() {
    production();
    return (await read())?.state.selection?.fallbackPrimary ?? null;
  }

  async function reviewFallbackPrimary() {
    const { raw } = await discovery(0);
    return fallbackPrimaryRows(raw);
  }

  return { sync, decide, review, audit, loadFeed, feed, fallbackPrimary, reviewFallbackPrimary };
}
