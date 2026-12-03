// Public widget identifiers supplied for the EletriGO website. No agent credentials.
export const LIVE_CHAT_URL = 'https://tawk.to/chat/6b114de886d7913d02fe1d27/1k8tpgl6a';

// Restrict main-frame navigation to HTTPS pages belonging to Tawk.to.
// Never delegate unknown URL schemes to the device.
export function isLiveChatNavigationAllowed(value: string): boolean {
  if (value === 'about:blank') return true;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password &&
      (!url.port || url.port === '443') &&
      (url.hostname === 'tawk.to' || url.hostname.endsWith('.tawk.to'));
  } catch {
    return false;
  }
}
