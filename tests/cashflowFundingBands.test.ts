import { describe, expect, it } from 'vitest';
import { fundingBands, incomeTax, type FundingBandsInput } from '@calc/core/cashflow';

// 2025/26 figures, written out here for the test only
const BASE: Omit<FundingBandsInput, 'other' | 'otherAdjustedNet'> = {
  fullPersonalAllowance: 12_570, incomeLimit: 100_000, basicRateLimit: 37_700, additionalRateThreshold: 125_140,
  basicRate: 0.2, higherRate: 0.4, additionalRate: 0.45,
};
const SETTINGS = { personalAllowance: 12_570, personalAllowanceIncomeLimit: 100_000, basicRateLimit: 37_700, additionalRateThreshold: 125_140, basicRate: 0.2, higherRate: 0.4, additionalRate: 0.45 };

/** Tax on `draw` more income, by the bands' marginal rates. */
const taxOnDraw = (b: ReturnType<typeof fundingBands>, from: number, draw: number) => {
  let tax = 0;
  for (let k = 0; k < b.rates.length; k++) {
    const lo = Math.max(from, b.rates[k][0]);
    const hi = Math.min(from + draw, k + 1 < b.rates.length ? b.rates[k + 1][0] : Number.POSITIVE_INFINITY);
    if (hi > lo) tax += (hi - lo) * b.rates[k][1];
  }
  return tax;
};
const actualTax = (income: number) => incomeTax({ nonSavingsIncome: income }, SETTINGS).tax;

describe('the shortfall funding bands (FAT-114)', () => {
  it('without the taper: nil to the allowance, then basic, higher and additional', () => {
    const b = fundingBands({ ...BASE, other: 20_000, otherAdjustedNet: 20_000 });
    expect(b.personalAllowance).toBe(12_570);
    expect(b.taxFrom).toBeCloseTo(12_570, 2);
    expect(b.basicRateTop).toBeCloseTo(50_270, 2);
    expect(b.rates[0]).toEqual([0, 0]);
    expect(b.rates.map(([, r]) => r)).toEqual([0, 0.2, 0.4, 0.4 * 1.5, 0.45]);
  });

  it('a draw into the taper pays 60% on the £1 for £2, and the tax matches the income tax calculation', () => {
    const other = 90_000;
    const b = fundingBands({ ...BASE, other, otherAdjustedNet: other });
    const zone = b.rates.find(([from]) => Math.abs(from - 100_000) < 0.01);
    expect(zone?.[1]).toBeCloseTo(0.6, 10);
    for (const draw of [5_000, 20_000, 40_000, 60_000]) {
      expect(taxOnDraw(b, other, draw)).toBeCloseTo(actualTax(other + draw) - actualTax(other), 1);
    }
  });

  it('starts from the allowance already tapered by the other income', () => {
    const b = fundingBands({ ...BASE, other: 110_000, otherAdjustedNet: 110_000 });
    expect(b.personalAllowance).toBe(7_570);
    for (const draw of [1_000, 10_000, 30_000]) {
      expect(taxOnDraw(b, 110_000, draw)).toBeCloseTo(actualTax(110_000 + draw) - actualTax(110_000), 1);
    }
  });

  it('tapers from adjusted net income, which can be below taxable income', () => {
    // £10,000 of relief at source contributions: adjusted net income £10,000 lower
    const b = fundingBands({ ...BASE, other: 95_000, otherAdjustedNet: 85_000 });
    expect(b.rates.some(([from, r]) => Math.abs(from - 110_000) < 0.01 && Math.abs(r - 0.6) < 1e-9)).toBe(true);
  });
});
