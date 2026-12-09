// Read-only compatibility check against the actual published site.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {ELETRIGO_ENDPOINT,normalizeInventory,filterVehicles,listingContactUrl,isSnapshotStale} from '../src/catalogue.ts';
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
assert.equal(config.version,'1.1.7');assert.equal(config.ios.bundleIdentifier,'pt.autovalor.catalogo');assert.equal(config.android.package,'pt.autovalor.catalogo');assert.equal(config.extra.eas.projectId,'99e2814b-559a-42fe-899b-19b167c1c05c');assert.equal(eas.submit.production.ios.ascAppId,'6839660385');assert.equal(eas.cli.appVersionSource,'remote');assert.equal(eas.build.production.autoIncrement,true);
console.log('APP_LIVE_CONTRACT '+JSON.stringify({version:config.version,vehicles:snapshot.items.length,electric:sorted.filter(c=>c.fuelGroup==='electric').length,hybrid:sorted.filter(c=>c.fuelGroup==='hybrid').length,revision:snapshot.revision,identifiersPreserved:true,buildTriggered:false}));
