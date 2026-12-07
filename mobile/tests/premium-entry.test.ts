import test from 'node:test';
import assert from 'node:assert/strict';
import {PREMIUM_ACCOUNT_URL,ADVERTISE_URL} from '../src/links.ts';
test('a área profissional usa a conta autenticada do portal, sem credenciais ou pagamento na URL',()=>{assert.equal(PREMIUM_ACCOUNT_URL,'https://eletrigo.pt/conta');assert.equal(ADVERTISE_URL,'https://eletrigo.pt/anunciar');const url=new URL(PREMIUM_ACCOUNT_URL);assert.equal(url.search,'');assert.equal(url.hash,'');assert.equal(url.username,'');assert.equal(url.password,'');});
