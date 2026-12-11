import test from 'node:test';
import assert from 'node:assert/strict';
import {filterSmartVehicles} from '../src/smart-search.ts';
import {addSavedSearch,cleanSavedSearches,sanitizeSearch,savedSearchIntervalError,type SavedSearch} from '../src/saved-searches.ts';
import {catalogueQuery,prepareSharedSearchImport,sharedQuery} from '../src/cloud-guardados.ts';
import {portalCatalogueUrl} from '../src/portal.ts';
import type {Vehicle} from '../src/catalogue.ts';

const neutral:SavedSearch={query:'',fuel:'all',brand:'all',maxPrice:null,sort:'portal'};
const vehicle:Vehicle={id:'IDQA12345',title:'Renault Zoe',brand:'Renault',year:2022,mileage:40000,price:20000,
  fuel:'Elétrico',image:'',images:[],url:'https://eletrigo.pt/?viatura=IDQA12345'};

test('inverted ranges remain empty live searches but cannot be saved or sent to the account',()=>{
  const existing:SavedSearch={...neutral,brand:'Renault'};
  for(const [patch,label,lower,upper] of [
    [{minPrice:50000,maxPrice:10000},'preço','precoDesde','precoAte'],
    [{minYear:2025,maxYear:2020},'ano','anoDesde','anoAte'],
  ] as const){
    const search={...neutral,...patch};
    assert.ok(sanitizeSearch(search),'structurally valid historical searches remain readable');
    assert.deepEqual(filterSmartVehicles([vehicle],search),[]);
    assert.deepEqual(addSavedSearch([existing],search),{result:'invalid-range',items:[existing]});
    assert.match(savedSearchIntervalError(search)!,new RegExp(label));
    assert.equal(sharedQuery(search),'');
    const query=new URLSearchParams(catalogueQuery(search));
    const url=new URL(portalCatalogueUrl(search));
    assert.ok(Number(query.get(lower))>Number(query.get(upper)));
    assert.equal(url.searchParams.get(lower),query.get(lower));
    assert.equal(url.searchParams.get(upper),query.get(upper),'navigation must not widen to the whole catalogue');
  }
});

test('literal text intersections remain valid account searches just as on the server',()=>{
  for(const search of [
    {...neutral,query:'até 20 mil €',minPrice:30000},
    {...neutral,query:'desde 2025',maxYear:2020},
  ]){
    assert.equal(addSavedSearch([],search).result,'saved');
    assert.equal(new URLSearchParams(sharedQuery(search)).get('q'),search.query);
    assert.equal(savedSearchIntervalError(search),null);
    assert.deepEqual(filterSmartVehicles([vehicle],search),[]);
  }
});

test('equal bounds and one-sided ranges still save and preserve their account filters',()=>{
  for(const patch of [
    {minPrice:20000,maxPrice:20000},{minYear:2022,maxYear:2022},
    {minPrice:0},{maxPrice:25000},{minYear:2020},{maxYear:2025},
  ]){
    const search={...neutral,...patch};
    assert.equal(savedSearchIntervalError(search),null);
    assert.equal(addSavedSearch([],search).result,'saved');
    assert.ok(sharedQuery(search));
    assert.equal(sharedQuery(search),catalogueQuery(search));
  }
});

test('historical invalid searches do not abort import or erase the local selection',()=>{
  const good:SavedSearch={...neutral,brand:'Renault',minYear:2020,maxPrice:25000};
  const inverted:SavedSearch={...neutral,minPrice:50000,maxPrice:10000};
  const invertedYear:SavedSearch={...neutral,minYear:2025,maxYear:2020};
  const restored=cleanSavedSearches([good,inverted,invertedYear]);
  const before=JSON.stringify(restored);
  assert.equal(restored.length,3,'old entries can still be opened or removed by the user');
  assert.deepEqual(prepareSharedSearchImport([...restored,good]),{queries:[sharedQuery(good)],skipped:2});
  assert.equal(JSON.stringify(restored),before,'preparing import never rewrites local data');
  assert.deepEqual(prepareSharedSearchImport([inverted]),{queries:[],skipped:1});
});
