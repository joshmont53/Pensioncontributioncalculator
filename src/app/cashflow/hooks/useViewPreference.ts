import { useCallback, useEffect, useSyncExternalStore } from 'react';
import type { ViewMode } from '@calc/core';
import { useViewPreferenceStore } from '../data/ViewPreferencesProvider';

/**
 * The view (cards, table or visual) the adviser last chose on this tab
 * (FAT-184), and a setter that remembers a new choice. Shows `fallback`
 * until the saved views load, if loading fails, and when the saved view is
 * one this tab doesn't offer.
 */
export function useViewPreference(viewKey: string, views: ViewMode[], fallback: ViewMode): [ViewMode, (v: ViewMode) => void] {
  const store = useViewPreferenceStore();
  useEffect(() => store.load(), [store]);
  useSyncExternalStore(store.subscribe, store.snapshot);
  const saved = store.get(viewKey);
  const view = saved && views.includes(saved) ? saved : fallback;
  const setView = useCallback((v: ViewMode) => store.set(viewKey, v), [store, viewKey]);
  return [view, setView];
}
