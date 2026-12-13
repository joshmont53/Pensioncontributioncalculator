import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  checkDeterministic, checkInvariants, formatViolations,
  type AssetYear, type LiabilityYear, type Projection, type ProjectionYear,
} from '@calc/core/cashflow';

// FAT-43: the invariant checker. There's no engine yet, so these tests prove
// the checker itself: random projections that are valid by construction must
// pass, and every kind of single mistake must be caught.

/** Small seeded PRNG so each fast-check seed builds one reproducible household. */
function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    money: (max: number) => Math.round(next() * max * 100) / 100,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
  };
}

/** A random projection that satisfies every invariant by construction. */
function validProjection(seed: number): Projection {
  const r = rng(seed);
  const people = r.int(1, 2);
  const assetCount = r.int(1, 4);
  const liabilityCount = r.int(0, 2);
  const years: ProjectionYear[] = [];
  let assetsClosing = Array.from({ length: assetCount }, () => r.money(500000));
  let liabilitiesClosing = Array.from({ length: liabilityCount }, () => r.money(300000));
  const startYear = r.int(2026, 2030);

  for (let i = 0, n = r.int(1, 12); i < n; i++) {
    const assets: AssetYear[] = assetsClosing.map((opening, k) => {
      const growth = Math.round(opening * (r.next() * 0.4 - 0.15) * 100) / 100;
      const charges = Math.min(r.money(2000), opening + growth);
      const contributions = r.money(20000);
      let available = opening + growth - charges + contributions;
      const transfersOut = k === 0 ? 0 : Math.min(r.money(10000), available);
      available -= transfersOut;
      return { assetId: `asset-${k}`, liquid: r.next() > 0.3, opening, growth, charges, contributions, withdrawals: 0, transfersIn: 0, transfersOut, closing: available };
    });
    // all transfers land in asset-0, then withdrawals are taken from what's left
    assets[0].transfersIn = assets.reduce((s, a) => s + a.transfersOut, 0);
    assets[0].closing += assets[0].transfersIn;
    for (const a of assets) {
      a.withdrawals = Math.min(r.money(30000), a.closing);
      a.closing = a.opening + a.growth - a.charges + a.contributions - a.withdrawals + a.transfersIn - a.transfersOut;
    }

    const liabilities: LiabilityYear[] = liabilitiesClosing.map((opening, k) => {
      const interest = Math.round(opening * r.next() * 0.08 * 100) / 100;
      const newBorrowing = r.next() > 0.8 ? r.money(50000) : 0;
      const repayments = Math.min(r.money(25000), opening + interest + newBorrowing);
      return { liabilityId: `loan-${k}`, opening, interest, repayments, newBorrowing, closing: opening + interest + newBorrowing - repayments };
    });

    const persons = Array.from({ length: people }, (_, k) => {
      const grossIncome = r.money(150000);
      const tax = Math.min(r.money(50000), grossIncome);
      return { personId: `person-${k}`, age: 40 + i, alive: true, grossIncome, tax, netIncome: grossIncome - tax };
    });

    const sum = <T>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0);
    const tax = sum(persons, (p) => p.tax);
    const assetContributions = sum(assets, (a) => a.contributions);
    const assetWithdrawals = sum(assets, (a) => a.withdrawals);
    const newBorrowing = sum(liabilities, (l) => l.newBorrowing);
    const externalIncome = r.money(200000);
    let outgoings = r.money(80000);
    let unfundedShortfall = 0;
    const gap = externalIncome + assetWithdrawals + newBorrowing - tax - outgoings - assetContributions;
    if (gap >= 0) outgoings += gap; // surplus is spent in this toy model
    else unfundedShortfall = -gap;

    years.push({
      year: startYear + i,
      cpiIndex: 1,
      economic: { cpi: 0.02, rpi: 0.03, earnings: 0.035, salaryGrowth: 0.035, rentalGrowth: 0.03 },
      people: persons,
      assets,
      liabilities,
      household: { externalIncome, capitalInflows: 0, externalContributions: 0, tax, capitalGainsTax: 0, lisaWithdrawalCharge: 0, ventureSubscriptions: 0, outgoings, transferCharges: 0, adviserFees: 0, adviserFeesFromCash: 0, spending: 0, assetContributions, assetWithdrawals, newBorrowing, unfundedShortfall, intoPlans: 0 },
      lines: [],
    });
    assetsClosing = assets.map((a) => a.closing);
    liabilitiesClosing = liabilities.map((l) => l.closing);
  }
  return { years, warnings: [] };
}

type Mutation = { name: string; expect: string; apply: (p: Projection, r: ReturnType<typeof rng>) => boolean };

const pick = <T>(xs: T[], r: ReturnType<typeof rng>) => xs[r.int(0, xs.length - 1)];

// Each mutation breaks exactly one thing by £1 (well above the half-penny tolerance).
const MUTATIONS: Mutation[] = [
  { name: 'net income wrong', expect: 'net-equals-gross-minus-tax', apply: (p, r) => ((pick(pick(p.years, r).people, r).netIncome += 1), true) },
  { name: 'asset closing wrong', expect: 'asset-reconciles', apply: (p, r) => ((pick(pick(p.years, r).assets, r).closing += 1), true) },
  { name: 'unrecorded growth', expect: 'asset-reconciles', apply: (p, r) => ((pick(pick(p.years, r).assets, r).growth += 1), true) },
  {
    name: 'opening ≠ last closing', expect: 'asset-continuity',
    apply: (p, r) => {
      if (p.years.length < 2) return false;
      const a = pick(p.years[r.int(1, p.years.length - 1)].assets, r);
      a.opening += 1;
      a.closing += 1; // keep the year itself reconciled
      return true;
    },
  },
  {
    name: 'asset vanishes with money in it', expect: 'asset-continuity',
    apply: (p) => {
      const y = p.years.findIndex((y, i) => i > 0 && p.years[i - 1].assets.some((a) => a.closing > 1));
      if (y < 1) return false;
      const id = p.years[y - 1].assets.find((a) => a.closing > 1)!.assetId;
      p.years[y].assets = p.years[y].assets.filter((a) => a.assetId !== id);
      return true;
    },
  },
  { name: 'money appears from nowhere', expect: 'cash-conserved', apply: (p, r) => ((pick(p.years, r).household.externalIncome += 1), true) },
  { name: 'household tax ≠ people', expect: 'household-totals', apply: (p, r) => ((pick(p.years, r).household.tax += 1), true) },
  {
    name: 'one-sided transfer', expect: 'transfers-balance',
    apply: (p, r) => {
      const a = pick(pick(p.years, r).assets, r);
      a.transfersIn += 1;
      a.closing += 1;
      return true;
    },
  },
  {
    name: 'negative balance', expect: 'non-negative',
    apply: (p, r) => {
      const a = pick(pick(p.years, r).assets, r);
      a.withdrawals += a.closing + 100;
      a.closing = -100;
      return true;
    },
  },
  {
    name: 'loan closing wrong', expect: 'liability-reconciles',
    apply: (p, r) => {
      const y = pick(p.years, r);
      if (!y.liabilities.length) return false;
      pick(y.liabilities, r).closing += 1;
      return true;
    },
  },
  {
    name: 'missing year', expect: 'years-continuous',
    apply: (p) => {
      if (p.years.length < 3) return false;
      p.years.splice(1, 1);
      return true;
    },
  },
  { name: 'NaN', expect: 'finite-numbers', apply: (p, r) => ((pick(pick(p.years, r).assets, r).growth = Number.NaN), true) },
];

describe('invariant checker: property tests', () => {
  it('accepts every valid projection', () => {
    fc.assert(
      fc.property(fc.integer(), (seed) => {
        const violations = checkInvariants(validProjection(seed));
        if (violations.length) throw new Error(formatViolations(violations));
      }),
      { numRuns: 2000 },
    );
  });

  it('ignores sub-penny floating point noise', () => {
    fc.assert(
      fc.property(fc.integer(), (seed) => {
        const p = validProjection(seed);
        for (const y of p.years) for (const a of y.assets) a.closing += 0.001;
        expect(checkInvariants(p)).toEqual([]);
      }),
      { numRuns: 300 },
    );
  });

  it.each(MUTATIONS.map((m) => [m.name, m] as const))('catches: %s', (_name, mutation) => {
    let applied = 0;
    fc.assert(
      fc.property(fc.integer(), (seed) => {
        const p = validProjection(seed);
        if (!mutation.apply(p, rng(seed ^ 0x9e3779b9))) return;
        applied++;
        const found = checkInvariants(p).map((v) => v.invariant);
        expect(found).toContain(mutation.expect);
      }),
      { numRuns: 500 },
    );
    expect(applied).toBeGreaterThan(50); // the mutation really was exercised
  });
});

describe('invariant checker: messages', () => {
  it('explains a reconciliation break with the figures', () => {
    const p = validProjection(42);
    const a = p.years[0].assets[0];
    a.closing += 10;
    const v = checkInvariants(p).find((x) => x.invariant === 'asset-reconciles')!;
    expect(v).toMatchObject({ year: p.years[0].year, subject: 'asset-0' });
    expect(v.message).toMatch(/^closing £[\d,]+\.\d\d ≠ opening £[\d,.]+ \+ growth -?£[\d,.]+ .* = £[\d,]+\.\d\d$/);
    expect(formatViolations([v])).toMatch(/^✗ \[asset-reconciles\] \d{4} asset-0: closing/);
  });

  it('an empty projection is a violation', () => {
    expect(checkInvariants({ years: [], warnings: [] }).map((v) => v.invariant)).toEqual(['years-continuous']);
  });
});

describe('determinism check', () => {
  const pure = (input: { seed: number }) => validProjection(input.seed);

  it('passes a pure function', () => {
    expect(checkDeterministic(pure, { seed: 7 })).toEqual([]);
  });

  it('catches different results on the same input', () => {
    let calls = 0;
    const flaky = (input: { seed: number }) => validProjection(input.seed + calls++);
    expect(checkDeterministic(flaky, { seed: 7 }).map((v) => v.message)).toEqual(['two runs on the same input gave different results']);
  });

  it('catches an engine that modifies its input', () => {
    const mutating = (input: { seed: number; touched?: boolean }) => {
      input.touched = true;
      return validProjection(input.seed);
    };
    expect(checkDeterministic(mutating, { seed: 7 }).map((v) => v.message)).toEqual(['the engine modified its input']);
  });
});
