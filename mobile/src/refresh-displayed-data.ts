export type RefreshSource = () => Promise<unknown>;

/** Refresh the visible stock and an already linked account together.
 * Each source owns its cached data and error message. A failure in one source
 * must not prevent the other source from finishing its refresh.
 */
export async function refreshDisplayedData(catalogue: RefreshSource, linkedAccount?: RefreshSource): Promise<void> {
  const requests = [Promise.resolve().then(catalogue)];
  if (linkedAccount) requests.push(Promise.resolve().then(linkedAccount));
  await Promise.allSettled(requests);
}
