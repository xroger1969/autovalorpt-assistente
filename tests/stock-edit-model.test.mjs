import test from 'node:test';
import assert from 'node:assert/strict';
import { possibleDuplicateGroups, createEditDraft, changeDraft, draftFieldIsManual, validateEditDraft, moveDraftPhoto, stockEditPayload, validStockId, availabilitySyncPayload, batchAvailabilityPayload, excludeCataloguePayload } from '../stock-edit-model.js';

const id = 'ID8Q1n7N';
const first = 'https://ireland.apollo.olxcdn.com/v1/files/original-one/image';
const second = 'https://ireland.apollo.olxcdn.com/v1/files/original-two/image';
const revision = 'a'.repeat(64);
function item(overrides = {}) {
  const source = { id, title: 'Peugeot e-2008 50 kWh Active Pack', brand: 'Peugeot', year: 2021,
    price: 17490, mileage: 119980, fuel: 'Elétrico', image: first, images: [first, second], description: 'Texto recebido da origem.' };
  return { id, source, effective: { ...source, availability: 'available', ...overrides }, overrides: { ...overrides } };
}

test('editing and restoring the display title changes only that field', () => {
  const draft = createEditDraft(item({ title: 'Peugeot 2008', mileage: 130000 }));
  assert.equal(draft.values.title, 'Peugeot 2008');
  const edited = changeDraft(draft, 'title', '  Peugeot   e-2008 Ele\u0301trico  ');
  assert.deepEqual(stockEditPayload(edited, revision).changes, { title: 'Peugeot e-2008 Elétrico' });
  const reset = changeDraft(edited, 'title', null);
  assert.equal(reset.values.title, draft.item.source.title);
  assert.equal(reset.values.mileage, 130000);
  assert.equal(draftFieldIsManual(reset, 'title'), false);
  assert.deepEqual(stockEditPayload(reset, revision).changes, { title: null });
  for (const title of [false, '', '  ', '<b>Nome</b>', 'a\nb', 'x'.repeat(151)]) {
    assert.throws(() => stockEditPayload(changeDraft(draft, 'title', title), revision), { field: 'title' });
  }
  const long = item(); long.source.title = long.effective.title = 'x'.repeat(151);
  assert.deepEqual(stockEditPayload(changeDraft(createEditDraft(long), 'price', 12990), revision).changes, { price: 12990 });
});

test('editing one field preserves existing owner choices without resubmitting stale values', () => {
  let draft = createEditDraft(item({ description: 'Descrição já revista.', images: [second, first] }));
  draft = changeDraft(draft, 'price', 16990);
  assert.deepEqual(stockEditPayload(draft, revision), { action: 'save', id, revision, changes: { price: 16990 } });
  assert.equal(draft.values.description, 'Descrição já revista.');
  assert.deepEqual(draft.values.images, [second, first]);
  assert.equal(draft.item.source.price, 17490);
});

test('resetting a field sends explicit null and returns the current source rather than an old manual value', () => {
  let draft = createEditDraft(item({ price: 16500, mileage: 120000 }));
  draft = changeDraft(draft, 'price', null);
  assert.equal(draft.values.price, 17490);
  assert.equal(draftFieldIsManual(draft, 'price'), false);
  assert.equal(draftFieldIsManual(draft, 'mileage'), true);
  assert.deepEqual(stockEditPayload(draft, revision).changes, { price: null });
});

test('intentionally empty description and reset to the source remain different operations', () => {
  const empty = changeDraft(createEditDraft(item()), 'description', '');
  assert.equal(stockEditPayload(empty, revision).changes.description, '');
  assert.equal(draftFieldIsManual(empty, 'description'), true);
  const reset = changeDraft(empty, 'description', null);
  assert.equal(reset.values.description, 'Texto recebido da origem.');
  assert.equal(stockEditPayload(reset, revision).changes.description, null);
});

test('a manually hidden car can be restored without changing its identity or photos', () => {
  const value = item({ availability: 'hidden' });
  let draft = createEditDraft(value);
  draft = changeDraft(draft, 'availability', null);
  assert.equal(draft.values.availability, 'available');
  assert.equal(stockEditPayload(draft, revision).id, id);
  assert.deepEqual(draft.values.images, value.source.images);
  assert.equal(value.effective.availability, 'hidden');
});

test('reordering and restoring photographs does not mutate the source gallery', () => {
  const value = item();
  let draft = moveDraftPhoto(createEditDraft(value), 1, -1);
  assert.deepEqual(draft.values.images, [second, first]);
  assert.deepEqual(value.source.images, [first, second]);
  assert.deepEqual(stockEditPayload(draft, revision).changes.images, [second, first]);
  draft = changeDraft(draft, 'images', null);
  assert.deepEqual(draft.values.images, [first, second]);
  assert.equal(stockEditPayload(draft, revision).changes.images, null);
});

test('invalid input cannot be converted into a save request', () => {
  const invalid = [['price', 0], ['price', 10000000], ['price', 1.111], ['price', NaN], ['mileage', -1],
    ['mileage', 100.5], ['description', '<script>wrong</script>'], ['description', 'a'.repeat(4001)],
    ['availability', 'arbitrary'], ['images', []], ['images', [first, first]]];
  for (const [field, value] of invalid) {
    const draft = changeDraft(createEditDraft(item()), field, value);
    assert.ok(validateEditDraft(draft), `${field} should fail`);
    assert.throws(() => stockEditPayload(draft, revision));
  }
});

test('zero kilometres and a deliberate same-price override are preserved', () => {
  let draft = createEditDraft(item());
  draft = changeDraft(draft, 'mileage', 0);
  draft = changeDraft(draft, 'price', 17490);
  assert.deepEqual(stockEditPayload(draft, revision).changes, { mileage: 0, price: 17490 });
  assert.equal(draftFieldIsManual(draft, 'price'), true);
});

test('both source IDs are accepted and identity/source fields cannot be changed through the draft', () => {
  assert.equal(validStockId(id), true);
  assert.equal(validStockId('SAM00000000000000000000001181397705'), true);
  assert.equal(validStockId('../ID8Q1n7N'), false);
  assert.throws(() => changeDraft(createEditDraft(item()), 'id', 'ID8Q1qR4'));
  assert.throws(() => changeDraft(createEditDraft(item()), 'url', 'https://example.com'));
  assert.throws(() => stockEditPayload(createEditDraft(item()), 'stale-or-invalid'));
});

test('a vehicle without source mileage can receive a description without inventing kilometres', () => {
  const value = item(); value.source.mileage = null; value.effective.mileage = null;
  let draft = changeDraft(createEditDraft(value), 'description', 'Equipamento revisto.');
  assert.deepEqual(stockEditPayload(draft, revision).changes, { description: 'Equipamento revisto.' });
  assert.equal(draft.values.mileage, null);
  draft = changeDraft(draft, 'mileage', 100);
  draft = changeDraft(draft, 'mileage', null);
  assert.equal(stockEditPayload(draft, revision).changes.mileage, null);
  assert.equal(draft.values.mileage, null);
});

test('description normalization and rejected control characters match the server contract', () => {
  const draft = changeDraft(createEditDraft(item()), 'description', '  Primeira linha.\r\nSegunda linha.  ');
  assert.equal(stockEditPayload(draft, revision).changes.description, 'Primeira linha.\nSegunda linha.');
  for (const control of ['\t', '\r', '\u007f']) assert.throws(() => stockEditPayload(changeDraft(createEditDraft(item()), 'description', `Texto${control}seguinte`), revision));
});


test('private editor flags ambiguous adverts with matching source facts without changing their photos or IDs', () => {
  function listing(id, fields = {}, edits = {}) {
    const source = { id, title: 'BMW X5 45 e xDrive Pack M', brand: 'BMW', year: 2021,
      mileage: 167000, price: 43990, fuel: 'Híbrido Plug-In', images: [id], ...fields };
    return { id, source, effective: { ...source, availability: 'available', ...edits } };
  }
  const first = listing('ID8Qtest1');
  const second = listing('ID8Qtest2', { title: 'X5 45e xDrive Pack M', fuel: 'Híbrido-Gasolina' }, { price: 42000 });
  const others = [{ year: 2020 }, { year: null }, { title: 'BMW' }, { title: 'BMW X5 Pack M' }, { brand: '' },
    { brand: 'Outra marca' }, { fuel: 'Elétrico' }, { mileage: 168000 }, { mileage: null }, { price: 40000 }, { price: null }];
  const rows = [first, second, listing('ID8Qhidden', {}, { availability: 'hidden' }),
    ...others.map((fields, index) => listing('ID8Qother' + index, fields))];
  const original = structuredClone(rows);
  const matches = possibleDuplicateGroups(rows);
  assert.deepEqual([...matches.keys()], [first.id, second.id]);
  assert.deepEqual(matches.get(second.id), [first.id, second.id]);
  assert.deepEqual(possibleDuplicateGroups([first]), new Map());
  assert.deepEqual(possibleDuplicateGroups([listing('ID8Qaabbc', { fuel: '' }), listing('ID8Qddeef', { fuel: '' })]), new Map());
  assert.deepEqual(rows, original);
});


test('quick withdrawal and restoration change only availability, preserving price and galleries', () => {
  const available = item({price: 16990, images: [second, first], description:'Revista'});
  const before = structuredClone(available);
  assert.deepEqual(availabilitySyncPayload(available, revision, 'withdraw'), {action:'save', id, revision, changes:{availability:'hidden'}});
  const hidden = item({availability:'hidden', price:16990, images:[second,first]});
  assert.deepEqual(availabilitySyncPayload(hidden, revision, 'restore'), {action:'save', id, revision, changes:{availability:null}});
  assert.deepEqual(available, before);
  assert.throws(() => availabilitySyncPayload(available, revision, 'restore'));
  assert.throws(() => availabilitySyncPayload(hidden, revision, 'withdraw'));
  assert.throws(() => availabilitySyncPayload(available, 'invalid', 'withdraw'));
  assert.throws(() => availabilitySyncPayload(available, revision, 'delete'));
  const missingGallery = item({images:[]});
  assert.deepEqual(availabilitySyncPayload(missingGallery, revision, 'withdraw').changes, {availability:'hidden'});
});


test('batch selection creates a single payload and rejects mixed or duplicate choices', () => {
  const firstItem=item();
  const secondId='SAM'+'a'.repeat(32);
  const secondItem=item(); secondItem.id=secondId; secondItem.source.id=secondId; secondItem.effective.id=secondId;
  assert.deepEqual(batchAvailabilityPayload([firstItem,secondItem],revision,'withdraw'),
    {action:'availability-batch',ids:[id,secondId],revision,availability:'hidden'});
  assert.throws(()=>batchAvailabilityPayload([firstItem,firstItem],revision,'withdraw'));
  secondItem.effective.availability='hidden';
  assert.throws(()=>batchAvailabilityPayload([firstItem,secondItem],revision,'withdraw'));
  firstItem.effective.availability='hidden';
  assert.equal(batchAvailabilityPayload([firstItem,secondItem],revision,'restore').availability,null);
});


test('permanent exclusion can include active and hidden rows, with exact IDs and confirmation', () => {
  const a=item(), b=item({availability:'hidden'}), secondId='SAM'+'a'.repeat(32);
  b.id=secondId;b.source.id=secondId;b.effective.id=secondId;
  assert.deepEqual(excludeCataloguePayload([a,b],revision),{action:'exclude-batch',ids:[id,secondId],revision,confirmed:true});
  assert.throws(()=>excludeCataloguePayload([a,a],revision));
  assert.throws(()=>excludeCataloguePayload([],revision));
  assert.throws(()=>excludeCataloguePayload([a],'invalid'));
});
