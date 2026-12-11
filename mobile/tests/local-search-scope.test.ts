import assert from 'node:assert/strict';
import test from 'node:test';
import { addSavedSearch, cleanSavedSearches, MAX_SAVED_SEARCH_STORAGE_CHARS, sanitizeSearch, savedSearchKey, savedSearchTitle, serializeSavedSearches, type SavedSearch } from '../src/saved-searches.ts';
import { catalogueQuery, MAX_SHARED_SEARCHES, normalizeShared, prepareSharedSearchImport, sharedQuery, sharedSearchUrl } from '../src/cloud-guardados.ts';
import { portalCatalogueUrl } from '../src/portal.ts';
import { filterSmartVehicles } from '../src/smart-search.ts';
import { refreshSearchAlerts, searchAlertKey, searchAlertStatus, toggleSearchAlert } from '../src/search-alerts.ts';
import type { Snapshot, Vehicle } from '../src/catalogue.ts';
import { canonicalSearch } from './fixtures/pesquisa-partilhada-e7a9fd3.mjs';

const neutral: SavedSearch = { query: '', fuel: 'all', brand: 'all', maxPrice: null, sort: 'portal' };
const scoped: SavedSearch = { ...neutral, favoritesOnly: true };
const regular: SavedSearch = { ...neutral, brand: 'Renault', maxPrice: 30000 };
const car = (id: string, extra: Partial<Vehicle> = {}): Vehicle => ({ id, title: 'Renault Zoe', brand: 'Renault', price: 20000,
  year: 2022, mileage: 10000, fuel: 'Elétrico', fuelGroup: 'electric', image: '', images: [], url: '', ...extra });
const rows = [car('ID00001', { aliases: ['ID00009'] }), car('ID00002'), car('ID00003', { price: 35000 })];
const stock: Snapshot = { schema: 'eletrigo-marketplace-v1', revision: 'a'.repeat(64), updatedAt: '2026-12-11T00:00:00Z', items: rows };

test('local searches retain every entry beyond twelve; a size refusal keeps the original history intact', () => {
  const many = Array.from({ length: 30 }, (_, n): SavedSearch => ({ ...regular, query: 'Pesquisa ' + n }));
  const source = JSON.stringify(many);
  assert.deepEqual(cleanSavedSearches(JSON.parse(source)), many);
  const added = addSavedSearch(many, scoped);
  assert.equal(added.result, 'saved');
  assert.equal(added.items.length, 31);
  assert.deepEqual(JSON.parse(serializeSavedSearches(added.items)!).items, added.items);
  assert.equal(JSON.stringify(many), source);

  const oversized = Array.from({ length: 2000 }, (_, n): SavedSearch => ({ ...regular, query: String(n).padStart(4, '0') + 'x'.repeat(190) }));
  const original = JSON.stringify(oversized);
  assert.ok(original.length > MAX_SAVED_SEARCH_STORAGE_CHARS);
  assert.equal(cleanSavedSearches(oversized).length, oversized.length, 'restoration never silently truncates the local history');
  assert.equal(serializeSavedSearches(oversized), null, 'persistence refuses the whole oversized document');
  assert.deepEqual(addSavedSearch(oversized, scoped), { result: 'storage-limit', items: oversized });
  assert.equal(JSON.stringify(oversized), original);
});

test('favorite scope is a distinct saved criterion without freezing vehicle IDs', () => {
  assert.equal(sanitizeSearch(neutral), null);
  assert.deepEqual(sanitizeSearch({ ...scoped, favoriteIds: ['ID00001'] }), scoped);
  assert.equal(sanitizeSearch({ ...neutral, favoritesOnly: 'true' }), null);
  assert.equal(savedSearchTitle(scoped, String), 'Favoritos');
  assert.equal(savedSearchKey({ ...regular, favoritesOnly: false }), savedSearchKey(regular));
  assert.notEqual(savedSearchKey({ ...regular, favoritesOnly: true }), savedSearchKey(regular));
  const existing = addSavedSearch([], regular).items;
  const added = addSavedSearch(existing, { ...regular, favoritesOnly: true, favoriteIds: ['ID00001'] });
  assert.equal(added.result, 'saved');
  assert.equal(added.items.length, 2);
  assert.doesNotMatch(serializeSavedSearches(added.items)!, /favoriteIds|ID00001/);
  assert.deepEqual(cleanSavedSearches(JSON.parse(serializeSavedSearches(added.items)!).items), added.items);
});

test('literal case and accent variants survive restoration as distinct local searches', () => {
  const variants = ['Tesla', 'tesla', 'Tésla'].map(query => ({ ...neutral, query }));
  const original = JSON.stringify(variants);
  assert.equal(new Set(variants.map(savedSearchKey)).size, 3);
  assert.deepEqual(cleanSavedSearches(JSON.parse(original)), variants);
  assert.equal(addSavedSearch(variants.slice(0, 1), variants[1]).result, 'saved');
  assert.equal(addSavedSearch(variants, { ...variants[0], query: ' Tesla ' }).result, 'duplicate');
  assert.notEqual(savedSearchKey({ ...regular, brand: 'Renault' }), savedSearchKey({ ...regular, brand: 'renault' }));
  assert.notEqual(savedSearchKey({ ...regular, location: 'Évora' }), savedSearchKey({ ...regular, location: 'Evora' }));
  assert.equal(JSON.stringify(variants), original);
});

test('reopened favorite searches use the current local selection and its aliases with all remaining criteria', () => {
  const search = sanitizeSearch({ ...regular, favoritesOnly: true })!;
  assert.deepEqual(filterSmartVehicles(rows, { ...search, favoriteIds: ['ID00009'] }).map(v => v.id), ['ID00001']);
  assert.deepEqual(filterSmartVehicles(rows, { ...search, favoriteIds: ['ID00002', 'ID00003'] }).map(v => v.id), ['ID00002']);
  assert.deepEqual(filterSmartVehicles(rows, { ...search, favoriteIds: [] }), []);
  const query = catalogueQuery(search);
  assert.equal(new URLSearchParams(query).get('favoritos'), '1');
  assert.equal(new URL(portalCatalogueUrl(search)).searchParams.get('favoritos'), '1');
  assert.equal(new URL(portalCatalogueUrl(scoped)).searchParams.toString(), 'favoritos=1');
  assert.doesNotMatch(query, /ID000/);
});

test('favorite-scoped searches cannot be widened into account queries or enabled as catalogue alerts', () => {
  const search = { ...regular, favoritesOnly: true };
  const publicQuery = catalogueQuery(search);
  assert.throws(() => canonicalSearch(publicQuery), 'the exact server contract excludes browser favorites');
  assert.equal(sharedQuery(search), '');
  assert.throws(() => sharedSearchUrl(publicQuery));
  assert.throws(() => normalizeShared({ version: 1, favorites: [], searches: [{ query: publicQuery, enabled: false, unread: [] }], account: { name: 'Teste' } }));
  assert.equal(searchAlertKey(search), '');
  assert.equal(searchAlertStatus({}, search, stock).eligible, false);
  assert.equal(toggleSearchAlert({}, search, stock).result, 'ineligible');
  assert.deepEqual(Object.keys(refreshSearchAlerts({}, stock, [regular, search], true)), [searchAlertKey(regular)]);
  assert.deepEqual(prepareSharedSearchImport([search, regular]), { queries: [sharedQuery(regular)], skipped: 1 });
});

test('account imports respect the twelve-query capacity and report exclusions without changing local searches', () => {
  const local = Array.from({ length: 20 }, (_, n): SavedSearch => ({ ...neutral, maxPrice: 10000 + n * 1000 }));
  const searches = [...local, scoped, { ...regular, minPrice: 50000 }];
  const original = JSON.stringify(searches);
  const existing = local.slice(0, 9).map(sharedQuery);
  const prepared = prepareSharedSearchImport(searches, existing);
  assert.deepEqual(prepared, { queries: local.slice(9, 12).map(sharedQuery), skipped: 10 });
  assert.equal(new Set([...existing, ...prepared.queries]).size, MAX_SHARED_SEARCHES);
  assert.deepEqual(prepareSharedSearchImport(local, local.slice(0, 12).map(sharedQuery)), { queries: [], skipped: 8 });
  assert.equal(JSON.stringify(searches), original);
  assert.equal(cleanSavedSearches(searches).length, searches.length);
});
