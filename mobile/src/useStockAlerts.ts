import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Snapshot } from './catalogue';
import type { SavedSearch } from './saved-searches';
import { initialAlerts, observeStock, restoreAlerts, type AlertState, type AlertType } from './stock-alerts';

const KEY = 'autovalor.native.stock-alerts.v1';
let writes: Promise<void> = Promise.resolve();

export function useStockAlerts(snapshot: Snapshot | null, favorites: readonly string[], searches: readonly SavedSearch[]) {
  const [state, setState] = useState<AlertState>(initialAlerts);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  const current = useRef(state);
  const writable = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    let cancelled = false;
    mounted.current = true;
    void writes.then(() => AsyncStorage.getItem(KEY)).then(raw => {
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
    if (ready && snapshot) commit(observeStock(current.current, snapshot, favorites, searches));
  }, [ready, snapshot, favorites, searches, commit]);
  const toggle = (kind: AlertType) => {
    if (!ready) return;
    const old = current.current;
    commit({ ...old, enabled: { ...old.enabled, [kind]: !old.enabled[kind] } });
  };
  const markRead = () => {
    const old = current.current;
    if (old.events.some(e => e.unread)) commit({ ...old, events: old.events.map(e => ({ ...e, unread: false })) });
  };
  return { state, ready, error, toggle, markRead };
}
