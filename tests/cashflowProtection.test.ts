import { describe, expect, it } from 'vitest';
import {
  cashReserveId, checkInvariants, dateAtAge, formatViolations, monthsInForce, policyTitle, premiumDates, project, ProtectionChangeParamsSchema,
  ProtectionPolicySaveSchema, resolveYearConfig,
  type CaseFacts, type PolicyFacts, type ProjectIncome, type ProjectPerson, type Projection, type ScenarioChoice,
} from '@calc/core/cashflow';

// FAT-104: protection policies' premiums in the projection. Plan and rulings: docs/superpowers/plans/2026-12-13-protection.md.

const CASE = '00000000-0000-4000-8000-0000000000c1';
const person = (id: string, firstName: string, dateOfBirth = '1980-06-15'): ProjectPerson => ({
  id, firstName, lastName: 'Smith', dateOfBirth, sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null,
});
const ann = person('p1', 'Ann');
const bob = person('p2', 'Bob', '1977-01-10');
const job = (amount: number, personId = 'p1', endTaxYear: number | null = null): ProjectIncome => ({
  id: `job-${personId}`, personId, incomeType: 'employment', description: null, amount, frequency: 'annual', startTaxYear: null, endTaxYear,
  escalationType: 'none', escalationRate: null, employment: { bonusAmount: 0 }, selfEmployment: null,
});
const policy = (over: Partial<PolicyFacts> = {}): PolicyFacts => ({
  id: 'pol', policyType: 'life', lifeKind: 'level_term', basis: 'single', startDate: null, endDate: '2046-04-01', endAge: null,
  premiumAmount: 30, premiumFrequency: 'monthly', premiumBasis: 'guaranteed', employmentIncomeId: null, premiumPaidBy: 'me', lives: ['p1'],
  coverAmount: 200_000, benefitAmount: null, coverFallsWith: null, ...over,
});
const run = (over: Partial<CaseFacts>, events: ScenarioChoice[] = [], people: ProjectPerson[] = [ann], deaths: Record<string, number> = {}): Projection => {
  const f: CaseFacts = {
    caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people,
    profiles: people.map((p) => ({ personId: p.id, ageAtDeath: deaths[p.id] ?? 90 })), incomes: [job(40_000)], ...over,
  };
  const p = project(f, { id: '00000000-0000-4000-8000-0000000000d1', caseId: CASE, isBase: true, events }, { overrides: [] });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const yr = (p: Projection, y: number) => p.years.find((x) => x.year === y)!;
const premium = (p: Projection, y: number, id = 'pol') => yr(p, y).protection?.find((x) => x.policyId === id)?.premium ?? 0;
const change = (change: 'stop_paying' | 'take_out', year: number): ScenarioChoice => ({
  id: `chg-${change}`, eventType: 'protection_change', statePensionId: null, dbPensionId: null, policyId: 'pol', triggerKind: 'tax_year', triggerValue: year, params: { change },
});

describe('when premiums are due', () => {
  it('on the 6th of each month, April to March', () => {
    expect(premiumDates(2026)).toEqual(['2026-04-06', '2026-05-06', '2026-06-06', '2026-07-06', '2026-08-06', '2026-09-06', '2026-10-06', '2026-11-06', '2026-12-06', '2027-01-06', '2027-02-06', '2027-03-06']);
  });

  it('counts the months in force: from the start, before the end', () => {
    expect(monthsInForce(2026, { from: null, to: null })).toBe(12);
    // ends 1 March 2036: the March premium isn't due
    expect(monthsInForce(2035, { from: null, to: '2036-03-01' })).toBe(11);
    // started 15 September 2027: October to March
    expect(monthsInForce(2027, { from: '2027-09-15', to: null })).toBe(6);
  });

  it('an age is reached on the birthday', () => {
    expect(dateAtAge('1980-06-15', 60)).toBe('2040-06-15');
    expect(dateAtAge('1984-02-29', 61)).toBe('2045-03-01');
  });
});

describe('premiums in the projection', () => {
  it('£30 a month is £360 a year, from the cash reserve, with an audit line', () => {
    const p = run({ protectionPolicies: [policy()] });
    expect(premium(p, 2026)).toBeCloseTo(360, 6);
    expect(yr(p, 2026).household.protectionPremiums).toBeCloseTo(360, 6);
    const none = run({});
    expect(yr(p, 2026).household.outgoings - yr(none, 2026).household.outgoings).toBeCloseTo(360, 6);
    const reserve = (x: Projection) => yr(x, 2026).assets.find((a) => a.assetId === cashReserveId('p1'))!.closing;
    expect(reserve(none) - reserve(p)).toBeCloseTo(360, 6);
    const line = yr(p, 2026).lines.find((l) => l.id === '2026:outgoing:protection:pol')!;
    expect(line).toMatchObject({ category: 'outgoing', personId: 'p1', label: 'Premium: Ann’s life cover', amount: 360 });
    expect(line.explanation).toBe('Life cover: £30.00 a month, guaranteed; all year. From the cash reserve.');
  });

  it('stops at the term’s end: 11 months in the last year, none after', () => {
    const p = run({ protectionPolicies: [policy({ endDate: '2036-03-01' })] });
    expect(premium(p, 2035)).toBeCloseTo(330, 6);
    expect(premium(p, 2036)).toBe(0);
    expect(yr(p, 2036).protection).toBeUndefined();
  });

  it('starts when it was taken out', () => {
    expect(premium(run({ protectionPolicies: [policy({ startDate: '2027-09-15' })] }), 2026)).toBe(0);
    expect(premium(run({ protectionPolicies: [policy({ startDate: '2027-09-15' })] }), 2027)).toBeCloseTo(180, 6);
  });

  it('an annual premium is paid a twelfth a month; an indexed one rises with RPI', () => {
    expect(premium(run({ protectionPolicies: [policy({ premiumAmount: 600, premiumFrequency: 'annual', startDate: '2027-09-15' })] }), 2027)).toBeCloseTo(300, 6);
    const rpi = resolveYearConfig(2027, { overrides: [], caseId: CASE, scenarioId: null }).values['economic.rpi'] as number;
    const p = run({ protectionPolicies: [policy({ premiumBasis: 'indexed' })] });
    expect(premium(p, 2026)).toBeCloseTo(360, 6);
    expect(premium(p, 2027)).toBeCloseTo(360 * (1 + rpi), 6);
    expect(premium(run({ protectionPolicies: [policy({ premiumBasis: 'reviewable' })] }), 2030)).toBeCloseTo(360, 6);
  });

  it('income protection stops at the age: Ann is 60 on 15 June 2040', () => {
    const ip = policy({ policyType: 'income_protection', lifeKind: null, endDate: null, endAge: 60, premiumAmount: 45, coverAmount: null, benefitAmount: 2_500 });
    const p = run({ protectionPolicies: [ip] });
    expect(premium(p, 2039)).toBeCloseTo(540, 6);
    expect(premium(p, 2040)).toBeCloseTo(135, 6); // April, May and June
    expect(premium(p, 2041)).toBe(0);
  });

  it('through a job, only while the job pays', () => {
    const p = run({ incomes: [job(40_000, 'p1', 2030)], protectionPolicies: [policy({ employmentIncomeId: 'job-p1' })] });
    expect(premium(p, 2030)).toBeCloseTo(360, 6);
    expect(premium(p, 2031)).toBe(0);
  });

  it('paid by the employer (FAT-198): no outgoing in any year, the premium entered or not', () => {
    for (const premiumAmount of [30, null]) {
      const p = run({ incomes: [job(40_000, 'p1', 2030)], protectionPolicies: [policy({ employmentIncomeId: 'job-p1', premiumPaidBy: 'employer', premiumAmount })] });
      for (const y of p.years) {
        expect(premium(p, y.year)).toBe(0);
        expect(y.lines.some((l) => l.id.includes(':outgoing:protection:'))).toBe(false);
      }
    }
  });

  it('paid by me through a job (FAT-198): as before, only while the job pays', () => {
    const p = run({ incomes: [job(40_000, 'p1', 2030)], protectionPolicies: [policy({ employmentIncomeId: 'job-p1', premiumPaidBy: 'me' })] });
    expect(premium(p, 2026)).toBeCloseTo(360, 6);
    expect(premium(p, 2030)).toBeCloseTo(360, 6);
    expect(premium(p, 2031)).toBe(0);
  });

  it('a single life’s stops after their death; paid in the year of it', () => {
    // Ann dies at 50: born June 1980, so in 2030/31
    const p = run({ protectionPolicies: [policy()] }, [], [ann, bob], { p1: 50 });
    expect(premium(p, 2030)).toBeCloseTo(360, 6);
    expect(premium(p, 2031)).toBe(0);
  });

  it('joint first death: half each, stops after the first death; joint second death: the survivor pays it all', () => {
    const first = run({ protectionPolicies: [policy({ basis: 'joint_first', lives: ['p1', 'p2'] })] }, [], [ann, bob], { p1: 50 });
    expect(yr(first, 2026).protection![0].payers).toEqual([{ personId: 'p1', share: 0.5 }, { personId: 'p2', share: 0.5 }]);
    expect(yr(first, 2026).lines.find((l) => l.id === '2026:outgoing:protection:pol')!.personId).toBeUndefined();
    expect(premium(first, 2031)).toBe(0);
    const second = run({ protectionPolicies: [policy({ basis: 'joint_second', lives: ['p1', 'p2'] })] }, [], [ann, bob], { p1: 50 });
    expect(premium(second, 2031)).toBeCloseTo(360, 6);
    expect(yr(second, 2031).protection![0].payers).toEqual([{ personId: 'p2', share: 1 }]);
  });

  it('a scenario stops paying it, or takes it out, from 6 April of a tax year', () => {
    expect(premium(run({ protectionPolicies: [policy()] }, [change('stop_paying', 2030)]), 2029)).toBeCloseTo(360, 6);
    expect(premium(run({ protectionPolicies: [policy()] }, [change('stop_paying', 2030)]), 2030)).toBe(0);
    expect(premium(run({ protectionPolicies: [policy()] }, [change('take_out', 2028)]), 2027)).toBe(0);
    expect(premium(run({ protectionPolicies: [policy()] }, [change('take_out', 2028)]), 2028)).toBeCloseTo(360, 6);
  });

  it('a policy on someone who isn’t a client says so, and isn’t paid', () => {
    const p = run({ protectionPolicies: [policy({ lives: ['p9'] })] });
    expect(premium(p, 2026)).toBe(0);
    expect(p.warnings.some((w) => w.includes('covers someone who isn’t a client'))).toBe(true);
  });
});

describe('titles, as the board', () => {
  const names = (id: string) => ({ p1: 'Ann', p2: 'Bob' })[id as 'p1' | 'p2'];
  it.each([
    [{ policyType: 'life', lifeKind: 'decreasing_term', basis: 'single', coverFallsWith: 'mortgage', lives: ['p2'] }, 'Bob’s mortgage life cover'],
    [{ policyType: 'life', lifeKind: 'level_term', basis: 'single', coverFallsWith: null, lives: ['p1'] }, 'Ann’s life cover'],
    [{ policyType: 'life', lifeKind: 'level_term', basis: 'joint_second', coverFallsWith: null, lives: ['p1', 'p2'] }, 'Joint life cover, second death'],
    [{ policyType: 'critical_illness', lifeKind: null, basis: 'joint_first', coverFallsWith: null, lives: ['p1', 'p2'] }, 'Critical illness, first claim'],
    [{ policyType: 'income_protection', lifeKind: null, basis: 'single', coverFallsWith: null, lives: ['p1'] }, 'Ann’s income protection'],
    [{ policyType: 'family_income_benefit', lifeKind: null, basis: 'single', coverFallsWith: null, lives: ['p2'] }, 'Bob’s family income benefit'],
  ] as const)('%o is "%s"', (p, title) => {
    expect(policyTitle({ ...p, lives: [...p.lives] }, names)).toBe(title);
  });
});

describe('the data', () => {
  const ok = { caseId: CASE, clientId: CASE, premiumAmount: 30, premiumFrequency: 'monthly', premiumBasis: 'guaranteed' } as const;
  const issues = (v: unknown) => {
    const r = ProtectionPolicySaveSchema.safeParse(v);
    return r.success ? [] : r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
  };
  it('life cover needs its type, cover, trust and payout; a term needs its end; whole of life has none', () => {
    const life = { ...ok, policyType: 'life', lifeKind: 'level_term', basis: 'single', coverAmount: 100_000, endDate: '2040-04-01', inTrust: true, payoutTo: 'survivor_cash', lives: [CASE] };
    expect(issues(life)).toEqual([]);
    expect(issues({ ...life, endDate: null })).toEqual(['endDate: Enter when it ends']);
    expect(issues({ ...life, lifeKind: 'whole_of_life' })).toEqual(['endDate: Whole of life has no end']);
    expect(issues({ ...life, lifeKind: 'decreasing_term' })).toEqual(['coverFallsWith: Choose what it falls in line with']);
    expect(issues({ ...life, salaryMultiple: 4, coverAmount: null })).toEqual(['salaryMultiple: A salary multiple needs the job']);
    expect(issues({ ...life, basis: 'joint_first' })).toEqual(['lives: A joint policy covers two people']);
    expect(issues({ ...life, waitingWeeks: 13 })).toEqual(['waitingWeeks: A life cover policy doesn’t have this']);
  });
  it('who pays (FAT-198): the employer only through a job, and then the premium is optional', () => {
    const life = { ...ok, policyType: 'life', lifeKind: 'level_term', basis: 'single', coverAmount: 100_000, endDate: '2040-04-01', inTrust: true, payoutTo: 'survivor_cash', lives: [CASE] };
    const throughJob = { ...life, employmentIncomeId: CASE };
    expect(ProtectionPolicySaveSchema.parse(life).premiumPaidBy).toBe('me');
    expect(issues({ ...throughJob, premiumPaidBy: 'employer', premiumAmount: null })).toEqual([]);
    expect(issues({ ...life, premiumPaidBy: 'employer' })).toEqual(['premiumPaidBy: Only cover through a job can be paid by the employer']);
    expect(issues({ ...throughJob, premiumPaidBy: 'me', premiumAmount: null })).toEqual(['premiumAmount: Enter the premium']);
    expect(issues({ ...throughJob, premiumPaidBy: 'someone' })).toEqual(['premiumPaidBy: Choose who pays the premium']);
  });
  it('income protection: one person, the benefit, waiting period, when it stops and the age', () => {
    const ip = { ...ok, policyType: 'income_protection', basis: 'single', benefitAmount: 2_500, waitingWeeks: 13, benefitPeriod: 'to_age', endAge: 60, benefitIncrease: 'level', lives: [CASE] };
    expect(issues(ip)).toEqual([]);
    expect(issues({ ...ip, waitingWeeks: 6 })).toEqual(['waitingWeeks: Choose the waiting period']);
    expect(issues({ ...ip, benefitIncrease: 'rate' })).toEqual(['benefitIncreaseRate: Enter the rate']);
  });
  it('a change is stop paying or take out', () => {
    expect(ProtectionChangeParamsSchema.safeParse({ change: 'take_out' }).success).toBe(true);
    expect(ProtectionChangeParamsSchema.safeParse({ change: 'cancel' }).success).toBe(false);
  });
});
