/** Keep the published cover first, then try the remaining published photographs. */
export function coverCandidates(uri: string, alternatives: readonly string[] = []): string[] {
  return [...new Set([uri, ...alternatives].filter(value => typeof value === 'string' && value.length > 0))];
}

/** The website's gallery wraps at either end. */
export function galleryIndex(index: number, count: number): number {
  return count > 0 ? ((index % count) + count) % count : 0;
}
