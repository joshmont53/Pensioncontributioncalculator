import { describe, expect, it } from 'vitest';
import {
  checkInvariants, dcPensionAssetId, formatViolations, IncomeSaveSchema, lastWorkingYear, project, retirementAgeIn, retirementAgesFor, RetirementAgeSaveSchema,
  type CaseFacts, type ContributionFacts, type ProjectIncome, type ProjectPerson, type Projection,
} from '@calc/core/cashflow';

// FAT-199: a planned retirement age per person, per scenario, and incomes that end "at retirement". Ages are taken on
// 6 April: retiring at 60 means the last tax year paid is the one before the first the person is 60 on 6 April.

const CASE = '00000000-0000-4000-8000-0000000001a1';
const BASE = '00000000-0000-4000-8000-0000000001b1';
const EARLY = '00000000-0000-4000-8000-0000000001b2';
const LATE = '00000000-0000-4000-8000-0000000001b3';
// Ann, born 14 March 1981: 60 on 6 April 2041, 58 on 6 April 2039
const ann: ProjectPerson = { id: 'p1', firstName: 'Ann', lastName: 'Smith', dateOfBirth: '1981-03-14', sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null };
const job = (over: Partial<ProjectIncome> = {}): ProjectIncome => ({
  id: 'job', personId: 'p1', incomeType: 'employment', description: 'Salary at Example Ltd', amount: 62_000, frequency: 'annual', startTaxYear: null, endTaxYear: null,
  escalationType: 'none', escalationRate: null, employment: { bonusAmount: 0 }, selfEmployment: null, endAtRetirement: true, ...over,
});
const pot = { id: 'pot', personId: 'p1', provider: 'Acme', fundValue: 50_000, valueAsAt: '2026-06-01', crystallisedValue: 0, growthRate: 0, annualCharge: null, protectedPensionAge: null };
const employer: ContributionFacts = {
  id: 'emp', personId: 'p1', assetId: 'pot', employmentIncomeId: 'job', method: 'employer_only', employeeBasis: null, employeeValue: null, employeeAmountIsNet: false,
  employerBasis: 'amount', employerValue: 5_000, frequency: 'annual', startTaxYear: null, endTaxYear: null, escalationType: 'none', escalationRate: null,
};
const run = (incomes: ProjectIncome[], scenarioId: string, retirementAges: Record<string, number> | undefined, over: Partial<CaseFacts> = {}): Projection => {
  const f: CaseFacts = {
    caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people: [ann],
    profiles: [{ personId: 'p1', ageAtDeath: 90 }], incomes, ...over,
  };
  const p = project(f, { id: scenarioId, caseId: CASE, isBase: scenarioId === BASE, events: [], ...(retirementAges ? { retirementAges } : {}) }, { overrides: [] });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
// the salary's own line, as State Pension and interest are income too
const pay = (p: Projection, y: number) => p.years.find((x) => x.year === y)!.lines.find((l) => l.id === `${y}:income:job`)?.amount ?? 0;
const lastPaid = (p: Projection) => Math.max(...p.years.filter((y) => pay(p, y.year) > 0).map((y) => y.year));

const row = (scenarioId: string, age: number) => ({ scenarioId, personId: 'p1', retirementAge: age });

describe('the last working tax year', () => {
  it('is the one before the first tax year they’re that age on 6 April', () => {
    expect(lastWorkingYear('1981-03-14', 60)).toBe(2040); // 60 on 14 March 2041, so on 6 April 2041: last year 2040/41
    expect(lastWorkingYear('1981-03-14', 58)).toBe(2038);
    expect(lastWorkingYear('1981-04-06', 60)).toBe(2040); // 60 on 6 April 2041 itself
    expect(lastWorkingYear('1981-04-07', 60)).toBe(2041); // a day later: still 59 on 6 April 2041
  });
});

describe('a scenario’s retirement ages', () => {
  const rows = [row(BASE, 60), row(EARLY, 58)];
  it('a scenario uses its own, else the base scenario’s', () => {
    expect(retirementAgesFor(rows, BASE, BASE)).toEqual({ p1: 60 });
    expect(retirementAgesFor(rows, EARLY, BASE)).toEqual({ p1: 58 });
    expect(retirementAgesFor(rows, LATE, BASE)).toEqual({ p1: 60 });
    expect(retirementAgeIn(rows, EARLY, BASE, 'p1')).toEqual({ age: 58, from: 'scenario' });
    expect(retirementAgeIn(rows, LATE, BASE, 'p1')).toEqual({ age: 60, from: 'base' });
    expect(retirementAgeIn([row(EARLY, 58)], BASE, BASE, 'p1')).toBeNull();
  });

  it('changing scenario B’s age never changes scenario A’s or the base’s', () => {
    const changed = [row(BASE, 60), row(EARLY, 58), row(LATE, 67)];
    expect(retirementAgesFor(changed, EARLY, BASE)).toEqual(retirementAgesFor(rows, EARLY, BASE));
    expect(retirementAgesFor(changed, BASE, BASE)).toEqual(retirementAgesFor(rows, BASE, BASE));
    expect(retirementAgesFor(changed, LATE, BASE)).toEqual({ p1: 67 });
  });

  it('only whole years from 16 to 100', () => {
    expect(RetirementAgeSaveSchema.safeParse({ personId: BASE, retirementAge: 60 }).success).toBe(true);
    expect(RetirementAgeSaveSchema.safeParse({ personId: BASE, retirementAge: null }).success).toBe(true);
    expect(RetirementAgeSaveSchema.safeParse({ personId: BASE, retirementAge: 60.5 }).success).toBe(false);
    expect(RetirementAgeSaveSchema.safeParse({ personId: BASE, retirementAge: 15 }).success).toBe(false);
    expect(RetirementAgeSaveSchema.safeParse({ personId: BASE, retirementAge: 101 }).success).toBe(false);
  });
});

describe('an income that ends at retirement', () => {
  it('stops in the right tax year in each scenario: 2040/41 at 60, 2038/39 at 58', () => {
    const base = run([job()], BASE, { p1: 60 });
    const early = run([job()], EARLY, { p1: 58 });
    expect(lastPaid(base)).toBe(2040);
    expect(lastPaid(early)).toBe(2038);
    expect(pay(base, 2039)).toBe(62_000);
    expect(pay(early, 2039)).toBe(0);
  });

  it('the same facts give the same result whatever another scenario does', () => {
    const facts = [job()];
    const before = run(facts, BASE, { p1: 60 });
    run(facts, LATE, { p1: 67 });
    const after = run(facts, BASE, { p1: 60 });
    expect(after.years.map((y) => pay(after, y.year))).toEqual(before.years.map((y) => pay(before, y.year)));
    expect(facts[0].endTaxYear).toBeNull(); // the facts are never changed
  });

  it('workplace pension contributions through the job stop with it', () => {
    const p = run([job()], EARLY, { p1: 58 }, { dcPensions: [pot], contributions: [employer] });
    const into = (y: number) => p.years.find((x) => x.year === y)!.assets.find((a) => a.assetId === dcPensionAssetId('pot'))!.contributions;
    expect(into(2038)).toBe(5_000);
    expect(into(2039)).toBe(0);
  });

  it('keeps running, with a warning, when the person has no retirement age in the scenario', () => {
    const p = run([job()], LATE, undefined);
    expect(pay(p, 2050)).toBe(62_000);
    expect(p.warnings).toContain('“Salary at Example Ltd” ends at retirement, but Ann has no retirement age in this scenario, so it keeps running. Set one on People.');
  });

  it('isn’t paid, with a warning, when retirement comes before its first tax year', () => {
    const p = run([job({ startTaxYear: 2040 })], EARLY, { p1: 58 });
    expect(p.years.every((y) => pay(p, y.year) === 0)).toBe(true);
    expect(p.warnings.some((w) => w.includes('ends at Ann’s retirement at 58 (last tax year 2038/39), before its first tax year, 2040/41, so it isn’t paid'))).toBe(true);
  });

  it('an income with an end year ignores the retirement age', () => {
    const p = run([job({ endAtRetirement: false, endTaxYear: 2045 })], EARLY, { p1: 58 });
    expect(lastPaid(p)).toBe(2045);
  });
});

describe('saving an income that ends at retirement', () => {
  const base = { caseId: CASE, clientId: CASE, personId: BASE, incomeType: 'employment' as const, amount: 1, frequency: 'annual' as const, escalationType: 'salary' as const, endAtRetirement: true };
  const errors = (v: object) => { const r = IncomeSaveSchema.safeParse(v); return r.success ? [] : r.error.issues.map((i) => i.message); };
  it('needs a recurring income with a recipient, and no last tax year', () => {
    expect(errors(base)).toEqual([]);
    expect(errors({ ...base, endTaxYear: 2040 })).toContain('An income that ends at retirement has no last tax year');
    expect(errors({ ...base, incomeType: 'other_taxable', frequency: 'one_off', escalationType: 'none' })).toContain('A one-off can’t end at retirement');
    expect(errors({ ...base, incomeType: 'gift_received', escalationType: 'none' })).toContain('Only earnings and other regular income can end at retirement');
  });
});
