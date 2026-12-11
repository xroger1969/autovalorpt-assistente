import test from 'node:test';
import assert from 'node:assert/strict';
import {filterVehicles, type Vehicle} from '../src/catalogue.ts';
import {sanitizeSearch, type SavedSearch} from '../src/saved-searches.ts';
import {PORTAL_URLS,portalCatalogueUrl,portalListingUrl,portalNoticeUrl} from '../src/portal.ts';
import {ACCOUNT_AREAS,BUYER_TOOLS} from '../src/portal-menu.ts';
const search:SavedSearch={query:'Renault Zoe até 20 mil €',fuel:'electric',brand:'Renault',maxPrice:25000,sort:'range-desc'};
test('official advanced search receives the current public criteria and technical sort',()=>{
 const u=new URL(portalCatalogueUrl(search));
 assert.equal(u.origin,'https://eletrigo.pt');assert.equal(u.pathname,'/anuncios');assert.equal(u.hash,'#catalogo');
 assert.equal(u.searchParams.get('q'),'renault zoe');assert.equal(u.searchParams.get('motor'),'electric');assert.equal(u.searchParams.get('marca'),'Renault');
 assert.equal(u.searchParams.get('precoAte'),'20000');assert.equal(u.searchParams.get('ordem'),'autonomia');
 assert.equal(new URL(portalCatalogueUrl({...search,sort:'battery-desc'})).searchParams.get('ordem'),'bateria');
 assert.equal(new URL(portalCatalogueUrl({...search,sort:'portal'})).searchParams.has('ordem'),false);
});
test('canonical legal notice keeps the exact public listing and rejects invalid identities',()=>{
 const id='00000000-0000-4000-8000-000000000001';
 const u=new URL(portalNoticeUrl(id));assert.equal(u.origin,'https://eletrigo.pt');assert.equal(u.pathname,'/notificar-conteudo');
 assert.equal(u.searchParams.get('url'),portalListingUrl(id));
 assert.throws(()=>portalListingUrl('https://evil.invalid'));assert.throws(()=>portalNoticeUrl('../admin'));
});
test('native ordering matches the portal stock order by default, with technical values optional',()=>{
 const base:Vehicle={id:'IDQA12345',title:'Zoe',brand:'Renault',year:2022,mileage:30000,price:15000,fuel:'Elétrico',fuelGroup:'electric',image:'',images:[],url:'',rangeKm:null,batteryKwh:null};
 const a={...base,id:'IDQA12345'},b={...base,id:'IDQA12346',title:'A',rangeKm:300,batteryKwh:40},c={...base,id:'IDQA12347',rangeKm:400,batteryKwh:60},h={...base,id:'IDQA12348',fuel:'Híbrido',fuelGroup:'hybrid' as const,rangeKm:600,batteryKwh:80};
 assert.deepEqual(filterVehicles([h,a,c,b],{sort:'portal'}).map(x=>x.id),[a.id,c.id,b.id,h.id]);
 for(const sort of ['range-desc','battery-desc'] as const)assert.deepEqual(filterVehicles([h,a,b,c],{sort}).map(x=>x.id),[c.id,b.id,a.id,h.id]);
 for(const sort of ['portal','range-desc','battery-desc'] as const)assert.equal(sanitizeSearch({...search,sort})?.sort,sort);
});
test('native account entry points keep each server area and registration route distinct',()=>{
 assert.deepEqual(ACCOUNT_AREAS.map(area=>area.id),['administrator','stand','particular']);
 const urls=ACCOUNT_AREAS.flatMap(area=>[area.url,...(area.registration?[area.registration.url]:[])]);
 assert.equal(new Set(urls).size,5);
 for(const raw of urls){const url=new URL(raw);assert.equal(url.origin,'https://eletrigo.pt');assert.equal(url.username+url.password+url.hash,'');assert.equal(url.searchParams.has('token'),false);}
 const admin=ACCOUNT_AREAS[0];assert.equal(new URL(admin.url).pathname,'/admin');assert.equal(admin.registration,undefined);
 for(const area of ACCOUNT_AREAS.slice(1)){
  const entry=new URL(area.url),registration=new URL(area.registration!.url);
  assert.equal(entry.pathname,'/conta');assert.equal(entry.searchParams.get('area'),area.id);assert.equal(entry.searchParams.has('acao'),false);
  assert.equal(registration.pathname,'/conta');assert.equal(registration.searchParams.get('area'),area.id);assert.equal(registration.searchParams.get('acao'),'registar');
 }
});
test('web tools preserve return to the app and only SalesFriend opens the App Store externally',()=>{
 assert.equal(BUYER_TOOLS.length,4);
 assert.deepEqual(BUYER_TOOLS.filter(tool=>tool.external).map(tool=>tool.url),[PORTAL_URLS.salesFriend]);
 assert.equal(BUYER_TOOLS.find(tool=>tool.id==='charging')?.url,PORTAL_URLS.charging);
 for(const tool of BUYER_TOOLS){const url=new URL(tool.url);assert.equal(url.protocol,'https:');assert.equal(url.username+url.password,'');}
});

import {sharedQuery,sharedSearchLabel} from '../src/cloud-guardados.ts';
import {cleanSavedSearches,savedSearchKey,savedSearchTitle} from '../src/saved-searches.ts';
test('native seller filter, saved searches and portal use identical categories without changing historic selections',()=>{
 const s:SavedSearch={query:'',fuel:'all',brand:'all',maxPrice:null,sort:'portal',seller:'stand'};
 const base:Vehicle={id:'IDQA12345',title:'Zoe',brand:'Renault',year:2022,mileage:30000,price:15000,fuel:'Elétrico',fuelGroup:'electric',image:'',images:[],url:'',seller:'own',contactName:'AutoValorPT',location:'Almada'};
 const stand:Vehicle={...base,id:'00000000-0000-4000-8000-000000000001',seller:'stand',contactName:'Stand QA',location:'Seixal'},person:Vehicle={...stand,id:'00000000-0000-4000-8000-000000000002',seller:'particular',contactName:'Pessoa QA'};
 assert.deepEqual(filterVehicles([base,stand,person],{seller:'stand'}).map(x=>x.id),[stand.id]);
 assert.deepEqual(filterVehicles([base,stand,person],{seller:'own'}).map(x=>x.id),[base.id]);
 assert.deepEqual(filterVehicles([base,stand,person],{seller:'particular'}).map(x=>x.id),[person.id]);
 assert.deepEqual(filterVehicles([base,stand,person],{query:'Seixal Stand QA'}).map(x=>x.id),[stand.id]);
 assert.equal(new URL(portalCatalogueUrl(s)).searchParams.get('vendedor'),'stand');
 assert.equal(new URLSearchParams(sharedQuery(s)).get('vendedor'),'stand');
 assert.match(sharedSearchLabel(sharedQuery(s)),/Stands/);assert.match(savedSearchTitle(s,String),/Stands/);
 assert.deepEqual(cleanSavedSearches([s,{...s,seller:'particular'}]),[s,{...s,seller:'particular'}]);
 assert.equal(sanitizeSearch({...s,seller:'invalid'}),null);
 assert.equal(savedSearchKey(search),savedSearchKey({...search,seller:'all'}));
 assert.deepEqual(sanitizeSearch({...search,seller:'all'}),search);
});
