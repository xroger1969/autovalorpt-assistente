import { fuelCategory } from './app/catalogue-core.js';
import { normalizeStockTitle } from './stock-edit-title.js';

export const EDIT_FIELDS = Object.freeze(['title', 'price', 'mileage', 'description', 'availability', 'images']);
export const validStockId = value => typeof value === 'string' && /^(?:ID[A-Za-z0-9]{5,30}|SAM[a-f0-9]{32})$/.test(value);
const has = (value, key) => Object.prototype.hasOwnProperty.call(value || {}, key);

// A review hint only. Compare the source values so a price override cannot
// disguise an imported duplicate; hidden rows no longer need a public review.
export function possibleDuplicateGroups(items) {
  const normalize = value => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const byKey = new Map();
  for (const item of items) {
    if (item.effective.availability !== 'available') continue;
    const { brand, title, year, mileage, price, fuel } = item.source;
    const make = normalize(brand);
    const label = normalize(title).replace(/\bver\b/g, ' ').replace(/ +/g, ' ').trim();
    const model = (label.startsWith(make + ' ') ? label.slice(make.length + 1) : label).replaceAll(' ', '');
    const category = fuelCategory(fuel);
    if (!make || !model || label === make || !Number.isSafeInteger(year) || year < 1886 ||
      !Number.isSafeInteger(mileage) || mileage < 0 || !Number.isFinite(price) || price <= 0 || category === 'other') continue;
    const key = JSON.stringify([make, model, year, mileage, price, category]);
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(item.id);
  }
  const matches = new Map();
  for (const ids of byKey.values()) {
    if (ids.length > 1) for (const id of ids) matches.set(id, ids);
  }
  return matches;
}

export function sourceField(item, field) {
  if (field === 'availability') return 'available';
  if (field === 'description') return item.source.description || '';
  if (field === 'images') return [...(item.source.images || [item.source.image]).filter(Boolean)];
  return item.source[field];
}

export function createEditDraft(item) {
  if (!validStockId(item?.id) || !item.source || !item.effective) throw new Error('invalid_vehicle');
  return { item, changes: {}, values: Object.fromEntries(EDIT_FIELDS.map(field => [field,
    field === 'images' ? [...(item.effective.images || sourceField(item, field))] :
      item.effective[field] ?? sourceField(item, field)])) };
}

export function changeDraft(draft, field, value) {
  if (!EDIT_FIELDS.includes(field)) throw new Error('invalid_field');
  const next = value === null ? sourceField(draft.item, field) : Array.isArray(value) ? [...value] : value;
  return { ...draft, values: { ...draft.values, [field]: next }, changes: { ...draft.changes, [field]: value === null ? null : next } };
}

export function draftFieldIsManual(draft, field) {
  return has(draft.changes, field) ? draft.changes[field] !== null : has(draft.item.overrides, field) && draft.item.overrides[field] !== null;
}

export function validateEditDraft(draft) {
  const { price, mileage, description, availability, images } = draft.values;
  if (has(draft.changes, 'title') && draft.changes.title !== null && !normalizeStockTitle(draft.changes.title))
    return { field: 'title', message: 'Escreve um título de 1 a 150 caracteres, sem quebras de linha nem os sinais < ou >.' };
  const unchangedNull = field => draft.values[field] === null && (!has(draft.changes, field) || draft.changes[field] === null);
  if (!unchangedNull('price') && (!Number.isFinite(price) || price < 1 || price > 9999999.99 || Math.abs(price * 100 - Math.round(price * 100)) > 1e-6))
    return { field: 'price', message: 'Indica um preço válido, com no máximo duas casas decimais.' };
  if (!unchangedNull('mileage') && (!Number.isSafeInteger(mileage) || mileage < 0 || mileage > 3000000))
    return { field: 'mileage', message: 'Indica a quilometragem em números inteiros.' };
  if (typeof description !== 'string' || description.length > 4000 || /[\u0000-\u0009\u000b-\u001f\u007f<>]/.test(description.replace(/\r\n/g, '\n')))
    return { field: 'description', message: 'A descrição pode ter até 4 000 caracteres de texto simples.' };
  if (!['available', 'hidden'].includes(availability))
    return { field: 'availability', message: 'Escolhe a disponibilidade da viatura.' };
  if (!Array.isArray(images) || images.length < 1 || images.length > 100 || new Set(images).size !== images.length)
    return { field: 'photoUpload', message: 'Escolhe entre 1 e 100 fotografias, sem repetições.' };
  return null;
}

export function moveDraftPhoto(draft, index, direction) {
  const target = index + direction;
  if (!Number.isInteger(index) || ![-1, 1].includes(direction) || target < 0 || target >= draft.values.images.length) return draft;
  const images = [...draft.values.images];
  [images[index], images[target]] = [images[target], images[index]];
  return changeDraft(draft, 'images', images);
}

export function stockEditPayload(draft, revision) {
  if (!/^[a-f0-9]{64}$/.test(revision || '')) throw new Error('invalid_revision');
  const invalid = validateEditDraft(draft);
  if (invalid) throw Object.assign(new Error(invalid.message), { field: invalid.field });
  const changes = { ...draft.changes };
  if (typeof changes.title === 'string') changes.title = normalizeStockTitle(changes.title);
  if (typeof changes.description === 'string') changes.description = changes.description.replace(/\r\n/g, '\n').normalize('NFC').trim();
  return { action: 'save', id: draft.item.id, revision, changes };
}

// Quick actions change only availability; a withdrawal must remain possible
// even when the problem being investigated is an invalid or missing gallery.
export function availabilitySyncPayload(item, revision, action) {
  if (!validStockId(item?.id) || !/^[a-f0-9]{64}$/.test(revision || '')) throw new Error('invalid_vehicle_or_revision');
  if (action === 'withdraw' && item.effective?.availability === 'available')
    return { action: 'save', id: item.id, revision, changes: { availability: 'hidden' } };
  if (action === 'restore' && item.effective?.availability === 'hidden')
    return { action: 'save', id: item.id, revision, changes: { availability: null } };
  throw new Error('invalid_availability_action');
}

// A batch has one revision and one operation, never a sequence of independent
// writes. Mixed availability is rejected instead of silently skipping cars.
export function batchAvailabilityPayload(items, revision, action) {
  if (!Array.isArray(items) || !items.length || items.length > 100 ||
      new Set(items.map(item => item?.id)).size !== items.length) throw new Error('invalid_selection');
  const requests = items.map(item => availabilitySyncPayload(item, revision, action));
  return { action:'availability-batch', ids:requests.map(request => request.id),
    revision, availability:requests[0].changes.availability };
}

// Permanent exclusion accepts active or temporarily hidden rows, but never
// arbitrary IDs, duplicate selections or a stale/invalid revision.
export function excludeCataloguePayload(items, revision) {
  if (!Array.isArray(items) || !items.length || items.length > 100 ||
      new Set(items.map(item => item?.id)).size !== items.length ||
      items.some(item => !validStockId(item?.id) || !['available','hidden'].includes(item.effective?.availability)) ||
      !/^[a-f0-9]{64}$/.test(revision || '')) throw new Error('invalid_selection');
  return {action:'exclude-batch',ids:items.map(item => item.id),revision,confirmed:true};
}
