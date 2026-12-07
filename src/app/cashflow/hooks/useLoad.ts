import { useCallback, useEffect, useState, type DependencyList } from 'react';
import { toRepositoryError, type RepositoryError } from '../data/errors';

export type LoadState<T> =
  | { status: 'loading' }
  | { status: 'error'; error: RepositoryError }
  | { status: 'ready'; data: T };

/**
 * Loads data for a screen. Re-runs when `deps` change or `reload()` is called.
 * While reloading, the previous data stays on screen (no flicker).
 */
export function useLoad<T>(load: () => Promise<T>, deps: DependencyList): LoadState<T> & { reload: () => void } {
  const [state, setState] = useState<LoadState<T>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setState((s) => (s.status === 'ready' ? s : { status: 'loading' }));
    load().then(
      (data) => live && setState({ status: 'ready', data }),
      (e: unknown) => live && setState({ status: 'error', error: toRepositoryError(e) }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, attempt]);

  const reload = useCallback(() => setAttempt((a) => a + 1), []);
  return { ...state, reload };
}
