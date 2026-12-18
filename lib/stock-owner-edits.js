import { catalogueGroups, confirmedCataloguePair, confirmedGroupWithdrawn, reviewedIdentity, stockOwnerIdentity } from './catalogue-duplicates.js';
import { createHash } from 'node:crypto';
import { BlobError, get, head, put } from '@vercel/blob';
import { readInstagramBlob, instagramStorageConflict } from './instagram-storage.js';
import { STOCK_EDIT_ID as ID, STOCK_EDIT_HASH as HASH, stockEditPhotoUrl } from './stock-edit-photo-url.js';
import { normalizeStockTitle } from '../stock-edit-title.js';

export const STOCK_OWNER_EDITS_PATH = 'stock-owner-edits/v1/production/state.json';
export const MAX_STOCK_EDIT_UPLOAD_BYTES = 3 * 1024 * 1024;
const MAX_STATE_BYTES = 4 * 1024 * 1024;
const MAX_PIXELS = 20_000_000;
const FIELDS = ['title', 'price', 'mileage', 'description', 'availability', 'images'];
const ORIGINS = ['autovalorpt-standvirtual', 'samucar-standvirtual', 'samucar-website'];
const failure = code => Object.assign(new Error(code), { code });
const hash = value => createHash('sha256').update(value).digest('hex');
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const time = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const emptyState = () => ({ version: 1, updatedAt: null, entries: {} });
const assetPath = (id, identityDigest, photo) => `stock-owner-edits/v1/production/images/${id}/${identityDigest}/${photo}.webp`;

export { stockOwnerIdentity };

export function stockOwnerOrigins(sources = []) {
  const result = {};
  for (const source of sources) for (const id of source.ids || [])
    (result[id] ||= []).push(source.id);
  return result;
}

function originFor(vehicle, context) {
  if (vehicle.id.startsWith('SAM')) return 'samucar-website';
  const origins = context.sourceOrigins?.[vehicle.id] || [];
  if (origins.includes('autovalorpt')) return 'autovalorpt-standvirtual';
  if (origins.includes('samucar')) return 'samucar-standvirtual';
  return null;
}

function matchingEntry(state, vehicle, context) {
  const entry = state.entries[vehicle.id];
  return entry && entry.origin === originFor(vehicle, context) && entry.identityDigest === stockOwnerIdentity(vehicle) ? entry : null;
}

function description(value) {
  if (typeof value !== 'string' || value.length > 4000 || /[\u0000-\u0009\u000b-\u001f\u007f<>]/.test(value.replace(/\r\n/g, '\n')))
    throw failure('stock_edit_invalid');
  return value.replace(/\r\n/g, '\n').normalize('NFC').trim();
}

function validateFields(fields, nullable = false) {
  if (!record(fields) || Object.keys(fields).some(key => !FIELDS.includes(key))) throw failure('stock_edit_invalid');
  const result = {};
  for (const key of FIELDS) {
    if (!Object.hasOwn(fields, key)) continue;
    const value = fields[key];
    if (value === null && nullable) { result[key] = null; continue; }
    if (key === 'title') {
      result.title = normalizeStockTitle(value);
      if (!result.title) throw failure('stock_edit_invalid');
    } else if (key === 'price') {
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 9_999_999.99 ||
          Math.abs(value * 100 - Math.round(value * 100)) > 1e-6) throw failure('stock_edit_invalid');
      result[key] = Math.round(value * 100) / 100;
    } else if (key === 'mileage') {
      if (!Number.isSafeInteger(value) || value < 0 || value > 3_000_000) throw failure('stock_edit_invalid');
      result[key] = value;
    } else if (key === 'description') result[key] = description(value);
    else if (key === 'availability') {
      if (!['available', 'hidden'].includes(value)) throw failure('stock_edit_invalid');
      result[key] = value;
    } else {
      if (!Array.isArray(value) || !value.length || value.length > 100 || new Set(value).size !== value.length ||
          value.some(url => typeof url !== 'string' || !url || url.length > 4096)) throw failure('stock_edit_invalid');
      result[key] = [...value];
    }
  }
  return result;
}

function checkedState(value) {
  if (!record(value) || value.version !== 1 || !time(value.updatedAt) || !record(value.entries) || Object.keys(value.entries).length > 2000)
    throw failure('stock_edit_state_invalid');
  if (value.hiddenPairs !== undefined && (!Array.isArray(value.hiddenPairs) || value.hiddenPairs.length > 2000 ||
      value.hiddenPairs.some(id => !reviewedIdentity(id)) || new Set(value.hiddenPairs).size !== value.hiddenPairs.length))
    throw failure('stock_edit_state_invalid');
  // Local catalogue removals persist until an explicit full import.
  // Ordinary refreshes must not undo the operator's current clean-up.
  if (value.excludedIds !== undefined && (!Array.isArray(value.excludedIds) || value.excludedIds.length > 10000 ||
      value.excludedIds.some(id => typeof id !== 'string' || !ID.test(id)) ||
      new Set(value.excludedIds).size !== value.excludedIds.length))
    throw failure('stock_edit_state_invalid');
  for (const [id, entry] of Object.entries(value.entries)) {
    if (!ID.test(id) || !record(entry) || !HASH.test(entry.identityDigest || '') || !ORIGINS.includes(entry.origin) ||
        !time(entry.updatedAt) || !Array.isArray(entry.uploads) || entry.uploads.length > 100 ||
        new Set(entry.uploads.map(upload => upload?.photo)).size !== entry.uploads.length) throw failure('stock_edit_state_invalid');
    validateFields(entry.overrides);
    for (const upload of entry.uploads) {
      if (!record(upload) || !HASH.test(upload.photo || '') || upload.mime !== 'image/webp' ||
          !Number.isSafeInteger(upload.bytes) || upload.bytes < 1 || upload.bytes > MAX_STOCK_EDIT_UPLOAD_BYTES ||
          !Number.isSafeInteger(upload.width) || !Number.isSafeInteger(upload.height) ||
          upload.width < 1 || upload.height < 1 || upload.width > 1920 || upload.height > 1920)
        throw failure('stock_edit_state_invalid');
    }
  }
  return value;
}

function sourceDescription(vehicle) {
  const distance = String(vehicle.mileage).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${vehicle.title}. ${vehicle.fuel}. ${vehicle.year}. ${distance} km.`;
}

function availableImages(vehicle, entry) {
  return new Set([...(vehicle.images || [vehicle.image]), ...(entry?.uploads || []).map(upload => stockEditPhotoUrl(vehicle.id, upload.photo))]);
}

function effectiveFields(vehicle, entry) {
  if (!entry) return {};
  const fields = { ...entry.overrides };
  if (fields.images) {
    const allowed = availableImages(vehicle, entry);
    const images = fields.images.filter(url => allowed.has(url));
    // A provider can replace its gallery. Expired originals cannot be served
    // again; if none remain, the current source gallery is the safe fallback.
    if (images.length) fields.images = images;
    else delete fields.images;
  }
  return fields;
}

function effectiveVehicle(vehicle, fields, version = 3) {
  const result = { ...vehicle };
  if (Object.hasOwn(fields, 'title')) result.title = fields.title;
  if (Object.hasOwn(fields, 'price')) result.price = fields.price;
  if (Object.hasOwn(fields, 'mileage')) result.mileage = fields.mileage;
  if (version >= 3 && Object.hasOwn(fields, 'description')) result.description = fields.description;
  if (version >= 3 && fields.images) { result.images = [...fields.images]; result.image = fields.images[0]; }
  return result;
}

function reviewRevision(state, vehicles, context) {
  // An edit may not silently overwrite another tab or an intervening import.
  // Public fingerprints contain no private state or identifiers.
  return hash(JSON.stringify(['stock-edit-review-1', state, vehicles.map(vehicle =>
    [vehicle, originFor(vehicle, context)])]));
}

function groupExcluded(state, group) {
  const excluded = state.excludedIds || [];
  return group.some(member => excluded.includes(member.id));
}

function groupHidden(state, group, context) {
  const pair = confirmedCataloguePair(group[0]);
  return Boolean(pair && state.hiddenPairs?.includes(pair[0])) ||
    group.some(member => matchingEntry(state, member, context)?.overrides.availability === 'hidden');
}

function projectState(state, vehicles, context = {}) {
  const version = context.version ?? 3;
  const items = []; const ownerHidden = []; const stockAliases = []; const applied = [];
  const groups = catalogueGroups(vehicles);
  if (groups.length > 2000) throw failure('stock_edit_invalid');
  for (const group of groups) {
    const vehicle = group[0];
    if (groupExcluded(state, group) || groupHidden(state, group, context)) {
      // A hidden car cannot return under a second, still-active supplier ID.
      for (const member of group) {
        ownerHidden.push({ id: member.id, identityDigest: stockOwnerIdentity(member), sourceAvailable: true });
        applied.push([member.id, 'hidden']);
      }
      continue;
    }
    const alias = group[1];
    if (alias) {
      stockAliases.push({ id: alias.id, canonicalId: vehicle.id, identityDigest: stockOwnerIdentity(alias) });
    }
    const entry = matchingEntry(state, vehicle, context);
    const fields = effectiveFields(vehicle, entry);
    const item = effectiveVehicle(vehicle, fields, version);
    const keys = FIELDS.filter(key => Object.hasOwn(fields, key));
    if (keys.length) {
      applied.push([vehicle.id, fields]);
      if (version >= 3) item.ownerEdits = { version: 1, identityDigest: entry.identityDigest,
        // The portal verifies identity and gallery approvals against the source, never the display title.
        ...(keys.includes('title') ? { sourceTitle: vehicle.title } : {}),
        revision: hash(JSON.stringify([entry.identityDigest, fields])), fields: keys };
    }
    items.push(item);
  }
  return { items, ownerHidden, stockAliases, hasEdits: applied.length > 0, revision: hash(JSON.stringify(['stock-owner-projection-1', version, applied])),
    updatedAt: state.updatedAt };
}

export function createStockOwnerEdits(options = {}) {
  const env = options.env || process.env;
  const storage = options.storage || { get, head, put };
  const now = options.now || Date.now;
  const production = () => { if (env.VERCEL_ENV !== 'production') throw failure('stock_edit_production_required'); };

  async function readBytes(path, maximum) {
    const blob = await readInstagramBlob(storage, path);
    if (!blob) return null;
    if (blob.statusCode !== 200 || !blob.blob?.etag || !blob.stream) throw failure('stock_edit_unavailable');
    const reader = blob.stream.getReader(); const chunks = []; let size = 0;
    try {
      while (true) {
        const next = await reader.read(); if (next.done) break;
        size += next.value.length; if (size > maximum) throw failure('stock_edit_state_invalid');
        chunks.push(next.value);
      }
    } finally { await reader.cancel().catch(() => {}); }
    return { buffer: Buffer.concat(chunks), etag: blob.blob.etag };
  }

  async function read() {
    if (env.VERCEL_ENV !== 'production') return { state: emptyState(), etag: null };
    const stored = await readBytes(STOCK_OWNER_EDITS_PATH, MAX_STATE_BYTES);
    if (!stored) return { state: emptyState(), etag: null };
    try { return { state: checkedState(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(stored.buffer))), etag: stored.etag }; }
    catch { throw failure('stock_edit_state_invalid'); }
  }

  async function write(previous, state) {
    state.updatedAt = new Date(now()).toISOString();
    checkedState(state);
    const serialized = JSON.stringify(state);
    if (Buffer.byteLength(serialized) > MAX_STATE_BYTES) throw failure('stock_edit_state_invalid');
    try {
      const saved = await storage.put(STOCK_OWNER_EDITS_PATH, serialized, {
        access: 'private', addRandomSuffix: false, cacheControlMaxAge: 60,
        allowOverwrite: Boolean(previous.etag), ...(previous.etag ? { ifMatch: previous.etag } : {}),
        contentType: 'application/json', abortSignal: AbortSignal.timeout(8000),
      });
      if (!saved.etag) throw failure('stock_edit_unavailable');
    } catch (error) {
      if (instagramStorageConflict(error)) throw failure('stock_edit_stale');
      // The SDK can report AlreadyExists as a plain BlobError. A changed
      // revision proves the first-write race without hiding a storage outage.
      if (!previous.etag && error?.constructor === BlobError && (await read()).etag) throw failure('stock_edit_stale');
      throw error;
    }
    return { state, etag: null };
  }

  function privateReview(state, vehicles, context) {
    const groups = catalogueGroups(vehicles);
    const excludedCount = groups.filter(group => groupExcluded(state, group)).length;
    const items = groups.filter(group => !groupExcluded(state, group)).map(group => {
      const vehicle = group[0];
      const entry = matchingEntry(state, vehicle, context);
      const fields = effectiveFields(vehicle, entry);
      const source = { ...vehicle, description: sourceDescription(vehicle), availability: 'available' };
      return { id: vehicle.id, identityDigest: stockOwnerIdentity(vehicle), source,
        effective: { ...effectiveVehicle(source, fields), availability: groupHidden(state, group, context) ? 'hidden' : 'available' },
        overrides: fields, updatedAt: entry?.updatedAt || null,
        photoOptions: [...(vehicle.images || [vehicle.image]).map(url => ({ url, kind: 'source' })),
          ...(entry?.uploads || []).map(upload => ({ url: stockEditPhotoUrl(vehicle.id, upload.photo), kind: 'upload' }))] };
    });
    return { ok: true, revision: reviewRevision(state, vehicles, context), updatedAt: state.updatedAt, items, excludedCount };
  }

  async function review(vehicles, context = {}) { return privateReview((await read()).state, vehicles, context); }
  async function project(vehicles, context = {}) { return projectState((await read()).state, vehicles, context); }

  async function mutation(vehicles, command, context) {
    production();
    if (!record(command) || typeof command.id !== 'string' || !ID.test(command.id) ||
        typeof command.revision !== 'string' || !HASH.test(command.revision)) throw failure('stock_edit_invalid');
    const previous = await read();
    if (command.revision !== reviewRevision(previous.state, vehicles, context)) throw failure('stock_edit_stale');
    const group = catalogueGroups(vehicles).find(([candidate]) => candidate.id === command.id);
    if (!group || groupExcluded(previous.state, group)) throw failure('stock_edit_not_found');
    const vehicle = group[0];
    const state = structuredClone(previous.state);
    const entry = editEntry(state, vehicle, context);
    return { previous, state, entry, vehicle };
  }

  function editEntry(state, vehicle, context) {
    const origin = originFor(vehicle, context);
    if (!origin) throw failure('stock_edit_source_unverified');
    const current = matchingEntry(state, vehicle, context);
    const entry = current || { identityDigest: stockOwnerIdentity(vehicle), origin, overrides: {}, uploads: [], updatedAt: new Date(now()).toISOString() };
    state.entries[vehicle.id] = entry;
    return entry;
  }

  function applySave(state, entry, vehicle, command) {
    if (command.action === 'reset') delete state.entries[vehicle.id];
    else if (command.action === 'save') {
      const changes = validateFields(command.changes, true);
      if (changes.images) {
        const allowed = availableImages(vehicle, entry);
        if (changes.images.some(url => !allowed.has(url))) throw failure('stock_edit_image_invalid');
      }
      for (const [key, value] of Object.entries(changes)) {
        if (value === null) delete entry.overrides[key]; else entry.overrides[key] = value;
      }
      entry.updatedAt = new Date(now()).toISOString();
      if (!Object.keys(entry.overrides).length && !entry.uploads.length) delete state.entries[vehicle.id];
    } else throw failure('stock_edit_invalid');
    // Keep an explicit hide across a supplier handoff, even if only one member
    // is active. The shared setting applies only to the reviewed fingerprints.
    const pair = confirmedCataloguePair(vehicle);
    if (pair && (command.action === 'reset' || Object.hasOwn(command.changes, 'availability'))) {
      const hidden = new Set(state.hiddenPairs);
      if (command.changes?.availability === 'hidden') hidden.add(pair[0]);
      else {
        hidden.delete(pair[0]);
        for (const id of pair) {
          const peer = state.entries[id];
          if (peer?.identityDigest !== reviewedIdentity(id) || peer.overrides.availability !== 'hidden') continue;
          delete peer.overrides.availability;
          if (!Object.keys(peer.overrides).length && !peer.uploads.length) delete state.entries[id];
        }
      }
      if (hidden.size) state.hiddenPairs = [...hidden];
      else delete state.hiddenPairs;
    }
  }

  async function save(vehicles, command, context = {}) {
    const { previous, state, entry, vehicle } = await mutation(vehicles, command, context);
    applySave(state, entry, vehicle, command);
    await write(previous, state);
    return privateReview(state, vehicles, context);
  }

  // One validated, conditional write: either all selected canonical vehicles
  // are updated or none are. The only writable data is our local availability
  // override; supplier adverts and other overrides are never modified.
  async function batchAvailability(vehicles, command, context = {}) {
    production();
    if (!record(command) || command.action !== 'availability-batch' ||
        !Array.isArray(command.ids) || !command.ids.length || command.ids.length > 100 ||
        new Set(command.ids).size !== command.ids.length ||
        command.ids.some(id => typeof id !== 'string' || !ID.test(id)) ||
        typeof command.revision !== 'string' || !HASH.test(command.revision) ||
        !['hidden', null].includes(command.availability)) throw failure('stock_edit_invalid');
    const previous = await read();
    if (command.revision !== reviewRevision(previous.state, vehicles, context)) throw failure('stock_edit_stale');
    const groups = new Map(catalogueGroups(vehicles).map(group => [group[0].id, group]));
    const targets = command.ids.map(id => {
      const group = groups.get(id);
      if (!group || groupExcluded(previous.state, group)) throw failure('stock_edit_not_found');
      if (groupHidden(previous.state, group, context) !== (command.availability === null))
        throw failure('stock_edit_stale');
      if (!originFor(group[0], context)) throw failure('stock_edit_source_unverified');
      return group[0];
    });
    const state = structuredClone(previous.state);
    for (const vehicle of targets) {
      const entry = editEntry(state, vehicle, context);
      applySave(state, entry, vehicle, { action: 'save', changes: { availability: command.availability } });
    }
    await write(previous, state);
    return privateReview(state, vehicles, context);
  }

  // Exclude the exact source IDs (and only previously confirmed aliases).
  // No external source API, media deletion or Instagram action is involved.
  // Ordinary propagation preserves exclusions; only a full import clears them.
  async function excludeBatch(vehicles, command, context = {}) {
    production();
    if (!record(command) || command.action !== 'exclude-batch' || command.confirmed !== true ||
        !Array.isArray(command.ids) || !command.ids.length || command.ids.length > 100 ||
        new Set(command.ids).size !== command.ids.length ||
        command.ids.some(id => typeof id !== 'string' || !ID.test(id)) ||
        typeof command.revision !== 'string' || !HASH.test(command.revision))
      throw failure('stock_edit_invalid');
    const previous = await read();
    if (command.revision !== reviewRevision(previous.state, vehicles, context)) throw failure('stock_edit_stale');
    const groups = new Map(catalogueGroups(vehicles).map(group => [group[0].id, group]));
    const targets = command.ids.map(id => {
      const group = groups.get(id);
      if (!group || groupExcluded(previous.state, group)) throw failure('stock_edit_not_found');
      if (!originFor(group[0], context)) throw failure('stock_edit_source_unverified');
      return group;
    });
    const state = structuredClone(previous.state);
    const excluded = new Set(state.excludedIds || []);
    for (const group of targets) {
      for (const member of group) excluded.add(member.id);
      for (const id of confirmedCataloguePair(group[0]) || []) excluded.add(id);
    }
    if (excluded.size > 10000) throw failure('stock_edit_invalid');
    state.excludedIds = [...excluded].sort();
    await write(previous, state);
    return privateReview(state, vehicles, context);
  }

  async function upload(vehicles, command, context = {}) {
    const { previous, state, entry, vehicle } = await mutation(vehicles, command, context);
    if (entry.uploads.length >= 100 || !['image/jpeg', 'image/png', 'image/webp'].includes(command.mime) ||
        typeof command.data !== 'string' || command.data.length > Math.ceil(MAX_STOCK_EDIT_UPLOAD_BYTES / 3) * 4 ||
        command.data.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(command.data)) throw failure('stock_edit_upload_invalid');
    const input = Buffer.from(command.data, 'base64');
    if (!input.length || input.length > MAX_STOCK_EDIT_UPLOAD_BYTES || input.toString('base64') !== command.data)
      throw failure('stock_edit_upload_invalid');
    const magic = command.mime === 'image/jpeg' ? input.subarray(0, 3).equals(Buffer.from([255, 216, 255])) :
      command.mime === 'image/png' ? input.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) :
        input.toString('ascii', 0, 4) === 'RIFF' && input.toString('ascii', 8, 12) === 'WEBP';
    if (!magic) throw failure('stock_edit_upload_invalid');
    let output;
    try {
      const { default: sharp } = await import('sharp');
      const picture = sharp(input, { limitInputPixels: MAX_PIXELS, failOn: 'error', animated: false });
      const metadata = await picture.metadata();
      if (metadata.pages > 1 || `image/${metadata.format === 'jpg' ? 'jpeg' : metadata.format}` !== command.mime)
        throw failure('stock_edit_upload_invalid');
      // Auto-orient then re-encode. Sharp drops EXIF/GPS/IPTC/XMP by default;
      // the original upload is never stored or published.
      output = await picture.rotate().resize({ width: 1920, height: 1920, fit: 'inside', withoutEnlargement: true })
        .toColorspace('srgb').webp({ quality: 88 }).toBuffer({ resolveWithObject: true });
    } catch { throw failure('stock_edit_upload_invalid'); }
    if (!output.data.length || output.data.length > MAX_STOCK_EDIT_UPLOAD_BYTES) throw failure('stock_edit_upload_invalid');
    const photo = hash(output.data); const path = assetPath(vehicle.id, entry.identityDigest, photo);
    const stored = await readBytes(path, MAX_STOCK_EDIT_UPLOAD_BYTES);
    if (stored && !stored.buffer.equals(output.data)) throw failure('stock_edit_state_invalid');
    if (!stored) {
      try {
        const saved = await storage.put(path, output.data, { access: 'private', addRandomSuffix: false, allowOverwrite: false,
          contentType: 'image/webp', cacheControlMaxAge: 60, abortSignal: AbortSignal.timeout(8000) });
        if (!saved.etag) throw failure('stock_edit_unavailable');
      } catch (error) {
        if (!instagramStorageConflict(error) && error?.constructor !== BlobError) throw error;
        const existing = await readBytes(path, MAX_STOCK_EDIT_UPLOAD_BYTES);
        if (!existing || !existing.buffer.equals(output.data)) throw error;
      }
    }
    if (!entry.uploads.some(value => value.photo === photo)) entry.uploads.push({ photo, mime: 'image/webp',
      bytes: output.data.length, width: output.info.width, height: output.info.height });
    entry.updatedAt = new Date(now()).toISOString();
    await write(previous, state);
    const url = stockEditPhotoUrl(vehicle.id, photo);
    return { ok: true, revision: reviewRevision(state, vehicles, context), url, previewUrl: url };
  }

  async function image(vehicles, id, photo, context = {}) {
    if (!ID.test(id || '') || !HASH.test(photo || '')) throw failure('stock_edit_not_found');
    const vehicle = vehicles.find(item => item.id === id);
    if (!vehicle) throw failure('stock_edit_not_found');
    const { state } = await read(); const entry = matchingEntry(state, vehicle, context);
    if (!entry || !entry.uploads.some(upload => upload.photo === photo)) throw failure('stock_edit_not_found');
    const fields = effectiveFields(vehicle, entry);
    if (!context.admin && (!fields.images?.includes(stockEditPhotoUrl(id, photo)) ||
        !projectState(state, vehicles, context).items.some(item => item.id === id)))
      throw failure('stock_edit_not_found');
    const stored = await readBytes(assetPath(id, entry.identityDigest, photo), MAX_STOCK_EDIT_UPLOAD_BYTES);
    if (!stored || hash(stored.buffer) !== photo) throw failure('stock_edit_not_found');
    return stored.buffer;
  }

  async function reconcile(vehicles, context = {}) {
    if (env.VERCEL_ENV !== 'production') return;
    for (let attempt = 0; attempt < 3; attempt++) {
      const previous = await read(); const state = structuredClone(previous.state);
      const byId = new Map(vehicles.map(vehicle => [vehicle.id, vehicle])); let changed = false;
      for (const id of Object.keys(state.entries)) {
        if (context.namespace && !id.startsWith(context.namespace)) continue;
        const vehicle = byId.get(id);
        if (!vehicle || !matchingEntry(state, vehicle, context)) { delete state.entries[id]; changed = true; }
      }
      if (state.hiddenPairs?.length) {
        const hidden = state.hiddenPairs.filter(id => !confirmedGroupWithdrawn(id, byId, context.namespace));
        if (hidden.length !== state.hiddenPairs.length) {
          if (hidden.length) state.hiddenPairs = hidden;
          else delete state.hiddenPairs;
          changed = true;
        }
      }
      if (!changed) return;
      // The import that requested cleanup may have been superseded while a
      // newer source or editor tab was committing. Never prune its binding.
      if (context.isCurrent && !await context.isCurrent()) return;
      try { await write(previous, state); return; }
      catch (error) { if (error.code !== 'stock_edit_stale' || attempt === 2) throw error; }
    }
  }

  // Called only by the explicit full-sync job after validating fresh source data.
  // Keep the commercial and photo corrections; clear only local availability.
  async function restoreAllAvailability() {
    production();
    const previous = await read();
    const state = structuredClone(previous.state);
    let changed = Object.hasOwn(state, 'excludedIds') || Object.hasOwn(state, 'hiddenPairs');
    delete state.excludedIds;
    delete state.hiddenPairs;
    for (const [id, entry] of Object.entries(state.entries)) {
      if (!Object.hasOwn(entry.overrides, 'availability')) continue;
      delete entry.overrides.availability;
      changed = true;
      if (!Object.keys(entry.overrides).length && !entry.uploads.length) delete state.entries[id];
    }
    // A competing edit must fail the full job rather than be silently overwritten.
    if (changed) await write(previous, state);
  }

  return { review, project, save, batchAvailability, excludeBatch, upload, image, reconcile, restoreAllAvailability };
}
