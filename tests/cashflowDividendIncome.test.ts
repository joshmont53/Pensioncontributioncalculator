import { describe, expect, it } from 'vitest';
import {
  checkInvariants, formatViolations, project,
  type CaseFacts, type CashAccountFacts, type ProjectIncome, type ProjectPerson, type Projection,
} from '@calc/core/cashflow';

// FAT-76: business income in the projection. Company dividends are taxed as
// dividends (stacked above all other income, no NI); partnership profits pay
// income tax and Class 4. Figures worked by hand from the 2026/27 settings:
// allowance £12,570 (tapered £1 for £2 over £100,000), basic rate band
// £37,700, dividend allowance £500, dividend rates 10.75% / 35.75% / 39.35%,
// Class 1 8% / 2% from £12,570 to £50,270, Class 4 6% / 2% on the same.

const CASE = '00000000-0000-4000-8000-0000000000c1';
const scenario = { id: '00000000-0000-4000-8000-0000000000d1', caseId: CASE };
const alex: ProjectPerson = {
  id: 'p1', firstName: 'Alex', lastName: 'Smith', dateOfBirth: '1980-06-15', sex: 'female', taxResidency: 'ruk',
  isClient: true, dateOfDeath: null, archivedAt: null,
};
let n = 0;
const income = (incomeType: ProjectIncome['incomeType'], amount: number): ProjectIncome => ({
  id: `i${++n}`, personId: alex.id, incomeType, description: null, amount, frequency: 'annual',
  startTaxYear: null, endTaxYear: null, escalationType: 'none', escalationRate: null,
  employment: incomeType === 'employment' ? { bonusAmount: 0 } : null, selfEmployment: null,
});
const facts = (incomes: ProjectIncome[], cashAccounts: CashAccountFacts[] = []): CaseFacts => ({
  caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' },
  people: [alex], profiles: [{ personId: alex.id, ageAtDeath: 90 }], incomes, cashAccounts,
});
const run = (f: CaseFacts): Projection => {
  const p = project(f, scenario, { overrides: [] });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const first = (p: Projection) => p.years[0];

describe('owner-director: salary and dividends (FAT-76)', () => {
  it('£12,570 salary + £50,000 dividends: no income tax or NI on the salary, £8,396.25 on the dividends', () => {
    const y = first(run(facts([income('employment', 12_570), income('company_dividend', 50_000)])));
    const py = y.people[0];
    const d = py.taxDetail!;
    expect(d.incomeTax.tax).toBe(0);
    expect(d.nationalInsurance.total).toBe(0);
    // £500 at 0%, £37,200 at 10.75% = £3,999, £12,300 at 35.75% = £4,397.25
    expect(d.dividendTax!.dividendAllowance.amount).toBe(500);
    expect(d.dividendTax!.bands.map((b) => b.amount)).toEqual([37_200, 12_300, 0]);
    expect(d.dividendTax!.tax).toBeCloseTo(8_396.25, 8);
    expect(py).toMatchObject({ grossIncome: 62_570 });
    expect(py.tax).toBeCloseTo(8_396.25, 8);
    expect(py.netIncome).toBeCloseTo(54_173.75, 8);
    expect(d.personalAllowanceSplit).toEqual({ nonSavings: 12_570, property: 0, savings: 0, dividends: 0 });

    const line = y.lines.find((l) => l.id === '2026:tax:p1:dividend-tax')!;
    expect(line.amount).toBeCloseTo(8_396.25, 8);
    expect(line.explanation).toContain('No National Insurance on dividends');
    expect(y.lines.find((l) => l.id === '2026:tax:p1:income-tax')!.explanation).toContain('other than dividends');
    // nothing says dividends aren't taxed any more
    expect(y.lines.some((l) => /not yet taxed|Phase 3d/.test(l.explanation ?? ""))).toBe(false);
  });

  it('£20,000 salary + £30,000 dividends: Class 1 on the salary only, dividends start where the salary ends', () => {
    const d = first(run(facts([income('employment', 20_000), income('company_dividend', 30_000)]))).people[0].taxDetail!;
    expect(d.incomeTax.tax).toBeCloseTo(7_430 * 0.2, 8); // 1,486
    expect(d.nationalInsurance.class1.total).toBeCloseTo(7_430 * 0.08, 8); // 594.40: a director pays Class 1 like any employee
    expect(d.dividendTax!.from).toBe(7_430);
    expect(d.dividendTax!.tax).toBeCloseTo(29_500 * 0.1075, 8); // 3,171.25, all within the basic rate band
  });

  it('£12,570 salary + £100,000 dividends: the allowance tapers to £6,285 and the dividend bands move down with it', () => {
    const py = first(run(facts([income('employment', 12_570), income('company_dividend', 100_000)]))).people[0];
    const d = py.taxDetail!;
    expect(d.incomeTax.personalAllowance).toBe(6_285);
    expect(d.incomeTax.tax).toBeCloseTo(1_257, 8);
    // from £6,285: £500 at 0%, £30,915 at 10.75%, £68,585 at 35.75%
    expect(d.dividendTax!.bands.map((b) => b.amount)).toEqual([30_915, 68_585, 0]);
    expect(d.dividendTax!.tax).toBeCloseTo(27_842.5, 8);
    expect(py.tax).toBeCloseTo(29_099.5, 8);
  });

  it('dividends alone: the allowance covers them first', () => {
    const d = first(run(facts([income('company_dividend', 20_000)]))).people[0].taxDetail!;
    expect(d.personalAllowanceSplit).toEqual({ nonSavings: 0, property: 0, savings: 0, dividends: 12_570 });
    expect(d.dividendTax!.tax).toBeCloseTo(6_930 * 0.1075, 8); // 744.975
    expect(d.nationalInsurance.total).toBe(0);
  });

  it('dividends don’t count as earnings for a State Pension qualifying year', () => {
    const p = run(facts([income('company_dividend', 60_000)]));
    expect(first(p).lines.some((l) => l.label === 'State Pension qualifying year')).toBe(false);
  });
});

describe('partnership profits (FAT-76)', () => {
  it('£60,000 share + £10,000 dividends: income tax and Class 4 on the profits, dividends in the higher rate band', () => {
    const d = first(run(facts([income('partnership', 60_000), income('company_dividend', 10_000)]))).people[0].taxDetail!;
    expect(d.incomeTax.tax).toBeCloseTo(37_700 * 0.2 + 9_730 * 0.4, 8); // 11,432
    expect(d.nationalInsurance.class4.total).toBeCloseTo(37_700 * 0.06 + 9_730 * 0.02, 8); // 2,456.60
    expect(d.nationalInsurance.class1.total).toBe(0);
    expect(d.dividendTax!.tax).toBeCloseTo(9_500 * 0.3575, 8); // 3,396.25
  });
});

describe('the allowance set where it gives the least tax (ITA 2007 s25)', () => {
  it('£5,000 interest + £20,000 dividends: the allowance goes against the dividends, the interest falls in the 0% starting rate', () => {
    const acct: CashAccountFacts = {
      id: 'a1', name: 'Saver', accountType: 'easy_access', balance: 100_000, valueAsAt: '2026-06-01', interestRate: 0.05, isCashIsa: false,
      owners: [{ personId: alex.id, share: 1 }],
    };
    const y = first(run(facts([income('company_dividend', 20_000)], [acct])));
    const d = y.people[0].taxDetail!;
    expect(d.savingsTax!.savingsIncome).toBeCloseTo(5_000, 8);
    expect(d.personalAllowanceSplit.dividends).toBeCloseTo(12_570, 8);
    expect(d.savingsTax!.tax).toBe(0);
    expect(y.people[0].tax).toBeCloseTo(744.975, 8);
  });

  it('£50,000 salary + £10,000 dividends: £270 of the allowance against dividends in 2026/27, none from 2027/28 (s25(3A))', () => {
    const p = run(facts([income('employment', 50_000), income('company_dividend', 10_000)]));
    const [y26, y27] = p.years;
    const d26 = y26.people[0].taxDetail!;
    // usual order £10,882.25; with £270 against dividends: salary £7,540, dividends £9,230 × 35.75% = £3,299.725
    expect(d26.personalAllowanceSplit.nonSavings).toBeCloseTo(12_300, 6);
    expect(d26.personalAllowanceSplit.dividends).toBeCloseTo(270, 6);
    expect(d26.incomeTax.tax + d26.dividendTax!.tax).toBeCloseTo(10_839.725, 6);
    expect(y26.lines.find((l) => l.id === '2026:tax:p1:income-tax')!.explanation)
      .toContain('Only £12,300.00 of the allowance is set against this income, with £270.00 against dividends, as that gives less tax (ITA 2007 s25).');
    // 2027/28: same allowance, bands and dividend rates; the allowance must go against the salary first
    const d27 = y27.people[0].taxDetail!;
    expect(d27.personalAllowanceSplit).toEqual({ nonSavings: 12_570, property: 0, savings: 0, dividends: 0 });
    expect(d27.incomeTax.tax + d27.dividendTax!.tax).toBeCloseTo(10_882.25, 6);
    expect(y27.lines.find((l) => l.id === '2027:tax:p1:income-tax')!.explanation).not.toContain('s25');
  });
});
