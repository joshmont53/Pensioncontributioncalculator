// Dev-only preview of the signed-in cash flow screens, on the tests' in-memory
// repository and a fake sign-in, so screens can be looked at (and screenshot)
// without Supabase. Run: pnpm preview:cashflow, then open
// http://localhost:5010/cash-flow. Never built or deployed.
import path from 'path';
import { defineConfig, mergeConfig } from 'vite';
import base from '../../vite.config';

const root = path.resolve(__dirname, '../..');

export default mergeConfig(base, defineConfig({
  root: __dirname,
  resolve: { alias: { vitest: path.resolve(__dirname, 'vitestShim.ts') } },
  server: { port: 5010, fs: { allow: [root] } },
}));
