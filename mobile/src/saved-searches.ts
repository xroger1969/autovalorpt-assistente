import {isSellerFilter,SELLER_LABELS,type CatalogueFuelFilter,type SortOrder,type SellerFilter} from './catalogue.ts';

export const MAX_SAVED_SEARCHES = 12;
const fuels = ['all', 'electric', 'hybrid'] as const;
const sorts = ['portal', 'price-asc', 'price-desc', 'year-desc', 'mileage-asc', 'range-desc', 'battery-desc', 'title'] as const;
export interface SavedSearch {
  query: string;
  fuel: CatalogueFuelFilter;
  brand: string;
  maxPrice: number | null;
  seller?: SellerFilter;
  sort: SortOrder;
}

export function sanitizeSearch(value: unknown): SavedSearch | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const r = value as Record<string, unknown>;
  if (typeof r.query !== 'string' || typeof r.brand !== 'string' ||
      typeof r.fuel !== 'string' || !fuels.includes(r.fuel as CatalogueFuelFilter) ||
      typeof r.sort !== 'string' || !sorts.includes(r.sort as SortOrder)) return null;
  const query = r.query.trim().replace(/\s+/g, ' ');
  const brand = r.brand.trim().replace(/\s+/g, ' ');
  if (query.length > 200 || !brand || brand.length > 100 || /[\u0000-\u001f\u007f<>]/.test(query + brand)) return null;
  const maxPrice = r.maxPrice;
  if (maxPrice !== null && (typeof maxPrice !== 'number' || !Number.isFinite(maxPrice) || maxPrice <= 0 || maxPrice > 9_999_999)) return null;
  if(r.seller!==undefined&&!isSellerFilter(r.seller))return null;
  const seller=r.seller??'all';
  if (!query && r.fuel === 'all' && brand === 'all' && maxPrice === null&&seller==='all') return null;
  return { query, fuel: r.fuel as CatalogueFuelFilter, brand, maxPrice: maxPrice as number | null, ...(seller!=='all'?{seller}:{}), sort: r.sort as SortOrder };
}

export function savedSearchKey(search: SavedSearch): string {
  const fold = (v: string) => v.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  return JSON.stringify([fold(search.query), search.fuel, fold(search.brand), search.maxPrice, search.sort,search.seller??'all']);
}

export function cleanSavedSearches(value: unknown): SavedSearch[] {
  if (!Array.isArray(value)) return [];
  const result: SavedSearch[] = [];
  const keys = new Set<string>();
  for (const raw of value) {
    const search = sanitizeSearch(raw);
    if (!search) continue;
    const key = savedSearchKey(search);
    if (keys.has(key)) continue;
    keys.add(key); result.push(search);
    if (result.length === MAX_SAVED_SEARCHES) break;
  }
  return result;
}

export function savedSearchTitle(search: SavedSearch, priceLabel: (value: number) => string): string {
  return [
    search.query,
    search.fuel === 'electric' ? 'Elétricos' : search.fuel === 'hybrid' ? 'Híbridos' : '',
    search.brand === 'all' ? '' : search.brand,
    search.maxPrice === null ? '' : 'Até ' + priceLabel(search.maxPrice),
    search.seller&&search.seller!=='all'?SELLER_LABELS[search.seller]:'',
  ].filter(Boolean).join(' · ');
}

export type SaveSearchResult = 'saved' | 'duplicate' | 'limit' | 'invalid';
export function addSavedSearch(current: readonly SavedSearch[], value: unknown): { result: SaveSearchResult; items: SavedSearch[] } {
  const items = cleanSavedSearches(current);
  const search = sanitizeSearch(value);
  if (!search) return { result: 'invalid', items };
  const key = savedSearchKey(search);
  if (items.some(item => savedSearchKey(item) === key)) return { result: 'duplicate', items };
  if (items.length >= MAX_SAVED_SEARCHES) return { result: 'limit', items };
  return { result: 'saved', items: [search, ...items] };
}
