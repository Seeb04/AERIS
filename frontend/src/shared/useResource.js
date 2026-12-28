import { useCallback, useEffect, useRef, useState } from 'react';

const REFRESH_THROTTLE_MS = 5000;

export function useResource(fetcher, deps = []) {
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const requestId = useRef(0);
  const lastLoadAt = useRef(0);
  const hasData = useRef(false);

  const [state, setState] = useState({ status: 'loading', data: null, error: null });

  const reload = useCallback(async () => {
    const id = requestId.current + 1;
    requestId.current = id;
    setState((current) => ({ ...current, status: 'loading', error: null }));
    try {
      const data = await fetcherRef.current();
      if (id !== requestId.current) {
        return;
      }
      lastLoadAt.current = Date.now();
      hasData.current = true;
      setState({ status: 'ready', data, error: null });
    } catch (error) {
      if (id !== requestId.current) {
        return;
      }
      hasData.current = false;
      setState({ status: 'error', data: null, error });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  // Background refresh: keeps the current data on screen and ignores failures.
  const refreshSilently = useCallback(async () => {
    const id = requestId.current + 1;
    requestId.current = id;
    try {
      const data = await fetcherRef.current();
      if (id !== requestId.current) {
        return;
      }
      lastLoadAt.current = Date.now();
      hasData.current = true;
      setState({ status: 'ready', data, error: null });
    } catch {
      // Keep the data already displayed when a background refresh fails.
    }
  }, []);

  useEffect(() => {
    hasData.current = false;
    reload();
    return () => {
      requestId.current += 1;
    };
  }, [reload]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return undefined;
    }
    const maybeRefresh = () => {
      if (document.visibilityState === 'hidden' || !hasData.current) {
        return;
      }
      if (Date.now() - lastLoadAt.current < REFRESH_THROTTLE_MS) {
        return;
      }
      refreshSilently();
    };
    window.addEventListener('focus', maybeRefresh);
    document.addEventListener('visibilitychange', maybeRefresh);
    return () => {
      window.removeEventListener('focus', maybeRefresh);
      document.removeEventListener('visibilitychange', maybeRefresh);
    };
  }, [refreshSilently]);

  return { ...state, reload };
}
