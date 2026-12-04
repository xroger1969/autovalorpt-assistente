export const STOCK_EDIT_ORIGIN = 'https://autovalorpt-assistente.vercel.app';
export const STOCK_EDIT_ID = /^(?:ID[A-Za-z0-9]{5,30}|SAM[a-f0-9]{32})$/;
export const STOCK_EDIT_HASH = /^[a-f0-9]{64}$/;

export function stockEditPhotoUrl(id, photo) {
  if (!STOCK_EDIT_ID.test(id || '') || !STOCK_EDIT_HASH.test(photo || '')) return null;
  return `${STOCK_EDIT_ORIGIN}/api/stock?integration=stock-edit-image&id=${id}&photo=${photo}`;
}

// Exact canonical URLs only: no extra query parameters, redirects, alternate
// origins or user supplied fetch target can enter the image delivery path.
export function parseStockEditPhotoUrl(value, expectedId) {
  if (typeof value !== 'string' || value.length > 300) return null;
  const match = /^https:\/\/autovalorpt-assistente\.vercel\.app\/api\/stock\?integration=stock-edit-image&id=((?:ID[A-Za-z0-9]{5,30}|SAM[a-f0-9]{32}))&photo=([a-f0-9]{64})$/.exec(value);
  return match && (expectedId === undefined || match[1] === expectedId)
    ? { id: match[1], photo: match[2] } : null;
}
