// Read-only compatibility check against the actual published site.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {ELETRIGO_ENDPOINT,normalizeInventory,mergePortalCatalogueDetails,filterVehicles,listingContactUrl,isSnapshotStale} from '../src/catalogue.ts';
const response=await fetch(ELETRIGO_ENDPOINT,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
assert.equal(response.status,200);assert.match(response.headers.get('cache-control')||'',/no-store/);
const raw=await response.json(),snapshot=normalizeInventory(raw);
assert.equal(snapshot.schema,'eletrigo-marketplace-v1');assert.equal(snapshot.items.length,raw.total);
assert.ok(snapshot.items.length>0);assert.equal(isSnapshotStale(snapshot),false);
const sorted=filterVehicles(snapshot.items);assert.equal(sorted.length,snapshot.items.length);
for(const c of snapshot.items){
 assert.equal(new URL(c.url).origin,'https://eletrigo.pt');
 assert.equal(listingContactUrl(c,false),c.url);
 if(c.whatsapp)assert.equal(new URL(listingContactUrl(c,true)).pathname,new URL(c.whatsapp).pathname);
}
const config=JSON.parse(await readFile(new URL('../app.json',import.meta.url),'utf8')).expo;
const eas=JSON.parse(await readFile(new URL('../eas.json',import.meta.url),'utf8'));
assert.equal(config.version,'1.1.8');assert.equal(config.ios.bundleIdentifier,'pt.autovalor.catalogo');assert.equal(config.android.package,'pt.autovalor.catalogo');assert.equal(config.extra.eas.projectId,'99e2814b-559a-42fe-899b-19b167c1c05c');assert.equal(eas.submit.production.ios.ascAppId,'6839660385');assert.equal(eas.cli.appVersionSource,'remote');assert.equal(eas.build.production.autoIncrement,true);
console.log('APP_LIVE_CONTRACT '+JSON.stringify({version:config.version,vehicles:snapshot.items.length,electric:sorted.filter(c=>c.fuelGroup==='electric').length,hybrid:sorted.filter(c=>c.fuelGroup==='hybrid').length,revision:snapshot.revision,identifiersPreserved:true,buildTriggered:false}));

// Compare the native feed with the actual public web catalogue; no authentication or writes.
const webResponse=await fetch('https://eletrigo.pt/api/catalogo',{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
assert.equal(webResponse.status,200);const web=await webResponse.json();assert.ok(!web.partial&&Array.isArray(web.vehicles));
const enriched=mergePortalCatalogueDetails(snapshot,web);
assert.deepEqual(snapshot.items.map(c=>c.id),web.vehicles.map(c=>c.id));
for(const c of snapshot.items){const v=web.vehicles.find(x=>x.id===c.id);assert.equal(c.price,v.price);assert.equal(c.mileage,v.km);assert.equal(c.year,v.year);assert.equal(c.fuelGroup,v.fuelGroup);assert.deepEqual(c.images,[...new Set(v.photos.map(p=>new URL(p,'https://eletrigo.pt').href))].slice(0,100));}
const routes=['/anunciar','/conta','/admin','/atualidade','/stands','/ferramentas','/guardados','/carregamento','/apagar-conta','/privacidade','/termos'];
for(const route of routes){const r=await fetch('https://eletrigo.pt'+route,{redirect:'manual',signal:AbortSignal.timeout(15000)});assert.ok(r.status===200||(r.status>=300&&r.status<400&&new URL(r.headers.get('location'),'https://eletrigo.pt').origin==='https://eletrigo.pt'),route+' '+r.status);}
const directory=await fetch('https://eletrigo.pt/admin-lista-anunciantes.js',{redirect:'error',signal:AbortSignal.timeout(15000)});assert.equal(directory.status,200);assert.match(await directory.text(),/criarDiretorioAnunciantes/);
const denied=await fetch('https://eletrigo.pt/api/anuncios?modo=moderacao&tipo_anunciante=stand',{redirect:'manual',signal:AbortSignal.timeout(15000)});assert.ok([401,403].includes(denied.status));
console.log('APP_WEB_PARITY '+JSON.stringify({vehicles:snapshot.items.length,photoReferences:snapshot.items.reduce((n,c)=>n+c.images.length,0),models:enriched.items.filter(c=>c.model).length,routes:routes.length,privateAdminProtected:true,stockAndPriceMatch:true,publicDetailsMatch:true}));
