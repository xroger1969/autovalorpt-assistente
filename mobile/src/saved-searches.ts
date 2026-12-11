import {isSellerFilter,SELLER_LABELS,isTechnicalFilter,TECHNICAL_FILTER_LABELS,type AdvancedSearchFilters,type CatalogueFuelFilter,type SortOrder,type SellerFilter} from './catalogue.ts';
import {resolveSmartFilters} from './smart-search.ts';

export const MAX_SAVED_SEARCHES = 12;
const fuels = ['all', 'electric', 'hybrid'] as const;
const sorts = ['portal', 'price-asc', 'price-desc', 'year-desc', 'mileage-asc', 'range-desc', 'battery-desc', 'title'] as const;
export interface SavedSearch extends AdvancedSearchFilters {
  query: string;
  fuel: CatalogueFuelFilter;
  brand: string;
  maxPrice: number | null;
  seller?: SellerFilter;
  sort: SortOrder;
}

export function sanitizeSearch(value: unknown, allowEmpty = false): SavedSearch | null {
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
  const advanced:AdvancedSearchFilters={};
  for(const key of ['model','fuelDetail','location'] as const){
    const raw=r[key];if(raw===undefined)continue;
    if(typeof raw!=='string')return null;
    const value=raw.trim().replace(/\s+/g,' ');
    if(value.length>(key==='model'?200:100)||/[\u0000-\u001f\u007f<>]/.test(value))return null;
    if(value)advanced[key]=value;
  }
  const limits=[['minPrice',0,9_999_999,false],['minYear',1886,2100,true],['maxYear',1886,2100,true],
    ['maxMileage',0,10_000_000,true],['minRange',0,2000,true],['minBattery',0,1000,false]] as const;
  for(const [key,min,max,integer] of limits){
    const value=r[key];if(value===undefined||value===null)continue;
    if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max||integer&&!Number.isSafeInteger(value))return null;
    advanced[key]=value;
  }
  if(r.technical!==undefined&&!isTechnicalFilter(r.technical))return null;
  if(r.technical&&r.technical!=='all')advanced.technical=r.technical as AdvancedSearchFilters['technical'];
  if (!allowEmpty&&!query && r.fuel === 'all' && brand === 'all' && maxPrice === null&&seller==='all'&&!Object.keys(advanced).length) return null;
  return { query, fuel: r.fuel as CatalogueFuelFilter, brand, maxPrice: maxPrice as number | null, ...(seller!=='all'?{seller}:{}), sort: r.sort as SortOrder,...advanced };
}

export function savedSearchKey(search: SavedSearch): string {
  const fold = (v: string) => v.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  return JSON.stringify([fold(search.query), search.fuel, fold(search.brand), search.maxPrice, search.sort,search.seller??'all',
    fold(search.model??''),search.minPrice??null,search.minYear??null,search.maxYear??null,search.maxMileage??null,
    fold(search.fuelDetail??''),fold(search.location??''),search.minRange??null,search.minBattery??null,search.technical??'all']);
}

/** An empty intersection remains a valid catalogue filter, but cannot be saved
 * to the shared account. Apply the same effective limits as smart search so a
 * budget/year written in the query is checked as well as the visible fields.
 */
export function savedSearchIntervalError(search: SavedSearch): string | null {
  const clean = sanitizeSearch(search, true);
  if (!clean) return null;
  const resolved = resolveSmartFilters(clean);
  if (!resolved) return null;
  if (resolved.minPrice != null && resolved.maxPrice != null && resolved.minPrice > Number(resolved.maxPrice)) {
    return 'O preço mínimo não pode ser superior ao preço máximo. Confirma também o orçamento escrito na pesquisa.';
  }
  if (resolved.minYear != null && resolved.maxYear != null && resolved.minYear > resolved.maxYear) {
    return 'O ano inicial não pode ser posterior ao ano final. Confirma também o ano escrito na pesquisa.';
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
    if (result.length === MAX_SAVED_SEARCHES) break;
  }
  return result;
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
  ].filter(Boolean).join(' · ');
}

export type SaveSearchResult = 'saved' | 'duplicate' | 'limit' | 'invalid' | 'invalid-range';
export function addSavedSearch(current: readonly SavedSearch[], value: unknown): { result: SaveSearchResult; items: SavedSearch[] } {
  const items = cleanSavedSearches(current);
  const search = sanitizeSearch(value);
  if (!search) return { result: 'invalid', items };
  if (savedSearchIntervalError(search)) return { result: 'invalid-range', items };
  const key = savedSearchKey(search);
  if (items.some(item => savedSearchKey(item) === key)) return { result: 'duplicate', items };
  if (items.length >= MAX_SAVED_SEARCHES) return { result: 'limit', items };
  return { result: 'saved', items: [search, ...items] };
}
