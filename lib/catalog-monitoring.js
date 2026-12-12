const INTERVAL_MS = 15 * 60_000;
const timestamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value))
  ? new Date(value).toISOString() : null;

// Scheduling information is supplied by the server, not inferred from a green
// badge in the browser. The timestamp is the next planned cron opportunity,
// not a promise that Meta will have reached a decision by that time.
export function catalogMonitoring(result, { env = process.env, now = Date.now() } = {}) {
  const active = env.VERCEL_ENV === 'production' && String(env.CRON_SECRET || '').length >= 32;
  const lastCheckedAt = timestamp(result?.checkedAt);
  const actionRequired = Boolean(result?.rejectedIds?.length) || result?.permissionRequired === true ||
    result?.status === 'authorization_required';
  return {
    active,
    independentOfBrowser: true,
    mode: 'automatic',
    cadenceMinutes: 15,
    lastCheckedAt,
    nextCheckAt: active && result?.catalogConfirmed !== true
      ? new Date((Math.floor(now / INTERVAL_MS) + 1) * INTERVAL_MS).toISOString() : null,
    actionRequired,
  };
}

export function withCatalogMonitoring(payload, options) {
  if (!payload || typeof payload !== 'object') return payload;
  if (Object.hasOwn(payload, 'lastResult')) {
    const monitoring = catalogMonitoring(payload.lastResult, options);
    return { ...payload, monitoring,
      lastResult: payload.lastResult ? { ...payload.lastResult, monitoring } : null };
  }
  return { ...payload, monitoring: catalogMonitoring(payload, options) };
}
