import { createEletrigoSync } from './eletrigo-sync.js';

// Shared stock-only services for scheduled, manual and selection-triggered jobs.
export function createCatalogSyncServices(options = {}) {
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
    async hasCatalogueChange(revision) {
      // Read the same committed records as the app, without scraping or uploading.
      return (await this.readApp()).revision !== revision;
    },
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
      return syncCatalogStock(source, prepared, {...input, includeNewStock:true});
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
    async monitorCatalog({ budgetMs }) {
      const { createMetaCatalog, createPreparedCatalogSource } = await load();
      const bounded = boundedOptions(budgetMs);
      const prepared = createPreparedCatalogSource(bounded);
      return createMetaCatalog({ ...bounded, auditSource: prepared.auditCached,
        runBudgetMs: Math.min(90000, budgetMs) }).check();
    },
  };
}

