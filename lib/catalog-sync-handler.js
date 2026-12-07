import { waitUntil } from '@vercel/functions';
import { adminRequestAuthorized } from './admin-security.js';
import { noStoreHeaders, sameOriginRequest } from './photo-security.js';
import { createCatalogSyncJob } from './catalog-sync-job.js';
import { createEletrigoSync } from './eletrigo-sync.js';

const safeCode = value => /^[a-z_]{1,70}$/.test(value || '') ? value : 'catalog_sync_unavailable';

function productionServices(options) {
  let loaded;
  const boundedOptions = budgetMs => {
    // The existing source/gallery parsers keep their individual limits. A
    // manual job also caps their aggregate network time and reserves time for
    // conditional storage writes and the final durable result.
    const deadline = AbortSignal.timeout(Math.max(1, Math.floor(budgetMs - 20000)));
    const fetchImpl = options.fetchImpl || fetch;
    return { ...options, fetchImpl: (url, init = {}) => fetchImpl(url, { ...init,
      signal: init.signal ? AbortSignal.any([init.signal, deadline]) : deadline }) };
  };
  const load = () => loaded ||= (async () => {
    const [{ createStockSource }, { createSamucarStockCache }, preparedModule, appModule, metaModule] = await Promise.all([
      import('./stock-source.js'), import('./samucar-stock-cache.js'), import('./catalog-photo-source.js'),
      import('./catalogue-app-feed.js'), import('./meta-catalog.js'),
    ]);
    const source = createStockSource(options);
    const samucar = createSamucarStockCache(options);
    const prepared = preparedModule.createPreparedCatalogSource({ ...options, stockSource: source, samucar });
    const app = appModule.createCatalogueAppFeed({ ...options, source, samucar });
    return { source, prepared, app, createStockSource, createSamucarStockCache, ...preparedModule, ...metaModule };
  })();
  return {
    async readApp() {
      const { app } = await load();
      const res = { code: 200, setHeader() {}, status(code) { this.code = code; return this; },
        json(body) { this.body = body; return this; } };
      await app({ method: 'GET', query: { version: '3' } }, res);
      if (res.code !== 200 || res.body?.ok !== true) throw Object.assign(new Error('app_snapshot_unavailable'), { code: 'app_snapshot_unavailable' });
      return res.body;
    },
    async syncSource(input) {
      const { createStockSource, createPreparedCatalogSource, syncCatalogStock } = await load();
      const bounded = boundedOptions(Math.max(1, input.budgetMs - 60000));
      const source = createStockSource(bounded);
      const prepared = createPreparedCatalogSource({ ...bounded, stockSource: source });
      return syncCatalogStock(source, prepared, input);
    },
    syncSite: createEletrigoSync(options),
    async runCatalog({ budgetMs }) {
      const { createMetaCatalog, createPreparedCatalogSource } = await load();
      const bounded = boundedOptions(budgetMs);
      const prepared = createPreparedCatalogSource(bounded);
      return createMetaCatalog({ ...bounded, auditSource: prepared.audit, runBudgetMs: Math.min(180000, budgetMs) }).run();
    },
    async checkCatalog({ budgetMs }) {
      const { createMetaCatalog, createPreparedCatalogSource } = await load();
      const bounded = boundedOptions(budgetMs);
      const prepared = createPreparedCatalogSource(bounded);
      return createMetaCatalog({ ...bounded, auditSource: prepared.audit, runBudgetMs: Math.min(180000, budgetMs) }).check();
    },
  };
}

export function createCatalogSyncOperations(options = {}) {
  const env = options.env || process.env;
  const background = options.waitUntil || waitUntil;
  const report = options.report || (entry => console.info('catalog_sync_handler', JSON.stringify(entry)));
  const job = options.job || createCatalogSyncJob({ ...options, env,
    services: options.services || productionServices({ ...options, env }) });
  return {
    status: () => job.status(),
    async start(limits) {
      const started = await job.start();
      if (started.accepted) background(job.execute(started.jobId, limits).catch(error => report({ reason: safeCode(error?.code) })));
      return started;
    },
    report,
  };
}

export function createCatalogSyncHandler(options = {}) {
  const env = options.env || process.env;
  const isAdmin = options.authorizeAdmin || (req => adminRequestAuthorized(req, env));
  const sync = createCatalogSyncOperations(options);
  return async (req, res) => {
    noStoreHeaders(res); res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    if (!isAdmin(req)) return res.status(401).json({ ok: false, error: 'private_access_required' });
    if (!['GET', 'POST'].includes(req.method)) return res.status(405).json({ ok: false, error: 'method_not_allowed' });
    const action = String(req.query?.action || 'status');
    if (!['status', 'start'].includes(action)) return res.status(400).json({ ok: false, error: 'invalid_action' });
    if (action === 'start' && (req.method !== 'POST' || !req.headers?.origin || !sameOriginRequest(req)))
      return res.status(403).json({ ok: false, error: 'admin_post_required' });
    try {
      if (action === 'status') return res.status(200).json(await sync.status());
      const started = await sync.start();
      return res.status(started.accepted ? 202 : 200).json(started.result);
    } catch (error) {
      const reason = safeCode(error?.code);
      sync.report({ reason });
      return res.status(503).json({ ok: false, error: reason, inspectStatusBeforeRetry: true });
    }
  };
}

export default createCatalogSyncHandler();
