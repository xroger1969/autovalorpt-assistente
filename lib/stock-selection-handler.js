import { waitUntil } from '@vercel/functions';
import { adminRequestAuthorized } from './admin-security.js';
import { noStoreHeaders, readJsonBody, sameOriginRequest } from './photo-security.js';
import { createStockSource } from './stock-source.js';
import { createSamucarStockCache } from './samucar-stock-cache.js';
import { createCatalogSyncJob } from './catalog-sync-job.js';
import { createCatalogSyncServices } from './catalog-sync-services.js';

function decisionError(res, code) {
  if (['stock_selection_stale', 'source_sync_conflict', 'stock_selection_duplicate', 'stock_sync_in_progress', 'samucar_selection_stale'].includes(code)) {
    return res.status(409).json({ ok: false, error: code });
  }
  if (['stock_selection_invalid', 'samucar_selection_invalid'].includes(code)) return res.status(400).json({ ok: false, error: code });
  return res.status(503).json({ ok: false, error: 'stock_selection_unavailable' });
}

export function createStockSelectionHandler(options = {}) {
  const env = options.env || process.env;
  const source = options.source || createStockSource({ ...options, env });
  const samucar = options.samucar || createSamucarStockCache({ ...options, env });
  const isAdmin = options.authorizeAdmin || (req => adminRequestAuthorized(req, env));
  const runtimeNow = options.runtimeNow || Date.now;
  const background = options.waitUntil || waitUntil;
  const report = options.report || (entry => console.info('stock_selection_sync', JSON.stringify(entry)));
  const services = options.services || createCatalogSyncServices({ ...options, env });
  const jobFor = budgetMs => options.job || createCatalogSyncJob({ ...options, env, services, budgetMs });
  return async (req, res) => {
    const requestStarted = runtimeNow();
    noStoreHeaders(res);
    if (!isAdmin(req)) return res.status(401).json({ ok: false, error: 'private_access_required' });
    if (!['GET', 'POST'].includes(req.method)) {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ ok: false, error: 'method_not_allowed' });
    }
    if (req.method === 'POST' && (!req.headers?.origin || !sameOriginRequest(req)))
      return res.status(403).json({ ok: false, error: 'admin_post_required' });
    try {
      const website = req.query?.source === 'samucar-website';
      if (req.query?.source !== undefined && !website) return decisionError(res, 'stock_selection_invalid');
      if (req.method === 'GET') return res.status(200).json({ ok: true, review: website ? await samucar.reviewElectric() : await source.review() });
      let decision;
      try { decision = await readJsonBody(req, 96 * 1024); }
      catch { return decisionError(res, 'stock_selection_invalid'); }
      if (!decision || !/^[a-f0-9]{64}$/.test(decision.revision || '') || (!website && !['all', 'choose'].includes(decision.mode)))
        return decisionError(res, 'stock_selection_invalid');
      if (website && (!/^SAM[0-9a-f]{32}$/.test(decision.id || '') || decision.photosConfirmed !== true ||
          !Array.isArray(decision.distinctFrom) || Object.keys(decision).some(key => !['id','revision','photosConfirmed','distinctFrom'].includes(key))))
        return decisionError(res, 'samucar_selection_invalid');
      // Do not change the selection while the current job is importing it.
      // A rare race after this read is still checked by the source's conditional
      // commit and the shared job's final app-revision verification.
      if ((await jobFor(265000).status()).status === 'running')
        return decisionError(res, 'stock_sync_in_progress');
      const result = website ? await samucar.selectElectric(decision) : await source.decide(decision);
      if (website ? result?.status !== 'approved' || result.id !== decision.id : result?.valid !== true)
        return decisionError(res, result?.reason);
      // The app snapshot is committed. Use the same durable stock-only job as
      // the main button, so EletriGO and WhatsApp get verified in one history.
      // A downstream failure must not report the saved choice as lost.
      let sync = { status: 'pending', reason: 'sync_budget_exhausted' };
      const remaining = 275000 - (runtimeNow() - requestStarted);
      if (remaining >= 45000) {
        try {
          const job = jobFor(Math.min(265000, remaining - 10000));
          const started = await job.start();
          if (started.accepted) {
            background(job.execute(started.jobId).catch(() => report({ reason: 'selection_sync_interrupted' })));
            sync = { status: 'queued', jobId: started.jobId };
          } else sync = { status: 'pending', reason: started.result?.status === 'running'
            ? 'sync_in_progress' : 'sync_start_unconfirmed' };
        } catch { sync = { status: 'pending', reason: 'sync_start_unconfirmed' }; }
      }
      return res.status(200).json({ ok: true, ...(website ? { id: result.id } : { total: result.expectedCount }), sync,
        whatsapp: { status: 'check_deferred' } });
    } catch (error) { return decisionError(res, error?.code); }
  };
}

export default createStockSelectionHandler();
