import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { availableUpdate, fetchStoreRelease } from './app-store-update';

const DISMISS_KEY = 'eletrigo.app-store-update.dismissed.v1';
const RECHECK_MS = 30 * 60_000;
const RETRY_MS = 5 * 60_000;
const REQUEST_TIMEOUT_MS = 4_000;

export function useAppStoreUpdate(ready: boolean, installed: string | null) {
  const [version, setVersion] = useState<string | null>(null);
  const dismissedThisSession = useRef<string | null>(null);

  useEffect(() => {
    if (!ready || Platform.OS !== 'ios' || !installed) return;
    let active = true;
    let nextCheck = 0;
    let request: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const ios = String(Platform.Version);
    // This is independent of the catalogue and its startup/refresh lifecycle.
    const check = async () => {
      if (!active || request || Date.now() < nextCheck) return;
      const controller = new AbortController();
      request = controller;
      timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      const release = await fetchStoreRelease(controller.signal);
      clearTimeout(timer);
      timer = null;
      if (!active) return;

      nextCheck = Date.now() + (release ? RECHECK_MS : RETRY_MS);
      if (release) {
        const saved = await AsyncStorage.getItem(DISMISS_KEY).catch(() => null);
        if (active) {
          setVersion(availableUpdate(release, installed, ios, dismissedThisSession.current)
            ? availableUpdate(release, installed, ios, saved) : null);
        }
      } else {
        setVersion(null);
      }
      request = null;
    };
    void check();
    const foreground = AppState.addEventListener('change', state => {
      if (state === 'active') void check();
    });
    return () => {
      active = false;
      foreground.remove();
      if (timer !== null) clearTimeout(timer);
      request?.abort();
    };
  }, [ready, installed]);

  return {
    version,
    dismiss() {
      if (!version) return;
      dismissedThisSession.current = version;
      setVersion(null);
      void AsyncStorage.setItem(DISMISS_KEY, version).catch(() => {});
    },
  };
}
