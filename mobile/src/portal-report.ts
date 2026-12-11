import { portalListingUrl } from './portal.ts';

export function isOfficialPortalUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      (url.hostname === 'eletrigo.pt' || url.hostname === 'www.eletrigo.pt');
  } catch { return false; }
}

export function safeReportExternalUrl(raw: string): boolean {
  if (/^tel:\+[1-9]\d{7,14}$/.test(raw)) return true;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port;
  } catch { return false; }
}

export function reportNavigationAction(request: { url: string; navigationType?: string; isTopFrame?: boolean; newWindow?: boolean }): 'allow' | 'confirm-external' | 'block' {
  if (request.url === 'about:blank' && !request.newWindow) return 'allow';
  if (isOfficialPortalUrl(request.url)) return request.newWindow ? 'confirm-external' : 'allow';
  if (safeReportExternalUrl(request.url) && request.isTopFrame !== false &&
    (request.newWindow || request.navigationType === 'click')) return 'confirm-external';
  return 'block';
}

/** Reveal the real portal form after its asynchronous catalogue has loaded.
 * This changes presentation only: no API request, headers, form values or submit.
 * The official page retains its normal same-origin report submission and receipt.
 */
export function revealPortalReportScript(id: string): string {
  portalListingUrl(id); // Validate before embedding public data in JavaScript.
  return `(() => {
    const expectedId = ${JSON.stringify(id)};
    if (!['https://eletrigo.pt','https://www.eletrigo.pt'].includes(location.origin) ||
        new URLSearchParams(location.search).get('viatura') !== expectedId) return;
    if (window.__eletrigoReportFocus) window.__eletrigoReportFocus();
    let observer, timer;
    const stop = () => { if(observer) observer.disconnect(); if(timer) clearTimeout(timer); };
    window.__eletrigoReportFocus = stop;
    const report = state => window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({ kind: 'portal-report', id: expectedId, state }));
    const reveal = () => {
      const field = document.getElementById('report-reason');
      const details = field && field.closest('details');
      if (!details) return false;
      details.open = true;
      details.scrollIntoView({ block: 'start' });
      stop(); report('ready'); return true;
    };
    if (!reveal()) {
      observer = new MutationObserver(reveal);
      observer.observe(document.documentElement, { childList: true, subtree: true });
      timer = setTimeout(() => { stop(); report('unavailable'); }, 20000);
    }
  })(); true;`;
}
