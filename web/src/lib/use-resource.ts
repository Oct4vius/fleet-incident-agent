import { useCallback, useEffect, useRef, useState } from "react";

export interface Resource<T> {
  data: T | null;
  error: string | null;
  reload: () => void;
}

/**
 * Load data and keep it fresh. `pollMs` decides, from the latest data, how long to wait before the
 * next load (null stops polling), so a page polls fast while a run is going and stops when it ends.
 */
export function useResource<T>(load: () => Promise<T>, key: string, pollMs?: (data: T) => number | null): Resource<T> {
  const [state, setState] = useState<{ key: string; data: T | null; error: string | null }>({ key, data: null, error: null });
  const [tick, setTick] = useState(0);
  const loadRef = useRef(load);
  const pollRef = useRef(pollMs);
  useEffect(() => {
    loadRef.current = load;
    pollRef.current = pollMs;
  });

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = async () => {
      try {
        const data = await loadRef.current();
        if (cancelled) return;
        setState({ key, data, error: null });
        const wait = pollRef.current?.(data) ?? null;
        if (wait !== null) timer = setTimeout(() => void run(), wait);
      } catch (err) {
        if (!cancelled) setState((s) => ({ ...s, key, error: err instanceof Error ? err.message : String(err) }));
      }
    };
    void run();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  // Data from a previous key is stale: hide it instead of showing the wrong item.
  return state.key === key ? { data: state.data, error: state.error, reload } : { data: null, error: null, reload };
}
