import assert from 'node:assert/strict';
import test from 'node:test';
import { modelsForBrand, filtersAfterBrandChange } from '../src/model-choices.ts';
import { advertisedTechnicalData, technicalSourceNote } from '../src/technical.ts';

const cars = [
  { brand: 'Renault', model: 'Zoe' }, { brand: 'BMW', model: 'X1' },
  { brand: 'BMW', model: 'i3' }, { brand: 'Renault', model: 'Zoe' },
  { brand: 'Citroën', model: 'ë-C4' }, { brand: 'Renault' },
];

test('model choices follow the selected brand and never offer unrelated models', () => {
  assert.deepEqual(modelsForBrand(cars, 'BMW'), ['i3', 'X1']);
  assert.deepEqual(modelsForBrand(cars, 'renault'), ['Zoe']);
  assert.deepEqual(modelsForBrand(cars, 'Citroen'), ['ë-C4']);
  assert.deepEqual(modelsForBrand(cars, 'Audi'), []);
  assert.equal(modelsForBrand(cars).length, 4);
});

test('changing brand releases an incompatible model while preserving all other criteria', () => {
  const saved = { model: 'Zoe', minBattery: 40, maxMileage: 70000 };
  const changed = filtersAfterBrandChange(saved, 'Renault', 'BMW');
  assert.deepEqual(changed, { model: '', minBattery: 40, maxMileage: 70000 });
  assert.deepEqual(saved, { model: 'Zoe', minBattery: 40, maxMileage: 70000 });
  assert.strictEqual(filtersAfterBrandChange(saved, 'Renault', 'renault'), saved);
  assert.equal(filtersAfterBrandChange(saved, 'Renault', 'all').model, '');
});

test('cards, details and comparison use announced values with Portuguese decimal formatting', () => {
  assert.deepEqual(advertisedTechnicalData({ batteryKwh: 50.2, rangeKm: 310 }), {
    battery: '50,2 kWh', range: '310 km', summary: '50,2 kWh · 310 km WLTP',
  });
  assert.deepEqual(advertisedTechnicalData({ batteryKwh: null, rangeKm: 300 }), {
    battery: '', range: '300 km', summary: '300 km WLTP',
  });
  assert.deepEqual(advertisedTechnicalData({}), { battery: '', range: '', summary: '' });
  for (const invalid of [0, -1, NaN, Infinity, 2001]) {
    assert.equal(advertisedTechnicalData({ batteryKwh: invalid, rangeKm: invalid }).summary, '');
  }
});

test('technical provenance distinguishes advertised and reviewed data without exposing internal codes', () => {
  assert.match(technicalSourceNote('advertised-title')!, /título do anúncio, não confirmado/);
  assert.match(technicalSourceNote('reviewed')!, /revistos pela administração/);
  assert.match(technicalSourceNote('reviewed')!, /Não equivalem a medição/);
  for (const unknown of [undefined, '', 'future-source']) assert.equal(technicalSourceNote(unknown), null);
});
