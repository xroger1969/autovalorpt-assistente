import { timingSafeEqual } from 'node:crypto';
import { adminRequestAuthorized } from './admin-security.js';
import { noStoreHeaders, readJsonBody, sameOriginRequest } from './photo-security.js';
import { createInstagramPublisher } from './instagram-publisher.js';
import { createInstagramRetirements } from './instagram-retirements.js';
import { createInstagramStories } from './instagram-stories.js';
import { createManualStoryVideos } from './manual-story-videos.js';
import { createManualStoryPublisher } from './manual-story-publisher.js';
import { createManualVideoJobs } from './manual-video-jobs.js';
import { createStockSource } from './stock-source.js';
import { createManualStoryCatalogue } from './manual-story-catalogue.js';
import { isVehicleId } from '../app/catalogue-core.js';

function cronAuthorized(req, env) {
  const secret = String(env.CRON_SECRET || '');
  const provided = String(req.headers?.authorization || '').replace(/^Bearer /, '');
  const actual = Buffer.from(provided); const expected = Buffer.from(secret);
  return secret.length >= 32 && actual.length === expected.length && timingSafeEqual(expected, actual);
}

function storyWorkerAuthorized(req, env) {
  const expected = Buffer.from(String(env.INSTAGRAM_STORY_WORKER_SECRET || ''));
  const provided = Buffer.from(String(req.headers?.authorization || '').replace(/^Bearer /, ''));
  return expected.length >= 32 && expected.length === provided.length && timingSafeEqual(expected, provided);
}

export function createInstagramSyncHandler(options = {}) {
  const env = options.env || process.env;
  const publisher = options.publisher || createInstagramPublisher({ ...options, env });
  const retirements = options.retirements || createInstagramRetirements({ ...options, env, publisher });
  const stories = options.stories || createInstagramStories({ ...options, env });
  const manualVideos = options.manualVideos || createManualStoryVideos({ ...options, env });
  const manualPublisher = options.manualPublisher || createManualStoryPublisher({ ...options, env, videos: manualVideos, openProvider: stories.openManualProvider });
  const manualReels = options.manualReelPublisher || createManualStoryPublisher({ ...options, env,
    videos: manualVideos, destination: 'reel', openProvider: stories.openReelProvider });
  const manualVideoJobs = options.manualVideoJobs || createManualVideoJobs({ ...options, env, manualPublisher });
  const manualActions = ['stories-manual-stock', 'stories-manual-create', 'stories-manual-progress', 'stories-manual-preview', 'stories-manual-status', 'stories-manual-publish', 'stories-manual-reel-review', 'stories-manual-reel-publish', 'stories-manual-reel-status', 'stories-resume'];
  const report = options.report || ((entry) => console.error('instagram_sync_failed', JSON.stringify(entry)));
  const isAdmin = options.authorizeAdmin || ((req) => adminRequestAuthorized(req, env));
  return async (req, res) => {
    noStoreHeaders(res);
    res.setHeader('Referrer-Policy', 'no-referrer');
    const action = String(req.query?.action || 'status');
    const cron = cronAuthorized(req, env);
    const admin = isAdmin(req);
    const storyAction = ['stories-status', 'stories-dry-run', 'stories-preview', 'stories-run'].includes(action);
    const worker = storyAction && storyWorkerAuthorized(req, env);
    const manual = manualActions.includes(action);
    if ((manual && !admin) || (!cron && !admin && !worker)) return res.status(401).json({ ok: false, error: 'private_access_required' });
    if (!['GET', 'POST'].includes(req.method)) return res.status(405).json({ ok: false, error: 'method_not_allowed' });
    if (!manual && !['status', 'dry-run', 'run', 'retirement-status', 'retirement-dry-run', 'retirement-run', 'stories-status', 'stories-dry-run', 'stories-preview', 'stories-run'].includes(action)) return res.status(400).json({ ok: false, error: 'invalid_action' });
    if (['run', 'retirement-run'].includes(action) && !cron && (req.method !== 'POST' || !sameOriginRequest(req))) return res.status(403).json({ ok: false, error: 'admin_post_required' });
    if (['stories-preview', 'stories-run'].includes(action) && !cron && (req.method !== 'POST' || (!worker && !sameOriginRequest(req)))) return res.status(403).json({ ok: false, error: 'admin_post_required' });
    let input;
    if (manual) {
      const list = action === 'stories-manual-stock';
      if (req.method !== (list ? 'GET' : 'POST')) return res.status(405).json({ ok: false, error: 'method_not_allowed' });
      if (!list) {
        if (!req.headers?.origin || !sameOriginRequest(req) || !/^application\/json(?:\s*;|$)/i.test(req.headers?.['content-type'] || '')) {
          return res.status(403).json({ ok: false, error: 'admin_post_required' });
        }
        try { input = await readJsonBody(req, 2048); } catch { /* handled below */ }
        if (!input || typeof input !== 'object' || Array.isArray(input) || typeof input.id !== 'string' || !(action === 'stories-resume' ? /^ID[A-Za-z0-9]{5,30}$/.test(input.id) : isVehicleId(input.id))) {
          return res.status(400).json({ ok: false, error: 'story_manual_id_invalid' });
        }
        if (['stories-manual-publish', 'stories-manual-reel-publish', 'stories-resume'].includes(action) && input.confirmed !== true) {
          return res.status(400).json({ ok: false, error: 'story_manual_confirmation_required' });
        }
      }
    }
    try {
      const operations = { status: () => publisher.status(), 'dry-run': () => publisher.dryRun(), run: () => publisher.run(),
        'retirement-status': () => retirements.status(), 'retirement-dry-run': () => retirements.dryRun(), 'retirement-run': () => retirements.run(),
        'stories-manual-stock': () => manualVideos.list(), 'stories-manual-preview': () => manualPublisher.preview(input.id),
        'stories-manual-create': () => manualVideoJobs.create(input.id), 'stories-manual-progress': () => manualVideoJobs.progress(input),
        'stories-manual-publish': () => manualPublisher.publish(input), 'stories-manual-status': () => manualPublisher.status(input),
        'stories-manual-reel-review': () => manualReels.prepare(input.id, input.fingerprint),
        'stories-manual-reel-publish': () => manualReels.publish(input), 'stories-manual-reel-status': () => manualReels.status(input),
        'stories-status': () => stories.status(), 'stories-dry-run': () => stories.dryRun(),
        'stories-preview': () => stories.preview(req.query?.id), 'stories-resume': () => stories.run({ resume: input }),
        'stories-run': () => stories.run({ sampleId: req.query?.sample_id }) };
      const result = await operations[action]();
      if (action === 'run') {
        // A safe completion marker for the daily monitor; never log tokens or Meta responses.
        const status = typeof result?.status === 'string' && /^[a-z_]{1,40}$/.test(result.status) ? result.status : 'unknown';
        const vehicleId = /^ID[A-Za-z0-9]{5,30}$/.test(String(result?.id || '')) ? result.id : null;
        console.info('instagram_sync_result', JSON.stringify({
          status, published: result?.published === 1 ? 1 : 0,
          ...(vehicleId ? { vehicleId } : {})
        }));
      }
      if (action === 'retirement-run') {
        const status = typeof result?.status === 'string' && /^[a-z_]{1,40}$/.test(result.status) ? result.status : 'unknown';
        const vehicleId = /^ID[A-Za-z0-9]{5,30}$/.test(String(result?.id || '')) ? result.id : null;
        const retired = Number.isInteger(result?.retired) && result.retired >= 0 && result.retired <= 10 ? result.retired : 0;
        const remaining = Number.isInteger(result?.remaining) && result.remaining >= 0 && result.remaining <= 5000 ? result.remaining : null;
        console.info('instagram_retirement_result', JSON.stringify({ status, retired, remaining, ...(vehicleId ? { vehicleId } : {}) }));
      }
      if (['stories-manual-publish', 'stories-manual-status', 'stories-manual-reel-publish', 'stories-manual-reel-status'].includes(action)) {
        console.info('instagram_manual_story_result', JSON.stringify({
          action, vehicleId: input.id,
          status: /^[a-z_]{1,40}$/.test(result?.status || '') ? result.status : 'unknown',
          ...(typeof result?.reason === 'string' && /^[a-z_]{3,60}$/.test(result.reason) ? { reason: result.reason } : {}),
        }));
      }
      if (action === 'stories-run') console.info('instagram_story_result', JSON.stringify({
        status: /^[a-z_]{1,40}$/.test(result?.status || '') ? result.status : 'unknown', published: result?.published === 1 ? 1 : 0,
        ...(/^ID[A-Za-z0-9]{5,30}$/.test(result?.id || '') ? { vehicleId: result.id } : {}) }));
      return res.status(action === 'stories-manual-create' ? 202 : 200).json(result);
    }
    catch (e) {
      const safeCode = typeof e?.code === 'string' && /^[a-z_]{3,60}$/.test(e.code) ? e.code : 'instagram_sync_failed';
      if (manual && ['story_manual_review_invalid', 'story_manual_review_expired', 'story_manual_confirmation_required', 'manual_video_job_invalid'].includes(safeCode)) {
        return res.status(400).json({ ok: false, error: safeCode });
      }
      const metaContext = {
        ...(['instagram', 'facebook'].includes(e?.metaProvider) ? { metaProvider: e.metaProvider } : {}),
        ...(['permissions', 'profile', 'publishing_limit', 'stories_list', 'publish', 'container_create', 'delete', 'container_status', 'media_identity', 'account_association'].includes(e?.metaOperation) ? { metaOperation: e.metaOperation } : {}),
      };
      report({ action, error: safeCode,
        ...(manual && input ? { vehicleId: input.id } : {}),
        ...metaContext,
        exceptionType: /^[A-Za-z]{0,50}(?:Error|Available|Limited)$/.test(e?.constructor?.name || '') ? e.constructor.name : 'Error',
        ...(String(e?.message || '').startsWith('Vercel Blob: ') ? { storageHints: ['etag', 'mismatch', 'overwrite', 'exists', 'denied', 'token', 'expired', 'bad request', 'cache', 'minimum', 'ifmatch', 'allowed', 'store', 'suspended', 'aborted', 'unknown', 'available', 'rate'].filter((word) => e.message.toLowerCase().includes(word)) } : {}),
        source: [...String(e?.stack || '').matchAll(/(?:lib|api)\/[a-z-]+\.js:\d+:\d+/g)].slice(0, 4).map((match) => match[0]),
        ...(Number.isSafeInteger(e?.metaStatus) ? { metaStatus: e.metaStatus } : {}),
        ...(Number.isSafeInteger(e?.metaCode) ? { metaCode: e.metaCode } : {}) });
      return res.status(503).json({ ok: false, error: safeCode, publicationConfirmed: false, inspectStatusBeforeRetry: true,
        ...metaContext,
        ...(Number.isSafeInteger(e?.metaStatus) ? { metaStatus: e.metaStatus } : {}),
        ...(Number.isSafeInteger(e?.metaCode) ? { metaCode: e.metaCode } : {}) });
    }
  };
}

export default createInstagramSyncHandler({ loadFeed: createStockSource().loadFeed, catalogue: createManualStoryCatalogue() });

