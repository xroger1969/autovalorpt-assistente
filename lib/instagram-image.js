import { createHmac, timingSafeEqual } from 'node:crypto';
import sharp from 'sharp';
import { AUTOVALOR_BRAND } from './autovalor-brand.js';
import { parseStockEditPhotoUrl } from './stock-edit-photo-url.js';

const MAX_BYTES = 8 * 1024 * 1024;
const MAX_AGE_SECONDS = 2 * 60 * 60;
const fail = (code) => Object.assign(new Error(code), { code });

export function validInstagramImageSource(value) {
  if (parseStockEditPhotoUrl(value)) return true;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash || url.href.length > 1500) return false;
    if (url.hostname === 'ireland.apollo.olxcdn.com') return url.pathname.startsWith('/v1/files/');
    // Allow only the original, strictly validated public Samucar image paths.
    return url.hostname === 'www.samucar.pt' && !url.search &&
      /^\/api\/images\/(?:migrated\/[0-9]{1,16}\/[0-9]{1,4}|20[0-9]{2}\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\.(?:jpe?g|png|webp|avif)$/.test(url.pathname);
  } catch { return false; }
}

function imageOrigin(env) {
  const source = env.INSTAGRAM_PUBLIC_BASE_URL || (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : '');
  try {
    const url = new URL(source);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && !url.search && !url.hash && url.pathname === '/' ? url.origin : '';
  } catch { return ''; }
}

export function instagramImagesConfigured(env = process.env) {
  return Boolean(imageOrigin(env)) && String(env.ADMIN_SESSION_SECRET || '').length >= 32;
}

function signature(source, expiry, env, style) {
  // Keep previously issued links valid. The new signature binds the artwork
  // version as well as the exact original image; removing it cannot downgrade.
  const payload = style === undefined ? `autovalorpt:instagram-image:v1\n${expiry}\n${source}`
    : `autovalorpt:instagram-image:v2\n${style}\n${expiry}\n${source}`;
  return createHmac('sha256', env.ADMIN_SESSION_SECRET).update(payload).digest();
}

export function signInstagramImageUrl(source, env = process.env, now = Date.now()) {
  if (!instagramImagesConfigured(env) || !validInstagramImageSource(source)) throw fail('image_not_configured');
  const expires = String(Math.floor(now / 1000) + MAX_AGE_SECONDS);
  const url = new URL('/api/stock', imageOrigin(env));
  url.searchParams.set('integration', 'instagram-image');
  url.searchParams.set('src', source); url.searchParams.set('expires', expires);
  url.searchParams.set('style', AUTOVALOR_BRAND.version);
  url.searchParams.set('signature', signature(source, expires, env, AUTOVALOR_BRAND.version).toString('base64url'));
  return url.href;
}

export function verifyInstagramImageQuery(query, env = process.env, now = Date.now()) {
  const source = typeof query?.src === 'string' ? query.src : '';
  const expires = typeof query?.expires === 'string' ? query.expires : '';
  const signed = typeof query?.signature === 'string' ? query.signature : '';
  const style = query?.style;
  const seconds = Math.floor(now / 1000);
  if ((style !== undefined && style !== AUTOVALOR_BRAND.version) ||
    String(env.ADMIN_SESSION_SECRET || '').length < 32 || !validInstagramImageSource(source) ||
    !/^\d{10}$/.test(expires) || Number(expires) < seconds || Number(expires) > seconds + MAX_AGE_SECONDS || !/^[A-Za-z0-9_-]{43}$/.test(signed)) return '';
  const actual = Buffer.from(signed, 'base64url'); const expected = signature(source, expires, env, style);
  return actual.length === expected.length && timingSafeEqual(actual, expected) ? source : '';
}

export async function instagramCompatibleJpeg(input) {
  if (!Buffer.isBuffer(input) || !input.length || input.length > MAX_BYTES) throw fail('image_size_invalid');
  // No crop: preserve the complete vehicle photograph and add neutral padding.
  const normalized = await sharp(input, { limitInputPixels: 20_000_000, failOn: 'error', animated: false })
    .rotate().resize({ width: 1440, height: 1800, fit: 'inside', withoutEnlargement: true })
    .toColorspace('srgb').jpeg({ quality: 90 }).toBuffer({ resolveWithObject: true });
  const width = Math.max(320, normalized.info.width, Math.ceil(normalized.info.height * 4 / 5));
  const height = Math.max(normalized.info.height, Math.ceil(width / 1.91));
  const horizontal = width - normalized.info.width; const vertical = height - normalized.info.height;
  const output = await sharp(normalized.data).extend({
    left: Math.floor(horizontal / 2), right: Math.ceil(horizontal / 2), top: Math.floor(vertical / 2), bottom: Math.ceil(vertical / 2),
    background: { r: 18, g: 24, b: 32 },
  }).toColorspace('srgb').jpeg({ quality: 90 }).toBuffer();
  if (output.length > MAX_BYTES) throw fail('image_output_too_large');
  return output;
}

export async function fetchOriginalStockPhoto(source, fetchImpl = fetch) {
  if (!validInstagramImageSource(source)) throw fail('image_source_not_allowed');
  const response = await fetchImpl(source, { headers: { Accept: 'image/jpeg,image/png,image/webp,image/avif' }, signal: AbortSignal.timeout(10_000), redirect: 'error' });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw Object.assign(fail('image_unavailable'), {
      upstreamStatus: response.status, retryAfter: response.headers.get('retry-after'),
    });
  }
  if (!/^image\/(?:jpeg|png|webp|avif)(?:;|$)/i.test(response.headers.get('content-type') || '') || !response.body) throw fail('image_unavailable');
  if (Number(response.headers.get('content-length') || 0) > MAX_BYTES) throw fail('image_too_large');
  const reader = response.body.getReader(); const chunks = []; let bytes = 0;
  try {
    while (true) {
      const chunk = await reader.read(); if (chunk.done) break;
      bytes += chunk.value.length; if (bytes > MAX_BYTES) throw fail('image_too_large'); chunks.push(chunk.value);
    }
  } finally { await reader.cancel().catch(() => {}); }
  return Buffer.concat(chunks);
}

export async function fetchInstagramImage(source, fetchImpl = fetch) {
  return instagramCompatibleJpeg(await fetchOriginalStockPhoto(source, fetchImpl));
}
