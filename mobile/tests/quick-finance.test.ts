import test from 'node:test';
import assert from 'node:assert/strict';
import {
  eligibleTerm, fullSimulatorUrl, financeListingUrl, QUICK_TERMS, referenceAmount,
  type CreditLimits,
} from '../src/quick-finance.ts';

const limits: CreditLimits = {
  minAmount: 5000, maxAmount: 75000, amountStep: 500,
  minMonths: 24, maxMonths: 120, monthStep: 6,
};

test('compact slider only uses requested terms', () => {
  assert.deepEqual(QUICK_TERMS, [60, 72, 84, 120]);
  for (const months of QUICK_TERMS) assert.equal(eligibleTerm(months, limits), true);
  assert.equal(eligibleTerm(72, { ...limits, maxMonths: 60 }), false);
  assert.equal(eligibleTerm(84, { ...limits, monthStep: 12 }), true);
  assert.equal(eligibleTerm(72, { ...limits, monthStep: 7 }), false);
  assert.equal(eligibleTerm(72, { ...limits, minMonths: 25 }), false);
  assert.equal(eligibleTerm(73, { ...limits, minMonths: 25 }), true);
});

test('financing never silently changes advertised vehicle price', () => {
  assert.deepEqual(referenceAmount(13000, limits), { amount: 13000, differentAmount: false });
  assert.deepEqual(referenceAmount(12990, limits), { amount: 13000, differentAmount: true });
  assert.deepEqual(referenceAmount(17990, limits), { amount: 18000, differentAmount: true });
  assert.deepEqual(referenceAmount(12750, limits), { amount: 13000, differentAmount: true });
  assert.deepEqual(referenceAmount(12600, limits), { amount: 12500, differentAmount: true });
  assert.deepEqual(referenceAmount(12990.99, limits), { amount: 13000, differentAmount: true });
  assert.deepEqual(referenceAmount(5000, limits), { amount: 5000, differentAmount: false });
  assert.deepEqual(referenceAmount(75000, limits), { amount: 75000, differentAmount: false });
  assert.equal(referenceAmount(4999, limits), null);
  assert.equal(referenceAmount(2000, limits), null);
  assert.equal(referenceAmount(Number.NaN, limits), null);
  assert.equal(referenceAmount(75001, limits), null);
  assert.equal(referenceAmount(12990, { ...limits, amountStep: 10000 }), null);
});

test('open full credit simulator with selected PVP, zero entry, term and car year', () => {
  const url = new URL(fullSimulatorUrl(12990, 84, 2020));
  assert.equal(url.origin, 'https://xroger1969.github.io');
  assert.equal(url.pathname, '/CREDICARROS/');
  assert.equal(url.searchParams.get('tema'), 'eletrigo');
  assert.equal(url.searchParams.get('pvp'), '12990');
  assert.equal(url.searchParams.get('entrada'), '0');
  assert.equal(url.searchParams.get('prazo'), '84');
  assert.equal(url.searchParams.get('ano'), '2020');
  assert.equal(url.searchParams.get('tipo'), 'used');
});

test('catalogue finance link identifies the selected vehicle without including private data', () => {
  const vehicle = {
    id: 'ID8Q1pLS', title: 'ZOE Intens 50 + pack & extras', brand: 'Renault',
    mileage: 150870, fuel: 'Elétrico',
    url: 'https://www.standvirtual.com/carros/anuncio/renault-zoe-ID8Q1pLS.html',
    image: 'unused-private-test-value', contact: 'never-forward-this',
  };
  const url = new URL(fullSimulatorUrl(12990, 84, 2020, vehicle));
  assert.equal(url.searchParams.get('viatura_ref'), vehicle.id);
  assert.equal(url.searchParams.get('viatura'), vehicle.title);
  assert.equal(url.searchParams.get('marca'), vehicle.brand);
  assert.equal(url.searchParams.get('km'), '150870');
  assert.equal(url.searchParams.get('combustivel'), 'Elétrico');
  assert.equal(url.searchParams.get('anuncio'), vehicle.url);
  assert.equal(url.searchParams.get('pvp'), '12990');
  assert.equal(url.searchParams.get('ano'), '2020');
  assert.equal(url.searchParams.get('prazo'), '84');
  assert.equal(url.searchParams.get('entrada'), '0');
  assert.equal(url.searchParams.has('image'), false);
  assert.equal(url.searchParams.has('contact'), false);
  assert.equal(new URL(fullSimulatorUrl(12990, 84, 2020, {...vehicle, mileage: 0})).searchParams.get('km'), '0');
  assert.equal(new URL(fullSimulatorUrl(12990, 84, 2020, {...vehicle, mileage: null})).searchParams.has('km'), false);
  assert.equal(new URL(fullSimulatorUrl(5000, 60, null)).searchParams.has('viatura_ref'), false);
});

test('finance contact uses official listing and never accepts a destination from the client',()=>{
  assert.equal(financeListingUrl("ID8Q1pLS",84),"https://eletrigo.pt/?viatura=ID8Q1pLS&prazo=84#financiamento");
  assert.equal(financeListingUrl("ID8Q1pLS",12),"https://eletrigo.pt/?viatura=ID8Q1pLS&prazo=84#financiamento");
  assert.equal(financeListingUrl("SAMc5dce7d596a54538ae5659f545a6c684",120),"https://eletrigo.pt/?viatura=SAMc5dce7d596a54538ae5659f545a6c684&prazo=120#financiamento");
  assert.equal(financeListingUrl("aabbccdd-1111-2222-3333-aabbccddeeff",60),"https://eletrigo.pt/?viatura=aabbccdd-1111-2222-3333-aabbccddeeff&prazo=60#financiamento");
  assert.equal(financeListingUrl("https://example.invalid",84),"https://eletrigo.pt/anuncios");
  assert.equal(financeListingUrl("ID8Q1pLS&phone=1",84),"https://eletrigo.pt/anuncios");
});
