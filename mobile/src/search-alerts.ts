import { cleanVehicleIds, isVehicleId, type Snapshot, type Vehicle } from './catalogue.ts';
import { sharedQuery, sharedSearchUrl } from './cloud-guardados.ts';
import { filterSmartVehicles } from './smart-search.ts';
import type { SavedSearch } from './saved-searches.ts';

export const MAX_ACTIVE_SEARCH_ALERTS = 10;
const MAX_SEEN = 6000;
export type SearchAlert = { seen: string[]; unread: string[] };
// Only enabled searches have an entry, as on the public website.
export type SearchAlerts = Record<string, SearchAlert>;
export type SearchAlertResult = 'enabled' | 'disabled' | 'unavailable' | 'ineligible' | 'limit';

export function searchAlertKey(search: SavedSearch): string {
  if (search.favoritesOnly) return '';
  try { return sharedQuery(search); } catch { return ''; }
}
const references = (vehicle: Vehicle) => cleanVehicleIds([vehicle.id, ...(vehicle.aliases ?? [])], MAX_SEEN);
const sameIds = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, i) => id === b[i]);

export function restoreSearchAlerts(value: unknown): SearchAlerts {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length > 100) throw Error('invalid_search_alert_state');
  const entries = Object.entries(value);
  for (const [key, record] of entries) {
    sharedSearchUrl(key); // Validate the same public query contract as the account.
    if (!record || typeof record !== 'object' || Array.isArray(record) ||
      !Array.isArray(record.seen) || record.seen.length > MAX_SEEN || !record.seen.every(isVehicleId) ||
      !Array.isArray(record.unread) || record.unread.length > MAX_SEEN || !record.unread.every(isVehicleId)) throw Error('invalid_search_alert_state');
  }
  return value as SearchAlerts;
}

export function refreshSearchAlerts(current: SearchAlerts, snapshot: Snapshot, searches: readonly SavedSearch[], migrateEnabled = false): SearchAlerts {
  const unique = new Map<string, SavedSearch>();
  for (const search of searches) { const key = searchAlertKey(search); if (key) unique.set(key, search); }
  const next: SearchAlerts = {};
  for (const [key, search] of unique) {
    const previous = current[key];
    if (!previous && !migrateEnabled) continue;
    const matching = filterSmartVehicles(snapshot.items, search);
    if (!previous) {
      // Migration preserves the old opt-in and starts from confirmed stock.
      // Older pending events remain in the original stock-alert history.
      next[key] = { seen: cleanVehicleIds(matching.flatMap(references), MAX_SEEN), unread: [] };
      continue;
    }
    const seen = new Set(previous.seen), pending = new Set(previous.unread), unread: string[] = [];
    for (const vehicle of matching) {
      const ids = references(vehicle);
      if (ids.some(id => pending.has(id)) || !ids.some(id => seen.has(id))) unread.push(vehicle.id);
      for (const id of ids) seen.add(id);
    }
    // Same retention order as the website: retain the newest observations.
    const nextSeen = cleanVehicleIds([...seen].reverse(), MAX_SEEN).reverse();
    const nextUnread = cleanVehicleIds(unread, MAX_SEEN);
    next[key] = sameIds(previous.seen, nextSeen) && sameIds(previous.unread, nextUnread)
      ? previous : { seen: nextSeen, unread: nextUnread };
  }
  return Object.keys(current).length === Object.keys(next).length && Object.keys(next).every(key => next[key] === current[key]) ? current : next;
}

export function searchAlertStatus(records: SearchAlerts, search: SavedSearch, snapshot: Snapshot | null, initialized = true) {
  const key = searchAlertKey(search), current = key ? records[key] : undefined;
  const available = Boolean(snapshot && initialized);
  const pending = new Set(current?.unread ?? []);
  const ids = current && snapshot && available
    ? filterSmartVehicles(snapshot.items, search).filter(car => references(car).some(id => pending.has(id))).map(car => car.id) : [];
  return {
    eligible: Boolean(key), enabled: Boolean(current), available,
    canEnable: Boolean(key && available && (current || Object.keys(records).length < MAX_ACTIVE_SEARCH_ALERTS)),
    unread: ids.length, ids,
  };
}

export function toggleSearchAlert(records: SearchAlerts, search: SavedSearch, snapshot: Snapshot | null): { records: SearchAlerts; result: SearchAlertResult } {
  const key = searchAlertKey(search);
  if (!key) return { records, result: 'ineligible' };
  if (records[key]) {
    const next = { ...records }; delete next[key];
    return { records: next, result: 'disabled' };
  }
  if (!snapshot) return { records, result: 'unavailable' };
  if (Object.keys(records).length >= MAX_ACTIVE_SEARCH_ALERTS) return { records, result: 'limit' };
  const seen = cleanVehicleIds(filterSmartVehicles(snapshot.items, search).flatMap(references), MAX_SEEN);
  return { records: { ...records, [key]: { seen, unread: [] } }, result: 'enabled' };
}

export function readSearchAlert(records: SearchAlerts, search: SavedSearch, snapshot: Snapshot | null): SearchAlerts {
  if (!snapshot) return records;
  const key = searchAlertKey(search), current = records[key];
  return current?.unread.length ? { ...records, [key]: { ...current, unread: [] } } : records;
}

export function countSearchUnread(records: SearchAlerts, searches: readonly SavedSearch[], snapshot: Snapshot | null, initialized = true): number {
  const unique = new Map(searches.map(search => [searchAlertKey(search), search]));
  return [...unique.values()].reduce((sum, search) => sum + searchAlertStatus(records, search, snapshot, initialized).unread, 0);
}
