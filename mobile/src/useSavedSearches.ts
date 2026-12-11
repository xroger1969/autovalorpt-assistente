import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { addSavedSearch, cleanSavedSearches, savedSearchKey, serializeSavedSearches, MAX_SAVED_SEARCH_STORAGE_CHARS, type SavedSearch, type SaveSearchResult } from './saved-searches';

const KEY = 'autovalor.native.saved-searches.v1';
let writes: Promise<unknown> = Promise.resolve();
async function read(): Promise<{ items: SavedSearch[]; writable: boolean }> {
  try {
    await writes;
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return { items: [], writable: true };
    if (raw.length > MAX_SAVED_SEARCH_STORAGE_CHARS) return { items: [], writable: false };
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || !('version' in value) ||
        value.version !== 1 || !('items' in value) || !Array.isArray(value.items)) {
      return { items: [], writable: false };
    }
    return { items: cleanSavedSearches(value.items), writable: true };
  } catch { return { items: [], writable: false }; }
}

function persist(items: SavedSearch[]): Promise<boolean> {
  const serialized = serializeSavedSearches(items);
  if (serialized === null) return Promise.resolve(false);
  const result = writes.then(async () => {
    try { await AsyncStorage.setItem(KEY, serialized); return true; }
    catch { return false; }
  });
  writes = result;
  return result;
}

export function useSavedSearches() {
  const [items, setItems] = useState<SavedSearch[]>([]);
  const [isReady, setIsReady] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const current = useRef<SavedSearch[]>([]);
  const ready = useRef(false);
  const writable = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    let cancelled = false;
    mounted.current = true;
    void read().then(result => {
      if (cancelled) return;
      current.current = result.items; writable.current = result.writable;
      ready.current = true; setItems(result.items); setIsReady(true);
      if (!result.writable) setStorageError('Não foi possível ler as pesquisas guardadas. As alterações ficam nesta sessão.');
    });
    return () => { cancelled = true; mounted.current = false; ready.current = false; };
  }, []);
  const update = useCallback((next: SavedSearch[]) => {
    current.current = next;
    setItems(next);
    if (writable.current) void persist(next).then(saved => {
      if (mounted.current) setStorageError(saved ? null : 'Não foi possível guardar as pesquisas. As alterações ficam nesta sessão.');
    });
  }, []);
  const save = useCallback((search: SavedSearch): SaveSearchResult => {
    if (!ready.current) return 'invalid';
    const result = addSavedSearch(current.current, search);
    if (result.result === 'saved') update(result.items);
    return result.result;
  }, [update]);
  const remove = useCallback((search: SavedSearch) => {
    if (!ready.current) return;
    const key = savedSearchKey(search);
    update(current.current.filter(item => savedSearchKey(item) !== key));
  }, [update]);
  return { items, isReady, storageError, save, remove };
}
