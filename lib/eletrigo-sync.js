import { APP_CATALOGUE_URL, SITE_CATALOGUE_URL, SITE_SYNC_URL, currentModeratedIds, inspectChannelSync } from './channel-sync-handler.js';
import { normalizeInventory } from '../app/catalogue-core.js';

const MAX_RESPONSE_BYTES = 64 * 1024;
const fail = code => Object.assign(new Error(code), { code });
const validTime = value => typeof value === 'string' && Number.isFinite(Date.parse(value));

async function responseJson(response) {
  if (!response.ok || !response.body || !/\bapplication\/json\b/i.test(response.headers.get('content-type') || '') ||
      Number(response.headers.get('content-length')) > MAX_RESPONSE_BYTES) {
    await response.body?.cancel().catch(() => {});
    throw fail('site_sync_unavailable');
  }
  const reader = response.body.getReader(); const chunks = []; let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) throw fail('site_sync_invalid_response');
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch { throw fail('site_sync_invalid_response'); }
  finally { await reader.cancel().catch(() => {}); }
}

// Only the fixed, owned portal receives this server-side credential. The client
// cannot supply an endpoint, a catalogue, a revision or a secret.
export function createEletrigoSync(options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || fetch;
  const now = options.now || Date.now;
  const runtimeNow = options.runtimeNow || Date.now;
  return async function syncSite(snapshot, { timeoutMs = 90000 } = {}) {
    const secret = String(env.AUTOVALOR_SYNC_SECRET || '');
    if (secret.length < 32 || /[\r\n]/.test(secret)) throw fail('site_sync_not_configured');
    const normalized = normalizeInventory(snapshot);
    if (snapshot?.ok !== true || normalized.items.length !== snapshot.total ||
        !/^[a-f0-9]{64}$/.test(snapshot.revision || '') || !validTime(snapshot.updatedAt))
      throw fail('site_sync_invalid_source');
    const budget = Math.max(1, Math.min(90000, timeoutMs));
    const deadline = runtimeNow() + budget;
    const response = await fetchImpl(SITE_SYNC_URL, {
      method: 'POST', redirect: 'error', cache: 'no-store',
      signal: AbortSignal.timeout(Math.max(1, budget - Math.min(15000, Math.floor(budget / 3)))),
      headers: { Authorization: `Bearer ${secret}`, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceUpdatedAt: snapshot.updatedAt, sourceRevision: snapshot.revision }),
    });
    const receipt = await responseJson(response);
    // Legacy portals without a moderation list must still acknowledge all IDs.
    const moderationReceipt = { ...receipt, moderatedIds: receipt?.moderatedIds === undefined ? [] : receipt.moderatedIds };
    if (receipt?.ok !== true || receipt.status !== 'synchronized' || !currentModeratedIds(moderationReceipt, normalized, now()) ||
        receipt.sourceUpdatedAt !== snapshot.updatedAt || receipt.sourceRevision !== snapshot.revision ||
        !validTime(receipt.checkedAt)) throw fail('site_sync_unverified');
    // An accepted import is not proof of what visitors see. Compare the public
    // portal's complete current vehicle data against the validated app snapshot.
    const check = await inspectChannelSync({ now, moderationReceipt, fetchImpl: async (url, init) => {
      if (url === APP_CATALOGUE_URL) return new Response(JSON.stringify(snapshot), { headers: { 'Content-Type': 'application/json' } });
      if (url !== SITE_CATALOGUE_URL) throw fail('site_sync_invalid_target');
      const target = new URL(SITE_CATALOGUE_URL);
      target.searchParams.set('syncRevision', snapshot.revision);
      return fetchImpl(target.href, { ...init, signal: AbortSignal.timeout(Math.max(1, Math.min(12000, deadline - runtimeNow()))) });
    } });
    const review=receipt.photoReview;
    const validReview=review===undefined||review&&['pending','prepared','failed'].every(k=>Number.isSafeInteger(review[k])&&review[k]>=0&&review[k]<=200000)&&(review.automatic===true ? Number.isSafeInteger(review.total)&&review.total>=review.pending&&review.total<=200000&&review.prepared+review.failed<=Math.min(review.total,36) : review.prepared+review.failed<=Math.min(review.pending,6));
    if(!validReview)throw fail('site_sync_unverified');
    const confirmed=check.site.status==='synced'&&!(review?.pending>0);
    return {
      status: confirmed ? 'synced' : 'unverified',
      confirmed, checkedAt: check.checkedAt,
      count: check.site.actualCount, sourceUpdatedAt: snapshot.updatedAt, sourceRevision: snapshot.revision,
      moderatedCount: check.site.moderatedCount,
      electricFirst: check.site.electricFirst,
      ...(Number.isSafeInteger(receipt.removedCount) && receipt.removedCount >= 0 && receipt.removedCount <= 5000
        ? { removedCount: receipt.removedCount } : {}),
      ...(Number.isSafeInteger(check.site.noPhotoCount) ? { noPhotoCount: check.site.noPhotoCount } : {}),
      ...(review!==undefined?{...(review.automatic===true?{photoReviewAutomatic:true}:{}),photoReviewPending:review.pending,photoReviewPrepared:review.prepared,photoReviewFailed:review.failed}:{}),
      ...(!confirmed ? { reason: check.site.status==='synced'&&review?.pending>0?'photos_review_pending':['photos_pending','photo_coverage_unverified'].includes(check.site.reason) ? check.site.reason : 'site_sync_verification_failed' } : {}),
    };
  };
}
