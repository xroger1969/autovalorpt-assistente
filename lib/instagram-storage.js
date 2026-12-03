import { BlobPreconditionFailedError } from '@vercel/blob';

export const instagramStorageConflict = (error) => error instanceof BlobPreconditionFailedError ||
  /Precondition|AlreadyExists/.test(error?.name || '') || [409, 412].includes(error?.status);

// Download validators can be weakened by HTTP compression. Bind the downloaded
// snapshot to the storage API's strong ETag before using it for a conditional
// write. Never replace a mismatching snapshot's version with a newer one.
export async function readInstagramBlob(storage, path, timeout = 8000) {
  const abortSignal = AbortSignal.timeout(timeout);
  // A concurrent writer may finish between GET and HEAD. Retry only the read,
  // with the same overall deadline; never attach a new ETag to the old body.
  for (let attempt = 0; attempt < 3; attempt++) {
    abortSignal.throwIfAborted();
    const result = await storage.get(path, { access: 'private', useCache: false,
      headers: { 'Accept-Encoding': 'identity' }, abortSignal });
    if (!result || result.statusCode !== 200 || !result.blob?.etag) return result;
    let metadata;
    try { metadata = await storage.head(path, { abortSignal }); }
    catch (error) {
      await result.stream?.cancel().catch(() => {});
      throw error;
    }
    const strongVersion = metadata.etag && !metadata.etag.startsWith('W/');
    if (strongVersion && result.blob.etag.replace(/^W\//, '') === metadata.etag)
      return { ...result, blob: { ...result.blob, etag: metadata.etag } };
    await result.stream?.cancel().catch(() => {});
    if (!strongVersion) break;
  }
  throw Object.assign(new Error('blob_read_version_changed'), { code: 'blob_read_version_changed' });
}
