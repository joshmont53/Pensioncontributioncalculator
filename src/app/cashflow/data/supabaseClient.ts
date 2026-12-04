import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './database.types';

// The single Supabase client for the cash flow modeller.
//
// Only the project URL and the *publishable* key are used here. Both are safe
// to ship to the browser: row-level security in the database decides what a
// signed-in user can see. The secret (service_role) key must never appear in
// front-end code or in any VITE_ variable.
//
// The client is created lazily so the rest of the site (the public
// calculators) still works when Supabase isn't configured, e.g. in tests.

let client: SupabaseClient<Database> | null = null;

export function isSupabaseConfigured(): boolean {
  return Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY);
}

export function getSupabase(): SupabaseClient<Database> {
  if (client) return client;
  const url = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    throw new Error(
      'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env (see .env.example).'
    );
  }
  client = createClient<Database>(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      // PKCE: the magic link carries a one-time code that only this browser can
      // exchange, rather than tokens in the URL.
      flowType: 'pkce',
    },
  });
  return client;
}
