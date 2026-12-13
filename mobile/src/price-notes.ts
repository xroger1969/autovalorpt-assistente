export const PORTAL_CATALOGUE_ENDPOINT = 'https://eletrigo.pt/api/catalogo';
export const PRICE_NOTE_FALLBACK = 'Confirma se há despesas administrativas.';
export const PRICE_NOTE_FINANCE = 'As despesas indicadas junto ao preço não estão incluídas no montante simulado.';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Undefined/missing means unconfirmed; null means that the portal explicitly has no note for that listing. */
export function cataloguePriceNotes(payload: unknown): ReadonlyMap<string, string | null> {
  if (!isRecord(payload) || !Array.isArray(payload.vehicles)) throw new Error('Catálogo sem informação de preços');
  const notes = new Map<string, string | null>();
  const seen = new Set<string>();
  for (const vehicle of payload.vehicles) {
    if (!isRecord(vehicle) || typeof vehicle.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(vehicle.id)) continue;
    const id = vehicle.id;
    if (seen.has(id)) { notes.delete(id); continue; }
    seen.add(id);
    const note = vehicle.priceNote;
    if (note == null) notes.set(id, null);
    else if (typeof note === 'string' && note.length <= 280 && !/[\u0000-\u001f\u007f<>]/.test(note)) {
      notes.set(id, note.trim() || null);
    }
  }
  return notes;
}
