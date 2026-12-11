import {isSellerFilter,SELLER_LABELS,isTechnicalFilter,TECHNICAL_FILTER_LABELS,type AdvancedSearchFilters,type CatalogueFuelFilter,type SortOrder,type SellerFilter} from './catalogue.ts';

// Local searches have no account-style count limit. Bound the serialized
// document instead, and refuse a new save without truncating older searches.
export const MAX_SAVED_SEARCH_STORAGE_CHARS = 500_000;
const fuels = ['all', 'electric', 'hybrid'] as const;
const sorts = ['portal', 'price-asc', 'price-desc', 'year-desc', 'mileage-asc', 'range-desc', 'battery-desc', 'title'] as const;
export interface SavedSearch extends AdvancedSearchFilters {
  query: string;
  fuel: CatalogueFuelFilter;
  brand: string;
  maxPrice: number | null;
  seller?: SellerFilter;
  /** Apply the current local favorites, never a frozen list of vehicle IDs. */
  favoritesOnly?: boolean;
  sort: SortOrder;
}

export function sanitizeSearch(value: unknown, allowEmpty = false): SavedSearch | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const r = value as Record<string, unknown>;
  if (typeof r.query !== 'string' || typeof r.brand !== 'string' ||
      typeof r.fuel !== 'string' || !fuels.includes(r.fuel as CatalogueFuelFilter) ||
      typeof r.sort !== 'string' || !sorts.includes(r.sort as SortOrder)) return null;
  // canonicalSearch keeps q literal. In particular, changing spaces within an
  // amount can turn an unrecognized phrase into a different monetary filter.
  const query = r.query.trim();
  const brand = r.brand.trim();
  if (r.query.length > 200 || !brand || r.brand.length > 200 || /[\u0000-\u001f\u007f<>]/.test(r.query + r.brand)) return null;
  const maxPrice = r.maxPrice;
  const validNumber = (value: unknown, min: number, max: number): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max && /^\d+(?:\.\d{1,2})?$/.test(String(value));
  if (maxPrice !== null && !validNumber(maxPrice,0,10_000_000)) return null;
  if(r.seller!==undefined&&!isSellerFilter(r.seller))return null;
  if(r.favoritesOnly!==undefined&&typeof r.favoritesOnly!=='boolean')return null;
  const seller=r.seller??'all';
  const advanced:AdvancedSearchFilters={};
  for(const key of ['model','fuelDetail','location'] as const){
    const raw=r[key];if(raw===undefined)continue;
    if(typeof raw!=='string')return null;
    const value=raw.trim();
    if(raw.length>200||/[\u0000-\u001f\u007f<>]/.test(raw))return null;
    if(value)advanced[key]=value;
  }
  const limits=[['minPrice',0,10_000_000],['minYear',1886,2100],['maxYear',1886,2100],
    ['maxMileage',0,10_000_000],['minRange',0,2000],['minBattery',0,1000]] as const;
  for(const [key,min,max] of limits){
    const value=r[key];if(value===undefined||value===null)continue;
    if(!validNumber(value,min,max))return null;
    advanced[key]=value;
  }
  if(r.technical!==undefined&&!isTechnicalFilter(r.technical))return null;
  if(r.technical&&r.technical!=='all')advanced.technical=r.technical as AdvancedSearchFilters['technical'];
  if (!allowEmpty&&!query && r.fuel === 'all' && brand === 'all' && maxPrice === null&&seller==='all'&&!r.favoritesOnly&&!Object.keys(advanced).length) return null;
  return { query, fuel: r.fuel as CatalogueFuelFilter, brand, maxPrice: maxPrice as number | null, ...(seller!=='all'?{seller}:{}), ...(r.favoritesOnly?{favoritesOnly:true}:{}), sort: r.sort as SortOrder,...advanced };
}

export function savedSearchKey(search: SavedSearch): string {
  // The portal stores the literal URL selection. Case/accent variants can
  // match the same cars while remaining distinct saved searches.
  const text = (value: string) => value.trim();
  return JSON.stringify([text(search.query), search.fuel, text(search.brand), search.maxPrice, search.sort,search.seller??'all',
    text(search.model??''),search.minPrice??null,search.minYear??null,search.maxYear??null,search.maxMileage??null,
    text(search.fuelDetail??''),text(search.location??''),search.minRange??null,search.minBattery??null,search.technical??'all',
    ...(search.favoritesOnly?['favorites']:[])]);
}

/** Match canonicalSearch: reject inverted explicit intervals when saving. Text
 * is preserved and interpreted only while matching; an empty text intersection
 * is still a valid saved query on the website.
 */
export function savedSearchIntervalError(search: SavedSearch): string | null {
  const clean = sanitizeSearch(search, true);
  if (!clean) return null;
  if (clean.minPrice != null && clean.maxPrice != null && clean.minPrice > clean.maxPrice) {
    return 'O preço mínimo não pode ser superior ao preço máximo.';
  }
  if (clean.minYear != null && clean.maxYear != null && clean.minYear > clean.maxYear) {
    return 'O ano inicial não pode ser posterior ao ano final.';
  }
  return null;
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
  }
  return result;
}

export function serializeSavedSearches(items: readonly SavedSearch[]): string | null {
  const serialized = JSON.stringify({ version: 1, items: cleanSavedSearches(items) });
  return serialized.length <= MAX_SAVED_SEARCH_STORAGE_CHARS ? serialized : null;
}

export function savedSearchTitle(search: SavedSearch, priceLabel: (value: number) => string): string {
  return [
    search.query,
    search.fuel === 'electric' ? 'Elétricos' : search.fuel === 'hybrid' ? 'Híbridos' : '',
    search.brand === 'all' ? '' : search.brand,
    search.model??'',
    search.minPrice==null?'':'Desde '+priceLabel(search.minPrice),
    search.maxPrice === null ? '' : 'Até ' + priceLabel(search.maxPrice),
    search.seller&&search.seller!=='all'?SELLER_LABELS[search.seller]:'',
    search.minYear==null?'':'Ano desde '+search.minYear,
    search.maxYear==null?'':'Ano até '+search.maxYear,
    search.maxMileage==null?'':'Até '+search.maxMileage.toLocaleString('pt-PT')+' km',
    search.fuelDetail??'',search.location??'',
    search.minRange==null?'':'Autonomia desde '+search.minRange+' km',
    search.minBattery==null?'':'Bateria desde '+search.minBattery+' kWh',
    search.technical&&search.technical!=='all'?TECHNICAL_FILTER_LABELS[search.technical]:'',
    search.favoritesOnly?'Favoritos':'',
  ].filter(Boolean).join(' · ');
}

export type SaveSearchResult = 'saved' | 'duplicate' | 'storage-limit' | 'invalid' | 'invalid-range';
export function addSavedSearch(current: readonly SavedSearch[], value: unknown): { result: SaveSearchResult; items: SavedSearch[] } {
  const items = cleanSavedSearches(current);
  const search = sanitizeSearch(value);
  if (!search) return { result: 'invalid', items };
  if (savedSearchIntervalError(search)) return { result: 'invalid-range', items };
  const key = savedSearchKey(search);
  if (items.some(item => savedSearchKey(item) === key)) return { result: 'duplicate', items };
  const next = [search, ...items];
  if (serializeSavedSearches(next) === null) return { result: 'storage-limit', items };
  return { result: 'saved', items: next };
}
