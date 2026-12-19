import { createHash } from 'node:crypto';
import { createStockSource, parseCatalogStockCsv } from './stock-source.js';
import { createWhatsAppCatalogFeed } from './whatsapp-catalog-feed.js';
import { createStockOwnerEdits } from './stock-owner-edits.js';

// Meta tracks both suppliers. Standvirtual validates drops against its own previous IDs and stored history.
function previousStandvirtual(input) {
  if (!Array.isArray(input?.previousExpectedIds)) return {};
  const ids = input.previousExpectedIds.filter(id => /^ID[A-Za-z0-9]{5,30}$/.test(id));
  return { previousExpectedIds: ids, previousExpectedCount: ids.length };
}

// The Meta import uses the same stock as the app, with each original cover and gallery.
export function createPreparedCatalogSource(options = {}) {
  const stockSource = options.stockSource || createStockSource(options);

  const whatsapp = options.whatsappSource || createWhatsAppCatalogFeed({ ...options, stockSource });

  async function audit(input = {}) {
    return projectVerified(await stockSource.audit(previousStandvirtual(input)));
  }

  // Follow provider review/import progress against the exact saved stock. This
  // path never visits the source portals or downloads/renders photographs.
  // It is read-only at the provider; a live source audit remains mandatory
  // before requesting a new import.
  async function auditCached() {
    try {
      const saved = await stockSource.feed('latest');
      if (!saved.galleries || !/^[a-f0-9]{64}$/.test(saved.galleryRevision || '') ||
          !Number.isFinite(Date.parse(saved.checkedAt)))
        return { valid: false, reason: 'stock_snapshot_invalid', comparisonBasis: 'saved_snapshot' };
      const items = parseCatalogStockCsv(saved.csv).filter(item => item.availability !== 'out of stock');
      return await projectVerified({ valid: true, comparisonBasis: 'saved_snapshot',
        checkedAt: saved.checkedAt, sourceCount: items.length, expectedCount: items.length,
        items, galleries: saved.galleries, sourceOrigins: saved.sourceOrigins, fallbackPrimary: saved.fallbackPrimary,
        ...(saved.standvirtualStates ? { standvirtualStates: saved.standvirtualStates } : {}),
        ...(items.length === 0 ? { selectionEmpty: true } : {}) });
    } catch (error) {
      return { valid: false, reason: /^[a-z_]{3,70}$/.test(error?.code || '')
        ? error.code : 'stock_snapshot_unavailable', comparisonBasis: 'saved_snapshot' };
    }
  }

  async function projectVerified(original) {
    if (original?.valid !== true) return original;
    const { items, vehicles, feedUrl, feedHash, expectedImages, expectedAdditionalImages, expectedText, textRevision } = await whatsapp.snapshot(original.items, original);
    const { fallbackPrimary, standvirtualStates, ...summary } = original;
    const additionalImageRevision = createHash('sha256').update(JSON.stringify(
      Object.entries(expectedAdditionalImages).sort(([a], [b]) => a.localeCompare(b))
    )).digest('hex');
    const imageRevision = createHash('sha256').update(JSON.stringify(
      Object.entries(expectedImages).sort(([a], [b]) => a.localeCompare(b))
    )).digest('hex');
    const ownIds = new Set(original.sources?.find(source => source.id === 'autovalorpt')?.ids || []);
    const imageDiagnostics = items.filter(item => ownIds.has(item.id))
      .map(item => ({ id: item.id, status: 'unchanged' }));

    return { ...summary, items, ...(vehicles ? { vehicles } : {}), sourceCount: items.length, expectedCount: items.length,
      selectionEmpty: items.length === 0, feedUrl, feedHash, snapshotUrl: feedUrl,
      expectedImages, imageRevision, expectedAdditionalImages, additionalImageRevision,
      ...(expectedText ? { expectedText, textRevision } : {}),
      sourceOriginals: vehicles ? Object.fromEntries(vehicles.map(v => [v.id, v.image])) : expectedImages, imageDiagnostics,
      imageSummary: { prepared: 0, unchanged: imageDiagnostics.length, pending: 0, review_required: 0, failed: 0 },
      preparedIds: [] };
  }

  async function prepare({ force = false, fullImport = false } = {}) {
    await whatsapp.refreshSamucar({ force });
    if (fullImport) {
      // Validate the newly committed Standvirtual stock before clearing local hides.
      const verified = await stockSource.audit();
      if (verified?.valid !== true) return verified;
      await (options.ownerEdits || createStockOwnerEdits(options)).restoreAllAvailability();
      return projectVerified(verified);
    }
    return audit();
  }
  return { audit, auditCached, prepare, feed: stockSource.feed };
}

// Refresh the two Standvirtual accounts and then the Samucar website before starting a Meta import.
export async function syncCatalogStock(stockSource, catalogSource, input) {
  const full = input?.fullImport === true;
  const result = await stockSource.sync({ ...previousStandvirtual(input), ...(input?.includeNewStock ? {includeNewStock:true} : {}), ...(full ? { fullImport: true } : {}) });
  return result.valid === true ? catalogSource.prepare({ force: input?.force === true, ...(full ? { fullImport: true } : {}) }) : result;
}
