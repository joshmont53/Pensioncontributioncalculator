import { describe, expect, it } from 'vitest';
import { checkInvariants, formatViolations, project, type Projection, type ProjectionYear } from '@calc/core/cashflow';
import { chartRows } from '../src/app/cashflow/projection';
import { assetGroup, balanceSheet } from '../src/app/cashflow/yearSummary';
import { CASE, SCEN, withDebtsAndGifts } from './cashflow/randomHousehold';

// FAT-112: the balance sheet on random households. Each household has every kind of asset (as FAT-108's) and debts,
// student loans, gifts, inheritances and life cover too, run with its scenario and as the base.
//
// Reconciliation: the balance sheet the app shows (the Assets page, the Net assets chart) holds every asset and debt
// the engine projects, its parts add up, and each year starts where the last one ended.
//
// Conservation: net worth only changes by what the household earns, is given or grows, less what it pays out. Worked
// out from the year's flows, not from the balances, so a pound that appears or vanishes anywhere shows up.

const SEEDS = 150;
const money = (x: number) => `£${x.toFixed(2)}`;
const near = (a: number, b: number, scale = 1) => Math.abs(a - b) <= 0.01 + 1e-9 * scale;

const runs = new Map<string, { p: Projection; people: { id: string; firstName: string; isClient: boolean }[] }>();
function run(seed: number, asBase: boolean) {
  const key = `${seed}:${asBase}`;
  let r = runs.get(key);
  if (!r) {
    const { facts, events } = withDebtsAndGifts(seed);
    const p = project(facts, asBase ? { id: SCEN, caseId: CASE, isBase: true, events: [] } : { id: SCEN, caseId: CASE, isBase: events.length === 0, events }, { overrides: [] });
    r = { p, people: facts.people.map((x) => ({ id: x.id, firstName: x.firstName, isClient: x.isClient })) };
    runs.set(key, r);
  }
  return r;
}
const every = (f: (seed: number, asBase: boolean) => void) => {
  for (let seed = 1; seed <= SEEDS; seed++) for (const asBase of [false, true]) f(seed, asBase);
};
const sum = <T,>(xs: readonly T[], f: (x: T) => number) => xs.reduce((t, x) => t + f(x), 0);

/** The year's change in net worth from its flows: what came in and grew, less what went out. */
function wealthFlows(y: ProjectionYear) {
  const h = y.household;
  const loans = y.people.flatMap((p) => p.studentLoans ?? []);
  const parts = {
    growth: sum(y.assets, (a) => a.growth - a.charges),
    income: h.externalIncome,
    gifts: h.capitalInflows,
    employerAndTopUps: h.externalContributions,
    // the shortfall nothing could fund pays for spending, but isn't a debt anywhere
    unfunded: h.unfundedShortfall,
    tax: -h.tax,
    cgt: -h.capitalGainsTax,
    lisaCharges: -h.lisaWithdrawalCharge,
    // repaying a debt moves money from the cash reserves to the debt: only the interest is lost
    spending: -(h.outgoings - sum(y.liabilities, (l) => l.repayments)),
    debtInterest: -sum(y.liabilities, (l) => l.interest),
    transferCharges: -(h.transferCharges + h.adviserFees),
    // student loan repayments are in the tax; the loan falls by them, grows by its interest and goes when written off
    studentLoans: sum(loans, (l) => l.repayment - l.interest + l.writtenOff),
  };
  return { parts, total: sum(Object.values(parts), (x) => x) };
}

describe('the balance sheet on random households (FAT-112)', { timeout: 600_000 }, () => {
  it('every household is a valid projection: every engine invariant holds', () => {
    every((seed, asBase) => {
      const v = checkInvariants(run(seed, asBase).p);
      expect(v, `seed ${seed}${asBase ? ' (base)' : ''}\n${formatViolations(v)}`).toEqual([]);
    });
  });

  it('covers debts, student loans, gifts, payouts and deaths', () => {
    const seen = new Set<string>();
    every((seed, asBase) => {
      const { p } = run(seed, asBase);
      for (const y of p.years) {
        for (const l of y.liabilities) if (l.opening > 0) seen.add(`debt:${l.category}`);
        if (y.people.some((x) => (x.studentLoans ?? []).some((l) => l.repayment > 0))) seen.add('student loan repaid');
        if (y.people.some((x) => (x.studentLoans ?? []).some((l) => l.writtenOff > 0))) seen.add('student loan written off');
        if (y.household.capitalInflows > 0) seen.add('gift or payout');
        if (y.household.unfundedShortfall > 0) seen.add('unfunded');
        if (y.people.some((x) => !x.alive)) seen.add('death');
      }
    });
    expect([...seen].sort()).toEqual([
      'death', 'debt:credit_card', 'debt:mortgage', 'debt:personal_loan', 'gift or payout', 'student loan repaid', 'student loan written off', 'unfunded',
    ]);
  });

  it('reconciles: the balance sheet holds every asset and debt, its parts add up, and each year starts where the last ended', () => {
    every((seed, asBase) => {
      const { p } = run(seed, asBase);
      const at = `seed ${seed}${asBase ? ' (base)' : ''}`;
      let last: ReturnType<typeof balanceSheet> | null = null;
      for (const y of p.years) {
        for (const a of y.assets) expect(assetGroup(a), `${at} ${y.year}: ${a.assetId} isn’t on the balance sheet`).not.toBeNull();
        const b = balanceSheet(y);
        const owed = sum(y.liabilities, (l) => l.closing) + sum(y.people.flatMap((x) => x.studentLoans ?? []), (l) => l.closing);
        expect(near(b.assetsEnd, sum(y.assets, (a) => a.closing), b.assetsEnd), `${at} ${y.year}: assets`).toBe(true);
        expect(near(b.owedEnd, owed, owed), `${at} ${y.year}: owed`).toBe(true);
        // opening + growth + paid in − taken out = closing: nothing unexplained
        expect(near(b.other, 0, b.assetsEnd), `${at} ${y.year}: ${money(b.other)} unexplained`).toBe(true);
        expect(near(b.categories.reduce((t, c) => t + c.amount, 0), b.assetsEnd, b.assetsEnd), `${at} ${y.year}: categories`).toBe(true);
        if (last) {
          expect(near(b.netStart, last.netEnd, b.netStart), `${at} ${y.year}: net worth starts at ${money(b.netStart)}, last year ended at ${money(last.netEnd)}`).toBe(true);
        }
        last = b;
      }
    });
  });

  it('the Net assets chart shows the balance sheet, in today’s money too', () => {
    every((seed, asBase) => {
      const { p, people } = run(seed, asBase);
      const nominal = chartRows(p, people, 'nominal');
      const real = chartRows(p, people, 'real');
      p.years.forEach((y, i) => {
        const b = balanceSheet(y);
        const r = nominal[i];
        const at = `seed ${seed}${asBase ? ' (base)' : ''} ${y.year}`;
        expect(near(r.property + r.pensions + r.investments + r.cash + r.otherAssets, b.assetsEnd, b.assetsEnd), `${at}: the stacks`).toBe(true);
        expect(near(r.assetsEnd, b.assetsEnd, b.assetsEnd) && near(r.owedEnd, b.owedEnd, b.owedEnd) && near(r.netWorth, b.netEnd, b.assetsEnd), at).toBe(true);
        expect(near(real[i].netWorth * y.cpiIndex, r.netWorth, b.assetsEnd), `${at}: today’s money`).toBe(true);
      });
    });
  });

  it('conserves: each year, net worth changes by exactly what came in and grew, less what went out', () => {
    every((seed, asBase) => {
      const { p } = run(seed, asBase);
      for (const y of p.years) {
        const b = balanceSheet(y);
        const f = wealthFlows(y);
        const change = b.netEnd - b.netStart;
        const detail = Object.entries(f.parts).filter(([, x]) => Math.abs(x) > 0.005).map(([k, x]) => `${k} ${money(x)}`).join(', ');
        expect(near(change, f.total, b.assetsEnd), `seed ${seed}${asBase ? ' (base)' : ''} ${y.year}: net worth moved ${money(change)}, the flows say ${money(f.total)} (${detail})`).toBe(true);
      }
    });
  });

  it('conserves over the whole projection: the last year’s net worth is the first’s plus every year’s flows', () => {
    every((seed, asBase) => {
      const { p } = run(seed, asBase);
      const first = balanceSheet(p.years[0]);
      const end = balanceSheet(p.years.at(-1)!);
      const flows = sum(p.years, (y) => wealthFlows(y).total);
      expect(near(end.netEnd, first.netStart + flows, end.assetsEnd + first.assetsStart), `seed ${seed}${asBase ? ' (base)' : ''}`).toBe(true);
    });
  });

  it('the base has none of the scenario’s sales, so its property and other assets are never sold', () => {
    every((seed, asBase) => {
      if (!asBase) return;
      for (const y of run(seed, true).p.years) {
        for (const a of y.assets) if (a.property || a.otherAsset) expect(a.withdrawals, `seed ${seed} ${y.year} ${a.assetId}`).toBe(0);
      }
    });
  });
});
