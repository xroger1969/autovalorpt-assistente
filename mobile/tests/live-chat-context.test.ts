import test from 'node:test';
import assert from 'node:assert/strict';
import { createContext, runInContext } from 'node:vm';
import type { Vehicle } from '../src/catalogue.ts';
import {
  LIVE_CHAT_EMBED_URL, createLiveChatDocument, liveChatAttributes,
  liveChatContextScript, publicChatContext, type PublicChatContext,
} from '../src/live-chat.ts';

const vehicle: Vehicle = {
  id: '00000000-0000-4000-8000-000000000001', title: 'Renault Zoe', brand: 'Renault',
  year: 2022, mileage: 30000, price: 15000, fuel: 'Elétrico', seller: 'stand',
  contactName: 'Stand de teste', phone: '351000000001', whatsapp: '351000000002',
  image: '', images: [], url: 'https://eletrigo.pt/?viatura=00000000-0000-4000-8000-000000000001',
};
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
type Attributes = ReturnType<typeof liveChatAttributes>;
type AttributeCallback = (error?: unknown) => void;

/** Execute the shipped script without network, native modules or chat messages. */
function runtime(initial: PublicChatContext | null, acknowledge = true) {
  const attributeCalls: Attributes[] = [];
  const callbacks: AttributeCallback[] = [];
  const events: { name: string; attributes: Attributes }[] = [];
  const messages: { source: string; status: string }[] = [];
  const timers = new Map<number, () => void>();
  const scripts: Record<string, unknown>[] = [];
  const statusElement = { hidden: false, textContent: '' };
  let visible = 0, maximized = 0, messageWrites = 0, identityWrites = 0;
  let callbacksInstalledBeforeEmbed = false;
  const window = {
    Tawk_API: {} as Record<string, (...args: any[]) => any>,
    ReactNativeWebView: { postMessage: (data: string) => messages.push(JSON.parse(data)) },
    setTimeout: (callback: () => void) => { const id = timers.size + 1; timers.set(id, callback); return id; },
    clearTimeout: (id: number) => timers.delete(id),
  };
  const document = {
    createElement: (tag: string) => ({ tag }),
    getElementById: () => statusElement,
    head: { append: (script: Record<string, unknown>) => {
      callbacksInstalledBeforeEmbed = typeof window.Tawk_API.onLoad === 'function' && typeof window.Tawk_API.onChatStarted === 'function';
      scripts.push(script);
    } },
  };
  const sandbox = createContext({ window, document });
  const html = createLiveChatDocument(initial);
  const match = /<script>([\s\S]*)<\/script>/.exec(html);
  assert.ok(match);
  runInContext(match[1], sandbox);
  Object.assign(window.Tawk_API, {
    showWidget: () => { visible++; },
    maximize: () => { maximized++; },
    isVisitorEngaged: () => false,
    isChatOngoing: () => false,
    setAttributes: (attributes: Attributes, callback: AttributeCallback) => {
      attributeCalls.push(clone(attributes)); callbacks.push(callback);
      if (acknowledge) callback();
    },
    addEvent: (name: string, attributes: Attributes, callback: () => void) => { events.push({ name, attributes: clone(attributes) }); callback(); },
    setChatInputMessage: () => { messageWrites++; },
    login: () => { identityWrites++; },
  });
  return {
    api: window.Tawk_API, window, attributeCalls, callbacks, events, messages, scripts, timers, html, sandbox,
    update: (next: PublicChatContext | null) => runInContext(liveChatContextScript(next), sandbox),
    counters: () => ({ visible, maximized, messageWrites, identityWrites, callbacksInstalledBeforeEmbed }),
  };
}

test('vehicle context matches the portal public fields and canonical listing URL', () => {
  const context = publicChatContext({ ...vehicle, url: 'https://source.invalid/original' });
  assert.deepEqual(context, {
    id: vehicle.id, title: 'Renault Zoe', year: 2022, price: '15\u00a0000\u00a0€',
    advertiser: 'Stand de teste', kind: 'Stand', url: vehicle.url,
  });
  assert.deepEqual(liveChatAttributes(context), {
    'contexto': 'Ficha de viatura em consulta', 'viatura-id': vehicle.id, 'viatura-atual': 'Renault Zoe',
    'ano-viatura': '2022', 'preco-anunciado': '15\u00a0000\u00a0€', 'anunciante-atual': 'Stand de teste',
    'tipo-anunciante': 'Stand', 'anuncio-url': vehicle.url,
  });
  assert.equal(publicChatContext({ ...vehicle, seller: 'particular', contactName: undefined })?.advertiser, 'Anunciante');
  assert.equal(publicChatContext({ ...vehicle, seller: 'particular' })?.kind, 'Particular');
  const own = publicChatContext({ ...vehicle, seller: 'own', contactName: undefined, year: null, price: 0 });
  assert.equal(own?.kind, 'Stock AutoValorPT');
  assert.equal(own?.advertiser, 'AutoValorPT');
  assert.equal(liveChatAttributes(own)['ano-viatura'], 'Não indicado');
  assert.equal(liveChatAttributes(own)['preco-anunciado'], 'Não indicado');
  assert.equal(publicChatContext({ ...vehicle, id: '../admin' }), null);
});

test('general support clears every previous vehicle attribute using the site fallbacks', () => {
  assert.equal(publicChatContext(), null);
  assert.deepEqual(liveChatAttributes(null), {
    'contexto': 'Apoio geral EletriGO', 'viatura-id': 'Sem ficha', 'viatura-atual': 'Sem ficha',
    'ano-viatura': 'Não indicado', 'preco-anunciado': 'Não indicado',
    'anunciante-atual': 'Não aplicável', 'tipo-anunciante': 'Não aplicável', 'anuncio-url': 'https://eletrigo.pt/',
  });
  const r = runtime(publicChatContext(vehicle));
  r.api.onLoad(); r.update(null);
  assert.deepEqual(r.attributeCalls.at(-1), liveChatAttributes(null));
  r.api.onChatStarted();
  assert.equal(r.events.length, 0);
});

test('only bounded public metadata crosses the bridge; account and seller contact data do not', () => {
  const withPrivateFields = {
    ...vehicle, title: 'Z'.repeat(300), contactName: 'A'.repeat(300),
    email: 'private@example.invalid', vin: 'PRIVATE_VIN', registration: 'PRIVATE_REGISTRATION', token: 'PRIVATE_TOKEN',
  };
  const context = publicChatContext(withPrivateFields);
  const payload = JSON.stringify(liveChatAttributes(context));
  assert.equal(Object.keys(liveChatAttributes(context)).length, 8);
  for (const value of Object.values(liveChatAttributes(context))) assert.ok(value.length > 0 && value.length <= 255);
  for (const hidden of [vehicle.phone!, vehicle.whatsapp!, withPrivateFields.email, withPrivateFields.vin,
    withPrivateFields.registration, withPrivateFields.token]) {
    assert.equal(payload.includes(hidden), false, hidden);
    assert.equal(createLiveChatDocument(context).includes(hidden), false, hidden);
  }
});

test('HTML and JavaScript context updates escape script delimiters without losing public text', () => {
  const title = '</script><script>window.pwned=1</script>\u2028\u2029&"';
  const context = publicChatContext({ ...vehicle, title });
  const r = runtime(context);
  assert.equal((r.html.match(/<script>/g) || []).length, 1);
  assert.equal((r.html.match(/<\/script>/g) || []).length, 1);
  assert.equal((r.window as Record<string, unknown>).pwned, undefined);
  r.api.onLoad();
  assert.equal(r.attributeCalls[0]['viatura-atual'], title);
  const next = publicChatContext({ ...vehicle, title: title + ' atualizado' });
  r.update(next);
  assert.equal(r.attributeCalls.at(-1)?.['viatura-atual'], title + ' atualizado');
  assert.equal((r.window as Record<string, unknown>).pwned, undefined);
});

test('the official embed installs callbacks first and never writes a message or account identity', () => {
  const r = runtime(publicChatContext(vehicle));
  assert.equal(r.scripts[0].src, LIVE_CHAT_EMBED_URL);
  assert.equal(r.attributeCalls.length, 0);
  r.api.onLoad(); r.api.onChatStarted();
  assert.deepEqual(r.counters(), { visible: 1, maximized: 1, messageWrites: 0, identityWrites: 0, callbacksInstalledBeforeEmbed: true });
  assert.equal(r.events[0].name, 'eletrigo-anuncio-inicial');
  assert.deepEqual(r.events[0].attributes, liveChatAttributes(publicChatContext(vehicle)));
  assert.ok(r.messages.some(message => message.status === 'ready'));
  assert.equal(r.timers.size, 0);
});

test('context changes queue the newest value without reloading the document or overwriting the initial event', () => {
  const a = publicChatContext(vehicle), b = publicChatContext({ ...vehicle, title: 'Carro B' }), c = publicChatContext({ ...vehicle, title: 'Carro C' });
  const r = runtime(a, false);
  r.api.onLoad(); r.update(b); r.update(c);
  assert.equal(r.attributeCalls.length, 1);
  r.callbacks[0]();
  assert.equal(r.attributeCalls.length, 2);
  assert.deepEqual(r.attributeCalls[1], liveChatAttributes(c));
  r.callbacks[1](); r.update(c);
  assert.equal(r.attributeCalls.length, 2);
  r.api.onChatStarted(); r.update(a);
  assert.equal(r.events[0].attributes['viatura-atual'], 'Carro C');
  assert.equal(r.attributeCalls.at(-1)?.['viatura-atual'], vehicle.title);
  assert.equal(r.scripts.length, 1);
});

test('minimized chats update only while a conversation is ongoing, as on the site', () => {
  const r = runtime(publicChatContext(vehicle));
  r.api.onLoad(); r.api.onChatMinimized();
  r.update(publicChatContext({ ...vehicle, title: 'Carro B' }));
  assert.equal(r.attributeCalls.length, 1);
  r.api.onChatStarted();
  assert.equal(r.attributeCalls.at(-1)?.['viatura-atual'], 'Carro B');
  r.api.onChatEnded();
  r.update(publicChatContext({ ...vehicle, title: 'Carro C' }));
  assert.equal(r.attributeCalls.length, 2);
  r.api.onChatMaximized();
  assert.equal(r.attributeCalls.at(-1)?.['viatura-atual'], 'Carro C');
});

test('attribute failure is reported without replacing the chat and can recover on the next sync', () => {
  const r = runtime(publicChatContext(vehicle), false);
  r.api.onLoad(); r.callbacks[0](new Error('unavailable'));
  assert.ok(r.messages.some(message => message.status === 'context-unavailable'));
  r.api.onChatMaximized();
  assert.equal(r.attributeCalls.length, 2);
  r.callbacks[1]();
  assert.equal(r.messages.at(-1)?.status, 'context-synced');
  assert.equal(r.scripts.length, 1);
});

test('late embed recovery keeps the page alive after timeout and never opens a browser automatically', () => {
  const r = runtime(publicChatContext(vehicle));
  [...r.timers.values()][0]();
  assert.equal(r.messages.at(-1)?.status, 'unavailable');
  r.api.onLoad();
  assert.equal(r.messages.at(-1)?.status, 'ready');
  assert.equal(r.scripts.length, 1);
  assert.deepEqual(Object.keys(r.window).filter(key => /open|location/.test(key)), []);
  const failure = runtime(null);
  (failure.scripts[0].onerror as () => void)();
  assert.equal(failure.messages.at(-1)?.status, 'unavailable');
  assert.equal(failure.timers.size, 0);
});
