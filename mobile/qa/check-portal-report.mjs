import assert from 'node:assert/strict';
import { JSDOM } from './component-audit-runtime.mjs';
import { revealPortalReportScript } from '../src/portal-report.ts';

const id = '00000000-0000-4000-8000-000000000001';
const listing = 'https://eletrigo.pt/?viatura=' + id;
const form = '<details id="report"><summary>Comunicar problema</summary><form><select id="report-reason"><option value="incorrect" selected>Dados incorretos</option></select><textarea id="report-description">Texto de teste por enviar</textarea><button type="submit">Registar</button></form></details>';
const settle = () => new Promise(resolve => setImmediate(resolve));
export async function checkPortalReport() {
const results = [];

function fixture(url = listing, initial = '') {
  const dom = new JSDOM('<!doctype html><body>' + initial + '</body>', { url, runScripts: 'outside-only' });
  const { window } = dom;
  const effects = { fetch: 0, xhr: 0, submit: 0, scroll: 0 };
  const messages = [], timers = new Map();
  let serial = 0;
  window.fetch = () => { effects.fetch++; throw Error('Unexpected request'); };
  window.XMLHttpRequest.prototype.open = () => { effects.xhr++; throw Error('Unexpected request'); };
  window.HTMLFormElement.prototype.submit = () => { effects.submit++; };
  window.HTMLFormElement.prototype.requestSubmit = () => { effects.submit++; };
  window.document.addEventListener('submit', event => { effects.submit++; event.preventDefault(); });
  window.Element.prototype.scrollIntoView = () => { effects.scroll++; };
  window.ReactNativeWebView = { postMessage: value => messages.push(JSON.parse(value)) };
  window.setTimeout = (callback, delay) => { const key = ++serial; timers.set(key, { callback, delay }); return key; };
  window.clearTimeout = key => timers.delete(key);
  return { dom, window, effects, messages, timers, run: () => window.eval(revealPortalReportScript(id)) };
}
function checkUntouched(f) {
  assert.equal(f.effects.fetch, 0); assert.equal(f.effects.xhr, 0); assert.equal(f.effects.submit, 0);
  const reason = f.window.document.querySelector('#report-reason');
  if (reason) assert.equal(reason.value, 'incorrect');
  const text = f.window.document.querySelector('#report-description');
  if (text) assert.equal(text.value, 'Texto de teste por enviar');
}

{
  const f = fixture(listing, form);
  f.run();
  assert.equal(f.window.document.querySelector('details').open, true);
  assert.equal(f.effects.scroll, 1);
  assert.deepEqual(f.messages, [{ kind: 'portal-report', id, state: 'ready' }]);
  assert.equal(f.timers.size, 0); checkUntouched(f); f.dom.window.close();
  results.push('existing form opens once; values and submission untouched');
}
{
  const f = fixture(); f.run();
  assert.equal(f.timers.size, 1); assert.equal([...f.timers.values()][0].delay, 20000);
  f.window.document.body.innerHTML = form;
  await settle();
  assert.equal(f.window.document.querySelector('details').open, true);
  assert.equal(f.effects.scroll, 1); assert.equal(f.timers.size, 0);
  f.window.document.body.append(f.window.document.createElement('p'));
  await settle(); assert.equal(f.effects.scroll, 1);
  assert.deepEqual(f.messages, [{ kind: 'portal-report', id, state: 'ready' }]);
  checkUntouched(f); f.dom.window.close();
  results.push('asynchronous form is revealed; observer and timeout stop afterwards');
}
for (const url of ['https://eletrigo.pt/?viatura=00000000-0000-4000-8000-000000000002',
  'https://eletrigo.pt.evil.invalid/?viatura=' + id, 'http://eletrigo.pt/?viatura=' + id]) {
  const f = fixture(url, form); f.run(); await settle();
  assert.equal(f.window.document.querySelector('details').open, false);
  assert.equal(f.effects.scroll, 0); assert.equal(f.messages.length, 0); assert.equal(f.timers.size, 0);
  checkUntouched(f); f.dom.window.close();
}
results.push('other listing, lookalike origin and HTTP origin remain untouched');
{
  const f = fixture(); f.run(); [...f.timers.values()][0].callback();
  assert.deepEqual(f.messages, [{ kind: 'portal-report', id, state: 'unavailable' }]);
  assert.equal(f.timers.size, 0);
  f.window.document.body.innerHTML = form; await settle();
  assert.equal(f.window.document.querySelector('details').open, false); assert.equal(f.effects.scroll, 0);
  checkUntouched(f); f.dom.window.close(); results.push('timeout stops observation and reports unavailable without submitting');
}
{
  const f = fixture(); f.run(); f.run();
  assert.equal(f.timers.size, 1);
  f.window.document.body.innerHTML = form; await settle();
  assert.equal(f.effects.scroll, 1); assert.equal(f.messages.length, 1);
  checkUntouched(f); f.dom.window.close(); results.push('reinjection cancels the previous observer rather than duplicating actions');
}
assert.throws(() => revealPortalReportScript('</script>'));
results.push('invalid listing identity rejected before script generation');
return results;
}
