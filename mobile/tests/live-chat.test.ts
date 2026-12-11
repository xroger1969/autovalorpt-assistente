import test from 'node:test';
import assert from 'node:assert/strict';
import { LIVE_CHAT_BASE_URL, LIVE_CHAT_URL, isLiveChatNavigationAllowed, isOfficialChatLink, liveChatNavigationAction, readLiveChatStatus } from '../src/live-chat.ts';

test('chat URL identifies the existing EletriGO widget', () => {
  assert.equal(LIVE_CHAT_URL, 'https://tawk.to/chat/6b114de886d7913d02fe1d27/1k8tpgl6a');
  assert.equal(isLiveChatNavigationAllowed(LIVE_CHAT_URL), true);
});

test('accepts HTTPS on the Tawk.to domain and its subdomains', () => {
  for (const url of ['https://embed.tawk.to/example', 'https://va.tawk.to/', 'about:blank']) {
    assert.equal(isLiveChatNavigationAllowed(url), true);
  }
});

test('allows the inline document used for the chat widget on iOS', () => {
  assert.equal(isLiveChatNavigationAllowed('about:srcdoc'), true);
  for (const url of ['about:srcdoc.example', 'about:config', 'about:srcdoc/https://example.org']) {
    assert.equal(isLiveChatNavigationAllowed(url), false, url);
  }
});

test('blocks untrusted hosts, credentials, nonstandard ports and external schemes', () => {
  for (const url of ['http://tawk.to/chat', 'https://tawk.to.evil.example/', 'https://eviltawk.to/',
    'https://tawk.to@evil.example/', 'https://user@tawk.to/', 'https://tawk.to:8443/',
    'javascript:alert(1)', 'file:///etc/passwd', 'tel:+351123456789', 'not-a-url']) {
    assert.equal(isLiveChatNavigationAllowed(url), false, url);
  }
});

test('a clicked official listing opens outside the chat without admitting it into the widget', () => {
  for (const url of ['https://eletrigo.pt/anuncios/123', 'https://www.eletrigo.pt/conta',
    'https://eletrigo.pt:443/anuncios?q=BMW%20X1#catalogo']) {
    assert.equal(isOfficialChatLink(url), true, url);
    assert.equal(isLiveChatNavigationAllowed(url), false, url);
    assert.equal(liveChatNavigationAction({ url, navigationType: 'click', isTopFrame: true }), 'open-external', url);
  }
});

test('new-window requests need a native action and cannot replace the conversation iframe', () => {
  const url = 'https://eletrigo.pt/anuncios/123';
  assert.equal(liveChatNavigationAction({ url, newWindow: true }), 'confirm-external');
  assert.equal(liveChatNavigationAction({ url, navigationType: 'other', newWindow: true }), 'confirm-external');
  assert.equal(liveChatNavigationAction({ url, navigationType: 'click', isTopFrame: false }), 'block');
  assert.equal(liveChatNavigationAction({ url, navigationType: 'click' }), 'block');
  for (const target of ['about:blank', 'https://example.org/', 'javascript:alert(1)', LIVE_CHAT_URL]) {
    assert.equal(liveChatNavigationAction({ url: target, newWindow: true }), 'block', target);
  }
});

test('redirects, iframe loads and missing gesture metadata cannot launch the browser', () => {
  const url = 'https://eletrigo.pt/anunciar';
  for (const navigationType of ['other', 'reload', 'formsubmit', 'backforward', undefined]) {
    assert.equal(liveChatNavigationAction({ url, navigationType, isTopFrame: true }), 'block');
  }
  assert.equal(liveChatNavigationAction({ url, isTopFrame: false }), 'block');
});

test('external-link policy rejects misleading hosts, credentials, ports and arbitrary schemes even on a click', () => {
  for (const url of ['http://eletrigo.pt/anuncios', 'https://eletrigo.pt.evil.example/',
    'https://evileletrigo.pt/', 'https://eletrigo.pt@evil.example/', 'https://user@eletrigo.pt/',
    'https://eletrigo.pt:8443/', 'https://other.eletrigo.pt/', 'https://eletrigo.pt\\@evil.example/',
    ' https://eletrigo.pt/', 'https://eletri\ngo.pt/', 'https://example.org/',
    'javascript:alert(1)', 'data:text/html,test', 'file:///etc/passwd',
    'tel:+351123456789', 'mailto:test@example.org', 'whatsapp://send?phone=351123456789', 'not-a-url']) {
    assert.equal(isOfficialChatLink(url), false, url);
    assert.equal(liveChatNavigationAction({ url, navigationType: 'click', isTopFrame: true }), 'block', url);
    assert.equal(liveChatNavigationAction({ url, newWindow: true }), 'block', url);
  }
});

test('widget startup, reloads and inline conversation documents retain their existing policy', () => {
  for (const url of [LIVE_CHAT_URL, 'https://embed.tawk.to/example', 'https://va.tawk.to/', 'about:blank', 'about:srcdoc']) {
    assert.equal(liveChatNavigationAction({ url, navigationType: 'other', isTopFrame: false }), 'allow', url);
  }
});

test('only the initial controlled HTML load may use the portal base URL', () => {
  const request = { url: LIVE_CHAT_BASE_URL, navigationType: 'other', isTopFrame: true };
  assert.equal(liveChatNavigationAction(request, true), 'allow');
  assert.equal(liveChatNavigationAction(request, false), 'block');
  assert.equal(liveChatNavigationAction({ ...request, isTopFrame: false }, true), 'block');
  assert.equal(liveChatNavigationAction({ ...request, url: LIVE_CHAT_BASE_URL + 'conta' }, true), 'block');
  assert.equal(liveChatNavigationAction({ ...request, navigationType: 'reload' }, true), 'block');
  assert.equal(liveChatNavigationAction({ ...request, navigationType: 'click' }, true), 'open-external');
  assert.equal(liveChatNavigationAction({ ...request, newWindow: true }, true), 'confirm-external');
});

test('chat URL parsing rejects normalization tricks before host validation', () => {
  for (const url of [' https://tawk.to/', 'https://ta\twk.to/', 'https://tawk.to\\@evil.invalid/', 'https://tawk.to/has space']) {
    assert.equal(isLiveChatNavigationAllowed(url), false, url);
  }
});

test('native bridge accepts only bounded status messages from its controlled document', () => {
  const message = JSON.stringify({ source: 'eletrigo-chat', status: 'ready' });
  assert.equal(readLiveChatStatus(message, LIVE_CHAT_BASE_URL), 'ready');
  assert.equal(readLiveChatStatus(message, 'about:blank'), 'ready');
  for (const url of [LIVE_CHAT_URL, 'about:srcdoc', 'https://eletrigo.pt/conta', 'https://evil.invalid/']) {
    assert.equal(readLiveChatStatus(message, url), null);
  }
  for (const data of ['null', '[]', '{}', 'not json', JSON.stringify({ source: 'eletrigo-chat', status: 'open-url' }),
    JSON.stringify({ source: 'other', status: 'ready' }), message + ' '.repeat(151)]) {
    assert.equal(readLiveChatStatus(data, LIVE_CHAT_BASE_URL), null);
  }
});
