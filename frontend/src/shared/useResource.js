import { useCallback, useEffect, useRef, useState } from 'react';

export function useResource(fetcher, deps = []) {
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const requestId = useRef(0);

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
      setState({ status: 'ready', data, error: null });
    } catch (error) {
      if (id !== requestId.current) {
        return;
      }
      setState({ status: 'error', data: null, error });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => {
    reload();
    return () => {
      requestId.current += 1;
    };
  }, [reload]);

  return { ...state, reload };
}
