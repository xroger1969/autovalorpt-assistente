import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { dependencyRoot, JSDOM, mobileRoot, qaDependency, VirtualConsole } from './component-audit-runtime.mjs';

const require = createRequire(import.meta.url), ts = require('typescript');
const files = ['App.tsx', 'src/useCatalogue.ts', 'src/useDisplayedDataRefresh.ts', 'src/refresh-displayed-data.ts'];
const sources = Object.fromEntries(await Promise.all(files.map(async file => [file, await readFile(resolve(mobileRoot, file), 'utf8')])));
function parse(file) { return ts.createSourceFile(file, sources[file], ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX); }
function find(node, predicate) {
  if (predicate(node)) return node;
  return ts.forEachChild(node, child => find(child, predicate));
}
const app = parse('App.tsx'), catalogueSource = parse('src/useCatalogue.ts');
const control = find(app, node => ts.isJsxSelfClosingElement(node) && node.tagName.getText(app) === 'RefreshControl');
assert.ok(control, 'The regression must use the actual App RefreshControl binding');
const prop = name => control.attributes.properties.find(node => ts.isJsxAttribute(node) && node.name.text === name)?.initializer?.expression?.getText(app);
const refreshing = prop('refreshing'), onRefresh = prop('onRefresh');
assert.ok(refreshing && onRefresh);
const interval = find(catalogueSource, node => ts.isCallExpression(node) && node.expression.getText(catalogueSource) === 'setInterval');
assert.ok(interval, 'The test must invoke the actual periodic callback');
const timerCallback = interval.arguments[0].getText(catalogueSource);

// Render the real manual-refresh hook, the App's actual controlled expression
// and the catalogue's actual timer callback. Only deferred data sources are
// substituted; this does not model native contentOffset or UIRefreshControl.
const contents = `import React,{useCallback,useState} from 'react'; import {createRoot} from 'react-dom/client';
  import {useDisplayedDataRefresh} from ${JSON.stringify(resolve(mobileRoot, 'src/useDisplayedDataRefresh.ts'))};
  window.calls={catalogue:0,account:0}; window.pending={catalogue:[],account:[]};
  function source(name){window.calls[name]++;return new Promise((resolve,reject)=>window.pending[name].push({resolve,reject}));}
  function Probe(){
    const [networkBusy,setNetworkBusy]=useState(false);
    const readCatalogue=useCallback(()=>{setNetworkBusy(true);return source('catalogue').finally(()=>setNetworkBusy(false));},[]);
    const readAccount=useCallback(()=>source('account'),[]);
    const displayedData=useDisplayedDataRefresh(readCatalogue,readAccount);
    const catalogue={isRefreshing:networkBusy,isLoading:false};
    const active={current:true},refresh=readCatalogue;
    window.timerTick=${timerCallback}; window.pull=${onRefresh};
    return <output data-indicator={${refreshing}} data-network-busy={networkBusy}/>;
  }
  createRoot(document.getElementById('root')).render(<Probe/>);`;
const bundle = await qaDependency('esbuild').build({
  stdin: { contents, resolveDir: mobileRoot, loader: 'tsx', sourcefile: 'refresh-indicator-probe.tsx' },
  bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"development"' },
  alias: { react: resolve(dependencyRoot, 'react'), 'react-dom': resolve(dependencyRoot, 'react-dom') },
});
const errors = [], virtualConsole = new VirtualConsole();
virtualConsole.on('jsdomError', error => errors.push(String(error)));
const dom = new JSDOM('<!doctype html><body><div id="root"></div></body>', { runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole });
const { window } = dom, checks = [];
const tick = () => new Promise(resolve => setTimeout(resolve, 10));
async function waitFor(check) { for (let i = 0; i < 50; i++) { if (check()) return; await tick(); } throw Error('Refresh state did not settle'); }
const indicator = () => window.document.querySelector('output')?.getAttribute('data-indicator');
const network = () => window.document.querySelector('output')?.getAttribute('data-network-busy');
let networkRequests = 0;
window.fetch = () => { networkRequests++; throw Error('Unexpected request'); };
window.XMLHttpRequest.prototype.open = () => { networkRequests++; throw Error('Unexpected request'); };
try {
  window.eval(bundle.outputFiles[0].text);
  await waitFor(() => indicator() === 'false');
  window.timerTick(); await waitFor(() => network() === 'true');
  assert.equal(indicator(), 'false'); assert.equal(window.calls.account, 0);
  window.pending.catalogue.shift().resolve(); await waitFor(() => network() === 'false');
  assert.equal(indicator(), 'false');
  checks.push('Actual periodic callback refreshes catalogue without enabling the pull-to-refresh indicator');

  window.pull(); await waitFor(() => indicator() === 'true' && window.calls.account === 1);
  window.pull(); await tick(); assert.equal(window.calls.catalogue, 2); assert.equal(window.calls.account, 1);
  checks.push('Manual gesture enables the indicator and repeated gestures share the pending request');
  window.pending.catalogue.shift().resolve(); await waitFor(() => network() === 'false');
  assert.equal(indicator(), 'true');
  window.pending.account.shift().reject(new Error('Simulated account failure'));
  await waitFor(() => indicator() === 'false');
  checks.push('Manual indicator waits for both sources and clears after a peer rejection');

  window.pull(); await waitFor(() => indicator() === 'true' && window.calls.account === 2);
  window.pending.catalogue.shift().reject(new Error('Simulated catalogue failure'));
  window.pending.account.shift().reject(new Error('Simulated account failure'));
  await waitFor(() => indicator() === 'false' && network() === 'false');
  checks.push('Rejected catalogue and account requests release the UI so another refresh remains possible');
  assert.deepEqual(errors, []); assert.equal(networkRequests, 0);
} finally { window.close(); }
const result = {
  checkedAt: new Date().toISOString(), passed: checks.length, failed: 0, checks, networkRequests,
  controlledExpression: refreshing, timerCallback,
  sourceHashes: Object.fromEntries(files.map(file => [file, createHash('sha256').update(sources[file]).digest('hex')])),
  limitations: ['Real manual-refresh React hook and source-extracted App/timer wiring with deferred data-source substitutes.',
    'No iOS runtime, native control, contentOffset, screenshots or simulator session. I06 native retest remains pending.'],
};
const output = resolve(mobileRoot, 'docs/qa/refresh-indicator-20261211.json');
await writeFile(output, JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ output, ...result }, null, 2));
