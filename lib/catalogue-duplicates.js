import { createHash } from 'node:crypto';

// The portal has approved the galleries on the first ID in each confirmed pair.
// Keep its identity, photo URLs and source when the pair is consolidated.
// The identity digest covers the source ID, title, make, year, fuel and URL.
// A changed price, odometer or gallery leaves that identity intact.
const reviewedPairs = [
  [
    ['SAMc5dce7d596a54538ae5659f545a6c684', 'e784f97dde02f76f5e537f85a2e626c3af81fe19b86f85aca210fc368f58dfef'],
    ['ID8Q1tsD', 'c1468632f02237e2cdc95185998ab4aca948c3834d3c9a2d3c740412b3dced79'],
  ],
  [
    ['SAM00000000000000000000001331226714', '470e36650cbae4e4bd40e9391d94e551b34ff26d1c6307876810229e67b46ff9'],
    ['SAM00000000000000000000000421045219', '0d71edccc7813953361bcd971370c53bd7fb9fd679bf4f52ff8f00ef08b95a05'],
  ],
];
// Catalogue clients must refresh when a reviewed group changes, even with
// identical source snapshots and unchanged owner edits.
export const catalogueDuplicateRevision = createHash('sha256')
  .update(JSON.stringify(['standvirtual-price-v1', reviewedPairs])).digest('hex');
const confirmedPairs = reviewedPairs.map(pair => pair.map(([id]) => id));
const reviewed = new Map(reviewedPairs.flat());

export function stockOwnerIdentity(vehicle) {
  const normalize = value => String(value ?? '').normalize('NFC').trim().replace(/\s+/g, ' ');
  return createHash('sha256').update(JSON.stringify(['vehicle-identity-1', vehicle.id,
    normalize(vehicle.title), normalize(vehicle.brand), vehicle.year, normalize(vehicle.fuel), vehicle.url])).digest('hex');
}

export function confirmedCataloguePair(vehicle) {
  if (!reviewed.has(vehicle.id) || reviewed.get(vehicle.id) !== stockOwnerIdentity(vehicle)) return undefined;
  return confirmedPairs.find(pair => pair.includes(vehicle.id));
}

// For a reviewed cross-source pair, the live Standvirtual advert supplies the
// price. Keep the approved Samucar gallery and apply any owner edits afterwards.
export function samucarWithStandvirtualPrices(samucar, standvirtual) {
  const prices = new Map();
  for (const advert of standvirtual) {
    const pair = confirmedCataloguePair(advert);
    if (pair && pair[1] === advert.id) prices.set(pair[0], advert.price);
  }
  return samucar.map(vehicle => prices.has(vehicle.id) && confirmedCataloguePair(vehicle)
    ? { ...vehicle, price: prices.get(vehicle.id) } : vehicle);
}

// A partial supplier refresh cannot establish withdrawal of an ID from a
// different namespace. Clear a shared hide only when the whole group is gone.
export function confirmedGroupWithdrawn(canonicalId, activeById, namespace) {
  const pair = confirmedPairs.find(([preferred]) => preferred === canonicalId);
  return pair && pair.every(id => (!namespace || id.startsWith(namespace)) &&
    (!activeById.has(id) || !confirmedCataloguePair(activeById.get(id))));
}

export const reviewedIdentity = id => reviewed.get(id);

const normalize = value => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ').trim();

function vehicleMatchKey({ brand, title, year, mileage, fuel }) {
  if (!Number.isSafeInteger(year) || !Number.isSafeInteger(mileage) ||
      !/hibrid|hybrid|phev|mhev|\bhev\b|plug.in/.test(normalize(fuel))) return '';
  const make = normalize(brand);
  const label = normalize(title).replace(/\bver\b/g, ' ').replace(/ +/g, ' ').trim();
  return JSON.stringify([make, label.startsWith(`${make} `) ? label.slice(make.length + 1) : label, year, mileage]);
}

// Group on raw supplier details, before owner edits can change the mileage.
// A title match alone cannot join two listings from the same supplier.
export function catalogueGroups(vehicles) {
  const byId = new Map(vehicles.map(vehicle => [vehicle.id, vehicle]));
  const aliases = new Map();
  const duplicates = new Set();
  for (const [preferred, alternate] of confirmedPairs) {
    if (byId.has(preferred) && byId.has(alternate) &&
        confirmedCataloguePair(byId.get(preferred)) && confirmedCataloguePair(byId.get(alternate))) {
      aliases.set(preferred, byId.get(alternate));
      duplicates.add(alternate);
    }
  }
  const byKey = new Map();
  for (const vehicle of vehicles) {
    const key = vehicleMatchKey(vehicle);
    if (!key) continue;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(vehicle);
  }
  for (const matches of byKey.values()) {
    // A changed identity on a reviewed ID must not re-enter through weaker evidence.
    if (matches.length !== 2 || matches.some(({ id }) => reviewed.has(id))) continue;
    const standvirtual = matches.find(({ id }) => id.startsWith('ID'));
    const samucar = matches.find(({ id }) => id.startsWith('SAM'));
    if (standvirtual && samucar) {
      duplicates.add(samucar.id);
    }
  }
  return vehicles.filter(({ id }) => !duplicates.has(id)).map(vehicle =>
    aliases.has(vehicle.id) ? [vehicle, aliases.get(vehicle.id)] : [vehicle]);
}
