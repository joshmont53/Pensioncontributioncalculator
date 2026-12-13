import { describe, expect, it } from 'vitest';
import {
  checkInvariants, dcPensionAssetId, dcStepsForYear, formatViolations, project, scheduleDcPlan, withdrawFromPot,
  type AssetYear, type CaseFacts, type DcPensionFacts, type DcPlanFacts, type ProjectPerson, type Projection, type ScenarioChoice,
} from '@calc/core/cashflow';
import { NO_RESERVE_INTEREST } from './cashflow/noReserveInterest';

// FAT-68: drawdown, UFPLS and tax-free cash withdrawals from DC pensions.

const CASE = '00000000-0000-4000-8000-0000000000c1';
const BASE = { id: '00000000-0000-4000-8000-0000000000d1', caseId: CASE, isBase: true };

// Ann, born 6 April 1966: 60 on 6 April 2026, the first day of the projection, when she can already draw on her pot.
// Plans read ages on 6 April.
const ann: ProjectPerson = {
  id: 'p1', firstName: 'Ann', lastName: 'Smith', dateOfBirth: '1966-04-06', sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null,
};
const pot = (over: Partial<DcPensionFacts> = {}): DcPensionFacts => ({
  id: 'dc1', personId: 'p1', provider: 'Acme SIPP', fundValue: 200_000, valueAsAt: '2026-06-01', crystallisedValue: 0,
  growthRate: null, annualCharge: null, protectedPensionAge: null, tfcRate: null, ...over,
});
const facts = (over: Partial<CaseFacts> = {}): CaseFacts => ({
  caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people: [ann], profiles: [{ personId: 'p1', ageAtDeath: 90 }], incomes: [],
  dcPensions: [pot()], ...over,
});
let n = 0;
const event = (eventType: ScenarioChoice['eventType'], age: number, params: Record<string, unknown>, dcPensionId = 'dc1'): ScenarioChoice => ({
  id: `e${++n}`, eventType, statePensionId: null, dbPensionId: null, dcPensionId, triggerKind: 'age', triggerValue: age, sortOrder: 0, params,
});
const level = { increase: 'none', increaseRate: null };
const drawdown = (age: number, p: Record<string, unknown>) => event('dc_drawdown', age, { crystallise: 'all', crystalliseAmount: null, annualIncome: 0, endAge: null, ...level, ...p });
const ufpls = (age: number, p: Record<string, unknown>) => event('dc_ufpls', age, { annualAmount: 0, endAge: null, ...level, ...p });
const tfcOnly = (age: number, p: Record<string, unknown> = {}) => event('dc_tfc_only', age, { crystallise: 'all', crystalliseAmount: null, ...p });

const run = (f: CaseFacts, events: ScenarioChoice[]): Projection => {
  const p = project(f, { ...BASE, events }, { overrides: [NO_RESERVE_INTEREST] });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const y = (p: Projection, year: number) => p.years.find((x) => x.year === year)!;
const asset = (p: Projection, year: number): AssetYear => y(p, year).assets.find((a) => a.assetId === dcPensionAssetId('dc1'))!;
const line = (p: Projection, year: number, id: string) => y(p, year).lines.find((l) => l.id === `${year}:${id}`);
const person = (p: Projection, year: number) => y(p, year).people.find((x) => x.personId === 'p1')!;

describe('tax-free cash only', () => {
  it('crystallises the whole pot at 60: a quarter paid tax-free, the rest into drawdown, growing at 5%', () => {
    const p = run(facts(), [tfcOnly(60)]);
    const a = asset(p, 2026);
    // 200,000 crystallised: 50,000 tax-free, 150,000 into drawdown, × 1.05 = 157,500
    expect(a.withdrawals).toBeCloseTo(50_000, 9);
    expect(a.dcPension!.crystallisedInYear).toBeCloseTo(150_000, 9);
    expect(a.dcPension!.crystallised.closing).toBeCloseTo(157_500, 9);
    expect(a.dcPension!.uncrystallised.closing).toBe(0);
    expect(a.closing).toBeCloseTo(157_500, 9);
    expect(line(p, 2026, 'income:dc-tax-free-cash:dc1')).toMatchObject({ amount: 50_000, label: 'Tax-free cash: Acme SIPP' });
    expect(line(p, 2026, 'asset:dc-pension:dc1:crystallised:' + 'e1')?.explanation)
      .toBe('£200,000.00 crystallised: 25% tax-free cash, £50,000.00; £150,000.00 into drawdown.');
    // tax-free: no tax, and it's money from an asset, not external income
    expect(person(p, 2026)).toMatchObject({ grossIncome: 50_000, tax: 0, netIncome: 50_000 });
    expect(y(p, 2026).household).toMatchObject({ externalIncome: 0, assetWithdrawals: 50_000, assetContributions: 50_000 });
    // only once: the next year just grows
    expect(asset(p, 2027).withdrawals).toBe(0);
    expect(asset(p, 2027).closing).toBeCloseTo(157_500 * 1.05, 9);
    expect(p.warnings.filter((w) => /Lump Sum Allowance/.test(w))).toEqual([]);
  });

  it('crystallises an amount, at the pot’s protected tax-free cash rate', () => {
    n = 0;
    const p = run(facts({ dcPensions: [pot({ tfcRate: 0.4 })] }), [tfcOnly(60, { crystallise: 'amount', crystalliseAmount: 100_000 })]);
    const d = asset(p, 2026).dcPension!;
    // 100,000 at 40%: 40,000 tax-free, 60,000 into drawdown (× 1.05 = 63,000); 100,000 stays uncrystallised (× 1.05 = 105,000)
    expect(d.uncrystallised.withdrawals).toBeCloseTo(40_000, 9);
    expect(d.crystallised.closing).toBeCloseTo(63_000, 9);
    expect(d.uncrystallised.closing).toBeCloseTo(105_000, 9);
    expect(line(p, 2026, 'asset:dc-pension:dc1:crystallised:e1')?.explanation)
      .toBe('£100,000.00 crystallised: 40% tax-free cash, £40,000.00 (the pot’s protected rate); £60,000.00 into drawdown.');
  });
});

describe('flexi-access drawdown', () => {
  it('crystallises the pot, then taxable income each year from the drawdown fund, taken before growth', () => {
    const p = run(facts(), [drawdown(60, { annualIncome: 20_000 })]);
    // 2026: 50,000 tax-free; 150,000 into drawdown, less 20,000 income = 130,000, × 1.05 = 136,500
    expect(asset(p, 2026).closing).toBeCloseTo(136_500, 9);
    expect(asset(p, 2026).withdrawals).toBeCloseTo(70_000, 9);
    expect(asset(p, 2026).growth).toBeCloseTo(6_500, 9);
    expect(line(p, 2026, 'income:dc-pension:dc1')).toMatchObject({ amount: 20_000, label: 'DC pension: Acme SIPP' });
    expect(line(p, 2026, 'income:dc-pension:dc1')!.explanation).toBe('Drawdown income of £20,000.00. Taxed as pension income, with no National Insurance.');
    expect(line(p, 2026, 'asset:dc-pension:dc1:growth')!.explanation).toBe('5% (the pension fund return setting) on £130,000.00, the fund after £70,000.00 taken at the start of the year.');
    // taxed as income, no NI: (20,000 − 12,570) × 20% = 1,486
    expect(person(p, 2026).tax).toBeCloseTo(1_486, 9);
    expect(y(p, 2026).lines.some((l) => l.id.includes('ni-'))).toBe(false);
    // 2027: 136,500 − 20,000 = 116,500, × 1.05 = 122,325
    expect(asset(p, 2027).closing).toBeCloseTo(122_325, 9);
    expect(line(p, 2027, 'income:dc-tax-free-cash:dc1')).toBeUndefined();
  });

  it('a fixed 3% increase each year after the first', () => {
    const p = run(facts(), [drawdown(60, { annualIncome: 20_000, increase: 'fixed', increaseRate: 0.03 })]);
    expect(line(p, 2027, 'income:dc-pension:dc1')!.amount).toBeCloseTo(20_600, 9);
    expect(line(p, 2028, 'income:dc-pension:dc1')!.amount).toBeCloseTo(21_218, 9);
    expect(line(p, 2027, 'income:dc-pension:dc1')!.explanation).toBe('Drawdown income of £20,600.00, × 1.03 with increases since 2026/27. Taxed as pension income, with no National Insurance.');
  });

  it('crystallising an amount: income comes from the part crystallised, the rest stays uncrystallised', () => {
    n = 0;
    const p = run(facts(), [drawdown(60, { crystallise: 'amount', crystalliseAmount: 40_000, annualIncome: 5_000 })]);
    const d = asset(p, 2026).dcPension!;
    // 40,000: 10,000 tax-free, 30,000 in; less 5,000 income = 25,000 × 1.05 = 26,250; 160,000 × 1.05 = 168,000
    expect(d.crystallisedInYear).toBeCloseTo(30_000, 9);
    expect(d.crystallised.closing).toBeCloseTo(26_250, 9);
    expect(d.uncrystallised.closing).toBeCloseTo(168_000, 9);
  });

  it('runs out part-way through the plan: capped at what’s left, flagged in the audit trail, then nothing', () => {
    n = 0;
    // 50,000, no growth: 12,500 tax-free, 37,500 in drawdown; 20,000 in 2026 leaves 17,500; 2027 pays 17,500 of 20,000
    const p = run(facts({ dcPensions: [pot({ fundValue: 50_000, growthRate: 0 })] }), [drawdown(60, { annualIncome: 20_000 })]);
    expect(asset(p, 2026).closing).toBeCloseTo(17_500, 9);
    expect(line(p, 2027, 'income:dc-pension:dc1')!.amount).toBeCloseTo(17_500, 9);
    expect(line(p, 2027, 'income:dc-pension:dc1')!.explanation)
      .toBe('Drawdown income of £17,500.00, capped at what was left (£20,000.00 planned). Taxed as pension income, with no National Insurance.');
    expect(asset(p, 2027).closing).toBeCloseTo(0, 9);
    expect(line(p, 2028, 'income:dc-pension:dc1')).toBeUndefined();
    expect(asset(p, 2028).closing).toBeCloseTo(0, 9);
    expect(p.warnings).toContain(
      'Ann Smith’s drawdown plan (from 60) for the Acme SIPP pension runs short in 2027/28: only £17,500.00 of the £20,000.00 planned was left in drawdown (crystallised). Each year after takes what’s left, if anything.',
    );
  });

  it('with a crystallised value already, “nothing more” draws on it alone', () => {
    const p = run(facts({ dcPensions: [pot({ crystallisedValue: 60_000 })] }), [drawdown(60, { crystallise: 'none', annualIncome: 10_000 })]);
    const d = asset(p, 2026).dcPension!;
    expect(d.crystallised.closing).toBeCloseTo(50_000 * 1.05, 9);
    expect(d.uncrystallised.closing).toBeCloseTo(140_000 * 1.05, 9);
    expect(line(p, 2026, 'income:dc-tax-free-cash:dc1')).toBeUndefined();
  });
});

describe('UFPLS', () => {
  it('a quarter of each payment tax-free, three quarters taxed, from the uncrystallised fund, to the end age', () => {
    const p = run(facts(), [ufpls(60, { annualAmount: 10_000, endAge: 61 })]);
    expect(line(p, 2026, 'income:dc-tax-free-cash:dc1')!.amount).toBeCloseTo(2_500, 9);
    expect(line(p, 2026, 'income:dc-pension:dc1')!.amount).toBeCloseTo(7_500, 9);
    expect(line(p, 2026, 'income:dc-pension:dc1')!.explanation).toBe('UFPLS of £10,000.00: the taxable 75%, £7,500.00. Taxed as pension income, with no National Insurance.');
    // 190,000 × 1.05 = 199,500; 2027: 189,500 × 1.05 = 198,975; 61 on 6 April 2027, 62 on 6 April 2028, so 2027/28 is the last
    expect(asset(p, 2026).closing).toBeCloseTo(199_500, 9);
    expect(asset(p, 2027).closing).toBeCloseTo(198_975, 9);
    expect(asset(p, 2028).withdrawals).toBe(0);
    expect(asset(p, 2028).closing).toBeCloseTo(198_975 * 1.05, 9);
    expect(asset(p, 2026).dcPension!.crystallised.closing).toBe(0);
    // 7,500 is under the personal allowance
    expect(person(p, 2026)).toMatchObject({ grossIncome: 10_000, tax: 0 });
  });

  it('several plans in a year: crystallisation first, then UFPLS, then drawdown income', () => {
    n = 0;
    // UFPLS 10,000 from 190,000 left after crystallising 10,000 (2,500 tax-free, 7,500 in); drawdown 5,000 of 7,500
    const p = run(facts(), [ufpls(60, { annualAmount: 10_000 }), drawdown(60, { crystallise: 'amount', crystalliseAmount: 10_000, annualIncome: 5_000 })]);
    const d = asset(p, 2026).dcPension!;
    expect(d.uncrystallised.withdrawals).toBeCloseTo(2_500 + 10_000, 9);
    expect(d.crystallised.withdrawals).toBeCloseTo(5_000, 9);
    expect(d.uncrystallised.closing).toBeCloseTo(180_000 * 1.05, 9);
    expect(d.crystallised.closing).toBeCloseTo(2_500 * 1.05, 9);
    expect(line(p, 2026, 'income:dc-tax-free-cash:dc1')!.amount).toBeCloseTo(2_500 + 2_500, 9);
    expect(line(p, 2026, 'income:dc-pension:dc1')!.amount).toBeCloseTo(7_500 + 5_000, 9);
  });
});

describe('when plans run', () => {
  it('ages are on 6 April: a plan from 60 for someone turning 60 on 14 March 2041 starts in 2041/42', () => {
    const march: ProjectPerson = { ...ann, dateOfBirth: '1981-03-14' };
    const p = run(facts({ people: [march] }), [ufpls(60, { annualAmount: 10_000, endAge: 61 })]);
    expect(asset(p, 2040).withdrawals).toBe(0);
    expect(asset(p, 2041).withdrawals).toBeCloseTo(10_000, 9);
    // 61 on 6 April 2042, 62 on 6 April 2043: 2042/43 is the last
    expect(asset(p, 2042).withdrawals).toBeCloseTo(10_000, 9);
    expect(asset(p, 2043).withdrawals).toBe(0);
  });

  it('not before the pot can be drawn on: a plan from 55 starts the first 6 April after 57', () => {
    const young: ProjectPerson = { ...ann, dateOfBirth: '1975-06-15' }; // 57 on 15 June 2032
    const p = run(facts({ people: [young] }), [ufpls(55, { annualAmount: 10_000 })]);
    expect(asset(p, 2032).withdrawals).toBe(0);
    expect(line(p, 2033, 'income:dc-pension:dc1')!.amount).toBeCloseTo(7_500, 9);
    expect(p.warnings).toContain('Ann Smith’s UFPLS plan (from 55) for the Acme SIPP pension would start before the pension can be drawn on (from 15 June 2032), so it starts in 2033/34.');
  });

  it('a plan that started before the projection: no new crystallisation, income from the crystallised value', () => {
    const older: ProjectPerson = { ...ann, dateOfBirth: '1960-06-15' }; // 66 in 2026
    const p = run(facts({ people: [older], dcPensions: [pot({ crystallisedValue: 100_000 })] }), [drawdown(60, { annualIncome: 10_000 })]);
    const d = asset(p, 2026).dcPension!;
    expect(d.crystallisedInYear).toBe(0);
    expect(d.crystallised.closing).toBeCloseTo(90_000 * 1.05, 9);
    expect(d.uncrystallised.closing).toBeCloseTo(100_000 * 1.05, 9);
    expect(p.warnings).toContain('Ann Smith’s drawdown plan (from 60) for the Acme SIPP pension started before 2026/27, so what it crystallised is taken to be in the pot’s crystallised value.');
  });

  it('used in the base scenario, with no warning about pension choices', () => {
    const p = run(facts(), [ufpls(60, { annualAmount: 10_000 })]);
    expect(p.warnings.some((w) => w.includes('base scenario'))).toBe(false);
    expect(asset(p, 2026).withdrawals).toBeCloseTo(10_000, 9);
  });

  it('stop at death; the survivor’s inherited pot has none', () => {
    const bob: ProjectPerson = { ...ann, id: 'p2', firstName: 'Bob', dateOfBirth: '1964-01-01', sex: 'male' };
    // Ann reaches 70 on 15 June 2036: her final year is 2036/37
    const p = run(
      facts({ people: [ann, bob], profiles: [{ personId: 'p1', ageAtDeath: 70 }, { personId: 'p2', ageAtDeath: 90 }] }),
      [ufpls(60, { annualAmount: 10_000 })],
    );
    expect(asset(p, 2036).withdrawals).toBeCloseTo(10_000, 9);
    const inherited = y(p, 2037).assets.find((a) => a.assetId === dcPensionAssetId('dc1', 'p2'))!;
    expect(inherited.withdrawals).toBe(0);
    expect(y(p, 2037).people.find((x) => x.personId === 'p2')!.grossIncome).toBe(0);
  });

  it('a plan whose params don’t fit isn’t used, with a warning', () => {
    const p = run(facts(), [event('dc_ufpls', 60, { annualAmount: -5 })]);
    expect(asset(p, 2026).withdrawals).toBe(0);
    expect(p.warnings.some((w) => w.startsWith('A DC pension withdrawal plan couldn’t be read'))).toBe(true);
  });
});

describe('the pure functions', () => {
  it('withdrawFromPot caps each step at what its part holds', () => {
    const r = withdrawFromPot({ crystallised: 1_000, uncrystallised: 4_000 }, [
      { kind: 'drawdown', planId: 'a', amount: 3_000, firstYear: 2026, factor: 1 },
      { kind: 'ufpls', planId: 'b', amount: 5_000 },
    ], null);
    expect(r.steps.map((s) => [s.step.kind, s.amount, s.capped])).toEqual([['ufpls', 4_000, true], ['drawdown', 1_000, true]]);
    expect(r).toMatchObject({ taxFree: 1_000, taxable: 3_000 + 1_000 });
  });

  it('scheduleDcPlan: the year a plan starts and ends, by the member’s age', () => {
    const plan: DcPlanFacts = { id: 'x', dcPensionId: 'dc1', startAge: 60, sortOrder: 0, eventType: 'dc_ufpls', params: { annualAmount: 1, endAge: 65, increase: 'none', increaseRate: null } };
    const access = { from: '2026-04-06', age: 55, protected: false };
    // born 15 June 1966: 60 on 6 April 2027 (59 on 6 April 2026); 65 on 6 April 2032, 66 on 6 April 2033
    expect(scheduleDcPlan(plan, '1966-06-15', access, 2026, 2060, 'x', [])).toMatchObject({ firstYear: 2027, lastYear: 2032, crystallises: true });
    // born 6 April 1966: 60 on 6 April 2026 itself
    expect(scheduleDcPlan(plan, '1966-04-06', access, 2026, 2060, 'x', [])).toMatchObject({ firstYear: 2026, lastYear: 2031 });
    expect(dcStepsForYear([scheduleDcPlan(plan, '1966-04-06', access, 2026, 2060, 'x', [])], 2032, () => 0)).toEqual([]);
  });
});
