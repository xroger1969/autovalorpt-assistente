import test from 'node:test';
import assert from 'node:assert/strict';
import { createWhatsAppCatalogFeed } from '../lib/whatsapp-catalog-feed.js';
import { stockFeedRow } from '../lib/stock-source.js';
import { memoryBlob } from './helpers/memory-blob.mjs';

const vehicle = { id: 'ID8Q1uYP', title: 'Renault Zoe (c/ Bateria) Intens 50', brand: 'Renault',
  year: 2020, mileage: 139000, fuel: 'Elétrico', price: '13990.00 EUR',
  link: 'https://www.standvirtual.com/carros/anuncio/renault-zoe-ver-intens-50-ID8Q1uYP.html',
  image: 'https://ireland.apollo.olxcdn.com/v1/files/zoe-cover/image', batteryKwh: 52, advertisedRangeKm: 395 };

async function exportWithManualDescription(description, overrides = {}) {
  const blob = memoryBlob(); let effective;
  const feed = createWhatsAppCatalogFeed({ storage: blob.storage,
    samucar: { latest: async () => ({ items: [] }) },
    ownerEdits: { project: async vehicles => {
      effective = { ...vehicles[0], description };
      return { items: [effective] };
    } },
  });
  const result = await feed.snapshot([stockFeedRow({ ...vehicle, ...overrides })]);
  assert.equal(effective.description, description, 'the saved/effective manual description is never modified');
  assert.equal(result.vehicles[0].description, description);
  assert.ok(blob.calls.every(call => !String(call.path).includes('stock-owner-edits')));
  return result.items[0].description;
}

test('WhatsApp adds announced source facts after the real Zoe manual guarantee text', async () => {
  const manual = 'Renault Zoe (c/ Bateria) Intens 50. Elétrico. 2020. 139 000 km.\nGarantia';
  assert.equal(await exportWithManualDescription(manual),
    `${manual}\n\nDados anunciados da viatura:\nBateria: 52 kWh. Autonomia anunciada: até 395 km (ciclo não indicado).`);
});

test('WhatsApp preserves existing, conflicting and uncertain manual technical statements without duplicates', async () => {
  for (const manual of [
    'Bateria: 52 kWh. Autonomia anunciada: até 395 km. Garantia.',
    'Bateria: 41kWh. Autonomia WLTP: 300 km.',
    'Autonomia real: 300 km.',
    'Capacidade da bateria por confirmar.',
    'Bateria não indicada.',
  ]) assert.equal(await exportWithManualDescription(manual), manual);
});

test('WhatsApp keeps manual text unchanged when the source has no technical measurements', async () => {
  const manual = 'Viatura revista.\nGarantia incluída.';
  assert.equal(await exportWithManualDescription(manual, { batteryKwh: undefined, advertisedRangeKm: undefined }), manual);
});
