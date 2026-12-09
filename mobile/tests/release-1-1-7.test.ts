import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
test('release candidate preserves the existing distribution identity and disables financial services',()=>{
 const config=JSON.parse(readFileSync(new URL('../app.json',import.meta.url),'utf8')).expo;
 const eas=JSON.parse(readFileSync(new URL('../eas.json',import.meta.url),'utf8'));
 const app=readFileSync(new URL('../App.tsx',import.meta.url),'utf8');
 assert.equal(config.version,'1.1.7');
 assert.equal(config.ios.bundleIdentifier,'pt.autovalor.catalogo');
 assert.equal(config.android.package,'pt.autovalor.catalogo');
 assert.equal(config.extra.eas.projectId,'99e2814b-559a-42fe-899b-19b167c1c05c');
 assert.equal(eas.cli.appVersionSource,'remote');assert.equal(eas.build.production.autoIncrement,true);
 assert.equal(eas.submit.production.ios.ascAppId,'6839660385');
 assert.ok(app.includes('const FINANCE_ENABLED = false;'));
 assert.ok(app.includes('https://eletrigo.pt/apagar-conta'));
 assert.ok(app.includes('Comunicar problema com este anúncio'));
});
