import { formatPrice, isVehicleId, type Snapshot } from './catalogue.ts';
import { filterSmartVehicles } from './smart-search.ts';
import type { SavedSearch } from './saved-searches.ts';
import { refreshSearchAlerts, restoreSearchAlerts, type SearchAlerts } from './search-alerts.ts';

export const alertTypes = {
  arrival: 'Entradas nas pesquisas guardadas',
  price: 'Descidas de preço nos favoritos',
  unavailable: 'Favoritos que saíram do catálogo',
};
export type AlertType = keyof typeof alertTypes;
export const favoriteAlertTypes = { price: alertTypes.price, unavailable: alertTypes.unavailable };
export type FavoriteAlertType = keyof typeof favoriteAlertTypes;
type StockRow = { id: string; title: string; price: number };
export type StockAlert = { key: string; id: string; kind: AlertType; title: string; detail: string; date: string; unread: boolean };
export interface AlertState {
  version: 2;
  enabled: Record<AlertType, boolean>;
  baseline: { revision: string; date: string; rows: StockRow[]; schema?:string } | null;
  events: StockAlert[];
  searches: SearchAlerts;
  /** Present only until saved preferences and a complete catalogue are loaded. */
  migration?: { arrivalEnabled: boolean };
}
const HISTORY_LIMIT = 60;
export function initialAlerts(): AlertState {
  return { version: 2, enabled: { arrival: true, price: true, unavailable: true }, baseline: null, events: [], searches: {} };
}
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object';
const validDate = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value));
const shortText = (value: unknown, max: number): value is string => typeof value === 'string' && value.length > 0 && value.length <= max;

export function restoreAlerts(raw: string | null): AlertState {
  if (raw === null) return initialAlerts();
  if (raw.length > 8_000_000) throw new Error('invalid_alert_state');
  const data: unknown = JSON.parse(raw);
  if (!record(data) || data.version !== 1 && data.version !== 2 || !record(data.enabled)) throw new Error('invalid_alert_state');
  const { enabled, baseline, events } = data;
  if (!Object.keys(alertTypes).every(kind => typeof enabled[kind] === 'boolean') ||
      !Array.isArray(events) || events.length > HISTORY_LIMIT || !events.every(e => record(e) &&
        shortText(e.key, 180) && isVehicleId(e.id) && typeof e.kind === 'string' && Object.hasOwn(alertTypes, e.kind) &&
        shortText(e.title, 500) && shortText(e.detail, 300) && validDate(e.date) && typeof e.unread === 'boolean')) throw new Error('invalid_alert_state');
  if (baseline !== null && (!record(baseline) || typeof baseline.revision !== 'string' || !/^[a-f0-9]{64}$/.test(baseline.revision) ||
      !validDate(baseline.date) || !Array.isArray(baseline.rows) || baseline.rows.length > 2000 ||
      !baseline.rows.every(r => record(r) && isVehicleId(r.id) && shortText(r.title, 500) &&
        typeof r.price === 'number' && Number.isFinite(r.price) && r.price > 0))) throw new Error('invalid_alert_state');
  if (data.version === 1) return { ...data, version: 2, searches: {}, migration: { arrivalEnabled: enabled.arrival as boolean } } as unknown as AlertState;
  restoreSearchAlerts(data.searches);
  if (data.migration !== undefined && (!record(data.migration) || typeof data.migration.arrivalEnabled !== 'boolean')) throw new Error('invalid_alert_state');
  return data as unknown as AlertState;
}

/** Only called for complete, fresh network snapshots after preferences have loaded. */
export function observeStock(state: AlertState, stock: Snapshot, favorites: readonly string[], searches: readonly SavedSearch[]): AlertState {
  const previous = stock.schema&&state.baseline?.schema!==stock.schema?null:state.baseline;
  if (previous && stock.updatedAt < previous.date) return state;
  const searchesState = refreshSearchAlerts(state.searches, stock, searches, state.migration?.arrivalEnabled === true);
  const baseline = previous && previous.revision === stock.revision && previous.date === stock.updatedAt ? previous
    : { revision: stock.revision, date: stock.updatedAt, rows: stock.items.map(({ id, title, price }) => ({ id, title, price })),...(stock.schema?{schema:stock.schema}:{}) };
  const { migration, ...stableState } = state;
  if (!previous || previous.revision === stock.revision) {
    if (!migration && searchesState === state.searches && baseline === state.baseline) return state;
    return { ...stableState, baseline, searches: searchesState };
  }
  const prior = new Map(previous.rows.map(r => [r.id, r]));
  const available = new Set(stock.items.flatMap(r => [r.id,...r.aliases||[]]));
  const saved = new Set(favorites);
  const events: StockAlert[] = [];
  const known = new Set(state.events.map(e => e.key));
  function add(kind: AlertType, row: StockRow, detail: string) {
    const key = [stock.updatedAt, stock.revision, kind, row.id].join('/');
    if (state.enabled[kind] && !known.has(key)) events.push({ key, kind, id: row.id, title: row.title, detail, date: stock.updatedAt, unread: true });
  }
  // On the one-time migration, retain the old arrival behavior in its history.
  // New alerts are tracked per saved search, including existing cars that match
  // for the first time after a price or specification change.
  if (migration?.arrivalEnabled && searches.length) {
    const entries = stock.items.filter(r => !prior.has(r.id)&&!r.aliases?.some(id=>prior.has(id)));
    const matches = new Set(searches.flatMap(search => filterSmartVehicles(entries, search).map(r => r.id)));
    for (const row of entries) if (matches.has(row.id)) add('arrival', row, 'Nova entrada numa pesquisa guardada.');
  }
  for (const row of stock.items) {
    const old = prior.get(row.id)||row.aliases?.map(id=>prior.get(id)).find(Boolean);
    if ((saved.has(row.id)||row.aliases?.some(id=>saved.has(id))) && old && row.price < old.price) add('price', row, 'Baixou de ' + formatPrice(old.price) + ' para ' + formatPrice(row.price) + '.');
  }
  for (const row of previous.rows) if (saved.has(row.id) && !available.has(row.id)) add('unavailable', row, 'Já não consta do catálogo atualizado.');
  return { ...stableState, baseline, searches: searchesState, events: [...events, ...state.events].slice(0, HISTORY_LIMIT) };
}
