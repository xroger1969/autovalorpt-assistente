import test from 'node:test';
import assert from 'node:assert/strict';
import { applyStockSourcePolicy, normalizeConfirmedStockGroups, confirmedStockSourceGroups,
  AUTHORIZED_RESTORED_IDS, STOCK_SOURCE_POLICY_VERSION, CONFIRMED_STOCK_RELATIONS } from '../lib/stock-source-policy.js';
import { stockSelectionReview, applyStockSelection } from '../lib/stock-selection.js';

const vinA = 'WAUZZZ8V2GA123456', vinB = 'WAUZZZ8V2GA654321';
const supplier = 'ID8sellerA', owner = 'ID8sellerZ', unrelated = 'ID8other01', ignoredOther = 'ID8other02';
const ownPeugeot = 'ID8Q1n7N', supplierPeugeot = 'ID8Q1qR4';
function car(id, source, overrides = {}) {
  return { id, source, title: 'Peugeot e-2008', brand: 'Peugeot', year: 2021, mileage: 120000, fuel: 'Elétrico',
    price: '17990.00 EUR', link: 'https://www.standvirtual.com/carros/anuncio/' + id,
    image: 'https://images.example/' + id, photos: ['https://images.example/' + id], ...overrides };
}
function inventory(...rows) {
  const byId = new Map(rows.map(({ source, ...item }) => [item.id, item]));
  return { count: byId.size, items: [...byId.values()], sources: ['samucar', 'autovalorpt'].map(id =>
    ({ id, ids: rows.filter(row => row.source === id).map(row => row.id) })) };
}
function freeze(value) {
  for (const child of Object.values(value)) if (child && typeof child === 'object') freeze(child);
  return Object.freeze(value);
}
function pickAll(review) {
  return applyStockSelection(review, { revision: review.revision, mode: 'all' });
}

test('account priority replaces a confirmed selected supplier with the complete owner advert, regardless of price or lexical ID', () => {
  const raw = freeze(inventory(car(supplier, 'samucar', { vin: vinA, price: '14990.00 EUR', mileage: 120000 }),
    car(owner, 'autovalorpt', { vin: vinA, price: '18990.00 EUR', mileage: 119980 }),
    car(unrelated, 'samucar'), car(ignoredOther, 'samucar')));
  const before = JSON.stringify(raw);
  const result = applyStockSourcePolicy(raw, [supplier, unrelated], [owner, ignoredOther]);
  assert.deepEqual(result.selectedIds, [unrelated, owner].sort());
  assert.deepEqual(result.ignoredIds, [ignoredOther, supplier].sort());
  assert.deepEqual(result.changes.map(change => change.selectedId), [owner]);
  assert.equal(result.changes[0].reason, 'autovalorpt_priority');
  const chosen = raw.items.filter(item => result.selectedIds.includes(item.id)).find(item => item.id === owner);
  assert.strictEqual(chosen, raw.items.find(item => item.id === owner));
  assert.equal(chosen.price, '18990.00 EUR');
  assert.equal(chosen.mileage, 119980);
  assert.deepEqual(chosen.photos, ['https://images.example/' + owner]);
  assert.equal(JSON.stringify(raw), before, 'identity/selection changes never rewrite source fields');
  assert.doesNotMatch(JSON.stringify(result.changes), /WAU|vin|plate/);
  const repeat = applyStockSourcePolicy(raw, result.selectedIds, result.ignoredIds, { confirmedGroups: result.confirmedGroups });
  assert.deepEqual(repeat.selectedIds, result.selectedIds);
  assert.deepEqual(repeat.ignoredIds, result.ignoredIds);
  assert.deepEqual(repeat.changes, []);
});

test('new unrelated adverts remain undecided and existing choices within the same account remain stable', () => {
  const raw = inventory(car(supplier, 'autovalorpt', { vin: vinA }), car(owner, 'autovalorpt', { vin: vinA }),
    car(unrelated, 'samucar'));
  assert.deepEqual(applyStockSourcePolicy(raw, [], [ignoredOther]).selectedIds, []);
  const result = applyStockSourcePolicy(raw, [owner], [ignoredOther]);
  assert.deepEqual(result.selectedIds, [owner]);
  assert.ok(result.ignoredIds.includes(supplier));
  assert.ok(result.ignoredIds.includes(ignoredOther));
  assert.ok(!result.ignoredIds.includes(unrelated));
});

test('only the explicitly authorised Peugeot is restored and its confirmed counterpart is suppressed', () => {
  assert.equal(STOCK_SOURCE_POLICY_VERSION, 'autovalorpt-first-v1');
  assert.deepEqual(AUTHORIZED_RESTORED_IDS, [ownPeugeot]);
  const raw = inventory(car(supplierPeugeot, 'samucar'),
    car(ownPeugeot, 'autovalorpt', { mileage: 119980, price: '17490.00 EUR' }), car(ignoredOther, 'samucar'));
  const exclusions = [supplierPeugeot, ownPeugeot, ignoredOther];
  assert.deepEqual(applyStockSourcePolicy(raw, [], exclusions).selectedIds, []);
  const result = applyStockSourcePolicy(raw, [], exclusions, { restoreAuthorizedIds: AUTHORIZED_RESTORED_IDS });
  assert.deepEqual(result.selectedIds, [ownPeugeot]);
  assert.deepEqual(new Set(result.ignoredIds), new Set([supplierPeugeot, ignoredOther]));
  assert.equal(result.changes[0].reason, 'authorized_restoration');
  assert.deepEqual(result.changes[0].confirmationIds, [CONFIRMED_STOCK_RELATIONS[0].id]);
  assert.throws(() => applyStockSourcePolicy(raw, [], exclusions, { restoreAuthorizedIds: [ignoredOther] }),
    { code: 'stock_source_policy_invalid' });
  const anotherOwnAdvert = inventory(car(supplierPeugeot, 'samucar', { vin: vinA }),
    car(ownPeugeot, 'autovalorpt', { vin: vinA }), car('ID8AAA001', 'autovalorpt', { vin: vinA }));
  assert.deepEqual(applyStockSourcePolicy(anotherOwnAdvert, [], exclusions,
    { restoreAuthorizedIds: AUTHORIZED_RESTORED_IDS }).selectedIds, [ownPeugeot],
  'the one-off restoration uses the explicitly authorised ID even among multiple owner adverts');
});

test('fallback needs a previous selected identity and an exact counterpart still present in its authorised inventory', () => {
  const supplierOnly = inventory(car(supplierPeugeot, 'samucar'));
  const fallback = applyStockSourcePolicy(supplierOnly, [ownPeugeot], [supplierPeugeot, ignoredOther]);
  assert.deepEqual(fallback.selectedIds, [supplierPeugeot]);
  assert.deepEqual(fallback.ignoredIds, [ignoredOther]);
  assert.equal(fallback.changes[0].reason, 'confirmed_counterpart');
  assert.deepEqual(applyStockSourcePolicy(supplierOnly, [], [supplierPeugeot]).selectedIds, []);
  assert.deepEqual(applyStockSourcePolicy(supplierOnly, [], [supplierPeugeot],
    { restoreAuthorizedIds: AUTHORIZED_RESTORED_IDS }).selectedIds, [], 'an absent owner advert is never created');
  const gone = applyStockSourcePolicy(inventory(), [ownPeugeot], [supplierPeugeot]);
  assert.equal(gone.groups.flatMap(group => group.liveIds).length, 0);
  assert.deepEqual(gone.changes, [], 'the caller can mark the absent selected advert out of stock');
  const returned = applyStockSourcePolicy(inventory(car(supplierPeugeot, 'samucar'), car(ownPeugeot, 'autovalorpt')),
    fallback.selectedIds, fallback.ignoredIds, { confirmedGroups: fallback.confirmedGroups });
  assert.deepEqual(returned.selectedIds, [ownPeugeot]);
  assert.throws(() => applyStockSourcePolicy(inventory(car(supplierPeugeot, 'autovalorpt')), [ownPeugeot]),
    { code: 'stock_source_policy_conflict' });
});

test('persistent exact identity survives omitted identifiers but refuses later contradictory identifiers or source ownership', () => {
  const initial = inventory(car(supplier, 'samucar', { vin: vinA, plate: 'AB-12-CD' }),
    car(owner, 'autovalorpt', { plate: 'AB12CD' }));
  const first = applyStockSourcePolicy(initial, [supplier], [owner]);
  const withoutIdentity = inventory(car(supplier, 'samucar'), car(owner, 'autovalorpt'));
  const options = { confirmedGroups: first.confirmedGroups };
  const next = applyStockSourcePolicy(withoutIdentity, [supplier], [owner], options);
  assert.deepEqual(next.selectedIds, [owner]);
  assert.deepEqual(next.confirmedGroups, first.confirmedGroups);
  const reviewed = stockSelectionReview(withoutIdentity, [], [], options);
  assert.deepEqual(pickAll(reviewed).selectedIds, [owner]);
  assert.deepEqual(reviewed.pending.find(row => row.id === supplier).duplicateIds, [owner]);
  assert.doesNotMatch(JSON.stringify(reviewed), /WAU|AB12CD|"vin"|"plate"/);
  const fallback = applyStockSourcePolicy(inventory(car(supplier, 'samucar')), [owner], [supplier], options);
  assert.deepEqual(fallback.selectedIds, [supplier]);
  for (const changed of [
    inventory(car(supplier, 'samucar', { vin: vinB }), car(owner, 'autovalorpt')),
    inventory(car(supplier, 'samucar'), car(owner, 'autovalorpt', { plate: 'XY98ZZ' })),
    inventory(car(supplier, 'autovalorpt'), car(owner, 'autovalorpt')),
  ]) assert.throws(() => applyStockSourcePolicy(changed, [owner], [supplier], options),
    { code: 'stock_source_policy_conflict' });
});

test('ambiguous shared plates and similar model, mileage, price or photographs never create confirmed identity', () => {
  const raw = inventory(car(supplier, 'samucar', { vin: vinA, plate: 'AB12CD' }),
    car(owner, 'autovalorpt', { plate: 'AB12CD' }), car(unrelated, 'samucar', { vin: vinB, plate: 'AB12CD' }));
  const result = applyStockSourcePolicy(raw, [supplier], []);
  assert.deepEqual(result.selectedIds, [supplier]);
  assert.deepEqual(result.ignoredIds, []);
  assert.ok(result.groups.filter(group => group.liveIds.length).every(group => group.liveIds.length === 1));
  const similar = inventory(car(supplier, 'samucar'), car(owner, 'autovalorpt', { image: 'https://images.example/' + supplier }));
  assert.deepEqual(applyStockSourcePolicy(similar, [supplier], []).selectedIds, [supplier]);
  assert.deepEqual(pickAll(stockSelectionReview(similar, [])).selectedIds, [supplier, owner]);
});

test('persisted identity requires connected evidence, valid IDs and memberships, and bounded size', () => {
  const member = (id, source, overrides = {}) => ({ id, sources: [source], vin: '', plate: '', ...overrides });
  const broken = [
    { members: [member(supplier, 'samucar'), member(owner, 'autovalorpt')], basis: ['vin'], confirmationIds: [] },
    { members: [member(supplier, 'samucar'), member(owner, 'autovalorpt')], basis: ['user_confirmation'], confirmationIds: [] },
    { members: [member(supplier, 'samucar'), member(owner, 'autovalorpt')], basis: ['user_confirmation'],
      confirmationIds: [CONFIRMED_STOCK_RELATIONS[0].id] },
    { members: [member(supplier, 'samucar', { vin: vinA }), member(owner, 'autovalorpt')], basis: ['vin'], confirmationIds: [] },
    { members: [member(supplier, 'unknown', { vin: vinA }), member(owner, 'autovalorpt', { vin: vinA })], basis: ['vin'], confirmationIds: [] },
    { members: [member('../invalid', 'samucar', { vin: vinA }), member(owner, 'autovalorpt', { vin: vinA })], basis: ['vin'], confirmationIds: [] },
  ];
  for (const group of broken) assert.throws(() => normalizeConfirmedStockGroups([group]), { code: 'stock_source_policy_invalid' });
  const valid = confirmedStockSourceGroups(inventory(car(supplier, 'samucar', { vin: vinA }),
    car(owner, 'autovalorpt', { vin: vinA }))).confirmedGroups;
  assert.deepEqual(normalizeConfirmedStockGroups(valid), valid);
  assert.throws(() => normalizeConfirmedStockGroups([...valid, valid[0]]), { code: 'stock_source_policy_invalid' });
  assert.throws(() => normalizeConfirmedStockGroups(Array(2001).fill(valid[0])), { code: 'stock_source_policy_invalid' });
  assert.throws(() => normalizeConfirmedStockGroups([{ members: [member(supplier, 'samucar', { vin: vinA }),
    member(owner, 'autovalorpt', { vin: vinB })], basis: ['vin'], confirmationIds: [] }]),
    { code: 'stock_source_policy_conflict' });
});

test('the confirmed Peugeot pair is offered once from the owner while electric-first display and other approvals remain intact', () => {
  const raw = inventory(car(supplierPeugeot, 'samucar'), car(ownPeugeot, 'autovalorpt', { price: '21990.00 EUR' }),
    car(unrelated, 'autovalorpt', { fuel: 'Híbrido Plug-In' }));
  const review = stockSelectionReview(raw, []);
  assert.deepEqual(review.pending.map(row => row.fuelPriority), [0, 0, 1]);
  assert.deepEqual(review.pending.find(row => row.id === ownPeugeot).duplicateIds, [supplierPeugeot]);
  assert.deepEqual(pickAll(review).selectedIds, [ownPeugeot, unrelated]);
  assert.equal(review.pending.find(row => row.id === ownPeugeot).price, '21990.00 EUR');
  assert.equal(review.revision, stockSelectionReview({ ...raw, items: raw.items.toReversed() }, []).revision);
});
