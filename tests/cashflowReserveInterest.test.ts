import { describe, expect, it } from 'vitest';
import {
  cashReserveId, checkInvariants, formatViolations, project,
  type CaseFacts, type OverrideRow, type ProjectIncome, type ProjectPerson, type Projection,
} from '@calc/core/cashflow';

// FAT-109: the cash reserve earns interest at the cash interest setting (3% from 2026/27), on its balance on 6 April.
// The interest stays in the reserve and is the owner's savings income, taxed by FAT-72's rules. Figures are worked by
// hand from the shipped settings: personal allowance £12,570, basic rate band £37,700 at 20%, NI 8% from £12,570,
// savings allowance £1,000 for a basic rate taxpayer, savings rates 20% in 2026/27 and 24% from 2027/28.

const CASE = '00000000-0000-4000-8000-0000000000c1';
const BASE = { id: '00000000-0000-4000-8000-0000000000d1', caseId: CASE, isBase: true };
const ann: ProjectPerson = {
  id: 'p1', firstName: 'Ann', lastName: 'Smith', dateOfBirth: '1966-04-06', sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null,
};
const salary: ProjectIncome = {
  id: 'salary', personId: 'p1', incomeType: 'employment', description: null, amount: 30_000, frequency: 'annual', startTaxYear: null, endTaxYear: 2028,
  escalationType: 'none', escalationRate: null, employment: { bonusAmount: 0 }, selfEmployment: null,
};
const facts: CaseFacts = {
  caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people: [ann], profiles: [{ personId: 'p1', ageAtDeath: 90 }], incomes: [salary],
};
const cashRate = (value: number): OverrideRow => ({
  id: 'cash', scope: 'case', caseId: CASE, scenarioId: null, key: 'economic.cashReturn', value, fromTaxYear: null, toTaxYear: null, note: null, uprateBy: null,
});
const run = (overrides: OverrideRow[] = []): Projection => {
  const p = project(facts, BASE, { overrides });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const y = (p: Projection, year: number) => p.years.find((x) => x.year === year)!;
const reserve = (p: Projection, year: number) => y(p, year).assets.find((a) => a.assetId === cashReserveId('p1'))!;
const line = (p: Projection, year: number, id: string) => y(p, year).lines.find((l) => l.id === `${year}:${id}`);

// Salary £30,000: income tax (£30,000 − £12,570) × 20% = £3,486; NI £17,430 × 8% = £1,394.40; take-home £25,119.60.
const NET = 25_119.6;

describe('interest on the cash reserve', () => {
  const p = run();

  it('nothing in the first year: the reserve starts empty', () => {
    expect(reserve(p, 2026)).toMatchObject({ opening: 0, growth: 0, contributions: expect.closeTo(NET, 6), closing: expect.closeTo(NET, 6) });
    expect(line(p, 2026, 'income:savings-interest:cash-reserve:p1')).toBeUndefined();
  });

  it('3% of the balance on 6 April, kept in the reserve, inside the savings allowance', () => {
    // £25,119.60 × 3% = £753.588, under the £1,000 allowance: no tax
    const r = reserve(p, 2027);
    expect(r.opening).toBeCloseTo(NET, 6);
    expect(r.growth).toBeCloseTo(753.588, 6);
    expect(r.contributions).toBeCloseTo(NET, 6);
    expect(r.closing).toBeCloseTo(NET + 753.588 + NET, 6);
    expect(line(p, 2027, 'income:savings-interest:cash-reserve:p1')).toMatchObject({
      amount: expect.closeTo(753.588, 6), label: 'Savings interest: cash reserve',
      explanation: '3% (the cash interest setting) on £25,119.60, the cash reserve on 6 April. It stays in the reserve. Taxed as savings income.',
    });
    const ann27 = y(p, 2027).people[0];
    expect(ann27.grossIncome).toBeCloseTo(30_753.588, 6);
    expect(ann27.taxDetail?.savingsTax?.tax ?? 0).toBeCloseTo(0, 9);
    // it isn't paid straight into a plan: it's cash savings, on the bar as take-home income
    expect(y(p, 2027).household.intoPlans).toBeCloseTo(0, 9);
  });

  it('taxed as savings income above the allowance, the tax paid from the year’s surplus', () => {
    // 6 April 2028: £25,119.60 + £753.588 + £25,119.60 = £50,992.788; × 3% = £1,529.78364.
    // £1,000 allowance, £529.78364 at 24% = £127.1480736
    const r = reserve(p, 2028);
    expect(r.opening).toBeCloseTo(50_992.788, 6);
    expect(r.growth).toBeCloseTo(1_529.78364, 6);
    expect(y(p, 2028).people[0].taxDetail?.savingsTax?.tax).toBeCloseTo(127.1480736, 6);
    expect(r.contributions).toBeCloseTo(NET - 127.1480736, 6);
    expect(r.closing).toBeCloseTo(50_992.788 + 1_529.78364 + NET - 127.1480736, 6);
  });

  it('after the salary stops, the interest is the income and stays in the reserve', () => {
    // 2029/30: no salary; the interest is inside the personal allowance, so no tax, and nothing is spent
    const r = reserve(p, 2029);
    expect(r.growth).toBeCloseTo(r.opening * 0.03, 6);
    expect(r.contributions).toBeCloseTo(0, 6);
    expect(r.withdrawals).toBeCloseTo(0, 6);
    expect(r.closing).toBeCloseTo(r.opening * 1.03, 6);
    expect(y(p, 2029).household.tax).toBeCloseTo(0, 9);
  });

  it('follows the cash interest setting', () => {
    // at 5%: £25,119.60 × 5% = £1,255.98; £255.98 over the allowance at 24% = £61.4352
    const q = run([cashRate(0.05)]);
    expect(reserve(q, 2027).growth).toBeCloseTo(1_255.98, 6);
    expect(line(q, 2027, 'income:savings-interest:cash-reserve:p1')?.explanation).toMatch(/^5% \(the cash interest setting\) on £25,119\.60/);
    expect(y(q, 2027).people[0].taxDetail?.savingsTax?.tax).toBeCloseTo(61.4352, 6);
    // at 0% the reserve earns nothing
    expect(reserve(run([cashRate(0)]), 2027).growth).toBe(0);
  });
});
