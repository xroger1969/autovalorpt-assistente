import { filterVehicles, fuelCategory, type CatalogueFuelFilter, type Vehicle, type VehicleFilters } from './catalogue.ts';

export interface SmartCriteria {
  query: string;
  fuel: CatalogueFuelFilter;
  maxPrice: number | null;
  maxMileage: number | null;
  minYear: number | null;
  recognized: boolean;
}

// Explicit expressions only. Unrecognised words remain normal catalogue search
// terms: no model guessing, external requests or paid AI.
export function parseSmartSearch(input: string): SmartCriteria {
  let query = input.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
  let maxPrice: number | null = null;
  let maxMileage: number | null = null;
  let minYear: number | null = null;
  let recognized = false;
  const amount = (raw: string, scale: string): number => {
    const compact = raw.replace(/\s/g, '');
    const number = /^\d{1,3}(?:[.,]\d{3})+$/.test(compact)
      ? Number(compact.replace(/[.,]/g, '')) : Number(compact.replace(',', '.'));
    return Math.round(number * (scale ? 1000 : 1));
  };
  const lower = (previous: number | null, next: number): number => previous === null ? next : Math.min(previous, next);
  // Parse kilometre and year constraints first, so they cannot become prices.
  query = query.replace(/\b(?:ate|menos de|no maximo|maximo)\s+(\d{1,3}(?:[.,\s]\d{3})+|\d+(?:[.,]\d{1,2})?)\s*(mil|k)?\s*(?:km\b|quilometros\b)/g,
    (match, raw: string, scale: string = '') => {
      const n = amount(raw, scale);
      if (!Number.isSafeInteger(n) || n < 0 || n > 3_000_000) return match;
      maxMileage = lower(maxMileage, n); recognized = true; return ' ';
    });
  query = query.replace(/\b(?:desde|a partir de|ano(?: a partir de)?|depois de)\s+((?:19|20)\d{2})\b/g,
    (match, raw: string) => {
      const n = Number(raw) + (match.startsWith('depois de') ? 1 : 0);
      if (n > new Date().getFullYear() + 1) return match;
      minYear = Math.max(minYear ?? 1900, n); recognized = true; return ' ';
    });
  query = query.replace(/\b(?:ate|menos de|no maximo|maximo|por menos de)\s+(\d{1,3}(?:[.,\s]\d{3})+|\d+(?:[.,]\d{1,2})?)\s*(mil\b|k\b)?\s*(euros?\b|€)?(?![\d.,])/g,
    (match, raw: string, scale: string = '', currency: string = '') => {
      const n = amount(raw, scale);
      if (!Number.isSafeInteger(n) || n < 1 || n > 9_999_999 || (!scale && !currency && n < 2100)) return match;
      maxPrice = lower(maxPrice, n); recognized = true; return ' ';
    });

  // Preserve ordinary queries verbatim unless an explicit constraint is found.
  // PHEV/HEV remain searchable text to distinguish hybrid subtypes.
  let electric = false;
  let hybrid = false;
  query = query.replace(/(?:100\s*%\s*)?\b(?:eletric[oa]s?|electric(?:[oa]s?)?|bev)\b/g, () => {
    electric = true; recognized = true; return ' ';
  }).replace(/\b(?:hibrid[oa]s?|hybrid[oa]s?)\b/g, () => {
    hybrid = true; recognized = true; return ' ';
  });
  const fuel: CatalogueFuelFilter = electric === hybrid ? 'all' : electric ? 'electric' : 'hybrid';
  // The published portal ignores these generic vehicle nouns even without a
  // budget or fuel expression. Preserve ordinary model text otherwise.
  const withoutGeneric = query.replace(/\b(?:carros?|automoveis|viaturas?)\b/g,' ').replace(/\s+/g,' ').trim();
  if (!recognized && withoutGeneric !== query) return {query:withoutGeneric,fuel,maxPrice,maxMileage,minYear,recognized:true};
  if (!recognized) return { query: input, fuel, maxPrice, maxMileage, minYear, recognized };
  query = query.replace(/(?:^|\s)(?:carros?|viaturas?|automoveis?|de|com|e|ou|por)(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
  return { query, fuel, maxPrice, maxMileage, minYear, recognized };
}

/** Use the same intersection for native filtering, saved queries and portal navigation.
 * Null denotes contradictory fuel constraints, never an unfiltered query.
 */
export function resolveSmartFilters(filters: VehicleFilters = {}): VehicleFilters | null {
  const criteria = parseSmartSearch(filters.query ?? '');
  const explicitFuel = filters.fuel ?? 'all';
  if (criteria.fuel !== 'all' && explicitFuel !== 'all' && explicitFuel !== criteria.fuel) return null;
  const fuel = explicitFuel === 'all' ? criteria.fuel : explicitFuel;
  const explicitPrice = filters.maxPrice == null || filters.maxPrice === '' ? null : Number(filters.maxPrice);
  const maxPrice = criteria.maxPrice === null ? explicitPrice
    : explicitPrice === null || !Number.isFinite(explicitPrice) ? criteria.maxPrice : Math.min(criteria.maxPrice, explicitPrice);
  const maxMileage = criteria.maxMileage === null ? filters.maxMileage ?? null
    : filters.maxMileage == null ? criteria.maxMileage : Math.min(criteria.maxMileage,filters.maxMileage);
  const minYear = criteria.minYear === null ? filters.minYear ?? null
    : filters.minYear == null ? criteria.minYear : Math.max(criteria.minYear,filters.minYear);
  return {...filters,query:criteria.query,fuel,maxPrice,maxMileage,minYear};
}

/** Compose extra criteria around the existing, tested filter and electric-first order. */
export function filterSmartVehicles(items: readonly Vehicle[], filters: VehicleFilters = {}): Vehicle[] {
  const resolved=resolveSmartFilters(filters);
  return resolved===null?[]:filterVehicles(items,resolved);
}

export function smartCriteriaLabel(criteria: SmartCriteria, priceLabel: (value: number) => string): string {
  const parts: string[] = [];
  if (criteria.fuel !== 'all') parts.push(criteria.fuel === 'electric' ? '100% elétricos' : 'Híbridos');
  if (criteria.maxPrice !== null) parts.push('Até ' + priceLabel(criteria.maxPrice));
  if (criteria.maxMileage !== null) parts.push('Até ' + criteria.maxMileage.toLocaleString('pt-PT') + ' km');
  if (criteria.minYear !== null) parts.push('Desde ' + criteria.minYear);
  return parts.join(' · ');
}

export function technicalRequestUrl(vehicle: Vehicle, number: string): string {
  if(vehicle.seller){if(!vehicle.whatsapp)return vehicle.url;const recipient=new URL(vehicle.whatsapp).pathname.slice(1);if(!/^[1-9]\d{7,14}$/.test(recipient))return vehicle.url;number=recipient;}
  const category = fuelCategory(vehicle.fuel);
  const fields = category === 'electric'
    ? 'capacidade da bateria, autonomia WLTP, potência de carregamento e estado de saúde da bateria (SOH)'
    : 'capacidade da bateria, tipo de sistema híbrido e, se aplicável, autonomia elétrica WLTP, carregamento e estado de saúde da bateria (SOH)';
  return 'https://wa.me/' + number + '?text=' + encodeURIComponent('Olá, gostaria de confirmar os dados técnicos desta viatura: ' +
    vehicle.title + '. Podem indicar-me ' + fields + ' e a fonte desses dados?\n' + vehicle.url);
}
