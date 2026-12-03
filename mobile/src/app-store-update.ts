export const APP_STORE_ID = 6839660385;
export const APP_STORE_URL = 'https://apps.apple.com/pt/app/eletrigo/id6839660385';
export const APP_STORE_LOOKUP = 'https://itunes.apple.com/lookup?id=6839660385&country=pt';

interface StoreRelease {
  version: string;
  minimumOsVersion: string;
}

function segments(value: unknown): number[] | null {
  if (typeof value !== 'string' || !/^\d{1,5}(\.\d{1,5}){0,2}$/.test(value)) return null;
  return value.split('.').map(Number);
}

export function compareVersions(left: unknown, right: unknown): number | null {
  const a = segments(left);
  const b = segments(right);
  if (!a || !b) return null;
  for (let i = 0; i < 3; i++) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0);
    if (difference) return Math.sign(difference);
  }
  return 0;
}

export function parseStoreRelease(payload: unknown): StoreRelease | null {
  if (!payload || typeof payload !== 'object') return null;
  const { resultCount, results } = payload as Record<string, unknown>;
  if (resultCount !== 1 || !Array.isArray(results) || results.length !== 1) return null;
  const offer = results[0];
  if (!offer || typeof offer !== 'object' || offer.trackId !== APP_STORE_ID
    || offer.bundleId !== 'pt.autovalor.catalogo' || offer.kind !== 'software') return null;
  const { version, minimumOsVersion } = offer;
  if (typeof version !== 'string' || typeof minimumOsVersion !== 'string'
    || !segments(version) || !segments(minimumOsVersion)) return null;
  return { version, minimumOsVersion };
}

export function availableUpdate(
  release: StoreRelease | null, installed: unknown, ios: unknown, dismissed: unknown,
): string | null {
  if (!release || compareVersions(release.version, installed) !== 1) return null;
  const compatibility = compareVersions(ios, release.minimumOsVersion);
  if (compatibility === null || compatibility < 0) return null;
  const dismissal = compareVersions(release.version, dismissed);
  return dismissal === 0 || dismissal === -1 ? null : release.version;
}

export async function fetchStoreRelease(
  signal: AbortSignal, request: typeof fetch = fetch,
): Promise<StoreRelease | null> {
  try {
    // A shared hourly cache key avoids showing a stale lookup for an entire rollout.
    const url = APP_STORE_LOOKUP + '&_t=' + Math.floor(Date.now() / 3_600_000);
    const response = await request(url, {
      signal, credentials: 'omit', headers: { Accept: 'application/json' },
    });
    if (!response.ok || signal.aborted) return null;
    const payload: unknown = await response.json();
    return signal.aborted ? null : parseStoreRelease(payload);
  } catch {
    return null;
  }
}
