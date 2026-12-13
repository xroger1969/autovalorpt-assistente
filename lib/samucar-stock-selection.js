import { createHash } from 'node:crypto';
import { fuelCategory } from '../app/catalogue-core.js';
import { confirmedCataloguePair, stockOwnerIdentity } from './catalogue-duplicates.js';
import { advertId } from './meta-catalog-source.js';
import { STOCK_INVENTORIES } from './stock-inventories.js';

const hash = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const sources = STOCK_INVENTORIES.map(source => source.id);
const fold = text => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function fallbackPrimaryRows(inventory) {
  const members = new Map(inventory.sources.map(source => [source.id, new Set(source.ids)]));
  return inventory.items.map(({ id, title, brand, fuel, year, mileage, price, link }) => ({
    id, title, brand, fuel, year, mileage, price: Number(price.split(' ')[0]), url: link,
    sources: sources.filter(source => members.get(source)?.has(id)),
  })).sort((a, b) => a.id.localeCompare(b.id));
}

export function validFallbackPrimary(rows, counts) {
  if (!Array.isArray(rows) || rows.length > 2000 || new Set(rows.map(row => row?.id)).size !== rows.length) return false;
  const text = value => typeof value === 'string' && value.length > 0 && value.length <= 500 && !/[<>\u0000-\u001f]/u.test(value);
  return rows.every(row => row && Object.keys(row).length === 9 && /^ID[A-Za-z0-9]{5,30}$/.test(row.id) &&
    [row.title,row.brand,row.fuel].every(text) && Number.isInteger(row.year) && Number.isInteger(row.mileage) &&
    Number.isFinite(row.price) && row.price > 0 && typeof row.url === 'string' &&
    advertId(row.url) === row.id &&
    Array.isArray(row.sources) && row.sources.length > 0 && new Set(row.sources).size === row.sources.length &&
    row.sources.every(id => sources.includes(id))) &&
    (!counts || sources.every(source => rows.filter(row => row.sources.includes(source)).length === counts[source]));
}

// Matching is deliberately broad. Similar ads require individual verification,
// and can never establish identity or allow a fallback to suppress an SV advert.
function modelFamily(vehicle) {
  const brand = fold(vehicle.brand).replace(/^mercedes benz$/, 'mercedes');
  let words = fold(vehicle.title).replace(/^mercedes benz /, 'mercedes ');
  if (words.startsWith(brand + ' ')) words = words.slice(brand.length + 1);
  if (brand === 'volkswagen') words = words.replace(/^id ?(\d+)\b/, 'id $1');
  words = words.replace(/^e (\d+)/, '$1').replace(/^e(\d{3,})\b/, '$1').split(' ');
  return [brand, ['classe', 'serie', 'model', 'range', 'land', 'id'].includes(words[0])
    ? words.slice(0, 2).join(' ') : words[0], vehicle.year, fuelCategory(vehicle.fuel)].join('|');
}

export const samucarApprovalIdentity = vehicle => hash([stockOwnerIdentity(vehicle), vehicle.images]);

export function samucarSelection(items, decisions, primary, legacyHybrids = []) {
  const legacy = new Set(legacyHybrids);
  const families = new Map();
  for (const advert of primary || []) {
    const key = modelFamily(advert);
    if (!families.has(key)) families.set(key, []);
    families.get(key).push(advert);
  }

  const visible = [], pending = [];
  for (const vehicle of items) {
    const known = confirmedCataloguePair(vehicle);
    const candidates = families.get(modelFamily(vehicle)) || [];
    const matches = candidates.filter(other => !(known?.includes(other.id) && confirmedCataloguePair(other)));
    const decision = decisions[vehicle.id];
    const confirmed = decision && decision !== 'review' && Array.isArray(primary) &&
      decision.identity === samucarApprovalIdentity(vehicle) &&
      matches.every(item => decision.distinct.includes(stockOwnerIdentity(item)));
    const checkedHybrid = !decision && vehicle.fuel !== 'Elétrico' && !matches.length &&
      (Array.isArray(primary) || legacy.has(samucarApprovalIdentity(vehicle)));
    if (confirmed || checkedHybrid) {
      visible.push(vehicle);
    } else {
      pending.push({ ...vehicle, possibleDuplicates: matches });
    }
  }
  return { visible, pending };
}
