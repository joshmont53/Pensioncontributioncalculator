import { describe, expect, it } from 'vitest';
import {
  addMonths, checkInvariants, dbPensionInYear, earlyLateMultiplier, formatViolations, indexationFactor, indexationRate, maximumTaxFreeCash, planDbPension,
  project, ratesFromConfig, resolveConfig, wholeMonthsBetween,
  type CaseFacts, type DbPensionFacts, type ProjectPerson, type Projection, type RateLookup,
} from '@calc/core/cashflow';

// FAT-64: defined benefit pensions. Hand-worked with fixed rates where possible,
// so every figure can be checked on a calculator.

const CASE = '00000000-0000-4000-8000-0000000000c1';
const scenario = { id: '00000000-0000-4000-8000-0000000000d1', caseId: CASE };
const years = resolveConfig({ fromYear: 2026, toYear: 2080, overrides: [] }).years;
const settings = (y: number) => years[y - 2026];
const rates = ratesFromConfig(years);
const lsa = (y: number) => settings(y).values['pensions.lumpSumAllowance'] as number;

const db = (over: Partial<DbPensionFacts> = {}): DbPensionFacts => ({
  id: 'db1', personId: 'p1', schemeName: 'Acme', annualPension: 14_000, pensionAsAt: '2026-06-01', inPayment: false, normalRetirementAge: 65,
  startAgeYears: null, startAgeMonths: 0, revaluationType: 'fixed', revaluationRate: 0.025, revaluationCap: null,
  increaseType: 'fixed', increaseRate: 0.03, increaseCap: null, earlyRetirementFactor: 0.04, lateRetirementFactor: 0.06,
  commutationFactor: 12, taxFreeCash: 'none', taxFreeCashAmount: null, ...over,
});
// Born 15 June 1970: 62 on 15 June 2032 (2032/33), 65 on 15 June 2035 (2035/36).
const DOB = '1970-06-15';
const plan = (facts: DbPensionFacts, warnings: string[] = []) => planDbPension(facts, DOB, 2026, 'Ann', warnings)!;
const paid = (facts: DbPensionFacts, year: number, warnings: string[] = []) => dbPensionInYear(plan(facts, warnings), year, settings, rates, 2026, warnings, 'Ann');

describe('dates', () => {
  it('adds months to a date, keeping the day where the month has it', () => {
    expect(addMonths(DOB, 62 * 12)).toBe('2032-06-15');
    expect(addMonths('1970-01-31', 1)).toBe('1970-02-28');
  });
  it('counts whole months: 15 June 2032 to 6 April 2033 is 9', () => {
    expect(wholeMonthsBetween('2032-06-15', '2033-04-06')).toBe(9);
    expect(wholeMonthsBetween('2032-04-06', '2033-04-06')).toBe(12);
    expect(wholeMonthsBetween('2033-03-15', '2033-04-06')).toBe(0);
  });
});

describe('revaluation while deferred', () => {
  it('fixed: compounds each tax year after the amount’s year up to the start (2027/28 to 2035/36: 9 years)', () => {
    const r = paid(db(), 2036);
    // 14,000 × 1.025⁹ × 1.03 (one year’s increase after 2035/36)
    expect(r.pension).toBeCloseTo(14_000 * 1.025 ** 9 * 1.03, 9);
  });
  it('CPI and RPI never go below 0, and a cap limits each year', () => {
    const fake: RateLookup = (key) => (key === 'economic.cpi' ? -0.01 : 0.07);
    expect(indexationRate('cpi', null, null, 2030, fake)).toBe(0);
    expect(indexationRate('rpi', null, 0.05, 2030, fake)).toBe(0.05);
    expect(indexationRate('rpi', null, null, 2030, fake)).toBe(0.07);
    expect(indexationRate('none', null, null, 2030, fake)).toBe(0);
    expect(indexationFactor('rpi', null, 0.05, 2026, 2028, fake)).toBeCloseTo(1.05 ** 2, 12);
  });
  it('by CPI from the settings', () => {
    const r = paid(db({ revaluationType: 'cpi', revaluationRate: null, increaseType: 'none', increaseRate: null }), 2035);
    expect(r.pension).toBeCloseTo((14_000 * indexationFactor('cpi', null, null, 2026, 2035, rates) * 9) / 12, 9);
  });
});

describe('early and late retirement', () => {
  it('4% a year simple, pro rata by month: 3 years early is 12% off, 2 years 6 months is 10%', () => {
    expect(earlyLateMultiplier({ earlyRetirementFactor: 0.04, lateRetirementFactor: 0 }, 36)).toBeCloseTo(0.88, 12);
    expect(earlyLateMultiplier({ earlyRetirementFactor: 0.04, lateRetirementFactor: 0 }, 30)).toBeCloseTo(0.9, 12);
    expect(earlyLateMultiplier({ earlyRetirementFactor: 0.04, lateRetirementFactor: 0.06 }, -18)).toBeCloseTo(1.09, 12);
  });
  it('taken at 62: revalued to 2032/33 (6 years), less 12%, 9 months paid in the first year', () => {
    const r = paid(db({ startAgeYears: 62 }), 2032);
    const atStart = 14_000 * 1.025 ** 6 * 0.88;
    expect(r.pension).toBeCloseTo((atStart * 9) / 12, 9);
    expect(r.explanation).toBe(
      '£14,000.00 a year at 65 (1 June 2026); revalued × 1.1597 to 2032/33; taken at 62, 3 years early: less 12%: £14,287.42 a year from 15 June 2032; 9 months paid this year.',
    );
    expect(paid(db({ startAgeYears: 62 }), 2033).pension).toBeCloseTo(atStart * 1.03, 9);
    expect(paid(db({ startAgeYears: 62 }), 2031).pension).toBe(0);
  });
  it('taken at 66 and 6 months (15 December 2036): plus 9%', () => {
    const r = paid(db({ startAgeYears: 66, startAgeMonths: 6 }), 2038);
    expect(r.pension).toBeCloseTo(14_000 * 1.025 ** 10 * 1.09 * 1.03 ** 2, 9);
    expect(r.explanation).toContain('taken at 66 and 6 months, 1 year and 6 months late: plus 9%');
  });
  it('before the normal minimum pension age: projected as entered, with a warning', () => {
    // born 15 June 1975, taken at 56 on 15 June 2031: the minimum is 57 from 6 April 2028
    const w: string[] = [];
    const p = planDbPension(db({ startAgeYears: 56 }), '1975-06-15', 2026, 'Ann', w)!;
    expect(dbPensionInYear(p, 2031, settings, rates, 2026, w, 'Ann').pension).toBeGreaterThan(0);
    expect(w).toEqual(['Ann’s Acme pension starts at 56, before the normal minimum pension age (57 in 2031/32). That needs a protected pension age or ill health; it’s projected as entered.']);
  });
});

describe('tax-free cash by commutation', () => {
  it('the most allowed is a quarter of 20 × the pension left plus the cash', () => {
    const P = 10_000;
    const L = maximumTaxFreeCash(P, 12);
    expect(L).toBeCloseTo((5 * P) / (0.75 + 5 / 12), 9); // £42,857.14
    expect(L).toBeCloseTo(0.25 * (20 * (P - L / 12) + L), 9);
  });
  it('maximum: paid in the start year, tax-free, and the pension is reduced by cash ÷ factor', () => {
    const r = paid(db({ startAgeYears: 62, taxFreeCash: 'maximum' }), 2032);
    const P = 14_000 * 1.025 ** 6 * 0.88;
    const L = maximumTaxFreeCash(P, 12);
    expect(r.lumpSum).toBeCloseTo(L, 9);
    expect(r.pension).toBeCloseTo(((P - L / 12) * 9) / 12, 9);
    expect(paid(db({ startAgeYears: 62, taxFreeCash: 'maximum' }), 2033).lumpSum).toBe(0);
  });
  it('an amount: as chosen, or the most allowed with a warning', () => {
    const P = 14_000 * 1.025 ** 9;
    expect(paid(db({ taxFreeCash: 'amount', taxFreeCashAmount: 30_000 }), 2035).lumpSum).toBe(30_000);
    expect(paid(db({ taxFreeCash: 'amount', taxFreeCashAmount: 30_000 }), 2035).pension).toBeCloseTo(((P - 2_500) * 9) / 12, 9);
    const w: string[] = [];
    expect(paid(db({ taxFreeCash: 'amount', taxFreeCashAmount: 900_000 }), 2035, w).lumpSum).toBeCloseTo(maximumTaxFreeCash(P, 12), 9);
    expect(w[0]).toMatch(/tax-free cash of £900,000.00 is more than the most allowed/);
  });
  it('is capped at the Lump Sum Allowance, with a warning, so less pension is given up (FAT-69)', () => {
    const w: string[] = [];
    const r = paid(db({ annualPension: 200_000, taxFreeCash: 'maximum' }), 2035, w);
    expect(r.lumpSum).toBe(lsa(2035));
    const P = 200_000 * 1.025 ** 9;
    expect(r.pension).toBeCloseTo(((P - lsa(2035) / 12) * 9) / 12, 6);
    expect(w.some((x) => /capped at the £268,275.00 left of their Lump Sum Allowance in 2035\/36 \(£[\d,.]+ wanted\), so less pension is given up/.test(x))).toBe(true);
    expect(r.lumpExplanation).toMatch(/^The most allowed, £[\d,.]+, capped at the £268,275.00 of the Lump Sum Allowance left: £268,275.00 for/);
  });
});

describe('already being paid', () => {
  it('the amount being paid, rising with the increases (RPI capped at 5%)', () => {
    const p = planDbPension(db({ inPayment: true, increaseType: 'rpi', increaseRate: null, increaseCap: 0.05 }), '1955-01-01', 2026, 'Ann', [])!;
    expect(dbPensionInYear(p, 2026, settings, rates, 2026).pension).toBe(14_000);
    expect(dbPensionInYear(p, 2030, settings, rates, 2026).pension).toBeCloseTo(14_000 * indexationFactor('rpi', null, 0.05, 2026, 2030, rates), 9);
  });
  it('a scheme not marked as paid whose start has passed isn’t projected, with a warning', () => {
    const w: string[] = [];
    expect(planDbPension(db(), '1950-01-01', 2026, 'Ann', w)).toBeNull();
    expect(w[0]).toMatch(/would have started on 1 January 2015, before the projection: mark it as being paid/);
  });
});

// ------------------------------------------------------------ in the projection

const ann: ProjectPerson = {
  id: 'p1', firstName: 'Ann', lastName: 'Smith', dateOfBirth: DOB, sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null,
};
const run = (dbPensions: DbPensionFacts[]): Projection => {
  const f: CaseFacts = {
    caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people: [ann], profiles: [{ personId: ann.id, ageAtDeath: 85 }], incomes: [], dbPensions,
  };
  const p = project(f, scenario, { overrides: [] });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const year = (p: Projection, y: number) => p.years.find((x) => x.year === y)!;

describe('in the projection', () => {
  it('the pension is taxed with no NI; the tax-free cash isn’t taxed', () => {
    const p = run([db({ startAgeYears: 62, taxFreeCash: 'maximum' })]);
    const y = year(p, 2032);
    const pension = y.lines.find((l) => l.id === '2032:income:db-pension:db1')!;
    const cash = y.lines.find((l) => l.id === '2032:income:db-tax-free-cash:db1')!;
    expect(pension).toMatchObject({ category: 'income', label: 'DB pension: Acme', dbPensionId: 'db1' });
    expect(cash).toMatchObject({ category: 'income', label: 'Tax-free cash: Acme', dbPensionId: 'db1' });
    expect(y.people[0].grossIncome).toBeCloseTo(pension.amount + cash.amount, 9);
    const pa = settings(2032).values['incomeTax.personalAllowance'] as number;
    expect(y.people[0].tax).toBeCloseTo(Math.max(0, pension.amount - pa) * 0.2, 6);
    expect(y.people[0].taxDetail!.nationalInsurance.total).toBe(0);
    expect(y.lines.find((l) => l.id === `2032:event:p1:db-start:db1`)!.explanation).toBe('Ann Smith takes their Acme pension on 15 June 2032.');
  });

  it('several schemes add up', () => {
    const p = run([db(), db({ id: 'db2', schemeName: 'Old job', inPayment: false, annualPension: 2_000, normalRetirementAge: 60 })]);
    const y = year(p, 2040);
    expect(y.lines.filter((l) => l.dbPensionId && l.category === 'income')).toHaveLength(2);
  });
});
