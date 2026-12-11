import test from 'node:test';
import assert from 'node:assert/strict';
import { filterVehicles, type Vehicle } from '../src/catalogue.ts';
import { filterSmartVehicles, parseSmartSearch, technicalRequestUrl } from '../src/smart-search.ts';
import { addSavedSearch, cleanSavedSearches, sanitizeSearch, type SavedSearch } from '../src/saved-searches.ts';

const car = (id: string, title: string, fuel: string, price: number, year: number | null, mileage: number | null, brand = 'Renault'): Vehicle => ({
  id, title, fuel, price, year, mileage, brand,
  image: 'https://ireland.apollo.olxcdn.com/v1/files/original/image',
  images: ['https://ireland.apollo.olxcdn.com/v1/files/original/image'],
  url: 'https://www.standvirtual.com/carros/anuncio/carro-' + id + '.html',
});
const cars = [
  car('ID00001', 'Zoe Intens', 'Elétrico', 12990, 2020, 60000),
  car('ID00002', 'SUV X', 'Elétrico', 23000, 2023, 30000, 'Kia'),
  car('ID00003', 'SUV Hybrid', 'Híbrido', 19000, 2022, 40000, 'Kia'),
  car('ID00004', 'Model 3', 'Elétrico', 28000, 2021, 90000, 'Tesla'),
  car('ID00005', 'Zoe', 'Elétrico', 11000, null, null),
  car('ID00006', 'Peugeot e-2008', 'Elétrico', 17000, 2022, 70000, 'Peugeot'),
];
const ids = (query: string, filters: Parameters<typeof filterSmartVehicles>[1] = {}) =>
  filterSmartVehicles(cars, { query, sort:'price-asc', ...filters }).map(car => car.id);

test('ordinary model queries and default order retain the existing filter behaviour', () => {
  for (const query of ['', 'Zoe', 'Peugeot e-2008', '2022', 'Model 3', 'ID00001']) {
    assert.deepEqual(filterSmartVehicles(cars, { query }), filterVehicles(cars, { query }));
  }
  assert.equal(parseSmartSearch('Peugeot e-2008').query, 'peugeot e-2008');
  assert.equal(parseSmartSearch('até 2020').maxPrice, 2020);
  assert.deepEqual(filterSmartVehicles(cars).map(car=>car.id),['ID00001','ID00002','ID00004','ID00005','ID00006','ID00003']);
  assert.deepEqual(ids('', { sort: 'price-desc' }), ['ID00004','ID00002','ID00006','ID00001','ID00005','ID00003']);
});

test('only the portal price and mileage phrases filter real catalogue facts', () => {
  assert.deepEqual(ids('elétrico até 25 mil euros'), ['ID00005','ID00001','ID00006','ID00002']);
  assert.deepEqual(ids('elétrico até 25.000 €'), ['ID00005','ID00001','ID00006','ID00002']);
  assert.deepEqual(ids('elétricos até 80 mil km'), ['ID00001','ID00006','ID00002']);
  assert.deepEqual(ids('elétrico até 25 mil € desde 2020 até 80 mil km'), []);
  assert.deepEqual(ids('elétrico até 25 mil € até 80 mil km',{minYear:2020}), ['ID00001','ID00006','ID00002']);
  assert.deepEqual(ids('SUV elétrico até 25 mil'), ['ID00002']);
  for(const query of ['híbrido desde 2021','menos de 25000 €','elétrico híbrido','híbrido com 2022'])
    assert.deepEqual(ids(query),[],query+' must retain every word accepted by the portal');
});

test('smart criteria compose with explicit filters, favorites and the electric-first order', () => {
  assert.deepEqual(ids('elétrico', { fuel: 'hybrid' }), []);
  assert.deepEqual(ids('elétrico até 25 mil euros', { maxPrice: 15000 }), ['ID00005','ID00001']);
  assert.deepEqual(ids('elétrico', { favoritesOnly: true, favoriteIds: ['ID00001','ID00003'] }), ['ID00001']);
  assert.deepEqual(ids('elétrico', { brand: 'Kia' }), ['ID00002']);
});

const query: SavedSearch = { query: 'Elétrico até 25 mil', fuel: 'all', brand: 'all', maxPrice: null, sort: 'price-asc' };
test('saved searches can be restored, deduplicated and validated independently', () => {
  const saved = addSavedSearch([], query);
  assert.equal(saved.result, 'saved');
  assert.equal(addSavedSearch(saved.items, { ...query, query: ' Elétrico até 25 mil ' }).result, 'duplicate');
  assert.equal(addSavedSearch(saved.items, { ...query, query: 'eletrico até 25 mil' }).result, 'saved');
  assert.deepEqual(cleanSavedSearches(JSON.parse(JSON.stringify(saved.items))), [query]);
  assert.deepEqual(cleanSavedSearches([{ ...query, maxPrice: -10 }, null, { ...query, fuel: 'diesel' }, query, query]), [query]);
  assert.equal(sanitizeSearch({ ...query, query: '' }), null);
  const existing = Array.from({ length: 20 }, (_, index) => ({ ...query, query: 'Pesquisa ' + index }));
  const added = addSavedSearch(existing, query);
  assert.equal(added.result, 'saved');
  assert.equal(added.items.length, 21, 'the twelve-query limit belongs only to account searches');
  assert.deepEqual(cleanSavedSearches(JSON.parse(JSON.stringify(added.items))), added.items);
});

test('technical questions include the correct vehicle and original advertisement without fabricated facts', () => {
  const url = new URL(technicalRequestUrl(cars[0], '351910000000'));
  assert.equal(url.hostname, 'wa.me');
  assert.equal(url.pathname, '/351910000000');
  const message = url.searchParams.get('text') || '';
  assert.ok(message.includes(cars[0].title));
  assert.ok(message.includes(cars[0].url));
  assert.ok(message.includes('fonte desses dados'));
  assert.ok(message.includes('SOH'));
});
