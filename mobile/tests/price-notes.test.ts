import assert from 'node:assert/strict';
import test from 'node:test';
import { cataloguePriceNotes } from '../src/price-notes.ts';

test('despesas publicadas são específicas da referência e ausência confirmada não inventa preço', () => {
  const note = 'Ao preço anunciado acrescem 350 € de despesas administrativas, mais IVA sobre essas despesas.';
  const notes = cataloguePriceNotes({ vehicles: [
    { id: 'ID8Q1pSL', price: 24990, priceNote: note },
    { id: 'ID8Q1pLS', price: 12990 },
    { id: 'ID8Q1others', price: 13990, priceNote: '' },
  ] });
  assert.equal(notes.get('ID8Q1pSL'), note);
  assert.equal(notes.get('ID8Q1pLS'), null);
  assert.equal(notes.get('ID8Q1others'), null);
  assert.equal(notes.get('OUTRO'), undefined);
});

test('metadados inválidos ou referências ambíguas não viram despesas confirmadas', () => {
  assert.throws(() => cataloguePriceNotes({ error: 'Indisponível' }));
  const notes = cataloguePriceNotes({ vehicles: [
    { id: 'BAD/ID', priceNote: '350 €' }, { id: 'IDencoded', priceNote: '<i>350 €</i>' },
    { id: 'IDduplicate', priceNote: '350 €' }, { id: 'IDduplicate', priceNote: null },
    { id: 'IDobject', priceNote: { fee: 350 } }, { id: 'IDtoolong', priceNote: 'x'.repeat(281) },
  ] });
  assert.equal(notes.size, 0);
});
