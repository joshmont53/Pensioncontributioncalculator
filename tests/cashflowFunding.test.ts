import { describe, expect, it } from 'vitest';
import { checkInvariants, formatViolations, type OverrideRow, type Projection, type ScenarioChoice, type ScenarioDecisions } from '@calc/core/cashflow';
import { makeLiability } from './cashflow/fakeRepository';
import { coupleHousehold, fundingSummary, investorHousehold, lastPlanHousehold, projectFunding, richHousehold, smallHousehold } from './cashflow/fundingHousehold';

// The shortfall funding in the engine (FAT-114, FAT-115, FAT-195), to the signed-off rules in
// docs/cashflow/shortfall-rules.md. Ann's household (tests/cashflow/fundingHousehold.ts) has £60,000 a year of
// spending, no income, and plans of every kind; Bob has only cash he keeps.

const setting = (key: OverrideRow['key'], value: number): OverrideRow => ({
  id: key, scope: 'global', caseId: null, scenarioId: null, key, value, fromTaxYear: null, toTaxYear: null, note: null, uprateBy: null,
});
const run = (h = richHousehold(), overrides: OverrideRow[] = [], funding?: ScenarioDecisions['funding']): Projection => {
  const p = projectFunding(h, overrides, funding);
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const year = (p: Projection, y: number) => fundingSummary(p, 20).find((x) => x.year === y)!;
const reserve = (p: Projection, y: number) => p.years.find((x) => x.year === y)!.assets.find((a) => a.assetId.startsWith('cash-reserve:'))!;

describe('Standard order, the default (§2)', () => {
  const p = run();

  it('2026: pension up to the allowance, the general account up to the exempt amount, the ISA, then the rest of the general account', () => {
    // £16,760 of pension: a quarter tax-free, £12,570 taxable, all in the allowance. £9,000 of the general account has a
    // £3,000 gain, the exempt amount; then the £30,000 ISA; then £4,511 more, whose £1,504 gain pays £271 of CGT.
    expect(year(p, 2026).draws).toEqual(['sipp:16760', 'isa:30000', 'gia:13511']);
    const ann = p.years[0].people[0];
    expect(ann.tax).toBeCloseTo(0, 2);
    expect(ann.capitalGainsTax).toBeCloseTo(270.64, 1);
  });

  it('pays the spending and no more: nothing unpaid, and the reserve isn’t filled up to its floor by the draws', () => {
    for (const y of [2026, 2027, 2028, 2029, 2030]) {
      expect(year(p, y).unpaid).toEqual([0, 0]);
      expect(reserve(p, y).closing).toBeCloseTo(0, 2);
    }
    // the floor is six months of the £45,000 of essential spending
    expect(year(p, 2026).floors).toEqual([22_500]);
  });

  it('within the basic rate band once the general account and ISA are gone', () => {
    expect(year(p, 2028).draws).toEqual(['sipp:66379', 'gia:1064']);
  });

  it('runs out in 2031/32: the cash she keeps, then discretionary spending unpaid before essential (§8, FAT-195)', () => {
    expect(year(p, 2031)).toMatchObject({ draws: ['sipp:47193', 'easy:5000'], givenUp: true, unpaid: [12_320, 0] });
    expect(year(p, 2032).unpaid).toEqual([15_000, 45_000]);
    expect(p.years.find((y) => y.year === 2032)!.household.unfundedShortfall).toBeCloseTo(60_000, 0);
  });

  it('records each line of the order as taken, with what it raised after tax, for the year’s working (FAT-116)', () => {
    const steps = (y: number) => p.years.find((x) => x.year === y)!.household.funding!.steps!
      .map((s) => [s.name, s.limit, Math.round(s.gross), Math.round(s.net), Math.round(s.taxable ?? s.gain ?? 0)]);
    expect(steps(2026)).toEqual([
      ['SIPP', 'personalAllowance', 16760, 16760, 12570],
      ['General account', 'cgtExempt', 9000, 9000, 3000],
      ['ISA', 'all', 30000, 30000, 0],
      ['General account', 'all', 4511, 4240, 1504],
    ]);
    // the tax on each step is what it took less what it raised: here the year's £271 of CGT
    const y26 = p.years.find((x) => x.year === 2026)!;
    expect(y26.household.funding!.steps!.reduce((t, s) => t + s.gross - s.net, 0)).toBeCloseTo(y26.household.capitalGainsTax, 0);
    // the general account is empty by its second line; the rest from the basic rate band, its tax the year's income tax
    expect(steps(2028).slice(2)).toEqual([['General account', 'all', 0, 0, 0], ['SIPP', 'basicRate', 49619, 42176, 37214]]);
    const y28 = p.years.find((x) => x.year === 2028)!;
    expect(y28.household.funding!.steps!.reduce((t, s) => t + s.gross - s.net, 0)).toBeCloseTo(y28.household.tax, 0);
    // cash used below what it keeps is its own line (§8)
    expect(steps(2031).at(-1)).toEqual(['Easy access', 'belowFloor', 5000, 5000, 0]);
  });

  it('settles without a warning', () => {
    expect(p.warnings.filter((w) => /settle/.test(w))).toEqual([]);
  });
});

describe('a year with no income (§2)', () => {
  const p = run(investorHousehold());
  const steps = (y: number) => p.years.find((x) => x.year === y)!.household.funding!.steps!
    .map((s) => [s.name, s.limit, Math.round(s.gross), Math.round(s.gain ?? 0)]);

  it('the general account is sold up to the CGT exempt amount before the ISA, though there are no other gains', () => {
    // £9,000 of the £60,000 bought for £40,000 is a £3,000 gain: the exempt amount, so no CGT; the ISA pays the rest
    expect(steps(2026)).toEqual([['General account', 'cgtExempt', 9000, 3000], ['ISA', 'all', 21000, 0]]);
    expect(p.years[0].people[0].capitalGainsTax ?? 0).toBeCloseTo(0, 2);
    // and every year after, while there's a gain to use it on
    for (const y of [2027, 2028, 2029, 2030, 2031, 2032]) expect(steps(y)[0]).toEqual(['General account', 'cgtExempt', expect.any(Number), 3000]);
  });
});

describe('the last year of a plan (§2)', () => {
  const p = run(lastPlanHousehold());
  const y = (n: number) => p.years.find((x) => x.year === n)!;

  it('draws only what the year needs, and the next year takes what’s left', () => {
    // 2034/35 needs £46,866 after tax: the pension pays it and keeps the rest, rather than all £98,214 being drawn
    // into the reserve to be spent the year after
    expect(reserve(p, 2034).closing).toBeCloseTo(0, 0);
    expect(y(2034).assets.find((a) => a.assetId === 'dc-pension:sipp')!.closing).toBeCloseTo(48_598, -1);
    expect(y(2034).household.unfundedShortfall).toBeCloseTo(0, 0);
    // 2035/36 draws the rest; £3,713 can't be paid
    expect(y(2035).assets.find((a) => a.assetId === 'dc-pension:sipp')!.closing).toBeCloseTo(0, 0);
    expect(y(2035).household.unfundedShortfall).toBeCloseTo(3_713, -1);
  });

  it('in every year it draws on plans, nothing is left over in the reserve', () => {
    for (const h of [lastPlanHousehold(), investorHousehold(), richHousehold()]) {
      const q = run(h);
      for (const x of q.years) {
        if ((x.household.funding?.draws ?? []).every((d) => d.gross <= 0.01)) continue;
        expect([x.year, Math.round(reserve(q, x.year).closing)]).toEqual([x.year, 0]);
      }
    }
  });

  it('a draw is recorded as what was taken, never more than the plan held', () => {
    for (const x of p.years) {
      for (const d of x.household.funding?.draws ?? []) {
        const a = x.assets.find((z) => z.assetId.endsWith(`:${d.planId}`));
        if (a) expect(d.gross).toBeLessThanOrEqual(a.opening + a.growth + 0.01);
      }
    }
  });

  it('settles without a warning', () => {
    expect(p.warnings.filter((w) => /settle/.test(w))).toEqual([]);
  });
});

describe('the other strategies (§2)', () => {
  it('ISA First: the ISA and the general account before the pension', () => {
    const p = run(richHousehold(), [setting('funding.strategy', 1)]);
    expect(year(p, 2026).draws).toEqual(['isa:30000', 'gia:31340']);
  });

  it('Pension First: the pension pays the year on its own', () => {
    const p = run(richHousehold(), [setting('funding.strategy', 2)]);
    expect(year(p, 2026).draws).toEqual(['sipp:67760']);
  });

  it('Custom with no order set yet draws as the Standard order', () => {
    const p = run(richHousehold(), [setting('funding.strategy', 6)]);
    expect(fundingSummary(p, 8)).toEqual(fundingSummary(run(), 8));
  });

  it('Custom: a plan missing from the order (added since) is drawn after it, all of it', () => {
    const p = run(richHousehold(), [setting('funding.strategy', 6)], { custom: [{ planId: 'isa', limit: 'all' }] });
    // all £30,000 of the ISA, then the plans not on the list in the tie-break order: the general account, all of it, so
    // £31,340 for the other £30,000 and the CGT on its gain; the pension isn't reached
    expect(year(p, 2026).draws).toEqual(['isa:30000', 'gia:31340']);
  });

  it('Custom: the scenario’s own order, then only the cash kept (§8)', () => {
    const left = ['sipp', 'isa', 'lisa', 'vct', 'fixed', 'bond'].map((planId) => ({ planId, excluded: true, putBack: false, keepAtLeast: null }));
    const p = run(richHousehold(), [setting('funding.strategy', 6)], { custom: [{ planId: 'gia', limit: 'all' }], plans: left });
    // all £60,000 of the general account, less £3,060 of CGT, then that much of the £5,000 she keeps
    expect(year(p, 2026).draws).toEqual(['easy:3060', 'gia:60000']);
    expect(year(p, 2027)).toMatchObject({ draws: ['easy:1940'], unpaid: [15_000, 43_060] });
  });
});

describe('Natural Yield on an account that reinvests (FAT-117)', () => {
  // Ann's £150,000 ISA yields 3% and reinvests it. Natural Yield pays the yield out; the Standard order's steps then
  // draw the same ISA's capital, which leaves less to yield on
  const h = investorHousehold();
  h.facts.investments = h.facts.investments!.map((i) => (i.id === 'isa' ? { ...i, yieldRate: 0.03 } : i));
  const p = run(h, [setting('funding.strategy', 4)]);
  const y = p.years.find((x) => x.year === 2026)!;
  const isa = y.assets.find((a) => a.assetId === 'investment:isa')!;
  const draw = y.household.funding!.draws.find((d) => d.planId === 'isa')!;
  const sold = isa.investment!.sales.reduce((t, x) => t + x.sold, 0);

  it('records the yield paid out, 3% of what was left after the sales, not what the step asked for', () => {
    expect(sold).toBeGreaterThan(0);
    expect(draw.yieldTaken).toBeCloseTo(0.03 * (isa.opening - sold), 6);
    expect(isa.withdrawals).toBeCloseTo(draw.yieldTaken!, 6);
    const step = y.household.funding!.steps!.find((x) => x.planId === 'isa' && x.limit === 'naturalIncome')!;
    expect(step.net).toBeCloseTo(draw.yieldTaken!, 6);
  });

  it('the yield paid out leaves the ISA and pays the year: nothing is lost', () => {
    expect(isa.closing).toBeCloseTo((isa.opening - sold) * 1.05 - draw.yieldTaken!, 6);
    // £30,000 of spending, no income: the lines of the order raise exactly that, with nothing unpaid or left over
    expect(y.household.funding!.steps!.reduce((t, x) => t + x.net, 0)).toBeCloseTo(30_000, 2);
    expect(y.household.unfundedShortfall).toBeCloseTo(0, 2);
    expect(reserve(p, 2026).closing).toBeCloseTo(0, 2);
  });
});

describe('plans held back, and the scenario’s choices (§7)', () => {
  it('a VCT in its holding period, until January 2029; then drawn', () => {
    const p = run();
    expect(year(p, 2026).draws.some((d) => d.startsWith('vct:'))).toBe(false);
    expect(year(p, 2029).draws).toContain('vct:13240');
    expect(year(run(richHousehold(), [setting('funding.holdBackVentureCapital', 0)]), 2026).draws).toContain('vct:20000');
  });

  it('a Lifetime ISA until she’s 60, a fixed term until it ends, a bond until its surrender', () => {
    const p = run();
    const drawnBefore = (planId: string, y: number) => fundingSummary(p, 20).filter((x) => x.year < y).some((x) => x.draws.some((d) => d.startsWith(`${planId}:`)));
    expect(drawnBefore('lisa', 2029)).toBe(false);
    expect(drawnBefore('fixed', 2029)).toBe(false);
    expect(drawnBefore('bond', 2035)).toBe(false);
    expect(year(p, 2029).draws).toContain('fixed:30000');
    expect(year(p, 2030).draws).toContain('lisa:20000');
  });

  it('each year records the plans held back and why, for the Draw order page', () => {
    const p = run();
    const held = (y: number) => (p.years.find((x) => x.year === y)?.household.funding?.heldBack ?? []).map((h) => `${h.planId}:${h.rule}`).sort();
    expect(held(2026)).toEqual(['bond:bondSurrender', 'fixed:fixedTerm', 'lisa:lisa', 'vct:ventureCapital']);
    expect(held(2028)).toEqual(['bond:bondSurrender', 'fixed:fixedTerm', 'lisa:lisa', 'vct:ventureCapital']);
    expect(held(2029)).toEqual(['bond:bondSurrender']);
    expect(held(2035)).toEqual([]);
    // a rule switched off, or a plan put back, holds nothing back
    const off = run(richHousehold(), [setting('funding.holdBackFixedTerm', 0)], { plans: [{ planId: 'bond', putBack: true }] });
    expect((off.years[0].household.funding?.heldBack ?? []).map((h) => h.planId).sort()).toEqual(['lisa', 'vct']);
  });

  it('a bond with no surrender planned isn’t held back, and is drawn when its turn comes (FAT-117)', () => {
    // Ann's household without the 2035/36 surrender: the bond is never held back, so it's drawn once the plans before it run out
    const h = richHousehold();
    const p = run({ ...h, events: [] });
    for (const y of p.years) expect((y.household.funding?.heldBack ?? []).filter((b) => b.planId === 'bond'), `${y.year}`).toEqual([]);
    expect(p.years.some((y) => (y.household.funding?.draws ?? []).some((d) => d.planId === 'bond' && d.gross > 0))).toBe(true);
  });

  it('a held-back plan the scenario puts back is drawn', () => {
    const p = run(richHousehold(), [], { plans: [{ planId: 'fixed', putBack: true }] });
    expect(year(p, 2026).draws).toContain('fixed:30000');
  });

  it('a plan the scenario leaves out is never drawn', () => {
    const p = run(richHousehold(), [], { plans: [{ planId: 'isa', excluded: true }] });
    expect(fundingSummary(p, 20).some((x) => x.draws.some((d) => d.startsWith('isa:')))).toBe(false);
  });

  it('a cash account’s floor changed by the scenario', () => {
    const p = run(richHousehold(), [], { plans: [{ planId: 'easy', keepAtLeast: 0 }] });
    // cash comes first, so the £5,000 she no longer keeps is drawn before anything else
    expect(year(p, 2026).draws).toEqual(['sipp:16760', 'easy:5000', 'isa:29240', 'gia:9000']);
  });
});

describe('the cash a household keeps (§7, §8)', () => {
  it('Bob’s kept cash pays his spending when nothing else can, then it’s left unpaid', () => {
    const p = run(smallHousehold());
    expect(year(p, 2026)).toMatchObject({ draws: ['kept:15000'], unpaid: [0, 0] });
    expect(year(p, 2027)).toMatchObject({ draws: ['kept:5000'], unpaid: [10_000, 0] });
  });

  it('with "Use cash below its floors" off, it’s left unpaid and the cash kept', () => {
    const p = run(smallHousehold(), [setting('funding.useCashBelowFloors', 0)]);
    expect(year(p, 2026)).toMatchObject({ draws: [], unpaid: [15_000, 0] });
  });

  it('the reserve floor is the higher of the amount and the months of essential spending', () => {
    expect(year(run(smallHousehold(), [setting('funding.reserveFloor', 3_000)]), 2026).floors).toEqual([3_000]);
    expect(year(run(richHousehold(), [setting('funding.reserveFloorMonths', 3)]), 2026).floors).toEqual([11_250]);
    expect(year(run(richHousehold(), [setting('funding.reserveFloor', 30_000)]), 2026).floors).toEqual([30_000]);
  });
});

describe('a couple’s pooled cash (§1)', () => {
  it('money drawn into one partner’s reserve pays the other’s shortfall; a surplus keeps the reserve’s floor first', () => {
    const p = run(coupleHousehold());
    const y = p.years[0];
    // Bob is short every year: the joint account is drawn on, half into each reserve, and none of it is kept by Ann's floor
    expect(Math.round(y.household.unfundedShortfall)).toBe(0);
    const drawn = y.household.funding?.draws.find((d) => d.planId === 'joint')?.gross ?? 0;
    expect(drawn).toBeGreaterThan(0);
    // Ann's own surplus keeps her reserve at its floor; only what's above it pays Bob's shortfall
    const floor = y.household.funding?.reserveFloors.find((f) => f.personId === 'ann')?.floor ?? 0;
    const annReserve = y.assets.find((a) => a.assetId.endsWith('ann'));
    expect(floor).toBeGreaterThan(0);
    expect(annReserve?.closing).toBeCloseTo(floor, 0);
    expect(p.years.every((x) => x.household.unfundedShortfall < 0.01)).toBe(true);
  });
});

describe('a payoff paid from investments by the draw order (§9)', () => {
  // Ann earns £120,000, which pays her spending, tax and National Insurance with about £18,000 over, and pays off a
  // £10,000 loan in 2026/27
  const withLoan = (paidFrom: 'cash' | 'investments') => {
    const h = richHousehold();
    const loan = makeLiability({ id: h.facts.caseRecord.id, clientId: h.facts.caseRecord.id }, 'ann', { id: 'loan', balance: 10_000, balanceAsAt: '2026-04-06', monthlyPayment: 400, interestRate: 0 });
    const job = {
      id: 'job', personId: 'ann', incomeType: 'employment', description: null, amount: 120_000, frequency: 'annual', startTaxYear: null, endTaxYear: null,
      escalationType: 'none', escalationRate: null, employment: { bonusAmount: 0 }, selfEmployment: null,
    } as const;
    const payoff = {
      id: 'payoff', eventType: 'liability_change', liabilityId: 'loan', triggerKind: 'tax_year', triggerValue: 2026, statePensionId: null, dbPensionId: null, sortOrder: 1,
      params: { change: 'pay_off', amount: null, paidFrom, rate: null },
    } as unknown as ScenarioChoice;
    return { facts: { ...h.facts, incomes: [job], liabilities: [loan] }, events: [...h.events, payoff] };
  };

  it('from cash: the year’s surplus pays it, and nothing is drawn', () => {
    const p = run(withLoan('cash'));
    expect(year(p, 2026).draws).toEqual([]);
  });

  it('from investments: the plans pay it by the strategy’s steps, even with the cash there', () => {
    const p = run(withLoan('investments'));
    const y = p.years.find((x) => x.year === 2026)!;
    expect(y.household.funding!.draws.length).toBeGreaterThan(0);
    expect(y.household.unfundedShortfall).toBeCloseTo(0, 2);
    // the year's surplus is left in the reserve, not spent on the payoff
    expect(reserve(p, 2026).closing).toBeGreaterThan(5_000);
    expect(p.warnings.filter((w) => /draw order|settle/.test(w))).toEqual([]);
  });
});
