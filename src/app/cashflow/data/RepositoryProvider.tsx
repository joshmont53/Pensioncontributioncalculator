import { createContext, useContext, type ReactNode } from 'react';
import { createCashFlowRepository, type CashFlowRepository } from './repository';
import { useSignedInUserId } from '../auth/AuthProvider';
import { ViewPreferencesProvider } from './ViewPreferencesProvider';

// Screens get the repository from here rather than importing Supabase, so
// tests can pass an in-memory fake and never touch the network.

const DEFAULT = 'default' as const;
const RepositoryContext = createContext<CashFlowRepository | typeof DEFAULT | null>(null);

let defaultRepository: CashFlowRepository | null = null;

export function RepositoryProvider({ repository, children }: { repository?: CashFlowRepository; children: ReactNode }) {
  const userId = useSignedInUserId();
  return (
    <RepositoryContext.Provider value={repository ?? DEFAULT}>
      <ViewPreferencesProvider userId={userId} repository={() => repository ?? getDefaultRepository()}>{children}</ViewPreferencesProvider>
    </RepositoryContext.Provider>
  );
}

function getDefaultRepository(): CashFlowRepository {
  // Created on first use (only signed-in pages ask), so an unconfigured
  // Supabase never breaks the login page.
  defaultRepository ??= createCashFlowRepository();
  return defaultRepository;
}

export function useRepository(): CashFlowRepository {
  const value = useContext(RepositoryContext);
  if (value === null) throw new Error('useRepository must be used inside <RepositoryProvider>');
  if (value !== DEFAULT) return value;
  return getDefaultRepository();
}
