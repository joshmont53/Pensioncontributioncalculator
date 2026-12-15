import { describe, expect, it } from 'vitest';
import {
  checkDeterministic, checkInvariants, FUNDING_STRATEGIES, formatViolations, LIMITS_FOR_KIND, project,
  type CaseFacts, type FundingPlanKind, type OverrideRow, type Projection, type ScenarioDecisions,
} from '@calc/core/cashflow';
import { makeOutgoing } from './cashflow/fakeRepository';
import { CASE, randomHousehold, rng, SCEN } from './cashflow/randomHousehold';

// FAT-117: the shortfall funding on random households. Each is FAT-108's household (every kind of plan, with a scenario
// that sells, withdraws, transfers and pays in), with its spending made essential and discretionary, and random funding
// choices from a stream of its own: the strategy (a random Custom order too), the reserve floor, "Keep at least" on cash
// accounts, fixed terms, every held-back switch, and plans the scenario leaves out or puts back.
//
// Properties (docs/cashflow/shortfall-rules.md):
//  - no negative assets, and every engine invariant (cash conserved, each asset reconciles) holds;
//  - a draw is never more than the plan held, and a plan left out or held back is never drawn;
//  - exact cover: a year that draws on plans ends with the reserves no higher than their floors (a couple's cash is
//    pooled, so it's their total), and a year with spending unpaid has used all the cash it was allowed to;
//  - essential spending is never left unpaid while discretionary spending is paid;
//  - determinism: the same household gives the same projection, and the engine doesn't change its input.

const SEEDS = 120;
const PENNY = 0.01;

const setting = (key: OverrideRow['key'], value: number): OverrideRow => ({
  id: `funding-${key}`, scope: 'case', caseId: CASE, scenarioId: null, key, value, fromTaxYear: null, toTaxYear: null, note: null, uprateBy: null,
});

interface FundingHousehold {
  facts: CaseFacts;
  scenario: ScenarioDecisions;
  overrides: OverrideRow[];
  strategy: (typeof FUNDING_STRATEGIES)[number];
  excluded: Set<string>;
  putBack: Set<string>;
  useCashBelowFloors: boolean;
}

/** The funding kind of a plan, as the engine draws it (§2): cash ISAs and Lifetime ISAs are ISAs, VCT, EIS and SEIS general accounts. */
function kindOf(facts: CaseFacts, planId: string): FundingPlanKind {
  if ((facts.dcPensions ?? []).some((d) => d.id === planId)) return 'pension';
  const c = (facts.cashAccounts ?? []).find((x) => x.id === planId);
  if (c) return c.isCashIsa ? 'isa' : 'cash';
  const i = (facts.investments ?? []).find((x) => x.id === planId);
  if (i) return ['isa', 'lisa'].includes(i.wrapper) ? 'isa' : 'gia';
  return 'bond';
}

export function fundingHousehold(seed: number): FundingHousehold {
  const h = randomHousehold(seed);
  const r = rng(seed + 2_000_000);
  const c = { id: CASE, clientId: CASE };

  // spending: essential, and often discretionary too, large enough that savings run out in many households
  const outgoings = [
    makeOutgoing(c, { id: 'essential', amount: r.money(8_000, 70_000), escalationType: r.pick(['cpi', 'none'] as const), isEssential: true }),
    ...(r.chance(0.7) ? [makeOutgoing(c, { id: 'discretionary', description: 'Holidays', category: 'other', amount: r.money(2_000, 40_000), escalationType: r.pick(['cpi', 'none'] as const), isEssential: false })] : []),
  ];
  // cash accounts: some kept at a floor, some fixed terms
  const cashAccounts = (h.facts.cashAccounts ?? []).map((a) => {
    const fixed = !a.isPremiumBonds && r.chance(0.25);
    return {
      ...a,
      ...(fixed ? { accountType: 'fixed_term' as const, endDate: `${r.int(2027, 2033)}-0${r.int(1, 9)}-01` } : {}),
      ...(r.chance(0.4) ? { keepAtLeast: r.money(0, a.balance * 1.2) } : {}),
    };
  });
  const facts: CaseFacts = { ...h.facts, outgoings, cashAccounts };

  const plans = [...(facts.dcPensions ?? []), ...cashAccounts, ...(facts.investments ?? []), ...(facts.bonds ?? [])].map((p) => p.id);
  const excluded = new Set(plans.filter(() => r.chance(0.12)));
  const putBack = new Set(plans.filter((p) => !excluded.has(p) && r.chance(0.2)));
  const strategy = r.pick(FUNDING_STRATEGIES);
  const custom = strategy === 'custom' && r.chance(0.8)
    ? plans.filter(() => r.chance(0.7)).flatMap((planId) => Array.from({ length: r.int(1, 2) }, () => ({ planId, limit: r.pick(LIMITS_FOR_KIND[kindOf(facts, planId)]) })))
    : [];
  const funding: ScenarioDecisions['funding'] = {
    plans: plans.filter((p) => excluded.has(p) || putBack.has(p) || r.chance(0.1)).map((planId) => ({
      planId, excluded: excluded.has(planId), putBack: putBack.has(planId),
      keepAtLeast: cashAccounts.some((a) => a.id === planId) && r.chance(0.5) ? r.money(0, 30_000) : null,
    })),
    ...(custom.length ? { custom } : {}),
  };
  const useCashBelowFloors = r.chance(0.7);
  const overrides = [
    setting('funding.strategy', FUNDING_STRATEGIES.indexOf(strategy)),
    setting('funding.reserveFloor', r.chance(0.5) ? 0 : r.money(1_000, 30_000)),
    setting('funding.reserveFloorMonths', r.int(0, 12)),
    setting('funding.useCashBelowFloors', useCashBelowFloors ? 1 : 0),
    ...(['funding.holdBackVentureCapital', 'funding.holdBackLisa', 'funding.holdBackFixedTerm', 'funding.holdBackBondSurrender'] as const)
      .map((k) => setting(k, r.chance(0.8) ? 1 : 0)),
  ];
  return {
    facts, overrides, strategy, excluded, putBack, useCashBelowFloors,
    scenario: { id: SCEN, caseId: CASE, isBase: h.events.length === 0, events: h.events, funding },
  };
}

const runs = new Map<number, { h: FundingHousehold; p: Projection }>();
function run(seed: number) {
  let x = runs.get(seed);
  if (!x) {
    const h = fundingHousehold(seed);
    x = { h, p: project(h.facts, h.scenario, { overrides: h.overrides }) };
    runs.set(seed, x);
  }
  return x;
}
const every = (f: (seed: number) => void) => { for (let seed = 1; seed <= SEEDS; seed++) f(seed); };
const sum = <T,>(xs: readonly T[], f: (x: T) => number) => xs.reduce((t, x) => t + f(x), 0);
const reserves = (y: Projection['years'][number]) => y.assets.filter((a) => a.assetId.startsWith('cash-reserve:'));
/** What each reserve keeps this year: its floor, or nothing once the floors are given up. */
const floorOf = (y: Projection['years'][number], assetId: string) => {
  const f = y.household.funding;
  if (!f || f.floorsGivenUp) return 0;
  return f.reserveFloors.find((x) => assetId === `cash-reserve:${x.personId}`)?.floor ?? 0;
};
/**
 * A client's final year: what passes on their death (a bond paying out, life cover) comes at the end of it, after its
 * spending, so it can be in the reserves with the year's draws done or spending unpaid.
 */
const finalYear = (p: Projection, i: number) => {
  const y = p.years[i];
  const next = p.years[i + 1];
  return !!next && y.people.some((x) => x.alive && !next.people.find((z) => z.personId === x.personId)?.alive);
};
// (a couple both drawing their pensions in one year is projection-114's: Equalised)
const EXPECTED = new Set([
  'bond drawn', 'cash below its floor', ...FUNDING_STRATEGIES.map((s) => `draws:${s}`),
  'held back:bondSurrender', 'held back:fixedTerm', 'held back:lisa', 'held back:pensionAge', 'held back:ventureCapital',
  'natural yield', 'reserve floors given up', 'unpaid discretionary', 'unpaid essential',
]);
const drew = (y: Projection['years'][number]) => (y.household.funding?.draws ?? []).some((d) => d.gross > PENNY || (d.yieldTaken ?? 0) > PENNY || (d.belowFloor ?? 0) > PENNY);

describe('shortfall funding on random households (FAT-117)', { timeout: 600_000 }, () => {
  it('every household is a valid projection: no negative assets, cash conserved, and it settles', () => {
    every((seed) => {
      const { p } = run(seed);
      const v = checkInvariants(p);
      expect(v, `seed ${seed}\n${formatViolations(v)}`).toEqual([]);
      expect(p.warnings.filter((w) => /settle/i.test(w)), `seed ${seed}`).toEqual([]);
    });
  });

  it('covers every strategy, spending left unpaid of both kinds, floors kept and given up, and plans held back', () => {
    const seen = new Set<string>();
    every((seed) => {
      const { h, p } = run(seed);
      for (const y of p.years) {
        const f = y.household.funding;
        if (!f) continue;
        if (drew(y)) seen.add(`draws:${h.strategy}`);
        if (f.unpaidDiscretionary > PENNY) seen.add('unpaid discretionary');
        if (f.unpaidEssential > PENNY) seen.add('unpaid essential');
        if (f.floorsGivenUp) seen.add('reserve floors given up');
        if (f.draws.some((d) => (d.belowFloor ?? 0) > PENNY)) seen.add('cash below its floor');
        if (f.draws.some((d) => (d.yieldTaken ?? 0) > PENNY)) seen.add('natural yield');
        if (f.draws.some((d) => d.kind === 'bond' && d.gross > PENNY)) seen.add('bond drawn');
        for (const b of f.heldBack ?? []) seen.add(`held back:${b.rule}`);
      }
    });
    expect([...seen].sort(), `missing: ${[...EXPECTED].filter((x) => !seen.has(x)).join(', ')}`).toEqual([
      'bond drawn', 'cash below its floor',
      ...FUNDING_STRATEGIES.map((s) => `draws:${s}`).sort(),
      'held back:bondSurrender', 'held back:fixedTerm', 'held back:lisa', 'held back:pensionAge', 'held back:ventureCapital',
      'natural yield', 'reserve floors given up', 'unpaid discretionary', 'unpaid essential',
    ].sort());
  });

  it('a draw is never more than the plan held, and a plan left out or held back is never drawn', () => {
    every((seed) => {
      const { h, p } = run(seed);
      for (const y of p.years) {
        const f = y.household.funding;
        for (const d of f?.draws ?? []) {
          const at = `seed ${seed} ${y.year} ${d.planId}`;
          const a = y.assets.find((z) => z.assetId.endsWith(`:${d.planId}`));
          if (a) expect(d.gross, at).toBeLessThanOrEqual(a.opening + a.transfersIn + a.growth + PENNY);
          expect(h.excluded.has(d.planId), `${at}: left out, but drawn`).toBe(false);
          // a VCT, EIS or SEIS holding can be drawn in part: its subscriptions past their holding period
          const held = (f!.heldBack ?? []).find((b) => b.planId === d.planId && b.rule !== 'ventureCapital');
          expect(held && d.gross + (d.belowFloor ?? 0) > PENNY ? held.rule : null, `${at}: held back, but drawn`).toBeNull();
        }
      }
    });
  });

  it('exact cover: a year that draws on plans ends with the reserves no higher than their floors', () => {
    every((seed) => {
      const { p } = run(seed);
      for (const [i, y] of p.years.entries()) {
        if (!drew(y) || finalYear(p, i)) continue;
        // a couple's cash is pooled (§1): one partner's reserve can be below its floor while the other's is above
        // (with the floors given up, cash below them could be used, but the year needn't have used it all)
        const floors = sum(y.household.funding?.reserveFloors ?? [], (x) => x.floor);
        const over = Math.max(0, sum(reserves(y), (a) => a.closing) - floors);
        expect(over, `seed ${seed} ${y.year}: drew on plans and kept £${over.toFixed(2)} over the floors`).toBeLessThanOrEqual(PENNY);
      }
    });
  });

  it('settles where a year swings either side of covered: it keeps the draws that covered it (seed 241)', () => {
    // a cash account drawn in 2044–2047 moves each next year's, and 2044's tax steps at a band's edge: no need leaves
    // it short by nothing, so it swung either side without end and the projection didn't settle
    const { p } = run(241);
    expect(p.warnings.filter((w) => /settle/i.test(w))).toEqual([]);
    for (const [i, y] of p.years.entries()) {
      if (!drew(y) || finalYear(p, i)) continue;
      const floors = sum(y.household.funding?.reserveFloors ?? [], (x) => x.floor);
      const over = Math.max(0, sum(reserves(y), (a) => a.closing) - floors);
      const drawn = sum(y.household.funding?.draws ?? [], (d) => d.gross + (d.yieldTaken ?? 0) + (d.belowFloor ?? 0));
      // covered, with no more than a sliver over (KEPT_OVER: half a percent of the need)
      expect(y.household.unfundedShortfall > PENNY || over <= 0.005 * drawn + PENNY, `${y.year}: £${over.toFixed(2)} over`).toBe(true);
    }
  });

  it('exact cover: a year with spending unpaid has used all the cash it could', () => {
    every((seed) => {
      const { h, p } = run(seed);
      for (const [i, y] of p.years.entries()) {
        if (y.household.unfundedShortfall <= PENNY) continue;
        if (finalYear(p, i)) continue;
        const at = `seed ${seed} ${y.year}`;
        // nothing above the floors; with "Use cash below its floors" on, nothing at all, and the floors given up
        const left = sum(reserves(y), (a) => a.closing - (h.useCashBelowFloors ? 0 : floorOf(y, a.assetId)));
        expect(left, `${at}: £${left.toFixed(2)} left in the reserves with spending unpaid`).toBeLessThanOrEqual(PENNY);
        if (h.useCashBelowFloors) expect(y.household.funding?.floorsGivenUp, at).toBe(true);
      }
    });
  });

  it('essential spending is never left unpaid while discretionary spending is paid', () => {
    let both = 0;
    every((seed) => {
      const { p } = run(seed);
      for (const y of p.years) {
        const f = y.household.funding;
        if (!f) continue;
        const at = `seed ${seed} ${y.year}`;
        const discretionary = sum((y.household.spendingItems ?? []).filter((s) => !s.isEssential), (s) => s.amount);
        expect(f.unpaidDiscretionary, at).toBeLessThanOrEqual(discretionary + PENNY);
        expect(f.unpaidDiscretionary + f.unpaidEssential, at).toBeCloseTo(y.household.unfundedShortfall, 2);
        if (f.unpaidEssential > PENNY) {
          expect(f.unpaidDiscretionary, `${at}: essential unpaid while £${(discretionary - f.unpaidDiscretionary).toFixed(2)} of discretionary was paid`).toBeGreaterThanOrEqual(discretionary - PENNY);
          if (discretionary > PENNY) both += 1;
        }
      }
    });
    expect(both).toBeGreaterThan(0);
  });

  it('is deterministic: the same household gives the same projection, and its input isn’t changed', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const h = fundingHousehold(seed);
      const v = checkDeterministic((x: FundingHousehold) => project(x.facts, x.scenario, { overrides: x.overrides }), { ...h, excluded: new Set<string>(), putBack: new Set<string>() });
      expect(v, `seed ${seed}\n${formatViolations(v)}`).toEqual([]);
    }
  });
});
