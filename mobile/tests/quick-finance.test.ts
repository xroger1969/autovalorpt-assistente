import test from 'node:test';
import assert from 'node:assert/strict';
import {monthlySavings,fullSimulatorUrl,financeListingUrl,listingContactUrl,QUICK_TERMS} from '../src/quick-finance.ts';
test('the requested periods and cent-based savings calculation remain consistent with the website',()=>{
 assert.deepEqual(QUICK_TERMS,[60,72,84,120]);
 assert.equal(monthlySavings(24990,0,84),297.5);assert.equal(monthlySavings(5000,0,120),41.67);
 assert.equal(monthlySavings(5000,1000,60),66.67);assert.equal(monthlySavings(5000,5000,60),0);
 for(const args of [[0,0,60],[5000,-1,60],[5000,5001,60],[5000,0,85],[NaN,0,60]])assert.equal(monthlySavings(args[0],args[1],args[2]),null);
});
test('full tool remains inside EletriGO and only shares the entered amount and period',()=>{
 const url=new URL(fullSimulatorUrl(12990,84,2020));
 assert.equal(url.origin,'https://eletrigo.pt');assert.equal(url.pathname,'/orcamento.html');
 assert.deepEqual([...url.searchParams.keys()],['pvp','prazo']);assert.equal(url.searchParams.get('pvp'),'12990');assert.equal(url.searchParams.get('prazo'),'84');
});
test('the listing link validates identity, and ordinary contact never receives simulation data',()=>{
 assert.equal(financeListingUrl('ID8Q1pLS',84),'https://eletrigo.pt/?viatura=ID8Q1pLS&prazo=84#financiamento');
 assert.equal(financeListingUrl('ID8Q1pLS',12),'https://eletrigo.pt/?viatura=ID8Q1pLS&prazo=84#financiamento');
 assert.equal(listingContactUrl('ID8Q1pLS'),'https://eletrigo.pt/?viatura=ID8Q1pLS');
 assert.equal(listingContactUrl('https://example.invalid'),'https://eletrigo.pt/anuncios');
 assert.equal(financeListingUrl('ID8Q1pLS&phone=1',84),'https://eletrigo.pt/anuncios');
});
