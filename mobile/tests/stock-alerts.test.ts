import assert from 'node:assert/strict';
import test from 'node:test';
import { initialAlerts, observeStock, restoreAlerts } from '../src/stock-alerts.ts';
import type { Snapshot, Vehicle } from '../src/catalogue.ts';
import type { SavedSearch } from '../src/saved-searches.ts';
import { technicalSheet } from '../src/technical.ts';
import { toggleSearchAlert, searchAlertStatus } from '../src/search-alerts.ts';

const car = (id: string, price: number, fuel = 'Elétrico'): Vehicle => ({
  id, title: 'Viatura ' + id, price, brand: 'Teste', year: 2025, mileage: 1000,
  fuel, url: '', image: '', images: [],
});
const first = car('ID00001', 20000), retired = car('ID00002', 25000), arrival = car('ID00003', 19000);
const search: SavedSearch = { query: 'elétrico até 20 mil', brand: 'all', maxPrice: null, fuel: 'all', sort: 'price-asc' };
function snapshot(n: number, items: Vehicle[]): Snapshot {
  return { revision: String(n).padStart(64, '0'), updatedAt: new Date(Date.UTC(2026, 10, n)).toISOString(), items };
}
const old = snapshot(1, [first, retired]);
const fresh = snapshot(2, [{ ...first, price: 18000 }, arrival, car('ID00004', 17000, 'Híbrido')]);

test('baseline is silent, search arrivals are explicit and favorites retain drops and withdrawals', () => {
  const baseline = observeStock(initialAlerts(), old, [], []);
  assert.deepEqual(baseline.events, []);
  const enabled = { ...baseline, searches: toggleSearchAlert(baseline.searches, search, old).records };
  const state = observeStock(enabled, fresh, [first.id, retired.id], [search]);
  assert.deepEqual(state.events.map(e => [e.kind, e.id]), [['price', first.id], ['unavailable', retired.id]]);
  assert.deepEqual(searchAlertStatus(state.searches, search, fresh).ids, [arrival.id]);
  assert.match(state.events[0].detail.replace(/\s/g, ''), /20000€.*18000€/);
  assert.deepEqual(restoreAlerts(JSON.stringify(state)), state);
  assert.equal(observeStock(state, fresh, [first.id], [search]), state);
  assert.equal(observeStock(state, old, [first.id], [search]), state);
});
test('each disabled type follows the stock with no backlog after re-enabling', () => {
  for (const kind of ['price', 'unavailable'] as const) {
    const baseline = observeStock(initialAlerts(), old, [], []);
    baseline.enabled[kind] = false;
    const state = observeStock(baseline, fresh, [first.id, retired.id], [search]);
    assert.equal(state.events.length, 1);
    assert.ok(state.events.every(e => e.kind !== kind));
    state.enabled[kind] = true;
    assert.deepEqual(observeStock(state, snapshot(3, fresh.items), [first.id, retired.id], [search]).events, state.events);
  }
});
test('price increases, removed preferences and unmatched entries do not generate alerts', () => {
  const baseline = observeStock(initialAlerts(), old, [], []);
  assert.deepEqual(observeStock(baseline, snapshot(2, [{ ...first, price: 23000 }, arrival]), [first.id], []).events, []);
});
test('valid empty inventory reports removal once, journal stays bounded, invalid storage preserves existing data', () => {
  const rows = Array.from({length: 80}, (_,i) => car('ID' + String(i).padStart(5,'0'), 6000+i));
  const state = observeStock(initialAlerts(), snapshot(1, rows), [], []);
  const removed = observeStock(state, snapshot(2, []), rows.map(r => r.id), [search]);
  assert.equal(removed.events.length, 60);
  assert.equal(new Set(removed.events.map(e => e.key)).size, 60);
  assert.deepEqual(restoreAlerts(null), initialAlerts());
  for (const raw of ['{', '{"version":2}', JSON.stringify({...state, baseline: { ...state.baseline, rows: [{}] }})]) assert.throws(() => restoreAlerts(raw));
});
test('technical data is specific to the reviewed listing, trim and year, with no inferred battery health', () => {
  const item = { id: 'ID8Q1n7N', brand: 'Peugeot', title: 'Peugeot e-2008 50 kWh Active Pack', year: 2021 };
  const sheet = technicalSheet(item);
  assert.match(sheet.source!.url, /^https:\/\/www\.media\.stellantis\.com\//);
  assert.match(sheet.rows.find(r => r.key === 'battery')!.value, /50 kWh/);
  assert.equal(sheet.rows.find(r => r.key === 'soh')!.value, 'Por confirmar');
  for (const changed of [{ id: 'ID12345' }, { year: 2020 }, { title: 'Peugeot e-2008' }, { brand: 'Outra' }]) {
    const result = technicalSheet({ ...item, ...changed });
    assert.equal(result.source, null);
    assert.ok(result.rows.every(row => row.value === 'Por confirmar'));
  }
});
