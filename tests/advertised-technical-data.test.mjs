import test from 'node:test';
import assert from 'node:assert/strict';
import { extractAdvertisedTechnicalData as extract, advertisedTechnicalText, technicalDataFromCanonicalText } from '../lib/advertised-technical-data.js';

test('Zoe advert preserves 52 kWh and 395 km as advertised, without inventing WLTP or usable capacity', () => {
  const data = extract({ description: '<p>Bateria: 52 kWh</p><p>Autonomia: até 395 km</p>' });
  assert.deepEqual(data, { batteryKwh: 52, advertisedRangeKm: 395, rangeStandard: 'unspecified' });
  assert.deepEqual(technicalDataFromCanonicalText(advertisedTechnicalText(data), 'https://source.example/ad'),
    { ...data, technicalSource: 'https://source.example/ad' });
});

test('explicit WLTP combined and decimal battery capacity are distinct from real and urban ranges', () => {
  assert.deepEqual(extract({ description: 'Bateria útil: 13,6 kWh. Autonomia WLTP combinada: até 54 km. Autonomia real: 40 km. Autonomia WLTP urbana: 72 km.' }),
    { batteryKwh: 13.6, batteryCapacityType: 'usable', rangeKm: 54, rangeStandard: 'WLTP' });
  for (const description of ['Autonomia WLTP urbana: 500 km', 'Autonomia WLTP em ciclo urbano: 500 km', 'Autonomia real: 330 km', 'Autonomia NEDC: 400 km',
    'Autonomia total: 900 km', 'Autonomia conjunta a gasolina e elétrica: 900 km']) {
    assert.deepEqual(extract({ description }), {});
  }
});

test('model numbers, charging power, consumption, odometers and conflicting capacities are not facts', () => {
  for (const description of [
    'Renault Zoe Intens 50. 139 000 km. Potência: 100 kW.',
    'Carregamento de bateria a 50 kW. Consumo 15 kWh/100 km.',
    'Bateria: 52 kWh. Bateria: 41 kWh.',
    'Autonomia WLTP: 395 km. Autonomia WLTP: 300 km.',
    'Quilometragem 139 100 km, pedir informações sobre autonomia.',
    'Quilometragem 139.100 km, pedir informações sobre autonomia.',
    'Quilometragem 139,100 km, pedir informações sobre autonomia.',
  ]) assert.deepEqual(extract({ description }), {});
  assert.deepEqual(technicalDataFromCanonicalText('A melhor bateria de 52 kWh, autonomia 395 km.', 'url'), {});
});

test('unqualified structured range never becomes WLTP and source conflicts suppress the disputed value', () => {
  const attributes = [{ key: 'battery_capacity', value: '52' }, { key: 'electric_range', value: '395' }];
  assert.deepEqual(extract({ attributes }), { batteryKwh: 52, advertisedRangeKm: 395, rangeStandard: 'unspecified' });
  assert.deepEqual(extract({ attributes, description: 'Bateria: 41 kWh.' }), { advertisedRangeKm: 395, rangeStandard: 'unspecified' });
  assert.deepEqual(extract({ attributes, description: 'Bateria: 52 kWh. Bateria: 41 kWh.' }), { advertisedRangeKm: 395, rangeStandard: 'unspecified' });
  assert.deepEqual(extract({ attributes: [{ key: 'battery_capacity', value: '50 kW' }] }), {});
});
