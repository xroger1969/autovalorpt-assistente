import { filterVehicles, fuelCategory, type CatalogueFuelFilter, type Vehicle, type VehicleFilters } from './catalogue.ts';

export interface SmartCriteria {
  query: string;
  fuel: CatalogueFuelFilter;
  maxPrice: number | null;
  maxMileage: number | null;
  minYear: number | null;
  recognized: boolean;
}

// Keep this parser aligned with splitQuery in the published portal and
// site-web/lib/pesquisa-partilhada.mjs. Text is not rewritten into fuel/year
// filters: the same query must have the same meaning on every surface.
export function parseSmartSearch(input: string): SmartCriteria {
  const normalized = input.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase('pt-PT');
  let maxPrice: number | null = null;
  let maxMileage: number | null = null;
  const query = normalized.slice(0,200).replace(/\bate\s+(\d{1,3}(?:[ .]\d{3})+|\d+)(?:,(\d+))?(?:\s*(mil|k)\b)?(?:\s*(quilometros?\b|km\b|euros?\b|€))?/giu,
    (whole: string, integer: string, decimal: string | undefined, multiplier: string | undefined, unit: string | undefined, offset: number, full: string) => {
      const after = full.slice(offset + whole.length);
      if (/^[\d.,]|^\s*(?:kwh|kw|anos|meses)\b/iu.test(after)) return whole;
      let value = Number(integer.replace(/[ .]/g, '') + (decimal ? '.' + decimal : ''));
      if (multiplier) value *= 1000;
      if (!Number.isFinite(value) || value < 0) return whole;
      if (unit && /^(?:km|quilometros?)$/i.test(unit)) maxMileage = Math.min(maxMileage ?? Infinity, value);
      else if (value > 0) maxPrice = Math.min(maxPrice ?? Infinity, value);
      else return whole;
      return ' ';
    }).replace(/\bele[c]?tric[oa]s?\b/g, 'eletrico').replace(/\bhibrid[oa]s?\b/g, 'hibrido')
    .replace(/\b(?:carros?|automoveis|viaturas?)\b/g, ' ').replace(/\s+/g, ' ').trim();
  return { query, fuel: 'all', maxPrice, maxMileage, minYear: null,
    recognized: maxPrice !== null || maxMileage !== null || query !== normalized };
}

/** Intersect only the price/km expressions supported by the portal. Fuel words
 * remain searchable text, including a query that yields no result with a filter.
 * The nullable return type is retained for existing callers; no fuel conflict
 * rewrites or rejects a query accepted by the canonical server contract.
 */
export function resolveSmartFilters(filters: VehicleFilters = {}): VehicleFilters | null {
  const criteria = parseSmartSearch(filters.query ?? '');
  const explicitPrice = filters.maxPrice == null || filters.maxPrice === '' ? null : Number(filters.maxPrice);
  const maxPrice = criteria.maxPrice === null ? explicitPrice
    : explicitPrice === null || !Number.isFinite(explicitPrice) ? criteria.maxPrice : Math.min(criteria.maxPrice, explicitPrice);
  const maxMileage = criteria.maxMileage === null ? filters.maxMileage ?? null
    : filters.maxMileage == null ? criteria.maxMileage : Math.min(criteria.maxMileage,filters.maxMileage);
  return {...filters,query:criteria.query,fuel:filters.fuel ?? 'all',maxPrice,maxMileage};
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
