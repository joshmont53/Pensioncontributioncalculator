import { describe, expect, it } from 'vitest';
import { section24Relief } from '@calc/core/cashflow';

// FAT-80: the Section 24 tax reduction (ITTOIA 2005 ss272A, 274A, 274AA).
// HMRC's worked examples, "Changes to tax relief for residential landlords:
// how it's worked out, including case studies" (gov.uk, 2016/17 rates:
// allowance £11,000, basic rate 20%).

describe('HMRC’s examples', () => {
  it('Example 1, Sophia: limited by the finance costs, £20,000 × 20% = £4,000', () => {
    const r = section24Relief({ financeCosts: 20_000, broughtForward: 0, adjustedProfits: 43_000, adjustedTotalIncome: 32_000, rate: 0.2 });
    expect(r).toMatchObject({ relieved: 20_000, limitedBy: 'costs', carriedForward: 0 });
    expect(r.reduction).toBeCloseTo(4_000, 9);
  });

  it('Example 2, John: £8,000 × 20% = £1,600', () => {
    const r = section24Relief({ financeCosts: 8_000, broughtForward: 0, adjustedProfits: 16_000, adjustedTotalIncome: 40_000, rate: 0.2 });
    expect(r.reduction).toBeCloseTo(1_600, 9);
  });

  it('Example 4, Brian: limited by the profits, £2,000 carried forward and used the next year', () => {
    // 2020/21: costs £15,000, profits £13,000, adjusted total income £38,000
    const y1 = section24Relief({ financeCosts: 15_000, broughtForward: 0, adjustedProfits: 13_000, adjustedTotalIncome: 38_000, rate: 0.2 });
    expect(y1).toMatchObject({ relievable: 15_000, relieved: 13_000, limitedBy: 'profits', carriedForward: 2_000 });
    expect(y1.reduction).toBeCloseTo(2_600, 9);
    // 2021/22: £15,000 + £2,000 brought forward, profits £22,000, adjusted total income £47,000
    const y2 = section24Relief({ financeCosts: 15_000, broughtForward: y1.carriedForward, adjustedProfits: 22_000, adjustedTotalIncome: 47_000, rate: 0.2 });
    expect(y2).toMatchObject({ relievable: 17_000, relieved: 17_000, limitedBy: 'costs', carriedForward: 0 });
    expect(y2.reduction).toBeCloseTo(3_400, 9);
  });
});

describe('the limits', () => {
  it('limited by adjusted total income, the rest carried forward', () => {
    const r = section24Relief({ financeCosts: 9_000, broughtForward: 1_000, adjustedProfits: 20_000, adjustedTotalIncome: 7_430, rate: 0.24 });
    expect(r).toMatchObject({ relieved: 7_430, limitedBy: 'income', carriedForward: 2_570 });
    expect(r.reduction).toBeCloseTo(7_430 * 0.24, 9);
  });

  it('no profits or income: nothing relieved, all carried forward', () => {
    expect(section24Relief({ financeCosts: 5_000, broughtForward: 500, adjustedProfits: 0, adjustedTotalIncome: -3_000, rate: 0.2 }))
      .toMatchObject({ relieved: 0, reduction: 0, carriedForward: 5_500, limitedBy: 'profits' });
  });

  it('refuses negative costs', () => {
    expect(() => section24Relief({ financeCosts: -1, broughtForward: 0, adjustedProfits: 1, adjustedTotalIncome: 1, rate: 0.2 })).toThrow('Finance costs must be zero or more');
  });
});
