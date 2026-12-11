import type { Vehicle } from './catalogue';

const fold = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').trim().toLocaleLowerCase('pt-PT');
const collator = new Intl.Collator('pt-PT', { numeric: true, sensitivity: 'base' });

export function modelsForBrand(items: readonly Pick<Vehicle, 'brand' | 'model'>[], brand = 'all'): string[] {
  const wanted = fold(brand);
  return [...new Set(items
    .filter(item => wanted === 'all' || fold(item.brand) === wanted)
    .map(item => item.model?.trim() ?? '').filter(Boolean))].sort(collator.compare);
}

// Used only for a deliberate brand change. Restoring a saved search sets its
// brand and model together, without discarding the user's saved criteria.
export function filtersAfterBrandChange<T extends { model?: string }>(filters: T, previous: string, next: string): T {
  return fold(previous) === fold(next) ? filters : { ...filters, model: '' };
}
