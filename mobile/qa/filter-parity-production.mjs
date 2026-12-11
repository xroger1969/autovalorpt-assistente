/** Read-only production parity check. No accounts, writes, AI or paid services.
 * Run: node --experimental-strip-types mobile/qa/filter-parity-production.mjs
 * The reviewed public JS is hash pinned and runs in a VM without network/process.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {normalizeInventory,mergePortalCatalogueDetails} from '../src/catalogue.ts';
import {filterSmartVehicles} from '../src/smart-search.ts';
import {portalCatalogueUrl,portalSortSupported} from '../src/portal.ts';
import {sharedQuery} from '../src/cloud-guardados.ts';
import {canonicalSearch,matchingSearch} from '../tests/fixtures/pesquisa-partilhada-e7a9fd3.mjs';

const origin='https://eletrigo.pt';
const expectedHashes={
  search:'831d08563fe3871a4216d65562e7746d4f2969fa2d73c95d543fc467caa2d8a3',
  catalogue:'6700fda813cb5fb1b363c6ff8b26488fb0622110a2960c2eaca1c81f4601ebb4',
};
const canonicalSource=await readFile(new URL('../tests/fixtures/pesquisa-partilhada-e7a9fd3.mjs',import.meta.url));
assert.equal(createHash('sha1').update('blob '+canonicalSource.length+'\0').update(canonicalSource).digest('hex'),
  '06b39960f2a293496cb91c05ef4127833249db17','Canonical server fixture must be the exact source at e7a9fd3.');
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
// Build the browser input directly from the user's raw fields. Do not call
// native query helpers here: a helper that rewrites q can conceal a divergence.
function literalPortalUrl(filters){
  const p=new URLSearchParams();
  if(filters.query)p.set('q',filters.query);
  if(filters.fuel&&filters.fuel!=='all')p.set('motor',filters.fuel);
  if(filters.brand&&filters.brand!=='all')p.set('marca',filters.brand);
  if(filters.seller&&filters.seller!=='all')p.set('vendedor',filters.seller);
  for(const [field,key] of [['model','modelo'],['fuelDetail','combustivel'],['location','local'],['minPrice','precoDesde'],
    ['maxPrice','precoAte'],['minYear','anoDesde'],['maxYear','anoAte'],['maxMileage','kmAte'],['minRange','autonomiaDesde'],['minBattery','bateriaDesde']]){
    const value=filters[field];if(value!==undefined&&value!==null&&value!=='')p.set(key,String(value));
  }
  if(filters.technical&&filters.technical!=='all')p.set('dadosTecnicos',filters.technical);
  const order={'price-asc':'preco','mileage-asc':'km','year-desc':'ano','range-desc':'autonomia','battery-desc':'bateria'}[filters.sort];
  if(order)p.set('ordem',order);
  return origin+'/anuncios'+(p.size?'?'+p.toString():'')+'#catalogo';
}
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
    ...[0,1,10000,17490,20000,20000.01,25000,9999999,10000000].map(maxPrice=>search('max price '+maxPrice,{maxPrice})),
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
    ...['híbrido desde 2021','menos de 25000 €','elétrico híbrido','híbrido com 2021','Tesla desde 2020',
      'híbrido ou elétrico','por menos de 25000 €','ano 2021','até 2020','até 0 km','até 1 km','até 20.000,01 €',
      'até 20 000,01 euros','até 19,9999 mil €','até 25  000 €','até 50 kWh','até 100 kW','até 60 meses','até 3 anos',
      'até 25000.5 €','até 20 mil km até 25 mil €','100% elétrico','eléctricos','BEV','IDQA10001']
      .map(query=>search('identical literal '+query,{query})),
    search('literal electric with hybrid group',{query:'elétrico',fuel:'hybrid'}),
    search('literal hybrid with electric group',{query:'híbrido',fuel:'electric'}),
    search('fractional structured constraints',{minYear:2020.5,maxMileage:40000.5,minBattery:0.25,minRange:0.5}),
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
  {id:'55555555-5555-4555-8555-555555555555',brand:'BMW',model:'i3',trim:'',title:'BMW i3 REX',year:2020,mileage:60000,price:20000.01,fuel:'Elétrico com extensor de autonomia',fuelGroup:'hybrid',seller:'stand',contactName:'Stand Ensaio',location:'Almada',batteryKwh:33,rangeKm:200},
];
const appFixtures=fixtures.map(v=>({...v,image:'',images:[],url:origin+'/?viatura='+v.id,aliases:[],phone:'',whatsapp:'',description:'Ensaio local.',priceNote:null,technicalSource:'reviewed'}));
const publicFixtures=appFixtures.map(v=>({id:v.id,title:v.title,make:v.brand,model:v.model,trim:v.trim,year:v.year,km:v.mileage,price:v.price,fuelGroup:v.fuelGroup,fuelLabel:v.fuel,contactName:v.contactName,location:v.location,photos:[],batteryKwh:v.batteryKwh,rangeKm:v.rangeKm,technicalSource:v.technicalSource,...(v.seller==='own'?{}:{source:'marketplace',sellerType:v.seller})}));
const fixtureRaw={...raw,items:appFixtures,total:appFixtures.length};
const fixtureSnapshot=mergePortalCatalogueDetails(normalizeInventory(fixtureRaw),{vehicles:publicFixtures});

const counts={production:0,fixtures:0,canonicalSavedQueries:0,guards:0};
for(const [name,native,web] of [['production',actual.items,portal.vehicles],['fixtures',fixtureSnapshot.items,publicFixtures]]){
  for(const scenario of scenarios(native))for(const sort of sorts){
    counts[name]++;
    check(name+' / '+scenario.name+' / '+sort,()=>{
      assert.equal(portalSortSupported(sort),true);
      const filters={...scenario.value,sort},url=literalPortalUrl(filters);
      const got=filterSmartVehicles(native,filters).map(v=>v.id),expected=webIds(web,url);
      assert.deepEqual(got,expected,'Identical literal input must produce the same IDs/order at '+url);
      const opened=new URL(portalCatalogueUrl(filters));
      assert.equal(opened.searchParams.get('q'),filters.query?.trim()||null,'Portal navigation must preserve the literal q');
      let canonical='';
      try{canonical=canonicalSearch(new URL(url).search.slice(1));}catch{}
      assert.equal(sharedQuery(filters),canonical,'Saved query must match the canonical server serialization');
      if(canonical){
        counts.canonicalSavedQueries++;
        assert.deepEqual([...got].sort(),matchingSearch(canonical,web).map(v=>v.id).sort(),'Native results must also match canonical account searches');
      }
    });
  }
}
function guard(name,run){counts.guards++;check('guard / '+name,run);}
for(const [name,invalid] of [
  ['invalid year',{minYear:20}],['negative max price',{maxPrice:-1}],['negative km',{maxMileage:-1}],
  ['price exceeds canonical maximum',{maxPrice:10000000.01}],['too many decimal places',{minBattery:0.001}],
  ['nonfinite battery',{minBattery:NaN}],['unknown technical mode',{technical:'invalid'}],
  ['unknown seller',{seller:'invalid'}],['unsafe query',{query:'<invalid>'}],
])guard(name,()=>assert.throws(()=>portalCatalogueUrl({...base,...invalid})));
guard('text and motor remain separate literal criteria',()=>{
  const q={...base,query:'elétrico',fuel:'hybrid'};
  assert.deepEqual(filterSmartVehicles(actual.items,q).map(v=>v.id),webIds(portal.vehicles,literalPortalUrl(q)));
  assert.equal(new URL(portalCatalogueUrl(q)).searchParams.get('q'),'elétrico');
  assert.equal(new URLSearchParams(sharedQuery(q)).get('motor'),'hybrid');
});
guard('partial public data',()=>assert.throws(()=>mergePortalCatalogueDetails(actual,{...portal,partial:true})));
guard('mismatched public count',()=>assert.throws(()=>mergePortalCatalogueDetails(actual,{...portal,vehicles:portal.vehicles.slice(1)})));
guard('mismatched public price',()=>assert.throws(()=>mergePortalCatalogueDetails(actual,{...portal,vehicles:portal.vehicles.map((v,i)=>i? v:{...v,price:v.price+1})})));
guard('unsupported sorting is explicit',()=>{
  assert.equal(portalSortSupported('price-desc'),false);assert.equal(portalSortSupported('title'),false);
});
const summary={checkedAt:new Date().toISOString(),mode:'identical-literal-input-and-canonical-server',vehicles:actual.items.length,photographs:actual.items.reduce((n,v)=>n+v.images.length,0),fixtureVehicles:fixtureSnapshot.items.length,
  scenarioCounts:counts,passed:checks.length,failed:failures.length,sourceHashes:expectedHashes,failures};
console.log(JSON.stringify(summary,null,2));
if(failures.length)process.exitCode=1;
