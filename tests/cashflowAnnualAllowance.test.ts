import { describe, expect, it } from 'vitest';
import {
  annualAllowanceCharge, annualAllowanceSettings, annualAllowanceYear, resolveYearConfig, type AnnualAllowanceInput, type AnnualAllowanceSettings,
} from '@calc/core/cashflow';

// FAT-103: the pension annual allowance: the taper, carry forward, the MPAA and the charge.
// Plan: docs/superpowers/plans/2026-12-12-contributions-allowances.md.

const S: AnnualAllowanceSettings = { annualAllowance: 60000, mpaa: 10000, taperThreshold: 200000, taperAdjusted: 260000, taperMinimum: 10000 };
const year = (over: Partial<AnnualAllowanceInput>): AnnualAllowanceInput => ({
  year: 2026, input: 0, thresholdIncome: 50000, adjustedIncome: 50000, mpaaApplies: false, member: true, carriedIn: [], ...over,
});

describe('annual allowance settings', () => {
  it('reads the five settings for 2026/27', () => {
    const s = annualAllowanceSettings(resolveYearConfig(2026, { overrides: [], caseId: '00000000-0000-4000-8000-0000000000c1', scenarioId: null }));
    expect(s).toEqual(S);
  });
});

describe('the taper', () => {
  it('doesn’t apply when threshold income is at or under the threshold, whatever adjusted income is', () => {
    const r = annualAllowanceYear(year({ thresholdIncome: 200000, adjustedIncome: 300000 }), S);
    expect(r.allowance).toBe(60000);
    expect(r.taperReduction).toBe(0);
  });
  it('takes £1 off for each £2 of adjusted income over £260,000', () => {
    const r = annualAllowanceYear(year({ thresholdIncome: 250000, adjustedIncome: 300000 }), S);
    expect(r.allowance).toBe(40000);
    expect(r.taperReduction).toBe(20000);
  });
  it('stops at the minimum', () => {
    const r = annualAllowanceYear(year({ thresholdIncome: 400000, adjustedIncome: 500000 }), S);
    expect(r.allowance).toBe(10000);
  });
});

describe('carry forward', () => {
  it('uses this year’s allowance first, then the oldest of the 3 years before', () => {
    const r = annualAllowanceYear(year({
      input: 90000,
      carriedIn: [{ year: 2025, unused: 20000 }, { year: 2023, unused: 15000 }, { year: 2024, unused: 10000 }, { year: 2022, unused: 50000 }],
    }), S);
    expect(r.carryForwardAvailable).toBe(45000);
    expect(r.carryForwardUsed).toEqual([{ year: 2023, unused: 15000 }, { year: 2024, unused: 10000 }, { year: 2025, unused: 5000 }]);
    expect(r.excess).toBe(0);
    expect(r.unused).toBe(0);
    // 2023's is gone (used up, and too old next year); 2025's £15,000 left carries on
    expect(r.carriedOut).toEqual([{ year: 2025, unused: 15000 }]);
  });
  it('charges what carry forward doesn’t cover', () => {
    const r = annualAllowanceYear(year({ input: 80000, carriedIn: [{ year: 2025, unused: 5000 }] }), S);
    expect(r.excess).toBe(15000);
  });
  it('carries this year’s unused allowance forward only for a member, and drops the oldest year', () => {
    const carriedIn = [{ year: 2023, unused: 1000 }, { year: 2024, unused: 2000 }];
    expect(annualAllowanceYear(year({ input: 10000, carriedIn }), S).carriedOut).toEqual([{ year: 2024, unused: 2000 }, { year: 2026, unused: 50000 }]);
    expect(annualAllowanceYear(year({ input: 0, member: false, carriedIn }), S).carriedOut).toEqual([{ year: 2024, unused: 2000 }]);
  });
});

describe('the MPAA', () => {
  it('within it, the usual allowance and carry forward', () => {
    const r = annualAllowanceYear(year({ input: 8000, mpaaApplies: true }), S);
    expect(r.excess).toBe(0);
    expect(r.limit).toBe(10000);
    expect(r.limitedBy).toBe('mpaa');
    expect(r.unused).toBe(52000);
  });
  it('over it, the excess over the MPAA is charged and carry forward can’t cover it', () => {
    const r = annualAllowanceYear(year({ input: 25000, mpaaApplies: true, carriedIn: [{ year: 2025, unused: 60000 }] }), S);
    expect(r.mpaaExceeded).toBe(true);
    expect(r.excess).toBe(15000);
    expect(r.carryForwardUsed).toEqual([]);
    // the alternative annual allowance (£50,000) is unused, and carried forward
    expect(r.unused).toBe(50000);
    expect(r.carriedOut).toEqual([{ year: 2025, unused: 60000 }, { year: 2026, unused: 50000 }]);
  });
});

describe('the charge', () => {
  const bands = { basicRateLimit: 37700, additionalRateThreshold: 125140, basicRate: 0.2, higherRate: 0.4, additionalRate: 0.45 };
  it('is nothing with no excess', () => {
    expect(annualAllowanceCharge(0, { ...bands, taxableIncome: 50000 }).charge).toBe(0);
  });
  it('is the top slice, across the bands', () => {
    const r = annualAllowanceCharge(20000, { ...bands, taxableIncome: 30000 });
    expect(r.bands).toEqual({ basic: 7700, higher: 12300, additional: 0 });
    expect(r.charge).toBeCloseTo(7700 * 0.2 + 12300 * 0.4, 6);
  });
  it('uses the extended bands', () => {
    const r = annualAllowanceCharge(10000, { ...bands, basicRateLimit: 47700, additionalRateThreshold: 135140, taxableIncome: 130000 });
    expect(r.bands).toEqual({ basic: 0, higher: 5140, additional: 4860 });
  });
});
