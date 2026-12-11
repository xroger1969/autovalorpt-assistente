/** Read-only production parity check. No accounts, writes, AI or paid services.
 * Run: node --experimental-strip-types mobile/qa/filter-parity-production.mjs
 * The reviewed public JS is hash pinned and runs in a VM without network/process.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import {normalizeInventory,mergePortalCatalogueDetails} from '../src/catalogue.ts';
import {filterSmartVehicles} from '../src/smart-search.ts';
import {portalCatalogueUrl,portalSortSupported} from '../src/portal.ts';

const origin='https://eletrigo.pt';
const expectedHashes={
  search:'831d08563fe3871a4216d65562e7746d4f2969fa2d73c95d543fc467caa2d8a3',
  catalogue:'6700fda813cb5fb1b363c6ff8b26488fb0622110a2960c2eaca1c81f4601ebb4',
};
async function get(path){
  const response=await fetch(origin+path,{method:'GET',credentials:'omit',redirect:'error',cache:'no-store',
    headers:{Accept:path.startsWith('/api/')?'application/json':'text/javascript'},signal:AbortSignal.timeout(25000)});
  assert.equal(response.status,200,path);
  return response.text();
}
const [appText,portalText,searchSource,catalogueSource]=await Promise.all([
  get('/api/app-catalogo'),get('/api/catalogo'),get('/pesquisa-marketplace.js'),get('/catalogo.js?v=finance-paused-20261208'),
]);
for(const [kind,source] of [['search',searchSource],['catalogue',catalogueSource]])
  assert.equal(createHash('sha256').update(source).digest('hex'),expectedHashes[kind],
    'Public '+kind+' source changed: review it before executing a new version.');

const sourcePart=(start,end)=>{
  const a=catalogueSource.indexOf(start),b=catalogueSource.indexOf(end,a);
  assert.ok(a>=0&&b>a,'Reviewed function boundaries must still exist.');
  return catalogueSource.slice(a,b);
};
const context=vm.createContext({window:{},URLSearchParams},{codeGeneration:{strings:false,wasm:false}});
vm.runInContext(searchSource,context,{timeout:1000,filename:'reviewed-public-pesquisa-marketplace.js'});
vm.runInContext(sourcePart('function availableNumber(','function priceOf(')+
  sourcePart('function filteredVehicles()','function renderResults()'),context,{timeout:1000,filename:'reviewed-public-catalogue-filter.js'});
assert.equal(vm.runInContext('[typeof fetch,typeof process,typeof require].join(",")',context),
  'undefined,undefined,undefined');

function webIds(rows,url){
  context.input=JSON.stringify({rows,url});
  return JSON.parse(vm.runInContext(`
    var caseInput=JSON.parse(input);
    var p=new URLSearchParams(caseInput.url.split('?')[1]?.split('#')[0]||'');
    var inventory=caseInput.rows, search={value:p.get('q')||''},motor={value:p.get('motor')||''},order={value:p.get('ordem')||''};
    var searchFilters={criteria:()=>window.eletrigoPesquisa.criteriaFromQuery(p.toString())};
    window.eletrigoFavoritos={allows:()=>true};
    JSON.stringify(filteredVehicles().map(v=>v.id));
  `,context,{timeout:1000}));
}

const raw=JSON.parse(appText),portal=JSON.parse(portalText);
const actual=mergePortalCatalogueDetails(normalizeInventory(raw),portal);
const base={query:'',fuel:'all',brand:'all',maxPrice:null,sort:'portal'};
const sorts=['portal','price-asc','year-desc','mileage-asc','range-desc','battery-desc'];
const checks=[],failures=[];
function check(name,run){
  try{run();checks.push(name);}catch(error){failures.push({name,error:error.message.split('\n')[0],
    ...(Array.isArray(error.actual)&&Array.isArray(error.expected)?{nativeCount:error.actual.length,webCount:error.expected.length,
      nativeIds:error.actual.slice(0,5),webIds:error.expected.slice(0,5)}:{})});}
}
const search=(name,patch)=>({name,value:{...base,...patch}});
function scenarios(rows){
  const list=[
    search('default',{}),search('electric',{fuel:'electric'}),search('hybrid',{fuel:'hybrid'}),
    ...['own','stand','particular'].map(seller=>search('seller '+seller,{seller})),
    ...[1,10000,17490,20000,25000,9999999].map(maxPrice=>search('max price '+maxPrice,{maxPrice})),
    ...[0,17490,20000,30000].map(minPrice=>search('min price '+minPrice,{minPrice})),
    search('price intersection',{minPrice:17490,maxPrice:25000}),
    search('price empty intersection',{minPrice:50000,maxPrice:10000}),
    ...[1886,2020,2021,2022,2100].map(minYear=>search('min year '+minYear,{minYear})),
    ...[2019,2021,2022,2100].map(maxYear=>search('max year '+maxYear,{maxYear})),
    search('year intersection',{minYear:2020,maxYear:2022}),
    search('year empty intersection',{minYear:2025,maxYear:2020}),
    ...[0,40000,80000,119980,10000000].map(maxMileage=>search('max km '+maxMileage,{maxMileage})),
    ...[0,24,50,50.1,1000].map(minBattery=>search('min battery '+minBattery,{minBattery})),
    ...[0,50,300,500,2000].map(minRange=>search('min range '+minRange,{minRange})),
    ...['both','battery','range'].map(technical=>search('technical '+technical,{technical})),
    search('unknown brand',{brand:'Marca inexistente'}),search('unknown model',{model:'Modelo inexistente'}),
    search('unknown fuel detail',{fuelDetail:'Motorização inexistente'}),search('unknown location',{location:'Local inexistente'}),
    search('smart electric price',{query:'elétrico até 25 mil €'}),
    search('smart hybrid year km',{query:'híbrido desde 2021 até 80 mil km'}),
    search('smart price intersection',{query:'até 30 mil €',maxPrice:25000}),
    search('smart year intersection',{query:'desde 2020',minYear:2022}),
    search('smart km intersection',{query:'até 120 mil km',maxMileage:80000}),
    search('smart model',{query:'Tesla elétrico até 60 mil € desde 2020'}),
    search('word carros',{query:'carros'}),search('word automóveis',{query:'automóveis'}),
    search('word particular',{query:'particular'}),search('word particulares',{query:'particulares'}),
    search('contact text AutoValorPT',{query:'AutoValorPT'}),search('word empresa',{query:'empresa'}),search('word empresas',{query:'empresas'}),
  ];
  for(const [field,label] of [['brand','brand'],['model','model'],['fuel','fuel detail'],['location','location']]){
    const key=field==='fuel'?'fuelDetail':field;
    for(const value of [...new Set(rows.map(v=>v[field]).filter(Boolean))])list.push(search(label+' '+value,{[key]:value}));
  }
  for(const car of rows.filter(v=>v.model).slice(0,5))list.push(search('all criteria '+car.id,{
    query:car.brand,fuel:car.fuelGroup,brand:car.brand,model:car.model,seller:car.seller,
    minPrice:car.price,maxPrice:car.price,minYear:car.year,maxYear:car.year,maxMileage:car.mileage,
    location:car.location,fuelDetail:car.fuel,minBattery:car.batteryKwh,minRange:car.rangeKm,
    technical:car.batteryKwh&&car.rangeKm?'both':car.batteryKwh?'battery':car.rangeKm?'range':'all',
  }));
  return list;
}

// Supplemental records exercise fields absent in today's live stock. These never leave the process.
const fixtures=[
  {id:'IDQA10001',brand:'Renault',model:'Zoe',trim:'Intens',title:'Renault Zoe Intens',year:2022,mileage:40000,price:20000,fuel:'Elétrico',fuelGroup:'electric',seller:'own',contactName:'AutoValorPT',location:'Almada',batteryKwh:50,rangeKm:300},
  {id:'IDQA10002',brand:'Renault',model:'Zoe',trim:'Zen',title:'Renault Zoe Zen',year:2022,mileage:40000,price:20000,fuel:'Elétrico',fuelGroup:'electric',seller:'own',contactName:'AutoValorPT',location:'Almada',batteryKwh:50,rangeKm:300},
  {id:'IDQA10003',brand:'Nissan',model:'',trim:'',title:'Nissan Leaf',year:null,mileage:null,price:15000,fuel:'Elétrico',fuelGroup:'electric',seller:'own',contactName:'AutoValorPT',location:'',batteryKwh:null,rangeKm:null},
  {id:'11111111-1111-4111-8111-111111111111',brand:'Peugeot',model:'3008',trim:'GT',title:'Peugeot 3008 GT',year:2021,mileage:100000,price:25000,fuel:'Híbrido-Gasolina',fuelGroup:'hybrid',seller:'stand',contactName:'Stand Ensaio',location:'Lisboa',batteryKwh:13.2,rangeKm:59},
  {id:'22222222-2222-4222-8222-222222222222',brand:'Ford',model:'Puma',trim:'ST Line',title:'Ford Puma ST Line',year:2023,mileage:0,price:30000,fuel:'Híbrido-Gasolina',fuelGroup:'hybrid',seller:'particular',contactName:'Particular Ensaio',location:'Porto',batteryKwh:0.5,rangeKm:null},
  {id:'IDQA10006',brand:'Mercedes',model:'Classe C',trim:'AMG',title:'Mercedes Classe C',year:2020,mileage:80000,price:32000,fuel:'Híbrido-Diesel',fuelGroup:'hybrid',seller:'own',contactName:'AutoValorPT',location:'Almada',batteryKwh:13.5,rangeKm:52},
  {id:'33333333-3333-4333-8333-333333333333',brand:'Tesla',model:'Model 3',trim:'Long Range',title:'Tesla Model 3',year:2024,mileage:1000,price:40000,fuel:'Elétrico',fuelGroup:'electric',seller:'stand',contactName:'Stand Ensaio',location:'Seixal',batteryKwh:75,rangeKm:500},
  {id:'44444444-4444-4444-8444-444444444444',brand:'Nissan',model:'Leaf',trim:'Tekna',title:'Nissan Leaf Tekna',year:2018,mileage:120000,price:10000,fuel:'Elétrico',fuelGroup:'electric',seller:'particular',contactName:'Pessoa Ensaio',location:'Almada',batteryKwh:24,rangeKm:150},
  {id:'IDQA10009',brand:'BMW',model:'i3',trim:'',title:'BMW i3',year:2019,mileage:60000,price:19000,fuel:'Elétrico',fuelGroup:'electric',seller:'own',contactName:'Contacto diferente',location:'Évora',batteryKwh:null,rangeKm:null},
];
const appFixtures=fixtures.map(v=>({...v,image:'',images:[],url:origin+'/?viatura='+v.id,aliases:[],phone:'',whatsapp:'',description:'Ensaio local.',priceNote:null,technicalSource:'reviewed'}));
const publicFixtures=appFixtures.map(v=>({id:v.id,title:v.title,make:v.brand,model:v.model,trim:v.trim,year:v.year,km:v.mileage,price:v.price,fuelGroup:v.fuelGroup,fuelLabel:v.fuel,contactName:v.contactName,location:v.location,photos:[],batteryKwh:v.batteryKwh,rangeKm:v.rangeKm,technicalSource:v.technicalSource,...(v.seller==='own'?{}:{source:'marketplace',sellerType:v.seller})}));
const fixtureRaw={...raw,items:appFixtures,total:appFixtures.length};
const fixtureSnapshot=mergePortalCatalogueDetails(normalizeInventory(fixtureRaw),{vehicles:publicFixtures});

const counts={production:0,fixtures:0,guards:0};
for(const [name,native,web] of [['production',actual.items,portal.vehicles],['fixtures',fixtureSnapshot.items,publicFixtures]]){
  for(const scenario of scenarios(native))for(const sort of sorts){
    counts[name]++;
    check(name+' / '+scenario.name+' / '+sort,()=>{
      assert.equal(portalSortSupported(sort),true);
      const filters={...scenario.value,sort},url=portalCatalogueUrl(filters);
      const got=filterSmartVehicles(native,filters).map(v=>v.id),expected=webIds(web,url);
      assert.deepEqual(got,expected,'Native IDs/order must equal the reviewed web filter at '+url);
    });
  }
}
function guard(name,run){counts.guards++;check('guard / '+name,run);}
for(const [name,invalid] of [
  ['invalid year',{minYear:20}],['zero max price',{maxPrice:0}],['negative km',{maxMileage:-1}],
  ['nonfinite battery',{minBattery:NaN}],['unknown technical mode',{technical:'invalid'}],
  ['unknown seller',{seller:'invalid'}],['unsafe query',{query:'<invalid>'}],
])guard(name,()=>assert.throws(()=>portalCatalogueUrl({...base,...invalid})));
guard('contradictory motor',()=>{
  const q={...base,query:'elétrico',fuel:'hybrid'};
  assert.deepEqual(filterSmartVehicles(actual.items,q),[]);assert.throws(()=>portalCatalogueUrl(q));
});
guard('partial public data',()=>assert.throws(()=>mergePortalCatalogueDetails(actual,{...portal,partial:true})));
guard('mismatched public count',()=>assert.throws(()=>mergePortalCatalogueDetails(actual,{...portal,vehicles:portal.vehicles.slice(1)})));
guard('mismatched public price',()=>assert.throws(()=>mergePortalCatalogueDetails(actual,{...portal,vehicles:portal.vehicles.map((v,i)=>i? v:{...v,price:v.price+1})})));
guard('unsupported sorting is explicit',()=>{
  assert.equal(portalSortSupported('price-desc'),false);assert.equal(portalSortSupported('title'),false);
});
const summary={checkedAt:new Date().toISOString(),vehicles:actual.items.length,photographs:actual.items.reduce((n,v)=>n+v.images.length,0),fixtureVehicles:fixtureSnapshot.items.length,
  scenarioCounts:counts,passed:checks.length,failed:failures.length,sourceHashes:expectedHashes,failures};
console.log(JSON.stringify(summary,null,2));
if(failures.length)process.exitCode=1;
