import { describe, expect, it } from 'vitest';
import {
  checkInvariants, formatViolations, mpaaTrigger, project, withdrawFromPot,
  type AnnuityFacts, type CaseFacts, type DbPensionFacts, type DcPensionFacts, type ProjectPerson, type Projection, type ScenarioChoice, type StatePensionFacts,
} from '@calc/core/cashflow';

// FAT-70: when the money purchase annual allowance (MPAA) is triggered. HMRC PTM056520:
// the first flexi-access drawdown income or UFPLS triggers it, from that tax year on.
// Tax-free cash alone, the State Pension, DB pensions and lifetime annuities don't.
// (Small pot lump sums don't either; they aren't modelled yet: FAT-160.)

const CASE = '00000000-0000-4000-8000-0000000000c1';
const BASE = { id: '00000000-0000-4000-8000-0000000000d1', caseId: CASE, isBase: true };
// Ann, born 6 April 1966: 60 on 6 April 2026, the projection's first day; ages are on 6 April.
const ann: ProjectPerson = {
  id: 'p1', firstName: 'Ann', lastName: 'Smith', dateOfBirth: '1966-04-06', sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null,
};
const pot = (id: string, over: Partial<DcPensionFacts> = {}): DcPensionFacts => ({
  id, personId: 'p1', provider: `Pot ${id}`, fundValue: 200_000, valueAsAt: '2026-06-01', crystallisedValue: 0,
  growthRate: null, annualCharge: null, protectedPensionAge: null, tfcRate: null, ...over,
});
const facts = (over: Partial<CaseFacts> = {}, mpaaTriggeredOn: string | null = null): CaseFacts => ({
  caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people: [ann],
  profiles: [{ personId: 'p1', ageAtDeath: 90, mpaaTriggeredOn }], incomes: [], dcPensions: [pot('a')], ...over,
});
let n = 0;
const event = (eventType: ScenarioChoice['eventType'], age: number, params: Record<string, unknown>, dcPensionId = 'a'): ScenarioChoice => ({
  id: `e${++n}`, eventType, statePensionId: null, dbPensionId: null, dcPensionId, triggerKind: 'age', triggerValue: age, sortOrder: 0, params,
});
const level = { endAge: null, increase: 'none', increaseRate: null };
const drawdown = (age: number, p: Record<string, unknown> = {}, potId = 'a') =>
  event('dc_drawdown', age, { crystallise: 'all', crystalliseAmount: null, annualIncome: 10_000, ...level, ...p }, potId);
const ufpls = (age: number, annualAmount = 10_000) => event('dc_ufpls', age, { annualAmount, ...level });
const tfcOnly = (age: number) => event('dc_tfc_only', age, { crystallise: 'all', crystalliseAmount: null });

const run = (f: CaseFacts, events: ScenarioChoice[] = []): Projection => {
  n = 0;
  const p = project(f, { ...BASE, events }, { overrides: [] });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const mpaaIn = (p: Projection, year: number) => p.years.find((y) => y.year === year)!.people.find((x) => x.personId === 'p1')!.mpaa;
/** The first tax year the MPAA applies, or null. */
const firstYear = (p: Projection) => p.years.find((y) => y.people.some((x) => x.personId === 'p1' && x.mpaa))?.year ?? null;
const events = (p: Projection) => p.years.flatMap((y) => y.lines.filter((l) => l.label === 'Triggers the MPAA'));
const mpaaWarnings = (p: Projection) => p.warnings.filter((w) => /money purchase annual allowance/.test(w));

describe('triggers', () => {
  it('the first drawdown income: from 6 April of that tax year, with an event line and a warning', () => {
    const p = run(facts(), [drawdown(62)]);
    expect(mpaaIn(p, 2027)).toBeUndefined();
    expect(mpaaIn(p, 2028)).toEqual({ triggeredOn: '2028-04-06', how: 'the first drawdown income from Pot a' });
    expect(mpaaIn(p, 2040)).toEqual(mpaaIn(p, 2028));
    expect(events(p)).toEqual([expect.objectContaining({
      id: '2028:event:p1:mpaa', personId: 'p1', dcPensionId: 'a',
      explanation: 'Ann Smith’s first drawdown income from Pot a, on 6 April 2028, triggers the money purchase annual allowance: from 2028/29, their money purchase pension contributions are limited to it (checked from Phase 4).',
    })]);
    expect(mpaaWarnings(p)).toEqual([
      'Ann Smith’s drawdown plan (from 62) for the Pot a pension triggers the money purchase annual allowance in 2028/29: pension contributions from then are limited to it.',
    ]);
  });

  it('an UFPLS', () => {
    const p = run(facts(), [ufpls(61)]);
    expect(firstYear(p)).toBe(2027);
    expect(mpaaIn(p, 2027)?.how).toBe('the first UFPLS from Pot a');
  });

  it('drawdown income from funds already crystallised, with nothing more crystallised', () => {
    const p = run(facts({ dcPensions: [pot('a', { crystallisedValue: 50_000 })] }), [drawdown(60, { crystallise: 'none' })]);
    expect(firstYear(p)).toBe(2026);
  });

  it('only once: the earliest withdrawal across all the person’s pots', () => {
    const p = run(facts({ dcPensions: [pot('a'), pot('b')] }), [drawdown(64), drawdown(61, {}, 'b')]);
    expect(firstYear(p)).toBe(2027);
    expect(mpaaIn(p, 2035)?.how).toBe('the first drawdown income from Pot b');
    expect(events(p)).toHaveLength(1);
    expect(mpaaWarnings(p)).toHaveLength(1);
  });

  it('tax-free cash first, then drawdown income later: triggered when the income starts', () => {
    const p = run(facts(), [tfcOnly(60), drawdown(63, { crystallise: 'none' })]);
    expect(firstYear(p)).toBe(2029);
  });
});

describe('triggered before the projection', () => {
  it('applies from the first year, with a note, and later withdrawals don’t trigger it again', () => {
    const p = run(facts({}, '2022-05-01'), [drawdown(62)]);
    expect(mpaaIn(p, 2026)).toEqual({ triggeredOn: '2022-05-01', how: 'before the projection' });
    expect(mpaaIn(p, 2030)?.triggeredOn).toBe('2022-05-01');
    const note = p.years[0].lines.find((l) => l.id === '2026:note:p1:mpaa');
    expect(note?.explanation).toBe('Triggered on 1 May 2022, before the projection: it applies to their money purchase pension contributions (checked from Phase 4).');
    expect(events(p)).toEqual([]);
    expect(mpaaWarnings(p)).toEqual([]);
  });

  it('a date after the projection starts applies from its tax year', () => {
    const p = run(facts({}, '2028-01-10'));
    expect(firstYear(p)).toBe(2027);
    expect(p.years[0].lines.find((l) => l.id === '2026:note:p1:mpaa')?.explanation).toMatch(/it applies from 2027\/28/);
  });
});

describe('doesn’t trigger', () => {
  it('tax-free cash only', () => {
    const p = run(facts(), [tfcOnly(60)]);
    expect(firstYear(p)).toBeNull();
    expect(mpaaWarnings(p)).toEqual([]);
  });

  it('crystallising into drawdown with no income', () => {
    expect(firstYear(run(facts(), [drawdown(60, { annualIncome: 0 })]))).toBeNull();
  });

  it('a drawdown plan with nothing to pay it from', () => {
    // nothing crystallised and nothing more crystallised: the income is capped at £0
    expect(firstYear(run(facts(), [drawdown(60, { crystallise: 'none' })]))).toBeNull();
  });

  it('the State Pension, a DB pension or a lifetime annuity, with no DC withdrawals', () => {
    const sp: StatePensionFacts = {
      id: 'sp1', personId: 'p1', forecastWeekly: 230, basicWeekly: null, additionalWeekly: null, weeklyAsAt: '2026-06-01',
      qualifyingYears: null, qualifyingYearsAsAt: null, continueAccruing: false, deferralYears: 0,
    };
    const db: DbPensionFacts = {
      id: 'db1', personId: 'p1', schemeName: 'Acme', annualPension: 20_000, pensionAsAt: '2026-06-01', inPayment: false, normalRetirementAge: 62,
      startAgeYears: null, startAgeMonths: 0, revaluationType: 'none', revaluationRate: null, revaluationCap: null,
      increaseType: 'none', increaseRate: null, increaseCap: null, earlyRetirementFactor: 0.04, lateRetirementFactor: 0.06,
      commutationFactor: 12, taxFreeCash: 'maximum', taxFreeCashAmount: null,
    };
    const annuity: AnnuityFacts = {
      id: 'an1', personId: 'p1', provider: 'Life Co', annualAmount: 5_000, amountAsAt: '2026-06-01', increaseType: 'none', increaseRate: null, increaseCap: null, endDate: null,
    };
    const p = run(facts({ statePensions: [sp], dbPensions: [db], annuities: [annuity] }), [tfcOnly(60)]);
    expect(p.years.some((y) => y.people[0].grossIncome > 0 && y.year >= 2033)).toBe(true);
    expect(firstYear(p)).toBeNull();
  });
});

describe('a pot’s year', () => {
  it('names the first drawdown income or UFPLS paid, and nothing for crystallising alone', () => {
    const steps = [
      { kind: 'crystallise' as const, planId: 'c', amount: 'all' as const },
      { kind: 'drawdown' as const, planId: 'd', amount: 5_000, firstYear: 2026, factor: 1 },
    ];
    expect(mpaaTrigger(withdrawFromPot({ crystallised: 0, uncrystallised: 100_000 }, steps, null))).toEqual({ kind: 'drawdown', planId: 'd' });
    expect(mpaaTrigger(withdrawFromPot({ crystallised: 0, uncrystallised: 100_000 }, [steps[0]], null))).toBeNull();
    expect(mpaaTrigger(withdrawFromPot({ crystallised: 0, uncrystallised: 0 }, [{ kind: 'ufpls', planId: 'u', amount: 5_000 }], null))).toBeNull();
    expect(mpaaTrigger(withdrawFromPot({ crystallised: 0, uncrystallised: 10_000 }, [{ kind: 'ufpls', planId: 'u', amount: 5_000 }], null))).toEqual({ kind: 'ufpls', planId: 'u' });
  });
});
