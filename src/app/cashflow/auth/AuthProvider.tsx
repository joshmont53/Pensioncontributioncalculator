import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session, SupabaseClient, User } from '@supabase/supabase-js';
import { getSupabase, isSupabaseConfigured } from '../data/supabaseClient';
import { safeNext } from './safeNext';

/** The parts of Supabase auth the app uses. Tests pass a fake. */
export type AuthClient = Pick<SupabaseClient['auth'], 'getSession' | 'onAuthStateChange' | 'signInWithOtp' | 'signOut'>;

export type AuthStatus = 'loading' | 'signed-in' | 'signed-out' | 'unconfigured';

export interface AuthState {
  status: AuthStatus;
  user: User | null;
  /** Emails a sign-in link. Resolves with a message to show if it failed. */
  sendMagicLink(email: string, next?: string): Promise<{ error?: string }>;
  signOut(): Promise<void>;
  /** Where to go after signing in (remembered across the email round trip). */
  nextAfterSignIn(): string;
}

// The magic link opens in a new tab, so remember the page the user was trying
// to reach in localStorage rather than in the URL or router state.
const NEXT_KEY = 'cashflow.auth.next';

const AuthContext = createContext<AuthState | null>(null);

function defaultClient(): AuthClient | null {
  return isSupabaseConfigured() ? getSupabase().auth : null;
}

export function AuthProvider({ children, auth }: { children: ReactNode; auth?: AuthClient | null }) {
  const client = useMemo(() => (auth !== undefined ? auth : defaultClient()), [auth]);
  const [session, setSession] = useState<Session | null>(null);
  const [status, setStatus] = useState<AuthStatus>(client ? 'loading' : 'unconfigured');

  useEffect(() => {
    if (!client) return;
    let active = true;
    const apply = (s: Session | null) => {
      if (!active) return;
      setSession(s);
      setStatus(s ? 'signed-in' : 'signed-out');
    };
    // getSession waits for any magic-link code in the URL to be exchanged first.
    client.getSession().then(({ data }) => apply(data.session));
    const { data } = client.onAuthStateChange((_event, s) => apply(s));
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [client]);

  const sendMagicLink = useCallback(
    async (email: string, next?: string) => {
      if (!client) return { error: 'Sign-in is not configured.' };
      localStorage.setItem(NEXT_KEY, safeNext(next));
      const { error } = await client.signInWithOtp({
        email: email.trim(),
        options: {
          // Only the adviser account set up in Supabase can sign in.
          shouldCreateUser: false,
          emailRedirectTo: `${window.location.origin}/cash-flow/login`,
        },
      });
      if (!error) return {};
      // Don't reveal whether an email address has an account.
      if (/signups? not allowed|user not found/i.test(error.message)) return {};
      return { error: error.message };
    },
    [client],
  );

  const signOut = useCallback(async () => {
    if (client) await client.signOut();
  }, [client]);

  // Read-only (called during render); each new link request overwrites it.
  const nextAfterSignIn = useCallback(() => safeNext(localStorage.getItem(NEXT_KEY)), []);

  const value = useMemo<AuthState>(
    () => ({ status, user: session?.user ?? null, sendMagicLink, signOut, nextAfterSignIn }),
    [status, session, sendMagicLink, signOut, nextAfterSignIn],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** The signed-in adviser's id, or null when signed out or outside <AuthProvider> (e.g. a test of one screen). */
export function useSignedInUserId(): string | null {
  return useContext(AuthContext)?.user?.id ?? null;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
