import { formatPrice, isVehicleId, type Vehicle } from './catalogue.ts';

// Public widget identifiers supplied for the EletriGO website. No agent credentials.
export const LIVE_CHAT_URL = 'https://tawk.to/chat/6b114de886d7913d02fe1d27/1k8tpgl6a';
export const LIVE_CHAT_EMBED_URL = 'https://embed.tawk.to/6b114de886d7913d02fe1d27/1k8tpgl6a';
// Used only as the base of the app-owned static document, never fetched by it.
export const LIVE_CHAT_BASE_URL = 'https://eletrigo.pt/';

export type PublicChatContext = {
  id: string;
  title: string;
  year: number | '';
  price: string;
  advertiser: string;
  kind: 'Stand' | 'Particular' | 'Stock AutoValorPT';
  url: string;
};

/** Same public projection as catalogo.js:setChatContext on eletrigo.pt. */
export function publicChatContext(vehicle?: Vehicle | null): PublicChatContext | null {
  if (!vehicle || !isVehicleId(vehicle.id)) return null;
  const thirdParty = vehicle.seller === 'stand' || vehicle.seller === 'particular';
  return {
    id: vehicle.id,
    title: vehicle.title || [vehicle.brand, vehicle.model].filter(Boolean).join(' '),
    year: vehicle.year || '',
    price: Number.isFinite(vehicle.price) && vehicle.price > 0 ? formatPrice(vehicle.price) : '',
    advertiser: vehicle.contactName || (thirdParty ? 'Anunciante' : 'AutoValorPT'),
    kind: vehicle.seller === 'stand' ? 'Stand' : vehicle.seller === 'particular' ? 'Particular' : 'Stock AutoValorPT',
    url: LIVE_CHAT_BASE_URL + '?' + new URLSearchParams({ viatura: vehicle.id }),
  };
}

/** Do not spread a vehicle: phone, email, VIN, registration and account data stay out. */
export function liveChatAttributes(context: PublicChatContext | null) {
  const value = (input: unknown, fallback: string) => String(input || fallback).slice(0, 255);
  return {
    'contexto': context ? 'Ficha de viatura em consulta' : 'Apoio geral EletriGO',
    'viatura-id': value(context?.id, 'Sem ficha'),
    'viatura-atual': value(context?.title, 'Sem ficha'),
    'ano-viatura': value(context?.year, 'Não indicado'),
    'preco-anunciado': value(context?.price, 'Não indicado'),
    'anunciante-atual': value(context?.advertiser, 'Não aplicável'),
    'tipo-anunciante': value(context?.kind, 'Não aplicável'),
    'anuncio-url': value(context?.url, LIVE_CHAT_BASE_URL),
  };
}

function inlineJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

function contextPayload(context: PublicChatContext | null) {
  return { hasVehicle: Boolean(context), attributes: liveChatAttributes(context) };
}

/** Update metadata in place. Never reload the page or write/send a chat message. */
export function liveChatContextScript(context: PublicChatContext | null): string {
  return `if (window.EletriGOChat && typeof window.EletriGOChat.setContext === 'function') { window.EletriGOChat.setContext(${inlineJson(contextPayload(context))}); } true;`;
}

/**
 * Tawk's public onLoad API is supported by its embed, not its pop-out URL.
 * https://developer.tawk.to/jsapi/ — onLoad, setAttributes and addEvent.
 * Callback ordering and the eight attributes match public/chat-eletrigo.js.
 * This document remains constant while the native context changes.
 */
export function createLiveChatDocument(context: PublicChatContext | null): string {
  return `<!doctype html>
<html lang="pt-PT"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Chat EletriGO</title><style>html,body{height:100%;margin:0;background:#fff}body{font-family:system-ui,sans-serif}#chat-status{padding:20px;color:#51616d;font-size:15px}</style></head>
<body><p id="chat-status" role="status">A abrir o chat com a equipa EletriGO…</p><script>
(function () {
  'use strict';
  var current = ${inlineJson(contextPayload(context))};
  var ready = false, chatOpen = false, chatActive = false;
  var pending = false, queued = false, lastSent = '';
  var api = window.Tawk_API = window.Tawk_API || {};
  window.Tawk_LoadStart = new Date();
  function report(status) {
    if (window.ReactNativeWebView && typeof window.ReactNativeWebView.postMessage === 'function') {
      window.ReactNativeWebView.postMessage(JSON.stringify({ source: 'eletrigo-chat', status: status }));
    }
  }
  function syncContext() {
    var widget = window.Tawk_API;
    if (!ready || !(chatOpen || chatActive)) return;
    if (typeof widget.setAttributes !== 'function') { report('context-unavailable'); return; }
    if (pending) { queued = true; return; }
    var attributes = current.attributes;
    var fingerprint = JSON.stringify(attributes);
    if (fingerprint === lastSent) return;
    pending = true;
    function finish(error) {
      pending = false;
      if (!error) lastSent = fingerprint;
      report(error ? 'context-unavailable' : 'context-synced');
      if (queued) { queued = false; syncContext(); }
    }
    try { widget.setAttributes(attributes, finish); }
    catch (error) { finish(error); }
  }
  window.EletriGOChat = { setContext: function (next) { current = next; syncContext(); } };
  function unavailable() {
    var status = document.getElementById('chat-status');
    if (status) { status.hidden = false; status.textContent = 'Não foi possível abrir o chat. Podes tentar novamente ou usar o navegador.'; }
    report('unavailable');
  }
  var timer = window.setTimeout(unavailable, 10000);
  api.onLoad = function () {
    window.clearTimeout(timer);
    var widget = window.Tawk_API;
    if (typeof widget.showWidget !== 'function' || typeof widget.maximize !== 'function') { unavailable(); return; }
    ready = true;
    chatOpen = true;
    chatActive = (typeof widget.isVisitorEngaged === 'function' && widget.isVisitorEngaged() === true) ||
      (typeof widget.isChatOngoing === 'function' && widget.isChatOngoing() === true);
    syncContext();
    try { widget.showWidget(); widget.maximize(); }
    catch (error) { unavailable(); return; }
    var status = document.getElementById('chat-status');
    if (status) status.hidden = true;
    report('ready');
  };
  api.onChatMaximized = function () { chatOpen = true; syncContext(); };
  api.onChatMinimized = function () { chatOpen = false; };
  api.onChatHidden = function () { chatOpen = false; };
  api.onChatStarted = function () {
    chatActive = true;
    syncContext();
    if (current.hasVehicle && typeof api.addEvent === 'function') {
      try { api.addEvent('eletrigo-anuncio-inicial', current.attributes, function () {}); } catch (error) {}
    }
  };
  api.onChatEnded = function () { chatActive = false; lastSent = ''; };
  report('boot');
  var script = document.createElement('script');
  script.async = true;
  script.src = ${inlineJson(LIVE_CHAT_EMBED_URL)};
  script.crossOrigin = 'anonymous';
  script.onerror = function () { window.clearTimeout(timer); unavailable(); };
  document.head.append(script);
})();
</script></body></html>`;
}

export type LiveChatStatus = 'boot' | 'ready' | 'unavailable' | 'context-unavailable' | 'context-synced';

/** Only status events from the app-owned document affect the native UI. */
export function readLiveChatStatus(data: string, documentUrl: string): LiveChatStatus | null {
  if (![LIVE_CHAT_BASE_URL, 'about:blank'].includes(documentUrl) || data.length > 150) return null;
  try {
    const message = JSON.parse(data);
    if (message?.source !== 'eletrigo-chat') return null;
    return ['boot', 'ready', 'unavailable', 'context-unavailable', 'context-synced'].includes(message.status)
      ? message.status as LiveChatStatus : null;
  } catch { return null; }
}

export function isLiveChatNavigationAllowed(value: string): boolean {
  // Tawk renders the conversation in an iframe with inline HTML. WebKit
  // exposes that local document as about:srcdoc when it asks to navigate.
  if (value === 'about:blank' || value === 'about:srcdoc') return true;
  if (!/^https:\/\//i.test(value) || /[\u0000-\u0020\u007f\\]/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password &&
      (!url.port || url.port === '443') &&
      (url.hostname === 'tawk.to' || url.hostname.endsWith('.tawk.to'));
  } catch {
    return false;
  }
}

export function isOfficialChatLink(value: string): boolean {
  // Keep the chat's WebView restricted to Tawk. An official listing opens in
  // the browser only after a click; it must never replace a widget iframe.
  if (!/^https:\/\//i.test(value) || /[\u0000-\u0020\u007f\\]/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password &&
      (!url.port || url.port === '443') &&
      (url.hostname === 'eletrigo.pt' || url.hostname === 'www.eletrigo.pt');
  } catch {
    return false;
  }
}

type LiveChatNavigation = {
  url: string;
  navigationType?: string;
  isTopFrame?: boolean;
  newWindow?: boolean;
};

export function liveChatNavigationAction(request: LiveChatNavigation, initialDocument = false): 'allow' | 'open-external' | 'confirm-external' | 'block' {
  // onOpenWindow omits user-gesture metadata. A native action is required;
  // the window event itself must never launch an external application.
  if (request.newWindow) return isOfficialChatLink(request.url) ? 'confirm-external' : 'block';
  // WKWebView reports the base URL when loading the app's static HTML. The
  // caller permits this once, then closes it on bootstrap. It is not a general
  // exception for EletriGO redirects or frames inside the conversation.
  if (initialDocument && request.url === LIVE_CHAT_BASE_URL && request.isTopFrame === true && request.navigationType === 'other') return 'allow';
  if (isLiveChatNavigationAllowed(request.url)) return 'allow';
  const clickedDestination = request.navigationType === 'click' && request.isTopFrame === true;
  return clickedDestination && isOfficialChatLink(request.url) ? 'open-external' : 'block';
}
