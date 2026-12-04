// Checks that .env points at a reachable Supabase project with a valid
// publishable key. Prints the project ref and auth settings only, never the key.
// Usage: pnpm check:supabase
import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');

const url = process.env.VITE_SUPABASE_URL;
const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!url || !key) {
  console.error('✗ VITE_SUPABASE_URL and/or VITE_SUPABASE_PUBLISHABLE_KEY missing from .env');
  process.exit(1);
}
if (/service_role|sb_secret_/.test(key)) {
  console.error('✗ VITE_SUPABASE_PUBLISHABLE_KEY looks like a SECRET key. Remove it now and use the publishable key.');
  process.exit(1);
}

const ref = new URL(url).hostname.split('.')[0];
const res = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } });

if (!res.ok) {
  console.error(`✗ Project ${ref} answered ${res.status} ${res.statusText}: check the URL and key.`);
  process.exit(1);
}

const settings = await res.json();
console.log(`✓ Connected to Supabase project ${ref}`);
console.log(`  email sign-in enabled: ${settings.external?.email ?? 'unknown'}`);
console.log(`  public sign-ups disabled: ${settings.disable_signup ?? 'unknown'}`);
