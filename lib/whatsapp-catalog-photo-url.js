import { createHash } from 'node:crypto';
import { STOCK_EDIT_HASH, STOCK_EDIT_ID, STOCK_EDIT_ORIGIN } from './stock-edit-photo-url.js';

const prefix = `${STOCK_EDIT_ORIGIN}/api/stock?integration=whatsapp-photo&v=1`;

export function whatsappPhotoKey(original,state) {
  return createHash('sha256').update(['sold','reserved'].includes(state)?state+'|'+original:original).digest('hex');
}

export function whatsappPhotoUrl(id, original,state) {
  return `${prefix}&id=${id}&photo=${whatsappPhotoKey(original,state)}`;
}

export function isWhatsAppPhotoUrl(value, id) {
  const start = `${prefix}&id=${id}&photo=`;
  return typeof value === 'string' && STOCK_EDIT_ID.test(id) && value.startsWith(start) &&
    STOCK_EDIT_HASH.test(value.slice(start.length));
}
