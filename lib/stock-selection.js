import { createHash } from 'node:crypto';
import { STOCK_INVENTORIES } from './stock-inventories.js';
import { fuelPriority, sortElectricFirst } from '../app/catalogue-core.js';
import { confirmedStockSourceGroups, stockVehicleIdentifiers, stockSourcePriority } from './stock-source-policy.js';

const sourceIds = STOCK_INVENTORIES.map(source => source.id);
const fail = code => Object.assign(new Error(code), { code });
const normalize = value => String(value || '').normalize('NFKD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const advertId = /^ID[A-Za-z0-9]{5,30}$/;

function vehicle(item, memberships) {
  const sources = memberships.get(item.id);
  if (!advertId.test(item.id) || !sources?.length) throw fail('stock_selection_invalid');
  const titleParts = item.title.split(/\s+\|\s+/);
  const title = titleParts[0];
  const year = item.year ?? Number(titleParts[1]);
  const mileage = item.mileage ?? (/^[\d ]+ km$/i.test(titleParts[2] || '') ?
    Number(titleParts[2].replace(/\D/g, '')) : null);
  const brand = normalize(item.brand);
  const fullTitle = normalize(item.model || title);
  const modelWords = (fullTitle.startsWith(brand + ' ') ? fullTitle.slice(brand.length + 1) : fullTitle).split(' ');
  const model = ['classe', 'serie', 'model', 'range', 'land'].includes(modelWords[0]) ?
    modelWords.slice(0, 2).join(' ') : modelWords[0];
  const fuel = typeof item.fuel === 'string' ? item.fuel : '';
  const data = { id: item.id, title, price: item.price, fuel, fuelPriority: fuelPriority(fuel), year: Number.isSafeInteger(year) ? year : null,
    mileage: Number.isSafeInteger(mileage) ? mileage : null, sources, link: item.link, image: item.image ?? item.image_link };
  return { data, ...stockVehicleIdentifiers(item), modelKey: brand && model && data.year ? [brand, model, data.year].join('|') : '' };
}

function possibleMatch(left, right) {
  if (!left.data.sources.some(source => right.data.sources.some(other => source !== other))) return false;
  if (left.plate && left.plate === right.plate) return true;
  if ((left.vin && right.vin && left.vin !== right.vin) ||
      (left.plate && right.plate && left.plate !== right.plate)) return false;
  if (!left.modelKey || left.modelKey !== right.modelKey || left.data.mileage === null || right.data.mileage === null) return false;
  const kmTolerance = Math.min(5000, Math.max(1000, Math.min(left.data.mileage, right.data.mileage) * 0.03));
  return Math.abs(left.data.mileage - right.data.mileage) <= kmTolerance;
}

// Inputs are from the two validated inventories and the last committed catalogue.
// This function is read-only. Only its caller can commit the returned choices
// together with the new feed under the catalogue's conditional write.
export function stockSelectionReview(inventory, existingIds, ignoredIds = [], options = {}) {
  const existing = new Set(existingIds), ignored = new Set(ignoredIds);
  const memberships = new Map();
  for (const source of inventory.sources) {
    if (!sourceIds.includes(source.id)) throw fail('stock_selection_invalid');
    for (const id of source.ids) {
      if (!memberships.has(id)) memberships.set(id, []);
      memberships.get(id).push(source.id);
    }
  }
  for (const values of memberships.values()) values.sort();
  const inventoryRows = inventory.items.map(item => vehicle(item, memberships));
  const identities = confirmedStockSourceGroups(inventory, options);
  const identityKeys = new Map(identities.groups.flatMap(group => group.ids.map(id => [id, group.ids[0]])));

  const rows = inventoryRows.filter(row => existing.has(row.data.id) || !ignored.has(row.data.id))
    .sort((a, b) => a.data.id.localeCompare(b.data.id));
  const groups = new Map();
  for (const row of rows) {
    row.key = identityKeys.get(row.data.id);
    if (!groups.has(row.key)) groups.set(row.key, []);
    groups.get(row.key).push(row);
  }
  const pending = [], defaultIds = [], relatedIds = new Set();
  for (const row of rows) {
    const id = row.data.id;
    if (existing.has(id)) continue;
    const group = groups.get(row.key);
    const duplicateIds = group.map(other => other.data.id).filter(other => other !== id);
    const alreadyRepresented = duplicateIds.some(other => existing.has(other));
    // Account priority selects the whole original advert, never its cheapest
    // fields. ID order only breaks ties within the same account.
    const preferred = [...group].sort((a, b) => stockSourcePriority(a.data.sources) - stockSourcePriority(b.data.sources) ||
      a.data.id.localeCompare(b.data.id))[0];
    if (!alreadyRepresented && preferred.data.id === id) defaultIds.push(id);
    const possibleDuplicateIds = [];
    for (const other of rows) {
      if (row === other || (row.key && row.key === other.key)) continue;
      if (possibleMatch(row, other)) {
        possibleDuplicateIds.push(other.data.id);
        if (possibleDuplicateIds.length >= 12) break;
      }
    }
    for (const other of [...duplicateIds, ...possibleDuplicateIds]) {
      if (existing.has(other)) relatedIds.add(other);
    }
    pending.push({ ...row.data, duplicateIds, possibleDuplicateIds, alreadyRepresented });
  }
  // Keep the canonical account-priority choice above. Sorting the displayed
  // rows must never approve another advert or change an existing selection.
  const orderedPending = sortElectricFirst(pending);
  const related = sortElectricFirst(rows.filter(row => relatedIds.has(row.data.id)).map(row => row.data));
  const revision = createHash('sha256').update(JSON.stringify([orderedPending, defaultIds, related])).digest('hex');
  const approvedCount = rows.filter(row => existing.has(row.data.id)).length;
  return { revision, pending: orderedPending, defaultIds, related, approvedCount, sourceCount: inventory.items.length };
}

export function applyStockSelection(review, decision) {
  if (!decision || typeof decision.revision !== 'string' || !['all', 'choose'].includes(decision.mode))
    throw fail('stock_selection_invalid');
  if (decision.revision !== review.revision || !review.pending.length) throw fail('stock_selection_stale');
  if (decision.mode === 'all' && decision.selectedIds !== undefined) throw fail('stock_selection_invalid');
  const ids = decision.mode === 'all' ? review.defaultIds : decision.selectedIds;
  if (!Array.isArray(ids) || ids.length > review.pending.length) throw fail('stock_selection_invalid');
  const selected = new Set(ids);
  const pending = new Set(review.pending.map(row => row.id));
  if (selected.size !== ids.length || ids.some(id => !pending.has(id))) throw fail('stock_selection_invalid');
  for (const row of review.pending) {
    if (selected.has(row.id) && (row.alreadyRepresented || row.duplicateIds.some(id => selected.has(id))))
      throw fail('stock_selection_duplicate');
  }
  const pendingIds = [...pending];
  return { selectedIds: pendingIds.filter(id => selected.has(id)), ignoredIds: pendingIds.filter(id => !selected.has(id)) };
}
