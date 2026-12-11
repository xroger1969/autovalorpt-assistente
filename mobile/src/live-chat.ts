// Public widget identifiers supplied for the EletriGO website. No agent credentials.
export const LIVE_CHAT_URL = 'https://tawk.to/chat/6b114de886d7913d02fe1d27/1k8tpgl6a';

export function isLiveChatNavigationAllowed(value: string): boolean {
  // Tawk renders the conversation in an iframe with inline HTML. WebKit
  // exposes that local document as about:srcdoc when it asks to navigate.
  if (value === 'about:blank' || value === 'about:srcdoc') return true;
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

export function liveChatNavigationAction(request: LiveChatNavigation): 'allow' | 'open-external' | 'confirm-external' | 'block' {
  // onOpenWindow omits user-gesture metadata. A native action is required;
  // the window event itself must never launch an external application.
  if (request.newWindow) return isOfficialChatLink(request.url) ? 'confirm-external' : 'block';
  if (isLiveChatNavigationAllowed(request.url)) return 'allow';
  const clickedDestination = request.navigationType === 'click' && request.isTopFrame === true;
  return clickedDestination && isOfficialChatLink(request.url) ? 'open-external' : 'block';
}
