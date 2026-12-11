import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeInventory,normalizeMarketplaceInventory,vehicleShareUrl,listingContactUrl,whatsappUrl,isFavorite,findVehicle,filterVehicles,stockManagementUrl,incomingVehicleId,type Vehicle} from '../src/catalogue.ts';
import {normalizePairing,normalizeShared,sharedQuery,sharedSearchUrl,cloudRequest} from '../src/cloud-guardados.ts';
import {technicalRequestUrl} from '../src/smart-search.ts';
import {technicalSheet} from '../src/technical.ts';
import {initialAlerts,observeStock} from '../src/stock-alerts.ts';
const id='IDQA12345',external='00000000-0000-4000-8000-000000000001',photo='00000000-0000-4000-8000-000000000021',alias='IDQA12346';
const car=(id:string,seller:Vehicle['seller'],extra:Partial<Vehicle>={}):Vehicle=>{
 const image=seller==='own'?'https://eletrigo.pt/media/viaturas/'+id+'/abcdef0123456789.webp':'https://eletrigo.pt/api/fotos-anuncio?anuncio='+id+'&foto='+photo;
 return {id,seller,title:'Fiat 500 QA',brand:'Fiat',year:2022,mileage:10000,price:16000,fuel:'Elétrico',fuelGroup:'electric',image,images:[image],url:'https://eletrigo.pt/?viatura='+id,description:'Ensaio.',contactName:seller==='own'?'AutoValorPT':'Anunciante QA',whatsapp:seller==='own'?'https://wa.me/351965637736':'https://wa.me/351910000001',phone:seller==='own'?'':'+351910000001',batteryKwh:null,rangeKm:null,location:'Almada',priceNote:null,aliases:[],...extra};
};
const own=car(id,'own',{aliases:[alias]}),seller=car(external,'particular',{fuel:'Híbrido Plug-in',fuelGroup:'hybrid',price:12000});
const payload=(items:Vehicle[]=[own,seller])=>({schema:'eletrigo-marketplace-v1',ok:true,total:items.length,items,revision:'a'.repeat(64),updatedAt:'2026-12-09T20:00:00.000Z',sourceUpdatedAt:'2026-12-09T12:00:00.000Z'});
test('marketplace snapshot includes private and professional sellers, approved galleries, optional data and no private fields',()=>{
 const snapshot=normalizeInventory(payload([own,{...seller,plate:'AA-00-00',email:'private@example.invalid'} as Vehicle]));
 assert.equal(snapshot.items.length,2);assert.equal(snapshot.items[1].seller,'particular');assert.equal(snapshot.items[1].batteryKwh,null);assert.equal(snapshot.items[1].rangeKm,null);
 assert.doesNotMatch(JSON.stringify(snapshot),/private@example|AA-00-00/);
 assert.equal(snapshot.schema,'eletrigo-marketplace-v1');assert.equal(findVehicle(snapshot.items,alias)?.id,id);
 assert.equal(isFavorite(snapshot.items[0],[alias]),true);
 assert.deepEqual(filterVehicles(snapshot.items,{favoritesOnly:true,favoriteIds:[alias]}).map(v=>v.id),[id]);
 assert.deepEqual(filterVehicles(snapshot.items,{sort:'price-asc'}).map(v=>v.id),[id,external],'electric first');
 assert.equal(incomingVehicleId('autovalorpt://viatura/'+external),external);
 assert.throws(()=>stockManagementUrl(external));
});
test('strict validation of public URLs, identities, seller separation and incomplete responses',()=>{
 for(const bad of [{...payload(),partial:true},{...payload(),total:3},payload([own,own]),payload([own,car(alias,'own')]),payload([{...seller,seller:'own'}]),payload([{...own,price:0}]),payload([{...seller,fuel:'Gasóleo'}]),payload([{...seller,whatsapp:'https://wa.me/351910000001?text=inject'}]),payload([{...seller,url:'https://evil.invalid'}]),payload([{...seller,images:[own.image],image:own.image}]),payload([{...own,image:own.image+'?token=private',images:[own.image+'?token=private']}]),payload([{...seller,phone:'tel:+351910000001'}])])assert.throws(()=>normalizeMarketplaceInventory(bad));
 const noPhoto=normalizeInventory(payload([{...own,image:'',images:[]}])).items[0];assert.equal(noPhoto.images.length,0);
 const stand=car(external,'stand',{whatsapp:'',phone:'+351910000002'});assert.equal(normalizeInventory(payload([stand])).items[0].seller,'stand');
});
test('contacts and technical requests use each seller, never the default number for independent listings',()=>{
 const [a,b]=normalizeInventory(payload()).items;
 assert.equal(new URL(whatsappUrl(a)).pathname,'/351965637736');assert.equal(new URL(listingContactUrl(b,true)).pathname,'/351910000001');
 assert.equal(new URL(technicalRequestUrl(b,'351965637736')).pathname,'/351910000001');
 assert.equal(listingContactUrl(b,false),vehicleShareUrl(b));assert.equal(listingContactUrl({...b,whatsapp:''},true),'tel:'+b.phone);
 assert.equal(listingContactUrl({...b,whatsapp:'',phone:''},true),vehicleShareUrl(b));
 assert.equal(technicalRequestUrl({...b,whatsapp:''},'351965637736'),vehicleShareUrl(b));
 const spec=technicalSheet({...b,batteryKwh:42,rangeKm:300});
 assert.equal(spec.rows.find(r=>r.key==='battery')?.value,'42 kWh (anunciada)');assert.equal(spec.rows.find(r=>r.key==='range')?.value,'300 km');
});
test('legacy alerts baseline never interprets migration as new arrivals; complete catalogue aliases avoid false alerts',()=>{
 const old={...initialAlerts(),baseline:{revision:'b'.repeat(64),date:'2026-12-08T12:00:00Z',rows:[{id:alias,title:own.title,price:17000}]}};
 const snap=normalizeInventory(payload());
 const fresh=observeStock(old,snap,[alias],[]);
 assert.equal(fresh.events.length,0);assert.equal(fresh.baseline?.schema,'eletrigo-marketplace-v1');
 const next=normalizeInventory({...payload([{...own,price:15000},seller]),revision:'c'.repeat(64),updatedAt:'2026-12-09T20:01:00Z'});
 assert.equal(observeStock(fresh,next,[alias],[]).events[0].kind,'price');
});
test('account linking token never appears in portal URL and shared queries preserve web filters',async()=>{
 const token=external+'.'+'x'.repeat(43),pair={id:external,token,code:'12345678',url:'https://eletrigo.pt/ligar-app?pedido='+external,expiresIn:600};
 assert.deepEqual(normalizePairing(pair),pair);
 assert.throws(()=>normalizePairing({...pair,url:pair.url+'&token='+token}));
 const raw={version:1,favorites:[external],searches:[{query:'motor=electric&precoAte=25000',enabled:true,unread:[id]}],account:{name:'QA',expiresAt:'2026-12-10T08:00:00Z'},token:'not persisted'};
 const clean=normalizeShared(raw);assert.equal(clean.favorites[0],external);assert.doesNotMatch(JSON.stringify(clean),/not persisted/);
 assert.throws(()=>normalizeShared({...raw,searches:[{query:'url=https%3A%2F%2Fevil.invalid',enabled:true,unread:[]}]}));
 const q=sharedQuery({query:'Elétrico até 25 mil €',fuel:'all',brand:'Fiat',maxPrice:30000,sort:'price-asc'});
 assert.equal(new URLSearchParams(q).get('motor'),null);assert.equal(new URLSearchParams(q).get('precoAte'),'30000');assert.equal(new URLSearchParams(q).get('q'),'Elétrico até 25 mil €');assert.equal(new URLSearchParams(q).get('marca'),'Fiat');assert.equal(new URL(sharedSearchUrl(q)).origin,'https://eletrigo.pt');
 const calls:{url:string,options:RequestInit|undefined}[]=[];
 const fake:typeof fetch=async (url,options)=>{calls.push({url:String(url),options});return new Response(JSON.stringify(raw),{status:200});};
 assert.equal(normalizeShared(await cloudRequest({token,request:fake})).favorites[0],external);
 assert.equal(calls[0].url,'https://eletrigo.pt/api/guardados');assert.equal((calls[0].options?.headers as Record<string,string>).Authorization,'Bearer '+token);assert.equal(calls[0].options?.credentials,'omit');
 await assert.rejects(cloudRequest({token,request:async()=>new Response(JSON.stringify({error:'Conflito'}),{status:409})}),{status:409});
});

test('fuel classification follows the published catalogue even for range extenders',()=>{const reev={...seller,fuel:'Elétrico com extensor de autonomia',fuelGroup:'hybrid' as const};const snap=normalizeInventory(payload([own,reev]));assert.deepEqual(filterVehicles(snap.items,{fuel:'electric'}).map(x=>x.id),[id]);assert.deepEqual(filterVehicles(snap.items,{fuel:'hybrid'}).map(x=>x.id),[external]);});
