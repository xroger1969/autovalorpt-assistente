import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {filterSmartVehicles,parseSmartSearch} from '../src/smart-search.ts';
import {filterVehicles,type Vehicle} from '../src/catalogue.ts';
import {catalogueQuery,sharedQuery,normalizeShared} from '../src/cloud-guardados.ts';
import {sanitizeSearch,cleanSavedSearches,savedSearchKey,type SavedSearch} from '../src/saved-searches.ts';
import {canonicalSearch,matchingSearch} from './fixtures/pesquisa-partilhada-e7a9fd3.mjs';

// Verbatim canonical server source, not a second hand-written matcher:
// xroger1969/eletrigo-piloto@e7a9fd3034a8214dd9ba8061d0b788517831d2f2
// site-web/lib/pesquisa-partilhada.mjs, Git blob 06b39960f2a293496cb91c05ef4127833249db17.
test('canonical matcher fixture remains the exact reviewed server file',async()=>{
  const content=await readFile(new URL('./fixtures/pesquisa-partilhada-e7a9fd3.mjs',import.meta.url));
  const blob=createHash('sha1').update('blob '+content.length+'\0').update(content).digest('hex');
  assert.equal(blob,'06b39960f2a293496cb91c05ef4127833249db17');
});

const neutral:SavedSearch={query:'',fuel:'all',brand:'all',maxPrice:null,sort:'portal'};
const base:Vehicle={id:'IDQA10001',title:'Renault Zoe 50 kWh Intens',brand:'Renault',model:'Zoe',trim:'Intens',year:2022,
  mileage:40000,price:20000,fuel:'Elétrico',fuelGroup:'electric',seller:'own',contactName:'AutoValorPT',location:'Almada',
  batteryKwh:50,rangeKm:300,image:'',images:[],url:'https://eletrigo.pt/?viatura=IDQA10001'};
const car=(id:string,fields:Partial<Vehicle>):Vehicle=>({...base,id,...fields});
const rows=[base,
  car('IDQA10002',{title:'Tesla Model 3',brand:'Tesla',model:'Model 3',trim:'',year:2021,mileage:80000,price:25000.5}),
  car('IDQA10003',{title:'Nissan Leaf',brand:'Nissan',model:'Leaf',trim:'',year:2019,mileage:0,price:1999,batteryKwh:null,rangeKm:null}),
  car('IDQA10004',{title:'Renault Zoe',year:2020,mileage:null,price:20000.01}),
  car('00000000-0000-4000-8000-000000000001',{title:'Peugeot 3008 GT',brand:'Peugeot',model:'3008',trim:'GT',year:2021,mileage:50000,price:24000,fuel:'Híbrido-Gasolina',fuelGroup:'hybrid',seller:'stand',contactName:'Stand QA'}),
  car('00000000-0000-4000-8000-000000000002',{title:'Mercedes Classe C',brand:'Mercedes',model:'Classe C',year:2022,mileage:120000,price:33000,fuel:'Híbrido-Diesel',fuelGroup:'hybrid',seller:'particular',contactName:'Pessoa QA'}),
  car('00000000-0000-4000-8000-000000000003',{title:'BMW i3',brand:'BMW',model:'i3',year:2020,price:18000,fuel:'Elétrico com extensor de autonomia',fuelGroup:'hybrid',seller:'stand',contactName:'Stand QA'}),
];
const webRows=rows.map(v=>({id:v.id,title:v.title,make:v.brand,model:v.model,trim:v.trim,year:v.year,km:v.mileage,price:v.price,
  fuelGroup:v.fuelGroup,fuelLabel:v.fuel,contactName:v.contactName,location:v.location,batteryKwh:v.batteryKwh,rangeKm:v.rangeKm,
  ...(v.seller==='stand'||v.seller==='particular'?{source:'marketplace',sellerType:v.seller}:{})}));
const ids=(cars:{id:string}[])=>cars.map(v=>v.id);
function literalQuery(search:SavedSearch):string{
  const p=new URLSearchParams();
  if(search.query)p.set('q',search.query);
  if(search.fuel!=='all')p.set('motor',search.fuel);
  if(search.brand!=='all')p.set('marca',search.brand);
  if(search.seller&&search.seller!=='all')p.set('vendedor',search.seller);
  for(const [field,key] of [['model','modelo'],['fuelDetail','combustivel'],['location','local'],['minPrice','precoDesde'],
    ['maxPrice','precoAte'],['minYear','anoDesde'],['maxYear','anoAte'],['maxMileage','kmAte'],['minRange','autonomiaDesde'],['minBattery','bateriaDesde']] as const){
    const value=search[field];if(value!==undefined&&value!==null&&value!=='')p.set(key,String(value));
  }
  if(search.technical&&search.technical!=='all')p.set('dadosTecnicos',search.technical);
  return p.toString();
}

test('the identical literal text and explicit filters match canonical server results',()=>{
  const queries=['híbrido desde 2021','menos de 25000 €','elétrico híbrido','híbrido com 2021','Tesla desde 2020',
    'elétrico até 25 mil €','até 80 mil km','até 1 km','até 0 km','até 2020','até 0','até 20.000,01 €',
    'até 20 000,01 euros','até 20,001 mil €','até 25  000 €','até 50 kWh','até 100 kW','até 60 meses','até 3 anos',
    'até 20 mil km até 25 mil €','carros','automóveis','viaturas Zoe','elétricos','eléctricos','100% elétrico','BEV',
    'híbrido ou elétrico','empresa','particular','particulares','AutoValorPT','IDQA10001','Zoe 50','até 25000.5 €'];
  const patches:Partial<SavedSearch>[]=[{}, {fuel:'electric'}, {fuel:'hybrid'}, {maxPrice:22000},
    {maxMileage:40000}, {minYear:2020,maxYear:2022}, {seller:'stand'}, {minBattery:50,minRange:300}];
  for(const query of queries)for(const patch of patches){
    const search={...neutral,query,...patch},canonical=canonicalSearch(literalQuery(search));
    assert.deepEqual(ids(filterSmartVehicles(rows,search)),ids(matchingSearch(canonical,webRows)),JSON.stringify(search));
    assert.equal(sharedQuery(search),canonical,'account serialization must preserve the same literal query');
  }
  // The text can legitimately match an extender even when the explicit group
  // is hybrid. Do not reject it as a fuel contradiction before matching data.
  assert.deepEqual(ids(filterSmartVehicles(rows,{query:'elétrico',fuel:'hybrid'})),[rows[6].id]);
});

test('portal expressions keep fractional values, units and bounds without extra inference',()=>{
  assert.equal(parseSmartSearch('até 20.000,01 €').maxPrice,20000.01);
  assert.equal(parseSmartSearch('até 19,9999 mil €').maxPrice,19999.9);
  assert.equal(parseSmartSearch('até 2020').maxPrice,2020);
  assert.equal(parseSmartSearch('até 0 km').maxMileage,0);
  for(const query of ['até 50 kWh','até 100 kW','até 60 meses','até 3 anos','até 25000.5 €','até 0'])
    assert.equal(parseSmartSearch(query).maxPrice,null,query);
  assert.equal(parseSmartSearch('híbrido desde 2021').query,'hibrido desde 2021');
  assert.equal(parseSmartSearch('híbrido desde 2021').minYear,null);
  assert.equal(parseSmartSearch('elétrico híbrido').fuel,'all');
  assert.deepEqual(filterSmartVehicles(rows,{query:'IDQA10001'}),[],'IDs are not searchable text on the website');
});

test('structured values use canonical numeric limits and precision',()=>{
  for(const patch of [{maxPrice:0},{maxPrice:10000000},{minPrice:10000000},{maxPrice:20000.01},
    {minYear:2020.5},{maxMileage:40000.5},{minRange:300.25},{minBattery:50.25}]){
    const search={...neutral,...patch};
    assert.ok(sanitizeSearch(search),JSON.stringify(patch));
    assert.equal(sharedQuery(search),canonicalSearch(literalQuery(search)));
    assert.deepEqual(ids(filterSmartVehicles(rows,search)),ids(matchingSearch(literalQuery(search),webRows)));
  }
  for(const patch of [{maxPrice:-1},{maxPrice:10000000.01},{maxPrice:20000.001},{minYear:1885.99},
    {maxMileage:10000000.01},{minRange:2000.01},{minBattery:1000.01},{minBattery:0.001}]){
    const search={...neutral,...patch};
    assert.equal(sanitizeSearch(search),null,JSON.stringify(patch));
    assert.throws(()=>canonicalSearch(literalQuery(search)));
  }
});

test('saved histories keep their fields and literal criteria without case or accent folding',()=>{
  const old:SavedSearch={query:'Renault',fuel:'electric',brand:'Renault',maxPrice:25000,sort:'price-asc'};
  const text:SavedSearch={...neutral,query:'até 25  000 €',minYear:2020};
  const oldSmart:SavedSearch={...neutral,query:'híbrido desde 2021'};
  const invalidInterval:SavedSearch={...neutral,minPrice:50000,maxPrice:10000};
  const saved=[old,text,oldSmart,invalidInterval],before=JSON.stringify(saved);
  assert.deepEqual(cleanSavedSearches(JSON.parse(before)),saved);
  assert.equal(savedSearchKey(old),JSON.stringify(['Renault','electric','Renault',25000,'price-asc','all','',null,null,null,null,'','',null,null,'all']));
  assert.equal(new URLSearchParams(catalogueQuery(text)).get('q'),text.query);
  assert.deepEqual(filterSmartVehicles(rows,cleanSavedSearches([text])[0]),filterSmartVehicles(rows,text));
  assert.equal(JSON.stringify(saved),before);
  const historicalQuery='motor=electric&precoAte=25000&q=Renault';
  assert.equal(canonicalSearch(historicalQuery),historicalQuery);
  const selection=normalizeShared({version:1,favorites:[],searches:[{query:historicalQuery,enabled:true,unread:[]}],account:{name:'Ensaio'}});
  assert.equal(selection.searches[0].query,historicalQuery,'existing shared searches are not rewritten');
});

test('unknown technical sort values retain source order after all known values',()=>{
  const missing=car('IDQA10005',{batteryKwh:null,rangeKm:null}),zero=car('IDQA10006',{batteryKwh:0,rangeKm:0});
  for(const sort of ['range-desc','battery-desc'] as const)
    assert.deepEqual(ids(filterVehicles([missing,zero,base],{sort})),[base.id,missing.id,zero.id]);
});
