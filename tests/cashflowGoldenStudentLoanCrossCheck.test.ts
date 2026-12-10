import { describe, expect, it } from 'vitest';
import { calculatePension, calculateStudentLoanRepayment, DEFAULT_CONFIG, type PensionInputs } from '@calc/core';
import { CALCULATORS } from './cashflow/golden/calculators';
import { loadFixtures } from './cashflow/golden/harness';

// FAT-88: the Phase 3g golden cases cross-checked with the existing calculators.
//  - The Pension Contribution Calculator (calculatePension, 2026/27) works out a year's Plan 2 or Plan 5 repayment, with the
//    £2,000 unearned income rule: the repayments and take-home agree to the penny.
//  - The Student Loan calculator (calculateStudentLoanRepayment, Plans 2 and 5, monthly) agrees on the repayments. Since
//    FAT-165 it reads the same tax tables, year by year, so Plan 2's threshold and interest band are 2026/27's.

const fixture = (id: string) => {
  const f = loadFixtures().find((x) => x.fixture.id === id)?.fixture;
  if (!f) throw new Error(`No fixture ${id}`);
  return CALCULATORS[f.calculator](f.input, f.taxYear) as Record<string, number>;
};
const pension = (over: Partial<PensionInputs>) => calculatePension({
  employedEarnings: 0, selfEmployedEarnings: 0, netContribution: 0, netGiftAid: 0, savingsInterest: 0, rentalProfit: 0, dividendIncome: 0,
  hasStudentLoan: true, studentLoanPlan: 2, employerContribution: 0, salarySacrifice: 0, carryForward: [], ...over,
}, DEFAULT_CONFIG);
const penny = (a: number, b: number) => expect(Math.round(a * 100)).toBe(Math.round(b * 100));

describe('Phase 3g golden cases against the Pension Contribution Calculator', () => {
  it('projection-060, Plan 2 on £40,000: the same repayment and take-home', () => {
    const e = fixture('projection-060');
    const c = pension({ employedEarnings: 40_000 });
    penny(c.studentLoan, e['ann.studentLoanRepayments']);
    penny(c.takeHomePay, e['ann.netIncome']);
  });

  it('projection-065, £2,500 of dividends (over £2,000, so all of it counts): the same', () => {
    const e = fixture('projection-065');
    const c = pension({ employedEarnings: 35_000, dividendIncome: 2_500 });
    penny(c.studentLoan, e['ann.studentLoanRepayments']);
    penny(c.takeHomePay, e['ann.netIncome']);
  });

  it('projection-066, £1,900 of dividends (not over £2,000, so left out): the same', () => {
    const e = fixture('projection-066');
    const c = pension({ employedEarnings: 35_000, dividendIncome: 1_900 });
    penny(c.studentLoan, e['ann.studentLoanRepayments']);
    penny(c.takeHomePay, e['ann.netIncome']);
  });
});

describe('the Student Loan calculator', () => {
  it('Plan 5 on £30,000: the same repayment, £450 a year (£37.50 a month), and written off 40 years after the first April due', () => {
    const r = calculateStudentLoanRepayment({
      loanPlan: 5, startYear: 2026, graduationYear: 2025, annualSalary: 30_000, salaryGrowthRate: 0, inflationRate: 0.041,
      savingsGrowthRate: 0, debtAmount: 40_000, lumpSumAmount: 0, extraMonthlyReal: 0,
    });
    const e = CALCULATORS['projection.year']({
      people: [{ key: 'ann', dateOfBirth: '2003-09-01' }], incomes: [{ person: 'ann', type: 'employment', amount: 30_000 }],
      studentLoans: [{ id: 'plan5', person: 'ann', plan: 'plan_5', balance: 40_000, firstRepaymentTaxYear: 2026 }],
    }, 2026) as Record<string, number>;
    penny(r.yearly[0].baseMonthlyRepayment * 12, e['plan5.repayment']);
    // graduating in 2025, first due April 2026; written off 40 years on
    expect(r.writeOffYear).toBe(2026 + 40);
  });
});

describe('the Student Loan calculator, Plan 2 (FAT-165)', () => {
  const plan2 = (over: Partial<Parameters<typeof calculateStudentLoanRepayment>[0]> = {}) => calculateStudentLoanRepayment({
    loanPlan: 2, startYear: 2026, graduationYear: 2018, annualSalary: 40_000, salaryGrowthRate: 0, inflationRate: 0.041,
    savingsGrowthRate: 0, debtAmount: 30_000, lumpSumAmount: 0, extraMonthlyReal: 0, ...over,
  });

  it('projection-060, £40,000: the same repayment, 9% × (£40,000 − £29,385) = £955.35 a year, £79.61 a month', () => {
    const e = fixture('projection-060');
    const r = plan2();
    penny(e['ann.studentLoanRepayments'], 955.35);
    // monthly, so to the penny of a twelfth
    penny(r.yearly[0].baseMonthlyRepayment, Math.round((e['ann.studentLoanRepayments'] / 12) * 100) / 100);
  });

  it('interest from 1 September 2026 is 5.46%, as gov.uk gives for £40,000; April to August is at the rate set in September 2025', () => {
    const r = plan2();
    // 4.1% + 3% × (40,000 − 29,385) / (52,885 − 29,385)
    expect(r.yearly[0].loanInterestRatePct.toFixed(2)).toBe('5.46');
    const along = (40_000 - 29_385) / (52_885 - 29_385);
    const monthly = (balance: number, rate: number) => Math.round((balance + Math.round(balance * (rate / 12) * 100) / 100 - 79.61) * 100) / 100;
    // month 1 (April): 3.2% + 3% × along
    expect(r.monthly[0].investDebt).toBe(monthly(30_000, 0.032 + 0.03 * along));
    // month 6 (September): 4.1% + 3% × along
    let b = 30_000;
    for (let m = 0; m < 5; m++) b = monthly(b, 0.032 + 0.03 * along);
    expect(r.monthly[5].investDebt).toBe(monthly(b, 0.041 + 0.03 * along));
  });

  it('the 6% cap: £60,000 would be RPI + 3% (7.1%) from September 2026, capped at 6%', () => {
    expect(plan2({ annualSalary: 60_000 }).yearly[0].loanInterestRatePct).toBeCloseTo(6, 9);
  });

  it('the threshold is held at £29,385 to 2029/30, then rises with RPI (£30,590 in 2030/31 at 4.1%)', () => {
    const r = plan2();
    expect(r.yearly.slice(0, 4).map((y) => y.baseMonthlyRepayment)).toEqual([79.61, 79.61, 79.61, 79.61]);
    expect(r.yearly[4].baseMonthlyRepayment).toBe(Math.round(((40_000 - 30_590) * 0.09 / 12) * 100) / 100);
  });

  it('written off 30 years after the first April due', () => {
    expect(plan2().writeOffYear).toBe(2019 + 30);
  });

  it('start years before the tables (2026/27) are refused', () => {
    expect(plan2({ startYear: 2025 }).isValid).toBe(false);
  });
});
