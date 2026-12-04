import { head, put } from '@vercel/blob';
import { readStockInventories } from './meta-catalog-source.js';
import { stockFeedRow } from './stock-source.js';
import { readSamucarHybrids } from './samucar-stock.js';
import { instagramVideoAccessConfigured, signInstagramVideoUrl } from './instagram-video-access.js';
import { renderInstagramVideo } from './instagram-video.js';
import { galleryAsset, storedVideoSize, saveVideo } from './instagram-story-asset.js';
import { stockOwnerIdentity } from './stock-owner-edits.js';
import { parseStockEditPhotoUrl } from './stock-edit-photo-url.js';

const idPattern = /^(?:ID[A-Za-z0-9]{5,30}|SAM[a-f0-9]{32})$/;
const samucarId = /^SAM[a-f0-9]{32}$/;
const hashPattern = /^[a-f0-9]{64}$/;
const fail = code => Object.assign(new Error(code), { code });

export function createManualStoryVideos(options = {}) {
  const env = options.env || process.env;
  const now = options.now || Date.now;
  const fetchImpl = options.fetchImpl || fetch;
  const storage = options.storage || { head, put };
  const render = options.renderVideo || renderInstagramVideo;
  const inFlight = new Map();
  const catalogue = options.catalogue;
  const readHybrids = options.readHybrids || readSamucarHybrids;

  async function inventory() {
    if (env.VERCEL_ENV !== 'production') throw fail('production_required');
    return readStockInventories({ fetchImpl, now, withVideoDetails: true });
  }

  async function list() {
    if (env.VERCEL_ENV !== 'production') throw fail('production_required');
    const [catalogued, live] = await Promise.all([
      catalogue ? catalogue() : null,
      catalogue ? inventory().catch(() => null) : inventory(),
    ]);
    const { items, sources } = live || { items: [], sources: [] };
    const inventoryNames = new Map();
    for (const source of sources) {
      for (const id of source.ids) inventoryNames.set(id, [...(inventoryNames.get(id) || []), source.name]);
    }
    if (catalogued) {
      const byId = new Map(items.map(item => [item.id, item]));
      return { ok: true, items: catalogued.map(item => {
        const original = byId.get(item.id);
        const samucar = samucarId.test(item.id);
        return {
          id: item.id, title: item.title, brand: item.brand, fuel: item.fuel,
          model: original?.model ?? null, plate: original?.plate ?? null,
          price: item.price.toFixed(2) + ' EUR',
          image: samucar || parseStockEditPhotoUrl(item.image, item.id) ? item.image : item.image + ';s=320x0',
          sources: samucar ? ['Samucar · site'] : inventoryNames.get(item.id) || ['Standvirtual'],
        };
      }) };
    }
    return { ok: true, items: items.map(({ id, title, brand, model, plate, price, image }) => ({
      id, title, brand, model, plate, price, image: `${image};s=320x0`, sources: inventoryNames.get(id),
    })) };
  }

  async function select(id) {
    if (typeof id !== 'string' || !idPattern.test(id)) throw fail('story_vehicle_invalid');
    if (!instagramVideoAccessConfigured(env)) throw fail('video_signing_not_configured');
    if (env.VERCEL_ENV !== 'production') throw fail('production_required');
    const catalogued = catalogue ? (await catalogue()).find(item => item.id === id) : null;
    if (catalogue && !catalogued) throw fail('story_vehicle_unavailable');
    const samucar = samucarId.test(id);
    let current;
    if (samucar) {
      // Re-read the authorised public supplier to reject reserved/sold vehicles
      // and bind the actual price and gallery to the preview and publication.
      if (!catalogue) throw fail('story_vehicle_unavailable');
      const vehicle = (await readHybrids({ fetchImpl, now })).find(item => item.id === id);
      if (vehicle) current = { ...vehicle, price: vehicle.price.toFixed(2) + ' EUR', link: vehicle.url, photos: vehicle.images.slice(0, 5) };
    } else {
      const { items } = await inventory();
      current = items.find(item => item.id === id);
    }
    if (!current) throw fail('story_vehicle_unavailable');
    // Re-reading the live supplier remains mandatory. Apply only the private
    // fields explicitly edited for this exact source identity afterwards.
    const edit = catalogued?.ownerEdits;
    if (edit) {
      if (edit.identityDigest !== stockOwnerIdentity({ ...current, url: current.link })) throw fail('stock_changed_before_publication');
      if (edit.fields.includes('price')) current = { ...current, price: catalogued.price.toFixed(2) + ' EUR' };
      if (edit.fields.includes('mileage')) current = { ...current, mileage: catalogued.mileage };
      if (edit.fields.includes('images')) {
        const selected = catalogued.images.filter(url => current.photos.includes(url) || parseStockEditPhotoUrl(url, id));
        if (!selected.length) throw fail('stock_changed_before_publication');
        current = { ...current, image: selected[0], photos: selected.slice(0, 5) };
      }
    }
    const photos = current.photos.map(url => samucar || parseStockEditPhotoUrl(url, id) ? url : url + ';s=1440x0');
    // The template receives the same verified stock fields as the automatic
    // renderer. Bind the actual ordered original photos, including secondary ones.
    const row = stockFeedRow(current);
    if (edit?.fields.includes('description') && catalogued.description) row.description = catalogued.description;
    return { ...galleryAsset(row, photos), vehicle: { id, title: current.title, price: current.price } };
  }

  async function ensureVideo({ item, fingerprint, path }) {
    if (await storedVideoSize(storage, path)) return { reused: true };
    const video = await render(item, { fetchImpl, deadline: Date.now() + 180000 });
    if ((await select(item.id)).fingerprint !== fingerprint) throw fail('stock_changed_during_render');
    return saveVideo(storage, path, video);
  }

  function links(id, fingerprint) {
    const videoUrl = signInstagramVideoUrl(id, fingerprint, env, now());
    const download = new URL(videoUrl);
    download.searchParams.set('download', '1');
    return { id, fingerprint, videoUrl, downloadUrl: download.href };
  }

  async function preview(id) {
    const selected = await select(id);
    const { path, fingerprint, vehicle } = selected;
    if (!inFlight.has(path)) {
      inFlight.set(path, ensureVideo(selected).finally(() => inFlight.delete(path)));
    }
    const { reused } = await inFlight.get(path);
    return { ok: true, status: 'preview_ready', ...links(id, fingerprint), vehicle, reused };
  }

  async function validate(id, fingerprint) {
    if (typeof fingerprint !== 'string' || !hashPattern.test(fingerprint)) throw fail('story_preview_required');
    const selected = await select(id);
    if (selected.fingerprint !== fingerprint) throw fail('stock_changed_before_publication');
    if (!await storedVideoSize(storage, selected.path)) throw fail('story_preview_required');
    return links(id, fingerprint);
  }

  return { list, preview, validate };
}
