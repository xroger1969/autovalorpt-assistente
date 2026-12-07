
import { resetOperations } from '../lib/operations-reset.js';

// Explicit owner-requested Instagram and video-job maintenance. The production-only guard and
// durable receipt prevent repeating it on previews or subsequent deployments.
if (process.env.VERCEL_ENV === 'production' && process.env.VERCEL_GIT_COMMIT_REF === 'main') {
  try {
    const result = await resetOperations();
    const counts = {};
    for (const item of result.results || []) counts[item.status] = (counts[item.status] || 0) + 1;
    console.info('operations_reset_20261207', JSON.stringify({
      status: result.status, at: result.at, counts, alreadyApplied: result.alreadyApplied === true,
      channels: (result.results || []).filter(item => item.name !== 'video_job')
    }));
  } catch {
    console.error('operations_reset_20261207', JSON.stringify({status:'unavailable'}));
  }
}
