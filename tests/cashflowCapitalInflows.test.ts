import { describe, expect, it } from 'vitest';
import { cashReserveId, checkInvariants, formatViolations, project, type CaseFacts, type GiftAidFacts, type ProjectIncome, type ProjectPerson, type Projection } from '@calc/core/cashflow';

// FAT-99: gifts, inheritances and protection payouts are capital inflows: never income, paid into the receiver's cash
// reserve, and shown apart. Design: docs/superpowers/specs/2026-12-10-capital-inflows-design.md.

const CASE = '00000000-0000-4000-8000-0000000000c1';
const person = (id: string, over: Partial<ProjectPerson> = {}): ProjectPerson => ({
  id, firstName: id === 'p1' ? 'Ann' : 'Bob', lastName: 'Smith', dateOfBirth: '1970-06-15', sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null, ...over,
});
const income = (id: string, incomeType: ProjectIncome['incomeType'], amount: number, over: Partial<ProjectIncome> = {}): ProjectIncome => ({
  id, personId: 'p1', incomeType, description: null, amount, frequency: 'annual', startTaxYear: null, endTaxYear: null,
  escalationType: 'none', escalationRate: null, employment: incomeType === 'employment' ? { bonusAmount: 0 } : null, selfEmployment: null, ...over,
});
const salary = (amount: number) => income('job', 'employment', amount);
const run = (incomes: ProjectIncome[], people: ProjectPerson[] = [person('p1')], over: Partial<CaseFacts> = {}): Projection => {
  const f: CaseFacts = {
    caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people,
    profiles: people.map((x) => ({ personId: x.id, ageAtDeath: 90 })), incomes, ...over,
  };
  const p = project(f, { id: '00000000-0000-4000-8000-0000000000d1', caseId: CASE, isBase: true, events: [] }, { overrides: [] });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const yr = (p: Projection, y: number) => p.years.find((x) => x.year === y)!;
const reserve = (p: Projection, y: number) => yr(p, y).assets.find((a) => a.assetId === cashReserveId('p1'))!;

describe('capital inflows', () => {
  const inheritance = income('inh', 'inheritance_received', 100_000, { frequency: 'one_off', startTaxYear: 2027 });

  it('an inheritance is paid into the cash reserve, not counted as income', () => {
    const without = run([salary(30_000)]);
    const p = run([salary(30_000), inheritance]);
    const py = yr(p, 2027).people[0];
    expect(py.grossIncome).toBeCloseTo(yr(without, 2027).people[0].grossIncome, 6);
    expect(py.tax).toBeCloseTo(yr(without, 2027).people[0].tax, 6);
    expect(py.capitalInflows).toEqual([{ incomeId: 'inh', incomeType: 'inheritance_received', description: null, amount: 100_000 }]);
    expect(yr(p, 2027).household.capitalInflows).toBe(100_000);
    expect(reserve(p, 2027).contributions).toBeCloseTo(reserve(without, 2027).contributions + 100_000, 6);
    expect(yr(p, 2027).lines.find((l) => l.id === '2027:inflow:inh')?.amount).toBe(100_000);
    expect(yr(p, 2026).household.capitalInflows).toBe(0);
    expect(yr(p, 2026).lines.some((l) => l.id.includes(':income:inh'))).toBe(false);
  });

  it('a monthly gift is its yearly total', () => {
    const p = run([income('gift', 'gift_received', 500, { frequency: 'monthly' })]);
    expect(yr(p, 2026).people[0].capitalInflows?.[0].amount).toBeCloseTo(6_000, 6);
    expect(yr(p, 2026).people[0].grossIncome).toBe(0);
  });

  it('a protection payout covers a year of shortfall', () => {
    // £800 of Gift Aid with no income: £200 charge, so £1,000 out and nothing in (see cashflowBandExtension)
    const giftAid: GiftAidFacts = {
      id: 'ga', personId: 'p1', assetId: null, charityName: 'Oxfam', method: 'gift_aid', employmentIncomeId: null, employerBasis: null, employerValue: null,
      employeeBasis: 'amount', employeeValue: 800, employeeAmountIsNet: true, frequency: 'annual', startTaxYear: null, endTaxYear: null, escalationType: 'none', escalationRate: null,
    };
    const short = run([], undefined, { contributions: [giftAid] });
    expect(yr(short, 2026).household.unfundedShortfall).toBeCloseTo(1_000, 6);
    const payout = income('pay', 'protection_payout', 20_000, { frequency: 'one_off', startTaxYear: 2026 });
    const p = run([payout], undefined, { contributions: [giftAid] });
    expect(yr(p, 2026).household.unfundedShortfall).toBe(0);
    expect(reserve(p, 2026).closing).toBeCloseTo(19_000, 6);
  });

  it('other tax-free income stays income', () => {
    const p = run([income('x', 'other_tax_free', 5_000)]);
    expect(yr(p, 2026).people[0].grossIncome).toBe(5_000);
    expect(yr(p, 2026).people[0].capitalInflows ?? []).toEqual([]);
  });

  it('nothing is paid after the receiver’s death', () => {
    const p = run([income('gift', 'gift_received', 1_000)], [person('p1', { dateOfBirth: '1940-01-01' })]);
    const last = p.years.at(-1)!;
    expect(last.people[0].capitalInflows?.[0].amount ?? 0).toBeGreaterThan(0);
    expect(p.years.every((y) => y.people.every((x) => x.alive || (x.capitalInflows ?? []).length === 0))).toBe(true);
  });
});

describe('the Scottish warning', () => {
  it('is one warning for the case, whichever years', () => {
    const p = run([salary(30_000)], [person('p1', { taxResidency: 'scotland' })]);
    expect(p.warnings.filter((w) => /Scottish income tax isn’t calculated yet/.test(w))).toHaveLength(1);
  });

  it('isn’t given for clients in the rest of the UK', () => {
    const p = run([salary(30_000)]);
    expect(p.warnings.some((w) => /Scottish/.test(w))).toBe(false);
  });
});
