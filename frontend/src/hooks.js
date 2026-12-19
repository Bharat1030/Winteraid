import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';

export function useApi(path, { auth = false, refreshMs = 0, enabled = true } = {}) {
  const [state, setState] = useState({ json: null, loading: enabled, error: null });
  const seq = useRef(0);

  const load = useCallback(async (silent = false) => {
    if (!enabled) return;
    const id = ++seq.current;
    if (!silent) setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const json = await api.get(path, { auth });
      if (id === seq.current) setState({ json, loading: false, error: null });
    } catch (error) {
      if (id === seq.current) setState((s) => ({ ...s, loading: false, error }));
    }
  }, [path, auth, enabled]);

  useEffect(() => {
    load();
    if (!refreshMs) return undefined;
    const timer = setInterval(() => load(true), refreshMs);
    return () => clearInterval(timer);
  }, [load, refreshMs]);

  useEffect(() => () => { seq.current += 1; }, []); // ignore results after unmount

  return {
    data: state.json?.data ?? null,
    meta: state.json,
    loading: state.loading,
    error: state.error,
    reload: () => load(true),
  };
}

// Public name lookup so pickup cards can show place names (no private data involved).
export function useNameMaps() {
  const points = useApi('/collection-points');
  const requests = useApi('/shelter-requests');
  return {
    p: Object.fromEntries((points.data || []).map((x) => [x.pointId, x])),
    r: Object.fromEntries((requests.data || []).map((x) => [x.requestId, x])),
  };
}