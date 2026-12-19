import { fuelCategory, isVehicleId } from '../app/catalogue-core.js';
import { reviewedIdentity } from './catalogue-duplicates.js';

const words = value => typeof value === 'string' ? value.normalize('NFKD').toLowerCase()
  .replace(/\p{M}/gu, '').replace(/\+/g, ' plus ').replace(/[^a-z0-9]+/g, ' ').trim() : '';

function modelAndTrim(title, brand) {
  let name = words(title)
    .replace(/\b(?:vendid[oa]|reservad[oa]|disponivel|nacional|gps|carplay)\b/g, ' ')
    .replace(/\bmercedes benz\b/g, 'mercedes').replace(/\s+/g, ' ').trim();
  if (name === brand) return '';
  if (name.startsWith(brand + ' ')) name = name.slice(brand.length + 1);
  if (brand === 'tesla') {
    name = name.replace(/^model\s*([3ysx])\b/, 'model $1')
      .replace(/\bsr\b|\bstd range\b/g, 'standard range').replace(/\blr\b/g, 'long range');
  }
  // A missing rear-drive qualifier is common. Keep AWD, Performance, battery
  // sizes and all other version tokens, including the distinction between SR and SR+.
  return name.replace(/\b(?:rwd|tracao traseira|rear wheel drive)\b/g, ' ')
    .replace(/([a-z])(?=\d)|(\d)(?=[a-z])/g, '$& ').replace(/\s+/g, ' ').trim();
}

function signature(car) {
  const { year, mileage, price } = car;
  if (!Number.isInteger(year) || year < 1900 || year > new Date().getUTCFullYear() + 1 ||
      !Number.isInteger(mileage) || mileage <= 0 || mileage > 3_000_000 ||
      !Number.isFinite(price) || price <= 0 || price > 9_999_999.99 || price === mileage) return null;
  const brand = words(car.brand).replace(/^mercedes benz$/, 'mercedes');
  const model = modelAndTrim(car.title, brand);
  const fuel = fuelCategory(car.fuel);
  if (!brand || !model || !['electric', 'hybrid'].includes(fuel)) return null;
  return JSON.stringify([brand, model, year, fuel, mileage, price]);
}

function compatible(a, b) {
  const fuels = words(a.fuel + ' ' + b.fuel)
    .replace(/\bplug ?in\b/g, 'phev').replace(/\bmild hybrid\b/g, 'mhev');
  if (/\b(?:diesel|gasoleo)\b/.test(fuels) && /\b(?:gasolina|gasoline|petrol|benzina)\b/.test(fuels)) return false;
  const types = new Set(fuels.match(/\b(?:phev|mhev|fhev|hev)\b/g));
  if (types.size > 1) return false;
  return a.batteryKwh == null || b.batteryKwh == null || a.batteryKwh === b.batteryKwh;
}

// These links apply only to this snapshot. Never change a reviewed relation
// or choose a winner when the evidence fits multiple adverts on either side.
export function automaticLinks(standvirtual, samucar, links = {}, distinctIds = []) {
  const blocked = new Set([...Object.keys(links), ...Object.values(links), ...distinctIds]);
  const seen = new Set();
  const groups = new Map();
  for (const [source, cars] of [['ID', standvirtual], ['SAM', samucar]]) {
    for (const car of cars) {
      if (!isVehicleId(car?.id) || !car.id.startsWith(source)) continue;
      if (seen.has(car.id)) blocked.add(car.id);
      seen.add(car.id);
      const key = signature(car);
      if (!key) continue;
      if (!groups.has(key)) groups.set(key, { ID: [], SAM: [] });
      groups.get(key)[source].push(car);
    }
  }
  const matches = {};
  for (const { ID, SAM } of groups.values()) {
    if (ID.length !== 1 || SAM.length !== 1) continue;
    const [a] = ID, [b] = SAM;
    if (blocked.has(a.id) || blocked.has(b.id) || reviewedIdentity(a.id) || reviewedIdentity(b.id)) continue;
    if (compatible(a, b)) matches[a.id] = b.id;
  }
  return matches;
}
