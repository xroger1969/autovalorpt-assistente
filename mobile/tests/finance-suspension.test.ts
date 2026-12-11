import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BUYER_TOOLS } from '../src/portal-menu.ts';
const app=readFileSync(new URL('../App.tsx',import.meta.url),'utf8');
const terms=readFileSync(new URL('../src/quick-finance.ts',import.meta.url),'utf8');
test('credit display and tool remain suspended while original calculation is preserved',()=>{
  assert.ok(app.includes('const FINANCE_ENABLED = false;'));
  assert.ok(app.includes('{FINANCE_ENABLED && <QuickFinance'));
  assert.equal(BUYER_TOOLS.some(tool=>/crédito|financiamento|prestação|CREDICARROS/i.test(tool.title+' '+tool.description+' '+tool.url)),false);
  assert.ok(terms.includes('60, 72, 84, 120'));
});
test('commercial contact and charging tool remain available',()=>{
  assert.ok(app.includes("'Contactar ' + (selected.contactName || 'anunciante')"));
  assert.ok(app.includes('listingContactUrl(selected, catalogueConfirmed)'));
  const charging=BUYER_TOOLS.find(tool=>tool.id==='charging');
  assert.equal(charging?.title,'Simulador de carregamento');
  assert.equal(charging?.url,'https://eletrigo.pt/carregamento');
  assert.ok(app.includes('listingContactUrl(selected,!catalogue.isStale&&!catalogue.error)'));
});
