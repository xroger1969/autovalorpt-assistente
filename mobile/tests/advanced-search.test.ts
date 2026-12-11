import test from 'node:test';
import assert from 'node:assert/strict';
import {filterVehicles,mergePortalCatalogueDetails,normalizeInventory,type Vehicle,type Snapshot} from '../src/catalogue.ts';
import {filterSmartVehicles} from '../src/smart-search.ts';
import {sanitizeSearch,cleanSavedSearches,savedSearchKey,savedSearchTitle,type SavedSearch} from '../src/saved-searches.ts';
import {sharedQuery,sharedSearchLabel} from '../src/cloud-guardados.ts';
import {portalCatalogueUrl,portalSortSupported} from '../src/portal.ts';
import {initialAlerts,observeStock} from '../src/stock-alerts.ts';
import {toggleSearchAlert,searchAlertStatus} from '../src/search-alerts.ts';

const base:Vehicle={id:'IDQA12345',title:'Renault Zoe Intens',brand:'Renault',model:'Zoe',trim:'Intens',year:2022,
  mileage:40000,price:20000,fuel:'Elétrico',fuelGroup:'electric',seller:'own',contactName:'AutoValorPT',location:'Almada',
  batteryKwh:50,rangeKm:300,technicalSource:'reviewed',phone:'',whatsapp:'',description:'Ensaio.',priceNote:null,aliases:[],
  image:'https://eletrigo.pt/media/viaturas/IDQA12345/abcdef0123456789.webp',
  images:['https://eletrigo.pt/media/viaturas/IDQA12345/abcdef0123456789.webp'],url:'https://eletrigo.pt/?viatura=IDQA12345'};
const row=(id:string,fields:Partial<Vehicle>={}):Vehicle=>({...base,id,...fields});
const ids=(rows:Vehicle[])=>rows.map(v=>v.id);
const neutral:SavedSearch={query:'',fuel:'all',brand:'all',maxPrice:null,sort:'portal'};
const snapshot=(items:Vehicle[]=[base]):Snapshot=>({schema:'eletrigo-marketplace-v1',updatedAt:'2026-12-11T00:00:00Z',
  sourceUpdatedAt:'2026-12-10T12:00:00Z',revision:'a'.repeat(64),items});
const publicVehicle=(item:Vehicle)=>({id:item.id,title:item.title,make:item.brand,model:item.model,trim:item.trim,year:item.year,
  km:item.mileage,price:item.price,fuelGroup:item.fuelGroup,fuelLabel:item.fuel,contactName:item.contactName,
  location:item.location,photos:item.images,batteryKwh:item.batteryKwh,rangeKm:item.rangeKm,technicalSource:item.technicalSource,
  ...(item.seller!=='own'?{source:'marketplace',sellerType:item.seller}:{})});

test('all portal filters are inclusive and combine against announced facts',()=>{
  const rows=[base,row('IDQA12346',{price:19999}),row('IDQA12347',{year:2023}),row('IDQA12348',{mileage:40001}),
    row('IDQA12349',{model:'Zoe II'}),row('IDQA12350',{fuel:'Elétrico com extensor'}),row('IDQA12351',{location:'Seixal'})];
  const filters={brand:'renault',model:'zoe',fuelDetail:'ELETRICO',location:'almada',minPrice:20000,maxPrice:20000,
    minYear:2022,maxYear:2022,maxMileage:40000,minRange:300,minBattery:50,technical:'both' as const};
  assert.deepEqual(ids(filterVehicles(rows,filters)),[base.id]);
  assert.deepEqual(filterVehicles(rows,{minPrice:25000,maxPrice:15000}),[]);
  assert.deepEqual(filterVehicles(rows,{minYear:2025,maxYear:2020}),[]);
  assert.deepEqual(filterVehicles([row('IDQA12352',{model:undefined})],{model:'Zoe'}),[],'never infer model from title');
  assert.deepEqual(ids(filterVehicles([row('IDQA12353',{mileage:0}),base],{maxMileage:0})),['IDQA12353']);
});

test('technical and numeric filters exclude unknown data without inventing estimates',()=>{
  const battery=row('IDQA12346',{rangeKm:null}),range=row('IDQA12347',{batteryKwh:null}),missing=row('IDQA12348',{
    batteryKwh:null,rangeKm:null,year:null,mileage:null}),zero=row('IDQA12349',{batteryKwh:0,rangeKm:0});
  const rows=[base,battery,range,missing,zero];
  assert.deepEqual(ids(filterVehicles(rows,{technical:'both'})),[base.id]);
  assert.deepEqual(ids(filterVehicles(rows,{technical:'battery'})),[base.id,battery.id]);
  assert.deepEqual(ids(filterVehicles(rows,{technical:'range'})),[base.id,range.id]);
  assert.deepEqual(ids(filterVehicles(rows,{minBattery:0})),[base.id,battery.id]);
  assert.deepEqual(ids(filterVehicles(rows,{minRange:0})),[base.id,range.id]);
  assert.deepEqual(filterVehicles([missing],{maxYear:2100}),[]);
  assert.deepEqual(filterVehicles([missing],{maxMileage:100000}),[]);
});

test('native search, cloud selection and portal navigation preserve the same intersections',()=>{
  const search:SavedSearch={...neutral,query:'Renault elétrico até 25 mil € até 60 mil km',fuel:'electric',brand:'Renault',
    model:'Zoe',fuelDetail:'Elétrico',location:'Almada',seller:'own',minPrice:15000,maxPrice:22000,
    minYear:2021,maxYear:2022,maxMileage:40000,minBattery:50,minRange:300,technical:'both',sort:'range-desc'};
  const rows=[base,row('IDQA12346',{year:2020}),row('IDQA12347',{mileage:50000}),row('IDQA12348',{price:24000})];
  assert.deepEqual(ids(filterSmartVehicles(rows,search)),[base.id]);
  const cloud=new URLSearchParams(sharedQuery(search)),portal=new URL(portalCatalogueUrl(search));
  assert.deepEqual(Object.fromEntries(cloud),{anoAte:'2022',anoDesde:'2021',autonomiaDesde:'300',bateriaDesde:'50',
    combustivel:'Elétrico',dadosTecnicos:'both',kmAte:'40000',local:'Almada',marca:'Renault',modelo:'Zoe',motor:'electric',
    precoAte:'22000',precoDesde:'15000',q:search.query,vendedor:'own'});
  assert.equal(portal.searchParams.get('ordem'),'autonomia');portal.searchParams.delete('ordem');
  assert.equal(portal.searchParams.toString(),cloud.toString());
  const contradictory={...search,fuel:'hybrid' as const};
  assert.deepEqual(filterSmartVehicles(rows,contradictory),[]);assert.ok(sharedQuery(contradictory));
  assert.equal(new URL(portalCatalogueUrl(contradictory)).searchParams.get('q'),search.query);
  assert.equal(portalSortSupported('price-desc'),false);assert.equal(portalSortSupported('title'),false);
  assert.equal(portalSortSupported('portal'),true);assert.equal(portalSortSupported('price-asc'),true);
  assert.equal(new URL(portalCatalogueUrl({...search,sort:'price-desc'})).searchParams.has('ordem'),false);
  for(const invalid of [{...search,minYear:20},{...search,maxPrice:-1},{...search,minBattery:NaN},{...search,query:'<invalid>'}]){
    assert.equal(sharedQuery(invalid),'');assert.throws(()=>portalCatalogueUrl(invalid),/Revê os filtros/);
  }
  assert.equal(portalCatalogueUrl(neutral),'https://eletrigo.pt/anuncios#catalogo');
});

test('advanced saved searches round-trip while historical and default selections stay compatible',()=>{
  const old:SavedSearch={...neutral,query:'Renault'};
  assert.deepEqual(sanitizeSearch({...old,model:'',location:'',fuelDetail:'',minPrice:null,minYear:null,maxYear:null,
    maxMileage:null,minBattery:null,minRange:null,technical:'all'}),old);
  assert.equal(savedSearchKey(old),savedSearchKey({...old,model:'',technical:'all',minYear:null}));
  const search:SavedSearch={...neutral,model:'Zoe',minPrice:15000,minYear:2020,maxYear:2022,maxMileage:40000,
    fuelDetail:'Elétrico',location:'Almada',minRange:250,minBattery:45.5,technical:'both'};
  assert.deepEqual(cleanSavedSearches(JSON.parse(JSON.stringify([search]))),[search]);
  assert.notEqual(savedSearchKey(search),savedSearchKey({...search,maxMileage:50000}));
  assert.match(savedSearchTitle(search,String),/Zoe.*Almada/);assert.match(sharedSearchLabel(sharedQuery(search)),/Com bateria e autonomia WLTP/);
  for(const extra of [{minPrice:-1},{minYear:1885},{maxYear:2101},{maxMileage:-1},{maxMileage:1.555},
    {minRange:NaN},{minBattery:Infinity},{technical:'complete'},{model:'<invalid>'}])
    assert.equal(sanitizeSearch({...search,...extra}),null);
  assert.deepEqual(sanitizeSearch({...neutral,maxMileage:0}),{...neutral,maxMileage:0});
});

test('new-entry alerts retain all advanced criteria from a saved search',()=>{
  const search:SavedSearch={...neutral,model:'Zoe',minYear:2021,maxMileage:40000,technical:'both'};
  const empty={...snapshot([]),revision:'b'.repeat(64),updatedAt:'2026-12-10T00:00:00Z'};
  const prior={...initialAlerts(),baseline:{schema:empty.schema,revision:empty.revision,date:empty.updatedAt,rows:[]},
    searches:toggleSearchAlert({},search,empty).records};
  const entries=[base,row('IDQA12346',{model:'Zoe II'}),row('IDQA12347',{batteryKwh:null}),row('IDQA12348',{mileage:50000})];
  const next=observeStock(prior,snapshot(entries),[],[search]);
  assert.deepEqual(searchAlertStatus(next.searches,search,snapshot(entries)).ids,[base.id]);
});

test('public model details are merged only into an identical complete snapshot and survive cache normalization',()=>{
  const native={...base};delete native.model;delete native.trim;delete native.technicalSource;
  const raw={...publicVehicle(base),photos:base.images.map(photo=>new URL(photo).pathname),plate:'AA-00-00',email:'private@example.invalid'};
  const merged=mergePortalCatalogueDetails(snapshot([native]),{vehicles:[raw]});
  assert.equal(merged.items[0].model,'Zoe');assert.equal(merged.items[0].trim,'Intens');assert.equal(merged.items[0].technicalSource,'reviewed');
  assert.equal(native.model,undefined,'never mutate the former snapshot');
  assert.doesNotMatch(JSON.stringify(merged),/AA-00-00|private@example/);
  const cached=normalizeInventory({ok:true,total:1,...merged});
  assert.equal(cached.items[0].model,'Zoe');assert.equal(cached.items[0].trim,'Intens');
  for(const payload of [{partial:true,vehicles:[raw]},{vehicles:[]},{vehicles:[raw,raw]},
    ...[{id:'IDQA12346'},{price:19999},{year:2020},{km:50000},{fuelGroup:'hybrid'},{make:'Tesla'},
      {photos:[]},{photos:['//evil.invalid/media/viaturas/IDQA12345/abcdef0123456789.webp']},{model:'<unsafe>'}].map(change=>({vehicles:[{...raw,...change}]}))])
    assert.throws(()=>mergePortalCatalogueDetails(snapshot([native]),payload));
});

test('portal-supported sort ties retain the published stock order within each fuel group',()=>{
  const first=row('IDQA12346',{title:'Zoe Z'}),second=row('IDQA12347',{title:'Zoe A'});
  for(const sort of ['portal','price-asc','year-desc','mileage-asc','range-desc','battery-desc'] as const)
    assert.deepEqual(ids(filterVehicles([first,second],{sort})),[first.id,second.id]);
});

test('ordinary catalogue text uses the same generic nouns and seller origin labels as the portal',()=>{
  const professional=row('00000000-0000-4000-8000-000000000001',{seller:'stand',contactName:'Stand QA'});
  const particular=row('00000000-0000-4000-8000-000000000002',{seller:'particular',contactName:'Pessoa QA'});
  const unknown=row('IDQA12346',{seller:'own',contactName:'Contacto diferente'});
  const rows=[base,professional,particular,unknown];
  for(const query of ['carro','carros','automóveis','viatura','viaturas'])
    assert.deepEqual(ids(filterSmartVehicles(rows,{query,sort:'portal'})),ids(rows));
  assert.deepEqual(ids(filterSmartVehicles(rows,{query:'carros Zoe',sort:'portal'})),ids(rows));
  assert.deepEqual(ids(filterSmartVehicles(rows,{query:'empresa',sort:'portal'})),[professional.id]);
  assert.deepEqual(ids(filterSmartVehicles(rows,{query:'particular',sort:'portal'})),[particular.id]);
  assert.deepEqual(filterSmartVehicles(rows,{query:'particulares'}),[]);
  assert.deepEqual(ids(filterSmartVehicles(rows,{query:'AutoValorPT'})),[base.id]);
});
