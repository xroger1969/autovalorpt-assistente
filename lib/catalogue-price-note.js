const PORTAL_CATALOGUE = 'https://eletrigo.pt/api/catalogo';
const SIMULATOR_ORIGIN = 'https://xroger1969.github.io';
const VEHICLE_ID = /^(?:ID[A-Za-z0-9]{5,30}|SAM[a-f0-9]{32})$/;
const CACHE_MS = 120_000;
const REQUEST_TIMEOUT_MS = 5_000;
const MAX_BODY_CHARS = 2_000_000;

function notesFromCatalogue(payload) {
  if (!Array.isArray(payload?.vehicles) || payload.vehicles.length > 2000) throw new Error('invalid_portal_catalogue');
  const notes = new Map();
  for (const item of payload.vehicles) {
    if (typeof item?.id !== 'string' || !VEHICLE_ID.test(item.id)) continue;
    if (notes.has(item.id)) throw new Error('duplicate_portal_vehicle');
    const note = item.priceNote;
    if (note == null || note === '') {
      notes.set(item.id, null);
    } else if (typeof note === 'string' && note.length <= 280 && !/[\u0000-\u001f\u007f<>]/.test(note)) {
      notes.set(item.id, note.trim() || null);
    } else {
      throw new Error('invalid_portal_price_note');
    }
  }
  return notes;
}

export function createCataloguePriceNote({ fetchImpl = globalThis.fetch, now = Date.now } = {}) {
  let cached = null;
  let pending = null;

  function readNotes() {
    if (cached && now() < cached.expiresAt) return Promise.resolve(cached.notes);
    if (!pending) {
      pending = (async () => {
        const response = await fetchImpl(PORTAL_CATALOGUE, {
          headers: { Accept: 'application/json' },
          redirect: 'error',
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!response.ok) throw new Error('portal_catalogue_unavailable');
        const body = await response.text();
        if (body.length > MAX_BODY_CHARS) throw new Error('portal_catalogue_too_large');
        const notes = notesFromCatalogue(JSON.parse(body));
        cached = { notes, expiresAt: now() + CACHE_MS };
        return notes;
      })().finally(() => { pending = null; });
    }
    return pending;
  }

  return async function cataloguePriceNote(req, res) {
    res.setHeader('Access-Control-Allow-Origin', SIMULATOR_ORIGIN);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      return res.status(405).json({ error: 'method_not_allowed' });
    }

    const id = req.query?.id;
    if (typeof id !== 'string' || !VEHICLE_ID.test(id)) {
      return res.status(404).json({ error: 'vehicle_not_found' });
    }

    try {
      const notes = await readNotes();
      if (!notes.has(id)) return res.status(404).json({ error: 'vehicle_not_found' });
      res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=120');
      return res.status(200).json({ id, priceNote: notes.get(id) });
    } catch {
      return res.status(503).json({ error: 'price_note_unavailable' });
    }
  };
}

export default createCataloguePriceNote();
