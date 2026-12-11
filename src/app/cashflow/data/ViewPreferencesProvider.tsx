import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { ViewMode } from '@calc/core';
import type { CashFlowRepository } from './repository';

/**
 * The views each adviser chose on each tab (FAT-184), shared by every tab on
 * the page. Loaded once, when the first tab asks; a choice updates here at
 * once and is then saved. Failures are ignored: a lost choice only means the
 * tab opens in its default view next time, and shouldn't stop the page.
 */
export class ViewPreferenceStore {
  private views = new Map<string, ViewMode>();
  private chosen = new Set<string>(); // keys chosen this visit: the load mustn't overwrite them
  private listeners = new Set<() => void>();
  private loading: Promise<void> | null = null;
  private unsent = new Map<string, ViewMode>(); // the latest choice per key, waiting for the save before it
  private sending = new Set<string>();
  private version = 0;

  constructor(private readonly repository: () => CashFlowRepository) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  /** Changes whenever any view does, for useSyncExternalStore. */
  snapshot = () => this.version;

  get(viewKey: string): ViewMode | undefined {
    return this.views.get(viewKey);
  }

  load(): void {
    this.loading ??= this.repository().viewPreferences.list().then(
      (saved) => {
        for (const p of saved) if (!this.chosen.has(p.viewKey)) this.views.set(p.viewKey, p.view);
        this.changed();
      },
      () => {},
    );
  }

  set(viewKey: string, view: ViewMode): void {
    this.chosen.add(viewKey);
    this.views.set(viewKey, view);
    this.changed();
    this.unsent.set(viewKey, view);
    if (!this.sending.has(viewKey)) this.send(viewKey);
  }

  /** One save at a time per key, so quick choices land in order and the last one wins. */
  private send(viewKey: string) {
    const view = this.unsent.get(viewKey)!;
    this.unsent.delete(viewKey);
    this.sending.add(viewKey);
    this.repository().viewPreferences.set(viewKey, view).catch(() => {}).finally(() => {
      this.sending.delete(viewKey);
      if (this.unsent.has(viewKey)) this.send(viewKey);
    });
  }

  private changed() {
    this.version += 1;
    for (const l of this.listeners) l();
  }
}

const Context = createContext<ViewPreferenceStore | null>(null);

/**
 * Mounted by RepositoryProvider; `repository` is a getter so the default
 * repository is still made on first use. A new store for each signed-in
 * adviser, so another adviser signing in never sees the last one's views.
 */
export function ViewPreferencesProvider({ userId, repository, children }: { userId: string | null; repository: () => CashFlowRepository; children: ReactNode }) {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- one store per adviser
  const store = useMemo(() => new ViewPreferenceStore(repository), [userId]);
  return <Context.Provider value={store}>{children}</Context.Provider>;
}

export function useViewPreferenceStore(): ViewPreferenceStore {
  const store = useContext(Context);
  if (!store) throw new Error('useViewPreference must be used inside <RepositoryProvider>');
  return store;
}
