import { catalogueCandidates } from './catalogue-app-feed.js';
import { createStockSource, parseCatalogStockCsv } from './stock-source.js';
import { createSamucarStockCache } from './samucar-stock-cache.js';
import { createStockOwnerEdits } from './stock-owner-edits.js';

// Use exactly the same committed selection, ordering and duplicate rules as
// the iOS catalogue and WhatsApp export. A failed source is not an empty list.
export function createManualStoryCatalogue(options = {}) {
  const source = options.source || createStockSource(options);
  const samucar = options.samucar || createSamucarStockCache(options);
  const ownerEdits = options.ownerEdits || createStockOwnerEdits(options);
  return async function loadCatalogue() {
    const snapshot = await source.feed('latest');
    const hybrids = snapshot && await samucar.latest({ fallbackPrimary: snapshot.fallbackPrimary });
    if (!snapshot || !hybrids || !Array.isArray(hybrids.items)) {
      throw Object.assign(new Error('stock_not_synchronized'), { code: 'stock_not_synchronized' });
    }
    const rows = parseCatalogStockCsv(snapshot.csv);
    if (rows.length !== snapshot.count) {
      throw Object.assign(new Error('stock_not_synchronized'), { code: 'stock_not_synchronized' });
    }
    return (await ownerEdits.project(catalogueCandidates(rows, hybrids.items, snapshot.galleries), {
      sourceOrigins: snapshot.sourceOrigins,
    })).items;
  };
}
