import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyWhatsAppReview, whatsappReviewDetail, publicReviewDetails } from '../lib/catalog-review-status.js';

const product = value => ({ capability_to_review_status: [{ key: 'WHATSAPP', value }] });
const id = 'ID8Q11111';

test('a pending review, no review and outdated approval remain different from confirmed approval and rejection', () => {
  for (const [value, status] of [['APPROVED', 'approved'], ['REJECTED', 'rejected'], ['PENDING', 'pending'],
    ['NO_REVIEW', 'no_review'], ['OUTDATED', 'outdated']]) {
    assert.deepEqual(classifyWhatsAppReview(product(value)), { status, reason: `whatsapp_${status}` });
  }
});

test('missing, malformed, ambiguous and unknown evidence never become a pending queue or an approval', () => {
  const cases = [
    [undefined, 'product_missing'],
    [{}, 'missing_status_field'],
    [{ capability_to_review_status: null }, 'missing_status_field'],
    [{ capability_to_review_status: [] }, 'missing_whatsapp_status'],
    [{ capability_to_review_status: [{ key: 'SHOPS', value: 'APPROVED' }] }, 'missing_whatsapp_status'],
    [{ capability_to_review_status: { WHATSAPP: 'APPROVED' } }, 'malformed_review_status'],
    [{ capability_to_review_status: [{ key: 'WHATSAPP' }] }, 'malformed_review_status'],
    [{ capability_to_review_status: [...product('APPROVED').capability_to_review_status, null] }, 'malformed_review_status'],
    [{ capability_to_review_status: [product('APPROVED').capability_to_review_status[0], product('APPROVED').capability_to_review_status[0]] }, 'ambiguous_whatsapp_status'],
    [{ capability_to_review_status: [product('APPROVED').capability_to_review_status[0], product('REJECTED').capability_to_review_status[0]] }, 'ambiguous_whatsapp_status'],
    [product('approved'), 'unrecognized_whatsapp_status'],
    [product('PRIVATE_PROVIDER_VALUE'), 'unrecognized_whatsapp_status'],
    [product('constructor'), 'unrecognized_whatsapp_status'],
  ];
  for (const [value, reason] of cases) assert.deepEqual(classifyWhatsAppReview(value), { status: 'unverified', reason });
});

test('review diagnostics use the expected vehicle identity and discard unrelated provider data', () => {
  const detail = whatsappReviewDetail({ id, title: 'Renault\nZoe <Intens>' },
    { ...product('PENDING'), name: 'UNTRUSTED_NAME', access_token: 'PRIVATE_TOKEN', review_reason: 'PRIVATE_REASON' });
  assert.deepEqual(detail, { id, title: 'Renault Zoe Intens', status: 'pending', reason: 'whatsapp_pending' });
  assert.doesNotMatch(JSON.stringify(detail), /UNTRUSTED_NAME|PRIVATE_/);
});

test('stored review diagnostics remain bounded and sanitised and duplicate evidence stays ambiguous', () => {
  const valid = { id, title: 'Renault Zoe', status: 'approved', reason: 'whatsapp_approved' };
  assert.deepEqual(publicReviewDetails([{ ...valid, secret: 'PRIVATE_TOKEN' }]), [valid]);
  assert.deepEqual(publicReviewDetails([{ ...valid, reason: 'PRIVATE_REASON' }]),
    [{ ...valid, status: 'unverified', reason: 'malformed_review_status' }]);
  assert.deepEqual(publicReviewDetails([{ id }]), [{ id, title: id, status: 'unverified', reason: 'malformed_review_status' }]);
  assert.deepEqual(publicReviewDetails([valid, { ...valid, status: 'rejected', reason: 'whatsapp_rejected' }]),
    [{ ...valid, status: 'unverified', reason: 'ambiguous_whatsapp_status' }]);
  assert.deepEqual(publicReviewDetails([{ ...valid, id: 'not-a-vehicle' }, null]), []);
  assert.deepEqual(publicReviewDetails(undefined), []);
  const long = publicReviewDetails([{ ...valid, title: 'x'.repeat(1000) }]);
  assert.equal(long[0].title.length, 500);
});
