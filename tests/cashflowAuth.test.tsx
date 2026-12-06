// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import type { Session } from '@supabase/supabase-js';
import { AuthProvider, type AuthClient } from '../src/app/cashflow/auth/AuthProvider';
import { CashFlowRoutes } from '../src/app/cashflow/CashFlowApp';
import { safeNext } from '../src/app/cashflow/auth/safeNext';
import { RepositoryProvider } from '../src/app/cashflow/data/RepositoryProvider';
import { fakeRepository } from './cashflow/fakeRepository';
import { openAccountMenu } from './cashflow/renderCashFlow';
import { AccountBar } from '../src/app/cashflow/shell/AccountBar';

// FAT-39: the cash flow area is only reachable when signed in. Supabase is
// replaced with a fake auth client, so these tests never touch the network.

type Listener = (event: string, session: Session | null) => void;

function fakeSession(email = 'adviser@example.com'): Session {
  return { user: { id: 'u1', email } } as unknown as Session;
}

function fakeAuth(initial: Session | null | 'pending') {
  let listener: Listener = () => {};
  const auth = {
    getSession: vi.fn(() =>
      initial === 'pending' ? new Promise(() => {}) : Promise.resolve({ data: { session: initial }, error: null }),
    ),
    onAuthStateChange: vi.fn((cb: Listener) => {
      listener = cb;
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    }),
    signInWithOtp: vi.fn(async () => ({ data: {}, error: null as null | { message: string } })),
    signOut: vi.fn(async () => {
      listener('SIGNED_OUT', null);
      return { error: null };
    }),
  };
  return { auth, client: auth as unknown as AuthClient, emit: (s: Session | null) => listener('SIGNED_IN', s) };
}

function CurrentPath() {
  const { pathname } = useLocation();
  return <div data-testid="path">{pathname}</div>;
}

function renderAt(path: string | { pathname: string; search?: string; state?: unknown }, client: AuthClient | null) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider auth={client}>
        <RepositoryProvider repository={fakeRepository().repository}>
          <AccountBar />
          <Routes>
            <Route path="/cash-flow/*" element={<CashFlowRoutes />} />
          </Routes>
          <CurrentPath />
        </RepositoryProvider>
      </AuthProvider>
    </MemoryRouter>,
  );
}

const path = () => screen.getByTestId('path').textContent;

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('cash flow route guard', () => {
  it('sends a signed-out visitor to the login page', async () => {
    renderAt('/cash-flow', fakeAuth(null).client);
    expect(await screen.findByText('Email me a sign-in link')).toBeTruthy();
    expect(path()).toBe('/cash-flow/login');
  });

  it('shows the cash flow home page when signed in', async () => {
    renderAt('/cash-flow', fakeAuth(fakeSession()).client);
    expect(within(await openAccountMenu()).getByText('adviser@example.com')).toBeTruthy();
    expect(path()).toBe('/cash-flow');
  });

  it('shows neither page nor login form while the session is still loading', () => {
    renderAt('/cash-flow', fakeAuth('pending').client);
    expect(screen.getByText('Checking sign-in…')).toBeTruthy();
    expect(screen.queryByText('Email me a sign-in link')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Account' })).toBeNull();
  });

  it('redirects unknown cash flow paths to the cash flow home', async () => {
    renderAt('/cash-flow/nowhere', fakeAuth(fakeSession()).client);
    expect(await screen.findByRole('button', { name: 'Account' })).toBeTruthy();
    expect(path()).toBe('/cash-flow');
  });

  it('says sign-in is not configured when Supabase env vars are missing', () => {
    renderAt('/cash-flow/login', null);
    expect(screen.getByText(/isn't configured/)).toBeTruthy();
  });

  it('leaves the cash flow area when the user signs out', async () => {
    renderAt('/cash-flow', fakeAuth(fakeSession()).client);
    fireEvent.click(within(await openAccountMenu()).getByRole('menuitem', { name: 'Sign out' }));
    expect(await screen.findByText('Email me a sign-in link')).toBeTruthy();
    expect(path()).toBe('/cash-flow/login');
  });

  it('moves on from the login page once the magic link signs the user in', async () => {
    const { client, emit } = fakeAuth(null);
    renderAt('/cash-flow/login', client);
    await screen.findByText('Email me a sign-in link');
    act(() => emit(fakeSession()));
    expect(await screen.findByRole('button', { name: 'Account' })).toBeTruthy();
    expect(path()).toBe('/cash-flow');
  });
});

describe('magic link request', () => {
  async function submit(email: string, client: AuthClient) {
    renderAt('/cash-flow', client);
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: email } });
    fireEvent.click(screen.getByText('Email me a sign-in link'));
  }

  it('asks Supabase for a link without creating users, returning to the login page', async () => {
    const { auth, client } = fakeAuth(null);
    await submit('  adviser@example.com ', client);
    expect(await screen.findByText(/Check your inbox/)).toBeTruthy();
    expect(auth.signInWithOtp).toHaveBeenCalledWith({
      email: 'adviser@example.com',
      options: { shouldCreateUser: false, emailRedirectTo: `${window.location.origin}/cash-flow/login` },
    });
  });

  it('does not reveal whether an email has an account', async () => {
    const { auth, client } = fakeAuth(null);
    auth.signInWithOtp.mockResolvedValueOnce({ data: {}, error: { message: 'Signups not allowed for otp' } });
    await submit('stranger@example.com', client);
    expect(await screen.findByText(/Check your inbox/)).toBeTruthy();
  });

  it('shows other errors, such as the email rate limit', async () => {
    const { auth, client } = fakeAuth(null);
    auth.signInWithOtp.mockResolvedValueOnce({ data: {}, error: { message: 'email rate limit exceeded' } });
    await submit('adviser@example.com', client);
    expect((await screen.findByRole('alert')).textContent).toContain('email rate limit exceeded');
  });

  it('remembers the page the user wanted and returns there after signing in', async () => {
    const { client, emit } = fakeAuth(null);
    // The guard puts the requested page in router state as "from"
    renderAt({ pathname: '/cash-flow/login', state: { from: '/cash-flow?case=42' } }, client);
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'a@b.com' } });
    fireEvent.click(screen.getByText('Email me a sign-in link'));
    await screen.findByText(/Check your inbox/);
    expect(localStorage.getItem('cashflow.auth.next')).toBe('/cash-flow?case=42');
    act(() => emit(fakeSession()));
    expect(await screen.findByRole('button', { name: 'Account' })).toBeTruthy();
    await waitFor(() => expect(path()).toBe('/cash-flow'));
  });

  it('ignores a stored redirect that points outside the cash flow area', async () => {
    localStorage.setItem('cashflow.auth.next', 'https://evil.example');
    renderAt('/cash-flow/login', fakeAuth(fakeSession()).client);
    expect(await screen.findByRole('button', { name: 'Account' })).toBeTruthy();
    // the top bar can show the account a moment before the login page redirects
    await waitFor(() => expect(path()).toBe('/cash-flow'));
  });

  it('shows an expired or used link error from Supabase', async () => {
    renderAt('/cash-flow/login?error_description=Email+link+is+invalid+or+has+expired', fakeAuth(null).client);
    expect((await screen.findByRole('alert')).textContent).toContain('Email link is invalid or has expired');
  });
});

describe('safeNext', () => {
  it.each([
    [undefined, '/cash-flow'],
    [null, '/cash-flow'],
    ['', '/cash-flow'],
    ['/cash-flow', '/cash-flow'],
    ['/cash-flow/clients/123', '/cash-flow/clients/123'],
    ['/cash-flow?tab=x', '/cash-flow?tab=x'],
    ['/cash-flow/login', '/cash-flow'],
    ['/cash-flowish', '/cash-flow'],
    ['/pension-calculator', '/cash-flow'],
    ['https://evil.example', '/cash-flow'],
    ['//evil.example', '/cash-flow'],
    ['/cash-flow/\\evil', '/cash-flow'],
  ])('%s → %s', (input, expected) => {
    expect(safeNext(input)).toBe(expected);
  });
});
