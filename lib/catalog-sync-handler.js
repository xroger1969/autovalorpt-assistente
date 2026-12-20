import { createHmac, timingSafeEqual } from 'node:crypto';
import { waitUntil } from '@vercel/functions';
import { adminRequestAuthorized } from './admin-security.js';
import { noStoreHeaders, sameOriginRequest } from './photo-security.js';
import { createCatalogSyncJob } from './catalog-sync-job.js';
import { createCatalogSyncServices } from './catalog-sync-services.js';

const safeCode = value => /^[a-z_]{1,70}$/.test(value || '') ? value : 'catalog_sync_unavailable';

function cronAuthorized(req, env) {
  const expected = Buffer.from(String(env.CRON_SECRET || ''));
  const supplied = Buffer.from(String(req.headers?.authorization || '').replace(/^Bearer /, ''));
  return expected.length >= 32 && expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

function scheduledWindow(now) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Lisbon', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(now)).map(part => [part.type, part.value]));
  // The UTC cron covers both seasons. Do expensive work only during the
  // owner's daytime window, including the final tick at 20:00 Lisbon.
  return Number(parts.hour) >= 8 && (Number(parts.hour) < 20 || Number(parts.hour) === 20 && Number(parts.minute) === 0);
}


export function createCatalogSyncHandler(options = {}) {
  const env = options.env || process.env;
  const now = options.now || Date.now;
  const background = options.waitUntil || waitUntil;
  const isAdmin = options.authorizeAdmin || (req => adminRequestAuthorized(req, env));
  const report = options.report || (entry => console.info('catalog_sync_handler', JSON.stringify(entry)));
  const job = options.job || createCatalogSyncJob({ ...options, env,
    services: options.services || createCatalogSyncServices({ ...options, env }) });
  return async (req, res) => {
    noStoreHeaders(res); res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    const action = String(req.query?.action || 'status');
    if (action === 'admin-entry' || action === 'admin-progress') {
      const secret = env.AUTOVALOR_SYNC_SECRET || '';
      const stamp = req.headers?.['x-eletrigo-time'];
      const signature = req.headers?.['x-eletrigo-signature'];
      if (env.VERCEL_ENV !== 'production' || req.method !== 'POST' || secret.length < 32 ||
          !/^\d{13}$/.test(stamp || '') || Math.abs(now() - Number(stamp)) > 30000 ||
          !/^[a-f0-9]{64}$/.test(signature || '') ||
          !timingSafeEqual(createHmac('sha256', secret).update('eletrigo-stock-v1:' + action + ':' + stamp).digest(),
            Buffer.from(signature, 'hex')))
        return res.status(403).json({ ok: false });
      try {
        const previous = await job.status();
        let state = previous;
        // A reload shortly after entry should follow the same run, even if already finished.
        if (action === 'admin-entry' && previous.status !== 'running' &&
            !(now() - Date.parse(previous.startedAt) < 120000)) {
          const started = await job.start();
          if (started.accepted) background(job.execute(started.jobId).catch(error => report({ reason: safeCode(error?.code) })));
          state = started.result;
        }
        return res.status(200).json({ status: state.status, updatedAt: state.updatedAt || null });
      } catch {
        return res.status(503).json({ ok: false });
      }
    }
    const cron = cronAuthorized(req, env);
    if (action === 'scheduled' ? !cron : !isAdmin(req))
      return res.status(401).json({ ok: false, error: 'private_access_required' });
    if (!['GET', 'POST'].includes(req.method)) return res.status(405).json({ ok: false, error: 'method_not_allowed' });
    if (!['status', 'start', 'start-full', 'scheduled'].includes(action)) return res.status(400).json({ ok: false, error: 'invalid_action' });
    if (!['status', 'scheduled'].includes(action) && (req.method !== 'POST' || !req.headers?.origin || !sameOriginRequest(req)))
      return res.status(403).json({ ok: false, error: 'admin_post_required' });
    try {
      if (action === 'status') return res.status(200).json(await job.status());
      const started = action === 'scheduled' ? await job.start({ scheduled: true,
        ...(!scheduledWindow(now()) ? { monitorOnly: true } : {}) }) :
        action === 'start-full' ? await job.start({ fullImport: true }) : await job.start();
      if (started.accepted) background(job.execute(started.jobId).catch(error => report({ reason: safeCode(error?.code) })));
      return res.status(started.accepted ? 202 : 200).json(started.result);
    } catch (error) {
      const reason = safeCode(error?.code);
      report({ reason });
      return res.status(503).json({ ok: false, error: reason, inspectStatusBeforeRetry: true });
    }
  };
}

export default createCatalogSyncHandler();
