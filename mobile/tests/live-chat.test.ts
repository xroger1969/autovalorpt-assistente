import test from 'node:test';
import assert from 'node:assert/strict';
import { LIVE_CHAT_URL, isLiveChatNavigationAllowed } from '../src/live-chat.ts';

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
