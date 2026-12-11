import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  cleanVehicleIds, MAX_COMPARISON_VEHICLES, normalizeInventory, normalizeTimestamp, toggleComparisonIds,
  type Snapshot,
} from './catalogue';
import { removeFavoriteIds } from './favorite-management';

const SNAPSHOT_KEY = 'eletrigo.native.marketplace.snapshot.v1';
// Legacy dealer-only catalogues must never masquerade as the full moderated marketplace.
const LEGACY_SNAPSHOT_KEYS: string[] = [];
const PREFERENCES_KEY = 'autovalor.native.catalogue.preferences.v1';
const MAX_CACHE_BYTES = 4 * 1024 * 1024;

export interface CachedCatalogue {
  snapshot: Snapshot;
  lastChecked: string;
}

interface Preferences {
  favorites: string[];
  comparisonIds: string[];
}

// AsyncStorage writes can finish in a different order from the user's taps.
// Serial queues ensure the newest selected state is the last durable state.
let snapshotWrites: Promise<unknown> = Promise.resolve();
let preferenceWrites: Promise<unknown> = Promise.resolve();

export async function readCachedCatalogue(): Promise<CachedCatalogue | null> {
  await snapshotWrites;
  for (const key of [SNAPSHOT_KEY, ...LEGACY_SNAPSHOT_KEYS]) {
    try {
      const value = await AsyncStorage.getItem(key);
      if (!value || value.length > MAX_CACHE_BYTES) continue;
      const parsed: unknown = JSON.parse(value);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
      const record = parsed as Record<string, unknown>;
      if (record.version !== 1 || !record.snapshot || typeof record.snapshot !== 'object' || Array.isArray(record.snapshot)) continue;
      const saved = record.snapshot as Record<string, unknown>;
      // Older/malformed persisted subsets must never be revived as complete stock.
      if(saved.partial)continue;
      const snapshot = normalizeInventory({
        ok: true, schema:saved.schema, sourceUpdatedAt:saved.sourceUpdatedAt, updatedAt: saved.updatedAt, revision: saved.revision,
        total: Array.isArray(saved.items) ? saved.items.length : -1, items: saved.items,
      });
      if(snapshot.schema!=='eletrigo-marketplace-v1')continue;
      return { snapshot, lastChecked: normalizeTimestamp(record.lastChecked) };
    } catch { /* Try the previous app version's saved catalogue. */ }
  }
  return null;
}

export function saveCachedCatalogue(snapshot: Snapshot, lastChecked: string): Promise<boolean> {
  // Partial observations are session-only, even if a caller bypasses the refresh hook.
  if(snapshot.partial)return Promise.resolve(false);
  let value: string;
  try {
    const clean = normalizeInventory({ ok: true, total: snapshot.items.length, ...snapshot });
    if(clean.schema!=='eletrigo-marketplace-v1')return Promise.resolve(false);
    value = JSON.stringify({ version: 1, snapshot: clean, lastChecked: normalizeTimestamp(lastChecked) });
    if (value.length > MAX_CACHE_BYTES) return Promise.resolve(false);
  } catch {
    return Promise.resolve(false);
  }
  const write = snapshotWrites.then(async () => {
    try { await AsyncStorage.setItem(SNAPSHOT_KEY, value); return true; }
    catch { return false; }
  });
  snapshotWrites = write;
  return write;
}

async function readPreferences(): Promise<{ value: Preferences; writable: boolean }> {
  const empty: Preferences = { favorites: [], comparisonIds: [] };
  try {
    await preferenceWrites;
    const raw = await AsyncStorage.getItem(PREFERENCES_KEY);
    if (!raw) return { value: empty, writable: true };
    if (raw.length > 100_000) return { value: empty, writable: false };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { value: empty, writable: false };
    const record = parsed as Record<string, unknown>;
    if (record.version !== 1 || !Array.isArray(record.favorites) || !Array.isArray(record.comparisonIds)) {
      return { value: empty, writable: false };
    }
    return {
      value: {
        favorites: cleanVehicleIds(record.favorites),
        comparisonIds: cleanVehicleIds(record.comparisonIds, MAX_COMPARISON_VEHICLES),
      }, writable: true,
    };
  } catch {
    // In-memory use is still possible, but never overwrite data we could not read.
    return { value: empty, writable: false };
  }
}

function savePreferences(preferences: Preferences): Promise<boolean> {
  const value = JSON.stringify({
    version: 1, favorites: cleanVehicleIds(preferences.favorites),
    comparisonIds: cleanVehicleIds(preferences.comparisonIds, MAX_COMPARISON_VEHICLES),
  });
  const write = preferenceWrites.then(async () => {
    try { await AsyncStorage.setItem(PREFERENCES_KEY, value); return true; }
    catch { return false; }
  });
  preferenceWrites = write;
  return write;
}

export interface CataloguePreferences {
  favorites: string[];
  comparisonIds: string[];
  isReady: boolean;
  storageError: string | null;
  toggleFavorite: (id: string, aliases?:readonly string[]) => void;
  removeFavorites: (ids: readonly string[]) => void;
  /** Returns false if hydration is pending, the ID is invalid, or three are already selected. */
  toggleComparison: (id: string) => boolean;
  clearComparison: () => void;
}

/** Mount once above the catalogue screens and pass the resulting preferences down. */
export function usePreferences(): CataloguePreferences {
  const [preferences, setPreferences] = useState<Preferences>({ favorites: [], comparisonIds: [] });
  const [isReady, setIsReady] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const state = useRef(preferences);
  const ready = useRef(false);
  const writable = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    let cancelled = false;
    void readPreferences().then(result => {
      if (cancelled) return;
      state.current = result.value;
      ready.current = true;
      writable.current = result.writable;
      setPreferences(result.value);
      setIsReady(true);
      if (!result.writable) setStorageError('Não foi possível ler as preferências guardadas. As alterações ficam nesta sessão.');
    });
    return () => { cancelled = true; mounted.current = false; ready.current = false; };
  }, []);

  const update = useCallback((next: Preferences) => {
    state.current = next;
    setPreferences(next);
    // There is no default-state persistence effect: hydration never erases data.
    if (writable.current) void savePreferences(next).then(saved => {
      if (!mounted.current) return;
      setStorageError(saved ? null : 'Não foi possível guardar as preferências. As alterações ficam nesta sessão.');
    });
  }, []);

  const toggleFavorite = useCallback((id: string,aliases:readonly string[]=[]) => {
    if (!ready.current || !cleanVehicleIds([id]).length) return;
    const previous = state.current;
    const refs=new Set([id,...aliases]);
    const favorites = previous.favorites.some(value=>refs.has(value))
      ? previous.favorites.filter(value => !refs.has(value))
      : cleanVehicleIds([...previous.favorites, id]);
    update({ ...previous, favorites });
  }, [update]);

  const toggleComparison = useCallback((id: string): boolean => {
    if (!ready.current) return false;
    const previous = state.current;
    const comparisonIds = toggleComparisonIds(previous.comparisonIds, id);
    if (!comparisonIds) return false;
    update({ ...previous, comparisonIds });
    return true;
  }, [update]);

  const removeFavorites = useCallback((ids: readonly string[]) => {
    if (!ready.current || !ids.length) return;
    const previous = state.current;
    const favorites = removeFavoriteIds(previous.favorites, ids);
    if (favorites.length !== previous.favorites.length) update({ ...previous, favorites });
  }, [update]);

  const clearComparison = useCallback(() => {
    if (!ready.current || !state.current.comparisonIds.length) return;
    update({ ...state.current, comparisonIds: [] });
  }, [update]);

  return { ...preferences, isReady, storageError, toggleFavorite, removeFavorites, toggleComparison, clearComparison };
}
