// One plain line, with room for availability, year and mileage in the WhatsApp title.
export function normalizeStockTitle(value) {
  if (typeof value !== 'string' || value.length > 150 || /[\u0000-\u001f\u007f<>\u2028\u2029]/.test(value)) return null;
  const title = value.normalize('NFC').trim().replace(/\s+/g, ' ');
  return title && title.length <= 150 ? title : null;
}
