import assert from 'node:assert/strict';
import {normalizeInventory,filterVehicles,ELETRIGO_ENDPOINT} from '../src/catalogue.ts';
import {PORTAL_URLS,portalListingUrl,portalNoticeUrl,portalCatalogueUrl} from '../src/portal.ts';
const origin='https://eletrigo.pt';
const get=async url=>{
 const res=await fetch(url,{method:'GET',redirect:'error',headers:{'Cache-Control':'no-cache'},cache:'no-store',signal:AbortSignal.timeout(15000)});
 assert.equal(res.status,200,new URL(url).pathname);return res;
};
const portal=await (await get(origin+'/api/catalogo')).json();
assert.equal(portal.partial!==false&&portal.partial!==undefined,false);
assert.ok(Array.isArray(portal.vehicles));
const raw=await (await get(ELETRIGO_ENDPOINT)).json();
const native=normalizeInventory(raw);
assert.equal(native.schema,'eletrigo-marketplace-v1');
assert.equal(native.items.length,portal.vehicles.length);
const p=new Map(portal.vehicles.map(v=>[v.id,v]));
for(const c of native.items){
 const item=p.get(c.id);assert.ok(item);
 assert.equal(c.price,item.price);assert.equal(c.fuelGroup,item.fuelGroup);assert.equal(c.seller,item.source==='marketplace'?item.sellerType:'own');
 assert.equal(c.url,portalListingUrl(c.id));assert.equal(c.batteryKwh,item.batteryKwh??null);assert.equal(c.rangeKm,item.rangeKm??null);
 assert.equal(c.mileage,item.km??null);assert.equal(c.year,item.year??null);
 assert.equal(c.images.length,raw.items.find(x=>x.id===c.id).images.length);
 assert.equal(c.whatsapp,raw.items.find(x=>x.id===c.id).whatsapp);
}
assert.deepEqual(filterVehicles(native.items,{sort:'portal'}).map(x=>x.id),portal.vehicles.map(x=>x.id));
for(const [key,value] of Object.entries(PORTAL_URLS)){
 if(key==='salesFriend')continue;
 const res=await get(value);assert.match(res.headers.get('content-type')||'',/text\/html/i);
}
const first=native.items[0];
if(first){
 for(const path of [portalListingUrl(first.id),portalNoticeUrl(first.id),portalCatalogueUrl({query:'',fuel:'electric',brand:'all',maxPrice:null,sort:'range-desc'})]){
  const res=await get(path);assert.match(res.headers.get('content-type')||'',/text\/html/i);
 }
}
console.log('PARITY_REAL '+JSON.stringify({vehicles:native.items.length,electric:native.items.filter(x=>x.fuelGroup==='electric').length,hybrid:native.items.filter(x=>x.fuelGroup==='hybrid').length,external:native.items.filter(x=>x.seller!=='own').length,images:native.items.reduce((n,x)=>n+x.images.length,0),routes:Object.keys(PORTAL_URLS).filter(k=>k!=='salesFriend').length+(first?3:0),sameOrder:true}));
