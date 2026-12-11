import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Snapshot } from './catalogue';
import type { SavedSearch } from './saved-searches';
import { initialAlerts, observeStock, restoreAlerts, type AlertState, type FavoriteAlertType } from './stock-alerts';
import { countSearchUnread, readSearchAlert, searchAlertStatus, toggleSearchAlert, type SearchAlertResult } from './search-alerts';

const KEY = 'autovalor.native.stock-alerts.v2';
const LEGACY_KEY = 'autovalor.native.stock-alerts.v1';
let writes: Promise<void> = Promise.resolve();

export function useStockAlerts(snapshot: Snapshot | null, favorites: readonly string[], searches: readonly SavedSearch[]) {
  const [state, setState] = useState<AlertState>(initialAlerts);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  const [migrationMessage, setMigrationMessage] = useState<string | null>(null);
  const current = useRef(state);
  const writable = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    let cancelled = false;
    mounted.current = true;
    // Keep the previous version intact. A corrupt new record must never fall
    // back to old data and overwrite newer preferences with an older snapshot.
    void writes.then(async () => {
      const current = await AsyncStorage.getItem(KEY);
      return current === null ? AsyncStorage.getItem(LEGACY_KEY) : current;
    }).then(raw => {
      if (cancelled) return;
      current.current = restoreAlerts(raw);
      setState(current.current);
      writable.current = true;
    }).catch(() => { if (!cancelled) setError(true); })
      .finally(() => { if (!cancelled) setReady(true); });
    return () => { cancelled = true; mounted.current = false; };
  }, []);
  const commit = useCallback((next: AlertState) => {
    if (current.current === next) return;
    current.current = next;
    setState(next);
    if (!writable.current) return;
    writes = writes.then(async () => {
      try {
        await AsyncStorage.setItem(KEY, JSON.stringify(next));
        if (mounted.current) setError(false);
      } catch { if (mounted.current) setError(true); }
    });
  }, []);
  useEffect(() => {
    if (ready && snapshot) {
      const previous = current.current;
      const next = observeStock(previous, snapshot, favorites, searches);
      if (previous.migration && !next.migration && searches.length) setMigrationMessage('Mantivemos as tuas preferências de avisos e o histórico anterior. Agora podes ativar ou desativar os avisos de cada pesquisa guardada.');
      commit(next);
    }
  }, [ready, snapshot, favorites, searches, commit]);
  const toggle = (kind: FavoriteAlertType) => {
    if (!ready) return;
    const old = current.current;
    commit({ ...old, enabled: { ...old.enabled, [kind]: !old.enabled[kind] } });
  };
  const markRead = () => {
    const old = current.current;
    const records = snapshot ? Object.fromEntries(Object.entries(old.searches).map(([key, value]) => [key, value.unread.length ? { ...value, unread: [] } : value])) : old.searches;
    if (old.events.some(e => e.unread) || snapshot && Object.values(old.searches).some(record => record.unread.length)) commit({ ...old, searches: records, events: old.events.map(e => ({ ...e, unread: false })) });
  };
  const toggleSearch = (search: SavedSearch): SearchAlertResult => {
    if (!ready || current.current.migration) return 'unavailable';
    const result = toggleSearchAlert(current.current.searches, search, snapshot);
    if (result.records !== current.current.searches) commit({ ...current.current, searches: result.records });
    return result.result;
  };
  const readSearch = (search: SavedSearch) => {
    if (!ready) return;
    const records = readSearchAlert(current.current.searches, search, snapshot);
    if (records !== current.current.searches) commit({ ...current.current, searches: records });
  };
  const searchStatus = (search: SavedSearch) => searchAlertStatus(state.searches, search, snapshot, ready && !state.migration);
  const searchUnreadCount = countSearchUnread(state.searches, searches, snapshot, ready && !state.migration);
  return { state, ready, error, toggle, markRead, searchStatus, toggleSearch, readSearch, searchUnreadCount, migrationMessage };
}
