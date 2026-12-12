import { pathToFileURL } from 'node:url';

const MAX_DURATION_MS = 90000;
const COUNT_LIMIT = 5000;
const safeCode = value => typeof value === 'string' && /^[a-z_]{3,70}$/.test(value) ? value : 'priority_sync_unavailable';
const safeCount = value => Number.isSafeInteger(value) && value >= 0 && value <= COUNT_LIMIT ? value : null;
const arrayCount = value => Array.isArray(value) ? safeCount(value.length) : null;
const timestamp = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value))
  ? new Date(value).toISOString() : null;
const boolean = value => typeof value === 'boolean' ? value : null;
const timeoutError = () => Object.assign(new Error('priority_sync_timeout'), { code: 'priority_sync_timeout' });
const combine = (signal, other) => other ? AbortSignal.any([signal, other]) : signal;

function abortable(work, signal) {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const aborted = () => reject(signal.reason);
    signal.addEventListener('abort', aborted, { once: true });
    Promise.resolve().then(() => { signal.throwIfAborted(); return work(); }).then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', aborted));
  });
}

function errorSummary(error, signal) {
  return { status: 'unavailable', code: signal.aborted || ['AbortError', 'TimeoutError'].includes(error?.name)
    ? 'priority_sync_timeout' : safeCode(error?.code) };
}

function importSummary(value) {
  const latest = value?.latest;
  return { pending: boolean(value?.pending), unverified: boolean(value?.unverified),
    latest: latest && typeof latest === 'object' && !Array.isArray(latest) ? {
      status: ['processing', 'completed', 'completed_with_errors', 'unverified'].includes(latest.status) ? latest.status : 'unverified',
      startedAt: timestamp(latest.startedAt), completedAt: timestamp(latest.completedAt),
      persistedCount: safeCount(latest.persistedCount), errorCount: safeCount(latest.errorCount), invalidCount: safeCount(latest.invalidCount),
    } : null };
}

function catalogSummary(value) {
  return { status: safeCode(value?.status), checkedAt: timestamp(value?.checkedAt),
    catalogDataConfirmed: value?.catalogDataConfirmed === true, catalogConfirmed: value?.catalogConfirmed === true,
    sourceCount: safeCount(value?.sourceCount), expectedCount: safeCount(value?.expectedCount), actualCount: safeCount(value?.actualCount),
    pendingReviewCount: arrayCount(value?.pendingReviewIds), notPublishedCount: arrayCount(value?.notPublishedIds), rejectedCount: arrayCount(value?.rejectedIds),
    missingCount: arrayCount(value?.missingIds), extraCount: arrayCount(value?.extraIds), imageFailedCount: arrayCount(value?.imageFailedIds),
    ...(value?.reason ? { code: safeCode(value.reason) } : {}), import: importSummary(value?.import) };
}

function siteSummary(value) {
  const site = value?.site;
  return { status: safeCode(site?.status), checkedAt: timestamp(value?.checkedAt),
    sourceCount: safeCount(site?.sourceCount), actualCount: safeCount(site?.actualCount),
    matchedCount: safeCount(site?.matchedCount), moderatedCount: safeCount(site?.moderatedCount), missingCount: safeCount(site?.missingCount), extraCount: safeCount(site?.extraCount),
    changedCount: safeCount(site?.changedCount), noPhotoCount: safeCount(site?.noPhotoCount),
    ...(site?.reason ? { code: safeCode(site.reason) } : {}) };
}

// Reuse the production audit/check services. No source refresh, Meta upload,
// portal import, photo preparation or publication is requested by this script.
// Their ordinary private audit persistence retains existing CAS safeguards.
export async function createPrioritySyncChecks(settings, supplied) {
  const dependencies = supplied || await (async () => {
    const [blob, source, catalog, channels] = await Promise.all([
      import('@vercel/blob'), import('../lib/catalog-photo-source.js'),
      import('../lib/meta-catalog.js'), import('../lib/channel-sync-handler.js'),
    ]);
    return { blob, createPreparedCatalogSource: source.createPreparedCatalogSource,
      createMetaCatalog: catalog.createMetaCatalog, inspectChannelSync: channels.inspectChannelSync };
  })();
  settings.signal.throwIfAborted();
  const storage = {
    get: (path, options = {}) => abortable(() => dependencies.blob.get(path, { ...options, abortSignal: combine(settings.signal, options.abortSignal) }), settings.signal),
    head: (path, options = {}) => abortable(() => dependencies.blob.head(path, { ...options, abortSignal: combine(settings.signal, options.abortSignal) }), settings.signal),
    put: (path, body, options = {}) => abortable(() => dependencies.blob.put(path, body, { ...options, abortSignal: combine(settings.signal, options.abortSignal) }), settings.signal),
  };
  const options = { env: settings.env, fetchImpl: settings.fetchImpl, storage, now: settings.now, runBudgetMs: settings.timeoutMs };
  const source = dependencies.createPreparedCatalogSource(options);
  const catalog = dependencies.createMetaCatalog({ ...options, auditSource: source.audit });
  return { catalog: () => catalog.check(), site: () => dependencies.inspectChannelSync({ env: settings.env, fetchImpl: settings.fetchImpl, now: settings.now }) };
}

export async function verifyPrioritySyncDeployment(options = {}) {
  const env = options.env || process.env;
  if (env.VERCEL_ENV !== 'production') return { status: 'skipped', code: 'production_only' };
  if (env.META_CATALOG_SYNC_ENABLED !== 'true') return { status: 'skipped', code: 'catalog_sync_disabled' };
  const log = options.log || console;
  const now = options.now || Date.now;
  const timeoutMs = Math.max(1, Math.min(MAX_DURATION_MS, Number.isSafeInteger(options.timeoutMs) ? options.timeoutMs : MAX_DURATION_MS));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(timeoutError()), timeoutMs);
  const signal = controller.signal;
  const fetchImpl = options.fetchImpl || fetch;
  const boundedFetch = (url, init = {}) => abortable(() => {
    if (!['GET', 'HEAD'].includes(String(init.method || 'GET').toUpperCase()))
      throw Object.assign(new Error(), { code: 'priority_sync_read_only' });
    return fetchImpl(url, { ...init, signal: combine(signal, init.signal) });
  }, signal);
  const emit = result => {
    try { log.info('priority_sync_deployment_check', JSON.stringify(result)); } catch { /* Diagnostics cannot fail a deployment. */ }
    return result;
  };
  try {
    const checks = await abortable(() => (options.createChecks || createPrioritySyncChecks)({ env, now, timeoutMs, signal, fetchImpl: boundedFetch }), signal);
    const [catalogResult, siteResult] = await Promise.allSettled([
      abortable(() => checks.catalog(), signal), abortable(() => checks.site(), signal),
    ]);
    const catalog = catalogResult.status === 'fulfilled' ? catalogSummary(catalogResult.value) : errorSummary(catalogResult.reason, signal);
    const site = siteResult.status === 'fulfilled' ? siteSummary(siteResult.value) : errorSummary(siteResult.reason, signal);
    return emit({ status: catalog.catalogConfirmed === true && site.status === 'synced' ? 'confirmed' : 'pending',
      checkedAt: new Date(now()).toISOString(), catalog, site });
  } catch (error) {
    return emit({ ...errorSummary(error, signal), checkedAt: new Date(now()).toISOString() });
  } finally {
    clearTimeout(timer);
    controller.abort(timeoutError());
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // A diagnostic failure or pending provider review is never a build failure.
  await verifyPrioritySyncDeployment().catch(() => {
    console.info('priority_sync_deployment_check', JSON.stringify({ status: 'unavailable', code: 'priority_sync_unavailable' }));
  });
}
