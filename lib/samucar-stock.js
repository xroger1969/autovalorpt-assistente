import { readInventory } from './meta-catalog-source.js';
import { extractAdvertisedTechnicalData, advertisedTechnicalText, technicalDataFromCanonicalText } from './advertised-technical-data.js';

const ORIGIN = 'https://www.samucar.pt';
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_VEHICLES = 2_000;
const MAX_PHOTOS = 100;
const HYBRID_FUELS = new Set(['Híbrido-Gasolina', 'Híbrido-Diesel']);
const ELECTRIFIED_FUELS = new Set(['Elétrico', ...HYBRID_FUELS]);
const SOURCE_FUELS = new Set(['Gasolina', 'Diesel', 'Elétrico', ...HYBRID_FUELS]);
const STATUS = new Set(['available', 'reserved', 'sold']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MIGRATED_ID = /^[1-9][0-9]{5,15}$/;
const ID = /^SAM[0-9a-f]{32}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PHOTO_PATH = /^\/api\/images\/(?:migrated\/[0-9]{1,16}\/[0-9]{1,4}|20[0-9]{2}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(?:jpe?g|png|webp|avif)$/;
const ADVERT_BASE = `${ORIGIN}/viaturas/`;
const fail = code => Object.assign(new Error(code), { code });
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validText = (value, max) => typeof value === 'string' && value.length <= max && value.trim().length > 0 && !/[\u0000-\u001f<>]/.test(value);
const normalize = value => value.normalize('NFC').trim().replace(/\s+/g, ' ');
const TECHNICAL_KEYS = ['batteryKwh', 'batteryCapacityType', 'rangeKm', 'advertisedRangeKm', 'rangeStandard', 'technicalSource'];
const validSlug = (slug, id) => typeof slug === 'string' && slug.length <= 200 && SLUG.test(slug) && slug.endsWith(`-${id.slice(-6)}`);

function publicId(value) {
  if (typeof value !== 'string') return null;
  if (UUID.test(value)) return `SAM${value.replaceAll('-', '')}`;
  if (MIGRATED_ID.test(value)) return `SAM${value.padStart(32, '0')}`;
  return null;
}

export function samucarPhotoUrl(value) {
  if (typeof value !== 'string') return null;
  const path = value.startsWith(ORIGIN) ? value.slice(ORIGIN.length) : value;
  return PHOTO_PATH.test(path) ? `${ORIGIN}${path}` : null;
}

function validVehicle(vehicle, currentYear) {
  if (!isRecord(vehicle)) return false;
  const keys = TECHNICAL_KEYS.filter(key => Object.hasOwn(vehicle, key));
  const expected = technicalDataFromCanonicalText(advertisedTechnicalText(vehicle), vehicle.url);
  if (keys.length !== Object.keys(expected).length || keys.some(key => vehicle[key] !== expected[key])) return false;
  return Object.keys(vehicle).length === 10 + keys.length && typeof vehicle.id === 'string' && ID.test(vehicle.id) &&
    validText(vehicle.title, 500) && validText(vehicle.brand, 100) && ELECTRIFIED_FUELS.has(vehicle.fuel) &&
    Number.isInteger(vehicle.year) && vehicle.year >= 1900 && vehicle.year <= currentYear + 1 &&
    Number.isInteger(vehicle.mileage) && vehicle.mileage >= 0 && vehicle.mileage <= 3_000_000 &&
    Number.isFinite(vehicle.price) && vehicle.price > 0 && vehicle.price <= 9_999_999.99 &&
    Array.isArray(vehicle.images) && vehicle.images.length > 0 && vehicle.images.length <= MAX_PHOTOS &&
    vehicle.images[0] === vehicle.image && !vehicle.images.includes(undefined) && new Set(vehicle.images).size === vehicle.images.length &&
    vehicle.images.every(image => typeof image === 'string' && samucarPhotoUrl(image) === image) &&
    typeof vehicle.url === 'string' && vehicle.url.startsWith(ADVERT_BASE) &&
    validSlug(vehicle.url.slice(ADVERT_BASE.length), vehicle.id);
}

export function validateSamucarStock(items, currentYear = new Date().getUTCFullYear()) {
  if (!Array.isArray(items) || items.length > MAX_VEHICLES) return false;
  const ids = new Set();
  for (const item of items) {
    if (!validVehicle(item, currentYear) || ids.has(item.id)) return false;
    ids.add(item.id);
  }
  return true;
}

function publicStockCount(html) {
  const section = html.match(/<section\b[^>]*\sid=["']stock["'][^>]*>([\s\S]*?)<\/section\s*>/i);
  const count = section?.[1].match(/<strong\b[^>]*>\s*(\d+)\s*<\/strong>(?:\s|<!--\s*-->|&nbsp;)*viaturas? encontradas?/i);
  if (!count || Number(count[1]) > MAX_VEHICLES) throw fail('samucar_stock_schema_changed');
  return Number(count[1]);
}

function flightInventories(html) {
  const chunks = [];
  for (const script of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)) {
    const call = script[1].match(/^\s*self\.__next_f\.push\((\[[\s\S]*\])\)\s*;?\s*$/);
    if (!call) continue;
    const chunk = JSON.parse(call[1]);
    if (chunk[0] === 1 && typeof chunk[1] === 'string') chunks.push(chunk[1]);
  }
  const inventories = [];
  for (const line of chunks.join('').split('\n')) {
    const row = line.match(/^[0-9a-f]+:([\[{].*)$/s);
    if (!row?.[1].includes('"vehicles"')) continue;
    const pending = [JSON.parse(row[1])];
    while (pending.length) {
      const node = pending.pop();
      if (!node || typeof node !== 'object') continue;
      for (const [key, value] of Object.entries(node)) {
        if (key === 'vehicles') inventories.push(value);
        else if (value && typeof value === 'object') pending.push(value);
      }
    }
  }
  return inventories;
}

function publicVehicle(vehicle, id) {
  if (!validText(vehicle.brand, 100) || !validText(vehicle.model, 200) ||
      typeof vehicle.version !== 'string' || vehicle.version.length > 200 ||
      /[\u0000-\u001f<>]/.test(vehicle.version) || !Array.isArray(vehicle.photos) ||
      vehicle.photos.length > MAX_PHOTOS) throw fail('samucar_stock_invalid_vehicle');
  const images = vehicle.photos.map(samucarPhotoUrl);
  const url = `${ADVERT_BASE}${vehicle.slug}`;
  const technicalData = technicalDataFromCanonicalText(advertisedTechnicalText(extractAdvertisedTechnicalData(vehicle)), url);
  return {
    id,
    title: normalize(`${vehicle.brand} ${vehicle.model} ${vehicle.version}`),
    brand: normalize(vehicle.brand),
    year: vehicle.year,
    mileage: vehicle.kms,
    price: vehicle.price,
    fuel: vehicle.fuel,
    image: images[0],
    images,
    url,
    ...technicalData,
  };
}

export function parseSamucarStock(html, currentYear = new Date().getUTCFullYear()) {
  if (typeof html !== 'string') throw fail('samucar_stock_schema_changed');
  const expectedCount = publicStockCount(html);
  let inventories;
  try { inventories = flightInventories(html); }
  catch { throw fail('samucar_stock_schema_changed'); }
  if (inventories.length !== 1 || !Array.isArray(inventories[0]) || inventories[0].length > MAX_VEHICLES) {
    throw fail('samucar_stock_schema_changed');
  }

  // Compare against the server-rendered count before treating any car as gone.
  const ids = new Set();
  const vehicles = [];
  let activeCount = 0;
  for (const entry of inventories[0]) {
    const id = isRecord(entry) ? publicId(entry.id) : null;
    if (!id || ids.has(id) || !validSlug(entry.slug, id) || typeof entry.active !== 'boolean' ||
        !STATUS.has(entry.status) || !SOURCE_FUELS.has(entry.fuel)) throw fail('samucar_stock_invalid_vehicle');
    ids.add(id);
    if (entry.active) activeCount++;
    if (entry.active && entry.status === 'available' && ELECTRIFIED_FUELS.has(entry.fuel)) vehicles.push(publicVehicle(entry, id));
  }

  if (activeCount !== expectedCount) throw fail('samucar_stock_incomplete_inventory');
  if (!validateSamucarStock(vehicles, currentYear)) throw fail('samucar_stock_invalid_vehicle');
  return vehicles;
}

export async function readSamucarStock({ fetchImpl = fetch, now = Date.now, timeoutMs = 12_000, maxInventoryBytes = MAX_BYTES } = {}) {
  const timeout = Number.isSafeInteger(timeoutMs) && timeoutMs > 0 ? Math.min(timeoutMs, 30_000) : 12_000;
  const limit = Number.isSafeInteger(maxInventoryBytes) && maxInventoryBytes > 0 ? Math.min(maxInventoryBytes, MAX_BYTES) : MAX_BYTES;
  const url = `${ORIGIN}/`;
  let html;
  try {
    const response = await fetchImpl(url, {
      method: 'GET', headers: { Accept: 'text/html' }, cache: 'no-store',
      redirect: 'error', signal: AbortSignal.timeout(timeout),
    });
    if (response.url && response.url !== url) {
      await response.body?.cancel().catch(() => {});
      throw fail('source_unavailable');
    }
    html = await readInventory(response, limit);
  } catch (error) {
    if (error?.name === 'AbortError' || error?.name === 'TimeoutError') throw fail('samucar_stock_timeout');
    if (error?.code === 'source_too_large') throw fail('samucar_stock_too_large');
    if (error?.code === 'source_invalid_encoding') throw fail('samucar_stock_schema_changed');
    throw fail('samucar_stock_unavailable');
  }
  return parseSamucarStock(html, new Date(now()).getUTCFullYear());
}

// Existing hybrid-only callers keep the same contract during rollout.
export function validateSamucarHybrids(items, year) {
  return validateSamucarStock(items, year) && items.every(item => HYBRID_FUELS.has(item.fuel));
}
export function parseSamucarHybrids(html, year) {
  return parseSamucarStock(html, year).filter(item => HYBRID_FUELS.has(item.fuel));
}
export async function readSamucarHybrids(options) {
  return (await readSamucarStock(options)).filter(item => HYBRID_FUELS.has(item.fuel));
}
