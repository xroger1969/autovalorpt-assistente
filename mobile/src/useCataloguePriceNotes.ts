import { useEffect, useRef, useState } from 'react';
import { cataloguePriceNotes, PORTAL_CATALOGUE_ENDPOINT } from './price-notes';

const REFRESH_MS = 5 * 60_000;
const REQUEST_TIMEOUT_MS = 6_000;

export function useCataloguePriceNotes(hasStock: boolean, lastChecked: string | null) {
  const [notes, setNotes] = useState<ReadonlyMap<string, string | null> | null>(null);
  const retryAfter = useRef(0);

  useEffect(() => {
    if (!hasStock || Date.now() < retryAfter.current) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    let live = true;
    void (async () => {
      try {
        const response = await fetch(PORTAL_CATALOGUE_ENDPOINT, {
          signal: controller.signal, credentials: 'omit', headers: { Accept: 'application/json' },
        });
        if (!response.ok) throw new Error('Catálogo indisponível');
        const next = cataloguePriceNotes(await response.json());
        if (!live || controller.signal.aborted) return;
        retryAfter.current = Date.now() + REFRESH_MS;
        setNotes(next);
      } catch {
        if (live) setNotes(null);
      } finally {
        clearTimeout(timeout);
      }
    })();
    return () => { live = false; clearTimeout(timeout); controller.abort(); };
  }, [hasStock, lastChecked]);

  return notes;
}
