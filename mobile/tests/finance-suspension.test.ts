import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const app=readFileSync(new URL('../App.tsx',import.meta.url),'utf8');
const terms=readFileSync(new URL('../src/quick-finance.ts',import.meta.url),'utf8');
test('credit display and tool remain suspended while original calculation is preserved',()=>{
  assert.ok(app.includes('const FINANCE_ENABLED = false;'));
  assert.ok(app.includes('{FINANCE_ENABLED && <QuickFinance'));
  assert.ok(app.includes("...(FINANCE_ENABLED ? [{ title: 'Simular crédito'"));
  assert.ok(terms.includes('60, 72, 84, 120'));
});
test('commercial contact and charging tool remain available',()=>{
  assert.ok(app.includes('Contactar anunciante'));
  assert.ok(app.includes("https://eletrigo.pt/?viatura="));
  assert.ok(app.includes("title: 'Simular carregamento'"));
  assert.ok(app.includes('listingContactUrl(selected,!catalogue.isStale&&!catalogue.error)'));
});
