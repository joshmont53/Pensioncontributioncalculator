import { expect, it, vi } from 'vitest';
import type { Projection } from '@calc/core/cashflow';

// FAT-105: across every golden projection, what the drill-down says is left after the year's outflows (the Summary's
// surplus or shortfall) equals what the engine saved into, drew from, or couldn't fund from the cash reserves. It checks
// that nothing the engine takes from cash (student loans, the annual allowance charge, CGT, top-ups) is missing there.

const captured: Projection[] = [];
vi.mock('@calc/core/cashflow', async (original) => {
  const m = await original<typeof import('@calc/core/cashflow')>();
  return { ...m, project: (...a: Parameters<typeof m.project>) => { const p = m.project(...a); captured.push(p); return p; } };
});

const { loadFixtures } = await import('./cashflow/golden/harness');
const { CALCULATORS } = await import('./cashflow/golden/calculators');
const { yearLeft } = await import('../src/app/cashflow/outflow');

it('the surplus or shortfall equals the cash reserves’ moves, in every golden projection year', () => {
  let years = 0;
  const off: string[] = [];
  for (const { fixture: f } of loadFixtures()) {
    if (f.calculator !== 'projection.year') continue;
    captured.length = 0;
    try { CALCULATORS[f.calculator](f.input, f.taxYear); } catch { continue; } // the golden tests report those
    for (const y of captured.flatMap((p) => p.years)) {
      years += 1;
      const reserves = y.assets.filter((a) => a.assetId.startsWith('cash-reserve:'));
      const moved = reserves.reduce((t, a) => t + a.contributions - a.withdrawals, 0) - y.household.unfundedShortfall;
      if (Math.abs(yearLeft(y) - moved) > 0.005) off.push(`${f.id} ${y.year}: ${yearLeft(y).toFixed(2)} vs ${moved.toFixed(2)}`); // not-config: half a penny
    }
  }
  expect(off).toEqual([]);
  expect(years).toBeGreaterThan(1_000);
});

it('on the chart, a year with a shortfall reaches the spending and tax line exactly, and no other year falls short of it', async () => {
  const { barRow, chartRows } = await import('../src/app/cashflow/projection');
  let short = 0;
  const off: string[] = [];
  for (const { fixture: f } of loadFixtures()) {
    if (f.calculator !== 'projection.year') continue;
    captured.length = 0;
    try { CALCULATORS[f.calculator](f.input, f.taxYear); } catch { continue; }
    for (const p of captured) {
      for (const r of chartRows(p, [], 'nominal')) {
        const b = barRow(r);
        const top = b.moneyIn + b.shortfall;
        if (r.unfunded > 0.005) {
          short += 1;
          if (Math.abs(top - r.spendingAndTax) > 0.01) off.push(`${f.id} ${r.year}: bar ${top.toFixed(2)} vs line ${r.spendingAndTax.toFixed(2)}`);
        } else if (top < r.spendingAndTax - 0.01) off.push(`${f.id} ${r.year}: bar ${top.toFixed(2)} under line ${r.spendingAndTax.toFixed(2)} with no shortfall`);
      }
    }
  }
  expect(off).toEqual([]);
  expect(short).toBeGreaterThan(0);
});
