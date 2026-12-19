import test from 'node:test';
import assert from 'node:assert/strict';
import { standvirtualState } from '../lib/standvirtual-state.js';
import { createStockSource, stockFeedCsv, stockFeedRow } from '../lib/stock-source.js';
import { createPreparedCatalogSource } from '../lib/catalog-photo-source.js';
import { META_CATALOG_SOURCE_URLS } from '../lib/meta-catalog-source.js';
import { STOCK_INVENTORIES } from '../lib/stock-inventories.js';
import { memoryBlob } from './helpers/memory-blob.mjs';

test('Estado explícito no título ou em etiqueta isolada do anúncio original', () => {
  for (const [title, description, expected] of [
    ['Tesla Model 3 - VENDIDO', '', 'sold'],
    ['[Reservada] Renault Zoe', '', 'reserved'],
    ['MINI Cooper SE (disponível)', '', 'available'],
    ['Renault Zoe', '<p><strong>VENDIDA!</strong></p><p>Financiamento disponível.</p>', 'sold'],
    ['Tesla Model 3', 'Nacional<br/>Estado:Reservado<br>Garantia', 'reserved'],
    ['Tesla Model 3', 'Viatura dispon&iacute;vel.', 'available'],
    ['Tesla Model 3', 'ACTIVE', undefined],
    ['Renault Zoe', 'Preço disponível sob consulta. Não foi vendido.', undefined],
    ['Tesla Model 3 (não reservado)', 'Reservado', undefined],
    ['Renault Zoe vendido?', '', undefined],
    ['Modelo mais vendido', '', undefined],
    ['Tesla Model 3 - Financiamento disponível', '', undefined],
    ['Tesla vendido', '<p>Reservado</p>', undefined],
    ['Tesla', 'Vendido\nDisponível', undefined],
    ['Tesla', '<!-- <p>vendido</p> --><script>reservado</script>', undefined],
    ['Tesla - VENDIDO', 'Não está vendido.', undefined],
  ]) assert.equal(standvirtualState(title, description), expected, title + ' / ' + description);
});

const path = 'stock-source/v1/production/state.json';
const id = 'ID8state1';
const start = Date.parse('2026-12-19T10:00:00Z');
function fixture() {
  const blob = memoryBlob();
  const data = { now: start, description: '<p>Vendido</p><p>Texto privado do vendedor</p>', status: 'ACTIVE' };
  const car = { id, title:'Renault Zoe', year:2020, mileage:152000, fuel:'Elétrico', brand:'Renault', price:'12990.00 EUR',
    image:'https://ireland.apollo.olxcdn.com/v1/files/ID8state1/image',
    link:'https://www.standvirtual.com/carros/anuncio/renault-zoe-ID8state1.html' };
  const html = pageProps => new Response('<script id="__NEXT_DATA__">' + JSON.stringify({props:{pageProps}}) + '</script>',
    {headers:{'content-type':'text/html'}});
  const fetchImpl = async url => {
    if (url === META_CATALOG_SOURCE_URLS.stock) return new Response(stockFeedCsv([stockFeedRow(car)]), {headers:{'content-type':'text/csv'}});
    if (url === car.link) return html({advertDetailsId:id, advert:{
      title:car.title, url, status:data.status, seller:{sellerUrl:STOCK_INVENTORIES[0].url},
      price:{currency:'EUR',value:12990}, images:{photos:[car.image]}, description:data.description,
    }});
    assert.ok(STOCK_INVENTORIES.some(source => source.url === url));
    const ad = { title:car.title, url:car.link, price:{currencyCode:'EUR',grossMinorAmount:1299000}, photos:[car.image],
      attributes:[{key:'make',valueLabel:car.brand}, {key:'new_used',value:'used'}, {key:'fuel_type',valueLabel:car.fuel},
        {key:'first_registration_year',value:'2020'}, {key:'mileage',value:'152000'}] };
    return html({numberOfActiveAdverts:1,urqlState:{list:{data:{publishedAds:{total:1,ads:[ad]}}}}});
  };
  const source = createStockSource({ storage:blob.storage, now:() => data.now, fetchImpl, env:{VERCEL_ENV:'production'} });
  return {source, data, blob};
}

test('Apenas o estado explícito e a data seguem no último stock, sem alterar o CSV ou o histórico', async () => {
  const {source, data, blob} = fixture();
  const first = await source.sync();
  assert.equal(first.valid, true, first.reason);
  const original = { [id]:{state:'sold', since:new Date(start).toISOString()} };
  assert.deepEqual(first.standvirtualStates, original);
  assert.deepEqual((await source.feed('latest')).standvirtualStates, original);
  assert.equal((await source.feed(first.feedHash)).standvirtualStates, undefined);
  assert.doesNotMatch(blob.records.get(path).text, /Texto privado/);
  assert.doesNotMatch((await source.feed('latest')).csv, /vendido|Texto privado/i);
  data.now += 3_600_000;
  assert.deepEqual((await source.sync()).standvirtualStates, original);
  data.description = 'Reservado';
  assert.equal((await source.audit()).reason, 'stock_source_changed');
  const next = await source.sync();
  assert.equal(next.feedHash, first.feedHash);
  assert.deepEqual(next.standvirtualStates, { [id]:{state:'reserved',since:new Date(data.now).toISOString()} });
  data.status = 'INACTIVE';
  assert.equal((await source.sync()).valid, false);
  assert.deepEqual((await source.feed('latest')).standvirtualStates, next.standvirtualStates);
  data.status = 'ACTIVE';
  data.description = 'Garantia disponível';
  const empty = await source.sync();
  assert.equal(empty.valid, true);
  assert.equal(empty.standvirtualStates, undefined);
  assert.equal((await source.feed('latest')).standvirtualStates, undefined);
});

test('As verificações em direto e da cópia guardada fornecem os mesmos estados ao catálogo WhatsApp', async () => {
  const {source} = fixture();
  const synced = await source.sync();
  const seen = [];
  const prepared = createPreparedCatalogSource({ stockSource:source, whatsappSource:{
    async snapshot(items, context) {
      seen.push(context.standvirtualStates);
      return {items,expectedAdditionalImages:{},expectedImages:{},feedHash:'xml'};
    },
  } });
  for (const result of [await prepared.audit(), await prepared.auditCached()]) {
    assert.equal(result.valid, true, result.reason);
    assert.equal(result.standvirtualStates, undefined);
  }
  assert.deepEqual(seen,[synced.standvirtualStates,synced.standvirtualStates]);
});

test('A cópia gravada rejeita chaves externas, campos inesperados, datas inválidas e estados desconhecidos', async () => {
  const {source, blob} = fixture();
  const first = await source.sync();
  const record = blob.records.get(path);
  const original = JSON.parse(record.text);
  const valid = first.standvirtualStates[id];
  for (const states of [null, [], {ID8state2:valid}, {[id]:{...valid, description:'privado'}},
    {[id]:{...valid, state:'ACTIVE'}}, {[id]:{...valid, since:'amanhã'}}, {[id]:{...valid, since:new Date(start+1).toISOString()}}]) {
    record.text = JSON.stringify({...original, standvirtualStates:states});
    await assert.rejects(() => source.feed('latest'), {code:'stock_state_invalid'});
  }
});
