import { isVehicleId } from '../app/catalogue-core.js';

const KNOWN = Object.freeze({
  APPROVED: { status: 'approved', reason: 'whatsapp_approved' },
  REJECTED: { status: 'rejected', reason: 'whatsapp_rejected' },
  PENDING: { status: 'pending', reason: 'whatsapp_pending' },
  NO_REVIEW: { status: 'no_review', reason: 'whatsapp_no_review' },
  OUTDATED: { status: 'outdated', reason: 'whatsapp_outdated' },
});
const UNVERIFIED_REASONS = new Set([
  'missing_status_field', 'missing_whatsapp_status', 'malformed_review_status',
  'ambiguous_whatsapp_status', 'unrecognized_whatsapp_status', 'product_missing',
]);
const REASONS = new Map(Object.values(KNOWN).map(({ status, reason }) => [status, reason]));
const unverified = reason => ({ status: 'unverified', reason });
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const safeTitle = (value, id) => typeof value === 'string'
  ? value.normalize('NFC').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 500) || id
  : id;

// Channel-specific evidence only. A shop approval or an absent/unrecognised
// WhatsApp status is not a WhatsApp approval and is not proof of a review queue.
export function classifyWhatsAppReview(product) {
  if (!record(product)) return unverified('product_missing');
  const statuses = product.capability_to_review_status;
  if (statuses === undefined || statuses === null) return unverified('missing_status_field');
  if (!Array.isArray(statuses) || statuses.some(entry => !record(entry) ||
      typeof entry.key !== 'string' || typeof entry.value !== 'string')) return unverified('malformed_review_status');
  const whatsapp = statuses.filter(entry => entry.key === 'WHATSAPP');
  if (!whatsapp.length) return unverified('missing_whatsapp_status');
  if (whatsapp.length !== 1) return unverified('ambiguous_whatsapp_status');
  return Object.hasOwn(KNOWN, whatsapp[0].value) ? { ...KNOWN[whatsapp[0].value] } : unverified('unrecognized_whatsapp_status');
}

export function whatsappReviewDetail(item, product) {
  return { id: item.id, title: safeTitle(item.title, item.id), ...classifyWhatsAppReview(product) };
}

// Persist and expose only a bounded enum projection, never provider error text,
// arbitrary status values or unrelated product fields. Invalid stored details
// remain unverified instead of gaining an approval during a status read.
export function publicReviewDetails(entries) {
  if (!Array.isArray(entries)) return [];
  const byId = new Map();
  for (const entry of entries.slice(0, 2000)) {
    if (!record(entry) || !isVehicleId(entry.id)) continue;
    const detail = { id: entry.id, title: safeTitle(entry.title, entry.id) };
    if (byId.has(entry.id)) {
      byId.set(entry.id, { ...detail, ...unverified('ambiguous_whatsapp_status') });
      continue;
    }
    const known = REASONS.has(entry.status) && REASONS.get(entry.status) === entry.reason;
    const unknown = entry.status === 'unverified' && UNVERIFIED_REASONS.has(entry.reason);
    byId.set(entry.id, { ...detail, ...(known || unknown
      ? { status: entry.status, reason: entry.reason } : unverified('malformed_review_status')) });
  }
  return [...byId.values()];
}
