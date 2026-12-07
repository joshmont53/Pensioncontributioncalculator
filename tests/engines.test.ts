import { describe, expect, it } from 'vitest';
import { calculatePension, calculateStudentLoanRepayment, computeTax, calculateAdditionalRelief, DEFAULT_CONFIG } from '@calc/core';
import type { PensionInputs, StudentLoanInputs } from '@calc/core';

// Regression snapshots recorded against the original engine code. They must
// keep passing unchanged when the engines move into packages/core.

const BASE: StudentLoanInputs = {
  loanPlan: 2,
  startYear: 2026,
  graduationYear: 2025,
  annualSalary: 38000,
  salaryGrowthRate: 0.03,
  inflationRate: 0.04,
  savingsGrowthRate: 0.05,
  debtAmount: 50000,
  lumpSumAmount: 0,
  extraMonthlyReal: 0,
};

const STUDENT_LOAN_CASES: Record<string, StudentLoanInputs> = {
  'plan 2 defaults': BASE,
  'plan 5 defaults': { ...BASE, loanPlan: 5 },
  'plan 2 high earner with lump sum': { ...BASE, annualSalary: 75000, lumpSumAmount: 10000 },
  'plan 2 extra monthly': { ...BASE, extraMonthlyReal: 300 },
  'plan 5 lump sum and extra monthly': { ...BASE, loanPlan: 5, lumpSumAmount: 5000, extraMonthlyReal: 200, savingsGrowthRate: 0.07 },
  'lump sum exceeds debt': { ...BASE, debtAmount: 8000, lumpSumAmount: 12000 },
  'advanced salary overrides': {
    ...BASE, useAdvancedSalary: true, salaryOverrides: { 3: 45000, 6: 60000, 10: 52000 },
  },
  'invalid years': { ...BASE, graduationYear: 1980 },
};

// The monthly series is too large to snapshot in full; the yearly snapshots
// cover every 12th month, and these sums catch any change in between.
function summarise(result: ReturnType<typeof calculateStudentLoanRepayment>) {
  const { monthly, ...rest } = result;
  const sum = (key: keyof (typeof monthly)[number]) => monthly.reduce((s, p) => s + p[key], 0);
  return {
    ...rest,
    monthlyCount: monthly.length,
    monthlySums: {
      investDebt: sum('investDebt'),
      overpayDebt: sum('overpayDebt'),
      investWealthNominal: sum('investWealthNominal'),
      overpayWealthNominal: sum('overpayWealthNominal'),
      investWealthReal: sum('investWealthReal'),
      overpayWealthReal: sum('overpayWealthReal'),
    },
  };
}

describe('calculateStudentLoanRepayment', () => {
  for (const [name, inputs] of Object.entries(STUDENT_LOAN_CASES)) {
    it(name, () => {
      expect(summarise(calculateStudentLoanRepayment(inputs))).toMatchSnapshot();
    });
  }
});

const INCOMES = [0, 12570, 30000, 50270, 80000, 100000, 112000, 125140, 160000, 300000];
const DIVIDENDS = [0, 2000, 15000, 60000];

describe('computeTax', () => {
  it('income and dividend grid', () => {
    const rows = INCOMES.flatMap(nonDiv => DIVIDENDS.map(div => ({ nonDiv, div, result: computeTax(DEFAULT_CONFIG, nonDiv, div) })));
    expect(rows).toMatchSnapshot();
  });
});

describe('computeTax: dividends when the allowance tapers (FAT-161)', () => {
  // The basic rate band is £37,700 of taxable income (ITA 2007 s10), so with a tapered allowance the ordinary rate ends at the allowance + £37,700.
  it('£12,570 salary and £100,000 dividends: allowance £6,285, ordinary rate to £43,985', () => {
    const r = computeTax(DEFAULT_CONFIG, 12_570, 100_000);
    expect(r.taperedPA).toBe(6_285);
    expect(r.nonDivTax).toBeCloseTo(1_257, 9);
    // dividends from £12,570 of income: £500 at 0%, £30,915 × 10.75% (to £43,985), £68,585 × 35.75%
    expect(r.divTax).toBeCloseTo(27_842.5, 9);
    const ordinary = r.divBands.find((b) => b.label === 'Ordinary dividend rate')!;
    expect(ordinary).toMatchObject({ from: 12_570, to: 43_985, amount: 31_415, allowanceUsed: 500, taxable: 30_915 });
    expect(r.divBands.find((b) => b.label === 'Upper dividend rate')).toMatchObject({ from: 43_985, to: 112_570, amount: 68_585 });
  });

  it('£30,000 salary and £80,000 dividends: allowance £7,570, ordinary rate to £45,270', () => {
    // salary: £22,430 × 20% = £4,486. Dividends from £30,000: £500 at 0%, £14,770 × 10.75% (to £45,270), £64,730 × 35.75%
    const r = computeTax(DEFAULT_CONFIG, 30_000, 80_000);
    expect(r.nonDivTax).toBeCloseTo(4_486, 9);
    expect(r.divTax).toBeCloseTo(14_770 * 0.1075 + 64_730 * 0.3575, 9);
  });

  it('no allowance left: ordinary rate to £37,700, additional from £125,140', () => {
    // £0 salary, £130,000 dividends: no allowance. £500 at 0%, £37,200 × 10.75%, £87,440 × 35.75%, £4,860 × 39.35%
    const r = computeTax(DEFAULT_CONFIG, 0, 130_000);
    expect(r.taperedPA).toBe(0);
    expect(r.divTax).toBeCloseTo(37_200 * 0.1075 + 87_440 * 0.3575 + 4_860 * 0.3935, 9);
  });
});

describe('calculateAdditionalRelief', () => {
  it('contribution grid', () => {
    const rows = INCOMES.flatMap(top => [0, 5000, 20000, 60000].flatMap(reduction => DIVIDENDS.map(div => {
      const { atTop: _t, atBottom: _b, ...relief } = calculateAdditionalRelief(DEFAULT_CONFIG, top, reduction, div);
      return { top, reduction, div, relief };
    })));
    expect(rows).toMatchSnapshot();
  });
});

describe('calculatePension student loan plans', () => {
  const base: PensionInputs = {
    employedEarnings: 40000, selfEmployedEarnings: 0, netContribution: 0, netGiftAid: 0,
    savingsInterest: 0, rentalProfit: 0, dividendIncome: 0, hasStudentLoan: true, studentLoanPlan: 2,
    employerContribution: 0, salarySacrifice: 0,
    carryForward: [{ allowance: 60000, used: 0 }, { allowance: 60000, used: 0 }, { allowance: 60000, used: 0 }],
  };

  it('uses the Plan 2 threshold and rate', () => {
    const r = calculatePension(base, DEFAULT_CONFIG);
    expect(r.slThreshold).toBe(29385);
    expect(r.slPlanLabel).toBe('Plan 2');
    expect(r.studentLoan).toBeCloseTo((40000 - 29385) * 0.09, 2);
  });

  it('uses the Plan 5 threshold and rate', () => {
    const r = calculatePension({ ...base, studentLoanPlan: 5 }, DEFAULT_CONFIG);
    expect(r.slThreshold).toBe(25000);
    expect(r.slPlanLabel).toBe('Plan 5');
    expect(r.studentLoan).toBeCloseTo(1350, 2);
  });

  it('charges nothing when the student loan is off, whatever the plan', () => {
    expect(calculatePension({ ...base, hasStudentLoan: false, studentLoanPlan: 5 }, DEFAULT_CONFIG).studentLoan).toBe(0);
  });
});
