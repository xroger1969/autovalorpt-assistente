import assert from 'node:assert/strict';
import test from 'node:test';
import { favoriteSummary, accountFavoriteRows, removeFavoriteIds } from '../src/favorite-management.ts';
import { initialAlerts, observeStock, restoreAlerts, type AlertState } from '../src/stock-alerts.ts';
import { countSearchUnread, readSearchAlert, refreshSearchAlerts, searchAlertKey, searchAlertStatus, toggleSearchAlert } from '../src/search-alerts.ts';
import type { Snapshot, Vehicle } from '../src/catalogue.ts';
import type { SavedSearch } from '../src/saved-searches.ts';

const vehicle = (id: string, price: number, extra: Partial<Vehicle> = {}): Vehicle => ({
  id, title: 'Renault Zoe ' + id, brand: 'Renault', model: 'Zoe', year: 2022,
  mileage: 10000, price, fuel: 'Elétrico', fuelGroup: 'electric', image: '', images: [], url: '', ...extra,
});
const snapshot = (n: number, items: Vehicle[]): Snapshot => ({ schema: 'eletrigo-marketplace-v1', revision: String(n).padStart(64, '0'), updatedAt: new Date(Date.UTC(2026, 11, n)).toISOString(), items });
const search: SavedSearch = { query: '', fuel: 'electric', brand: 'all', maxPrice: 30000, sort: 'portal' };
const old = snapshot(1, [vehicle('ID00001', 31000), vehicle('ID00002', 20000)]);
const fresh = snapshot(2, [vehicle('ID00001', 29000), vehicle('ID00002', 19000), vehicle('ID00003', 25000)]);
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') { Object.freeze(value); for (const child of Object.values(value)) freeze(child); }
  return value;
}

test('favorites include confirmed missing references and aliases without removing them on uncertain stock', () => {
  const car = vehicle('ID00001', 20000, { aliases: ['ID00009'] });
  const ids = freeze(['ID00001', 'ID00009', 'ID00002']);
  assert.deepEqual(favoriteSummary(ids, [car], true), { total: 2, available: 1, missing: 1, missingIds: ['ID00002'] });
  assert.deepEqual(favoriteSummary(ids, [], false), { total: 3, available: 0, missing: null, missingIds: [] });
  assert.deepEqual(accountFavoriteRows(ids, [car], true).map(row => [row.id, row.status]), [['ID00001', 'available'], ['ID00009', 'available'], ['ID00002', 'missing']]);
  assert.equal(accountFavoriteRows(['ID00002'], [], true)[0].title, 'Viatura ID00002');
  assert.equal(accountFavoriteRows(['ID00001'], [car], false)[0].status, 'unconfirmed');
  assert.deepEqual(removeFavoriteIds(ids, ['ID00002']), ['ID00001', 'ID00009']);
  assert.deepEqual(ids, ['ID00001', 'ID00009', 'ID00002']);
});

test('per-search opt-in detects an existing car entering a budget and new stock; repeated refresh and ordering do not duplicate', () => {
  const disabled = observeStock(initialAlerts(), old, [], [search]);
  assert.equal(searchAlertStatus(disabled.searches, search, old).enabled, false);
  const enabled = toggleSearchAlert(disabled.searches, search, old);
  assert.equal(enabled.result, 'enabled');
  const baseline = freeze({ ...disabled, searches: enabled.records });
  const before = JSON.stringify(baseline);
  const state = observeStock(baseline, fresh, ['ID00002'], [search]);
  assert.deepEqual(searchAlertStatus(state.searches, search, fresh).ids, ['ID00001', 'ID00003']);
  assert.deepEqual(state.events.map(event => [event.kind, event.id]), [['price', 'ID00002']]);
  assert.equal(countSearchUnread(state.searches, [search, { ...search, sort: 'price-asc' }], fresh), 2);
  assert.equal(observeStock(state, fresh, ['ID00002'], [search]), state);
  assert.equal(observeStock(state, old, ['ID00002'], [search]), state);
  assert.equal(JSON.stringify(baseline), before);
});

test('seen references survive alias changes, acknowledgement and a temporary departure from the matching set', () => {
  let records = toggleSearchAlert({}, search, old).records;
  records = refreshSearchAlerts(records, fresh, [search]);
  records = readSearchAlert(records, search, fresh);
  const outside = snapshot(3, [vehicle('ID00001', 35000), vehicle('ID00002', 19000), vehicle('ID00003', 25000)]);
  records = refreshSearchAlerts(records, outside, [search]);
  const returned = snapshot(4, [vehicle('ID00011', 29000, { aliases: ['ID00001'] }), vehicle('ID00002', 19000), vehicle('ID00003', 25000)]);
  records = refreshSearchAlerts(records, returned, [search]);
  assert.deepEqual(searchAlertStatus(records, search, returned).ids, []);
  assert.ok(records[searchAlertKey(search)].seen.includes('ID00011'));
  assert.equal(searchAlertStatus(records, search, null).available, false);
  assert.equal(readSearchAlert(records, search, null), records);
  assert.equal(toggleSearchAlert(records, search, null).result, 'disabled');
  assert.equal(toggleSearchAlert({}, search, null).result, 'unavailable');
});

test('disable and re-enable uses a new baseline, and deleting the last saved form removes only its own alert', () => {
  const other: SavedSearch = { ...search, brand: 'Renault', maxPrice: 25000 };
  let records = toggleSearchAlert({}, search, old).records;
  records = toggleSearchAlert(records, other, old).records;
  records = refreshSearchAlerts(records, fresh, [search, other]);
  const disabled = toggleSearchAlert(records, search, fresh);
  assert.equal(disabled.result, 'disabled');
  const enabled = toggleSearchAlert(disabled.records, search, fresh);
  assert.equal(searchAlertStatus(enabled.records, search, fresh).unread, 0);
  assert.equal(searchAlertStatus(enabled.records, other, fresh).unread, 1);
  const remaining = refreshSearchAlerts(enabled.records, fresh, [{ ...search, sort: 'price-asc' }]);
  assert.deepEqual(Object.keys(remaining), [searchAlertKey(search)]);
});

test('version-one migration preserves every old event and preference, while new searches require opt-in', () => {
  const legacy = {
    version: 1, enabled: { arrival: true, price: false, unavailable: true },
    baseline: { revision: old.revision, date: old.updatedAt, schema: old.schema, rows: old.items.map(({ id, title, price }) => ({ id, title, price })) },
    events: [{ key: 'old-event', id: 'ID00002', kind: 'arrival', title: 'Aviso anterior', detail: 'Entrada já registada.', date: old.updatedAt, unread: true }],
  };
  const source = JSON.stringify(legacy);
  const restored = restoreAlerts(source);
  assert.equal(restored.migration?.arrivalEnabled, true);
  const migrated = observeStock(freeze(restored), old, [], [search]);
  assert.equal(migrated.version, 2);
  assert.equal(migrated.migration, undefined);
  assert.deepEqual(migrated.events, legacy.events);
  assert.deepEqual(migrated.enabled, legacy.enabled);
  assert.equal(searchAlertStatus(migrated.searches, search, old).enabled, true);
  assert.equal(searchAlertStatus(migrated.searches, search, old).unread, 0);
  const other: SavedSearch = { ...search, maxPrice: 15000 };
  const next = observeStock(migrated, fresh, [], [search, other]);
  assert.equal(searchAlertStatus(next.searches, other, fresh).enabled, false);
  assert.deepEqual(restoreAlerts(JSON.stringify(next)), next);
  const optedOut = restoreAlerts(JSON.stringify({ ...legacy, enabled: { ...legacy.enabled, arrival: false } }));
  assert.equal(searchAlertStatus(observeStock(optedOut, old, [], [search]).searches, search, old).enabled, false);
  assert.equal(JSON.stringify(legacy), source);
});

test('migration keeps previously enabled searches beyond the new ten-alert limit without allowing extra opt-ins', () => {
  const choices = Array.from({ length: 12 }, (_, i): SavedSearch => ({ ...search, maxPrice: 10000 + i * 1000 }));
  const legacy: AlertState = { ...initialAlerts(), migration: { arrivalEnabled: true } };
  const migrated = observeStock(legacy, old, [], choices);
  assert.equal(Object.keys(migrated.searches).length, 12);
  assert.equal(toggleSearchAlert(migrated.searches, { ...search, maxPrice: 99000 }, old).result, 'limit');
  let records = {};
  for (const choice of choices.slice(0, 10)) records = toggleSearchAlert(records, choice, old).records;
  assert.equal(toggleSearchAlert(records, choices[10], old).result, 'limit');
});

test('corrupt persisted alert data is rejected and an invalid historical search does not interrupt valid migration', () => {
  const source = { ...initialAlerts(), searches: { [searchAlertKey(search)]: { seen: ['bad-id'], unread: [] } } };
  assert.throws(() => restoreAlerts(JSON.stringify(source)));
  assert.throws(() => restoreAlerts(JSON.stringify({ ...initialAlerts(), version: '2' })));
  const invalid = { ...search, minPrice: 40000 };
  const migrated = observeStock({ ...initialAlerts(), migration: { arrivalEnabled: true } }, old, [], [search, invalid]);
  assert.deepEqual(Object.keys(migrated.searches), [searchAlertKey(search)]);
  assert.equal(toggleSearchAlert(migrated.searches, invalid, old).result, 'ineligible');
});
