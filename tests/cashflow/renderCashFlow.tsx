// Renders the signed-in cash flow area (and Home at /) at a path, with a fake auth client and
// an in-memory repository. Returns the fake so tests can inspect "the database".
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import type { Session } from '@supabase/supabase-js';
import { AuthProvider, type AuthClient } from '../../src/app/cashflow/auth/AuthProvider';
import { CashFlowRoutes } from '../../src/app/cashflow/CashFlowApp';
import { HomeDashboard } from '../../src/app/cashflow/home/HomeDashboard';
import { RepositoryProvider } from '../../src/app/cashflow/data/RepositoryProvider';
import { AccountBar } from '../../src/app/cashflow/shell/AccountBar';
import { fakeRepository, type FakeData } from './fakeRepository';

export function signedIn(): AuthClient {
  const session = { user: { id: 'u1', email: 'adviser@example.com' } } as unknown as Session;
  return {
    getSession: async () => ({ data: { session }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signInWithOtp: async () => ({ data: {}, error: null }),
    signOut: async () => ({ error: null }),
  } as unknown as AuthClient;
}

function CurrentPath() {
  const location = useLocation();
  return (
    <>
      <div data-testid="path">{location.pathname}</div>
      <div data-testid="search">{location.search}</div>
    </>
  );
}

export function renderCashFlow(path: string, data: FakeData | ReturnType<typeof fakeRepository> = {}) {
  const fake = 'repository' in data ? data : fakeRepository(data);
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider auth={signedIn()}>
        <RepositoryProvider repository={fake.repository}>
          <AccountBar />
          <Routes>
            <Route path="/cash-flow/*" element={<CashFlowRoutes />} />
            <Route path="/" element={<HomeDashboard />} />
          </Routes>
          <CurrentPath />
        </RepositoryProvider>
      </AuthProvider>
    </MemoryRouter>,
  );
  return fake;
}

export const currentPath = () => screen.getByTestId('path').textContent;
/** The query string, e.g. "?money=real". */
export const currentSearch = () => screen.getByTestId('search').textContent;

/** Opens the top bar's account menu (signed in), where the email, Adviser settings and Sign out are. */
export async function openAccountMenu() {
  fireEvent.click(await screen.findByRole('button', { name: 'Account' }));
  return screen.findByRole('menu', { name: 'Account' });
}
