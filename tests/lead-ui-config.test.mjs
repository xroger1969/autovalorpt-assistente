import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const source = await readFile(new URL('../leads.js', import.meta.url), 'utf8');

async function renderInbox(configuration) {
  function element() {
    return {
      children: [], hidden: false, value: '', textContent: '',
      replaceChildren() { this.children = []; this.textContent = ''; },
      append(...items) { this.children.push(...items); },
      appendChild(item) { this.children.push(item); return item; },
      setAttribute() {}, addEventListener() {}
    };
  }
  const elements = new Map();
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, element());
      return elements.get(id);
    },
    createElement: element,
    createTextNode: (text) => ({ textContent: text, children: [] })
  };
  document.getElementById('statusFilter').value = 'all';
  const fetch = async (url) => {
    const data = url === '/api/admin-session'
      ? { authenticated: true }
      : { items: [], configuration, cursor: null };
    return { ok: true, json: async () => data };
  };
  runInNewContext(source, {
    document, fetch, setTimeout, clearTimeout, AbortController, URLSearchParams,
    location: { search: '' }, history: { replaceState() {} },
    window: { addEventListener() {} }
  });
  // Wait for the authenticated page's asynchronous initial list render.
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(document.getElementById('dashboardView').hidden, false);
  assert.match(document.getElementById('listMeta').textContent, /0 pedidos carregados/);
  const notice = document.getElementById('configurationNotice');
  const content = (e) => [e.textContent || '', ...e.children.map(content)].join(' ');
  return { hidden: notice.hidden, text: content(notice) };
}

const missing = ['WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID'];

test('a caixa de configuração não aparece quando os avisos opcionais WhatsApp estão desativados', async () => {
  const result = await renderInbox({ outboundEnabled: true, whatsapp: { enabled: false, configured: false, missing } });
  assert.equal(result.hidden, true);
  assert.equal(result.text.trim(), '');
});

test('a configuração incompleta continua visível se os avisos WhatsApp forem ativados', async () => {
  const result = await renderInbox({ outboundEnabled: true, whatsapp: { enabled: true, configured: false, missing } });
  assert.equal(result.hidden, false);
  assert.match(result.text, /WhatsApp automático por configurar/);
  assert.match(result.text, /WHATSAPP_ACCESS_TOKEN/);
});

test('o aviso de ambiente de revisão continua visível sem avisos WhatsApp opcionais', async () => {
  const result = await renderInbox({ outboundEnabled: false, whatsapp: { enabled: false, configured: false, missing } });
  assert.equal(result.hidden, false);
  assert.match(result.text, /Ambiente de revisão/);
  assert.doesNotMatch(result.text, /WhatsApp automático por configurar/);
});
