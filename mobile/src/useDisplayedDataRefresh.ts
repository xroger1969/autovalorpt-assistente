import { useCallback, useEffect, useRef, useState } from 'react';
import { refreshDisplayedData, type RefreshSource } from './refresh-displayed-data';

export function useDisplayedDataRefresh(catalogue: RefreshSource, linkedAccount?: RefreshSource) {
  const [isRefreshing, setIsRefreshing] = useState(false);
  const mounted = useRef(true);
  const pending = useRef<Promise<void> | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const refresh = useCallback((): Promise<void> => {
    if (!mounted.current) return Promise.resolve();
    if (pending.current) return pending.current;
    setIsRefreshing(true);
    const request = refreshDisplayedData(catalogue, linkedAccount).finally(() => {
      pending.current = null;
      if (mounted.current) setIsRefreshing(false);
    });
    pending.current = request;
    return request;
  }, [catalogue, linkedAccount]);

  return { refresh, isRefreshing };
}
