import { cleanVehicleIds, findVehicle, type Vehicle } from './catalogue.ts';

export function favoriteSummary(ids: readonly string[], items: readonly Vehicle[], confirmed: boolean) {
  const available = new Set<string>();
  const missing: string[] = [];
  for (const id of cleanVehicleIds(ids)) {
    const vehicle = findVehicle(items, id);
    if (vehicle) available.add(vehicle.id);
    else missing.push(id);
  }
  return {
    total: available.size + missing.length,
    available: available.size,
    missing: confirmed ? missing.length : null,
    // Never offer removal based on an offline, stale or incomplete catalogue.
    missingIds: confirmed ? missing : [],
  };
}

export function accountFavoriteRows(ids: readonly string[], items: readonly Vehicle[], confirmed: boolean) {
  return cleanVehicleIds(ids).map(id => {
    const vehicle = findVehicle(items, id);
    return {
      id,
      vehicle,
      title: vehicle?.title || 'Viatura ' + id,
      status: !confirmed ? 'unconfirmed' as const : vehicle ? 'available' as const : 'missing' as const,
    };
  });
}

export function removeFavoriteIds(current: readonly string[], removed: readonly string[]): string[] {
  const chosen = new Set(removed);
  return current.filter(id => !chosen.has(id));
}
