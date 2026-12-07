import { describe, expect, it } from 'vitest';
import {
  incomeTax, incomeTaxSettings, resolveConfig, savingsTax, savingsTaxSettings, type IncomeTaxSettings, type SavingsTaxSettings,
} from '@calc/core/cashflow';

// FAT-72: income tax on savings income (ITA 2007 ss12, 12A, 12B, 16). Every
// figure is worked by hand from the shipped settings: 2026/27 personal
// allowance £12,570 (tapered above £100,000), basic rate band £37,700,
// additional rate from £125,140 of taxable income; starting rate band £5,000
// at 0%; savings allowance £1,000 / £500 / £0; savings rates 20% / 40% / 45%,
// rising to 24% / 44% / 49% in 2027/28 (Budget 2026 OOTLAR, Annex A).

const years = resolveConfig({ fromYear: 2026, toYear: 2027, overrides: [] }).years;
const S26 = incomeTaxSettings(years[0]);
const SS26 = savingsTaxSettings(years[0]);

/** Non-savings income through incomeTax, then savings on top; adjusted net income includes the savings. */
function tax(nonSavingsIncome: number, savingsIncome: number, opts: { s?: IncomeTaxSettings; ss?: SavingsTaxSettings; above?: number } = {}) {
  const s = opts.s ?? S26;
  const nonSavings = incomeTax({ nonSavingsIncome, adjustedNetIncome: nonSavingsIncome + savingsIncome + (opts.above ?? 0) }, s);
  return savingsTax({ savingsIncome, nonSavings, taxableIncomeAbove: opts.above }, s, opts.ss ?? SS26);
}
const parts = (r: ReturnType<typeof tax>) => ({
  starting: r.startingRate.amount, nil: r.personalSavingsAllowance.amount, tier: r.personalSavingsAllowance.tier,
  basic: r.bands[0].amount, higher: r.bands[1].amount, additional: r.bands[2].amount, tax: r.tax,
});

describe('settings', () => {
  it('reads the year’s savings settings', () => {
    expect(SS26).toEqual({
      startingRateLimit: 5_000, startingRate: 0, basicRate: 0.2, higherRate: 0.4, additionalRate: 0.45,
      allowanceBasic: 1_000, allowanceHigher: 500, allowanceAdditional: 0,
    });
    expect(savingsTaxSettings(years[1])).toMatchObject({ basicRate: 0.24, higherRate: 0.44, additionalRate: 0.49 });
  });
});

describe('the starting rate for savings', () => {
  it('the full £5,000 when non-savings income is within the personal allowance', () => {
    // non-savings £12,570 uses all the allowance; savings £6,000: £5,000 at 0%, £1,000 in the allowance
    expect(parts(tax(12_570, 6_000))).toEqual({ starting: 5_000, nil: 1_000, tier: 'basic', basic: 0, higher: 0, additional: 0, tax: 0 });
    expect(tax(12_570, 6_000).startingRate.available).toBe(5_000);
  });

  it('partly used: non-savings taxable income takes it £1 for £1', () => {
    // non-savings £15,000: £2,430 taxable, so £2,570 of the band is left; savings £4,000:
    // £2,570 at 0%, £1,000 allowance, £430 at 20% = £86
    const r = tax(15_000, 4_000);
    expect(r.startingRate.available).toBe(2_570);
    expect(parts(r)).toEqual({ starting: 2_570, nil: 1_000, tier: 'basic', basic: 430, higher: 0, additional: 0, tax: 86 });
    expect(r.from).toBe(2_430);
  });

  it('gone when non-savings taxable income is £5,000 or more', () => {
    // non-savings £17,570: £5,000 taxable; savings £3,000: £1,000 allowance, £2,000 at 20% = £400
    expect(parts(tax(17_570, 3_000))).toEqual({ starting: 0, nil: 1_000, tier: 'basic', basic: 2_000, higher: 0, additional: 0, tax: 400 });
  });

  it('the personal allowance non-savings income didn’t use comes off the savings first', () => {
    // non-savings £8,000 leaves £4,570 of the allowance; savings £20,000: £15,430 taxable,
    // £5,000 at 0%, £1,000 allowance, £9,430 at 20% = £1,886
    const r = tax(8_000, 20_000);
    expect(r.personalAllowanceUsed).toBe(4_570);
    expect(r.taxableSavings).toBe(15_430);
    expect(parts(r)).toEqual({ starting: 5_000, nil: 1_000, tier: 'basic', basic: 9_430, higher: 0, additional: 0, tax: 1_886 });
  });

  it('only covers income that would be at the basic rate', () => {
    // a basic rate band of £3,000 (an override): only £3,000 of the starting rate band can be used
    const r = tax(12_570, 6_000, { s: { ...S26, basicRateLimit: 3_000 } });
    expect(r.startingRate.available).toBe(3_000);
  });
});

describe('the personal savings allowance', () => {
  it('£1,000 while no income reaches the higher rate: taxable income up to exactly £37,700', () => {
    // non-savings £50,000: £37,430 taxable; savings £270 ends exactly at the basic rate limit
    expect(parts(tax(50_000, 270))).toEqual({ starting: 0, nil: 270, tier: 'basic', basic: 0, higher: 0, additional: 0, tax: 0 });
  });

  it('£500 once any income is at the higher rate, even if only the savings would be', () => {
    // savings £271: £1 would be at the higher rate but for the allowance, so it's £500 (s12B(8)); all £271 still within it
    expect(parts(tax(50_000, 271))).toMatchObject({ tier: 'higher', nil: 271, tax: 0 });
    // savings £600: £500 in the allowance (from £37,430 to £37,930, using basic rate band), £100 at 40% = £40
    expect(parts(tax(50_000, 600))).toEqual({ starting: 0, nil: 500, tier: 'higher', basic: 0, higher: 100, additional: 0, tax: 40 });
  });

  it('uses band space: savings straddling the higher rate threshold', () => {
    // non-savings £45,000: £32,430 taxable; savings £6,000: £500 allowance (to £32,930), then £4,770 at 20% (to £37,700)
    // and £730 at 40%: £954 + £292 = £1,246
    expect(parts(tax(45_000, 6_000))).toEqual({ starting: 0, nil: 500, tier: 'higher', basic: 4_770, higher: 730, additional: 0, tax: 1_246 });
  });

  it('none once any income is at the additional rate', () => {
    // non-savings £150,000: no personal allowance, £150,000 taxable; savings £2,000 all at 45% = £900
    expect(parts(tax(150_000, 2_000))).toEqual({ starting: 0, nil: 0, tier: 'additional', basic: 0, higher: 0, additional: 2_000, tax: 900 });
  });

  it('at the additional rate threshold: £500 up to exactly £125,140, none above', () => {
    // non-savings £125,000 (adjusted net income £125,140 with the savings, so no personal allowance): £125,000 taxable
    expect(parts(tax(125_000, 140))).toMatchObject({ tier: 'higher', nil: 140, tax: 0 });
    // savings £500: taxable income £125,500, some at the additional rate: no allowance;
    // £140 at 40% (to £125,140) and £360 at 45%: £56 + £162 = £218
    expect(parts(tax(125_000, 500))).toEqual({ starting: 0, nil: 0, tier: 'additional', basic: 0, higher: 140, additional: 360, tax: 218 });
  });

  it('counts income above the savings (dividends) when deciding which allowance applies', () => {
    // non-savings £30,000: £17,430 taxable; savings £1,000; £20,000 dividends above take income to £38,430: £500;
    // the other £500 of savings at 20% = £100
    expect(parts(tax(30_000, 1_000, { above: 20_000 }))).toEqual({ starting: 0, nil: 500, tier: 'higher', basic: 500, higher: 0, additional: 0, tax: 100 });
  });
});

describe('the bands', () => {
  it('the tapered personal allowance (adjusted net income includes the savings)', () => {
    // non-savings £95,000 + savings £10,000: adjusted net income £105,000, allowance £12,570 − £2,500 = £10,070;
    // non-savings taxable £84,930; savings: £500 allowance, £9,500 at 40% = £3,800
    const r = tax(95_000, 10_000);
    expect(r.from).toBe(84_930);
    expect(parts(r)).toEqual({ starting: 0, nil: 500, tier: 'higher', basic: 0, higher: 9_500, additional: 0, tax: 3_800 });
  });

  it('the band limits extended by pension contributions and Gift Aid (Phase 3f) carry through', () => {
    // a £2,000 extension: the basic rate band runs to £39,700, so taxable income of £38,430 stays basic rate: £1,000 allowance, no tax
    const extended = { ...S26, basicRateLimit: S26.basicRateLimit + 2_000, additionalRateThreshold: S26.additionalRateThreshold + 2_000 };
    expect(parts(tax(50_000, 1_000, { s: extended }))).toMatchObject({ tier: 'basic', nil: 1_000, tax: 0 });
    // without it: £500 allowance, £500 at 40% = £200
    expect(parts(tax(50_000, 1_000))).toMatchObject({ tier: 'higher', nil: 500, higher: 500, tax: 200 });
  });

  it('2027/28: the savings rates rise to 24%, 44% and 49%', () => {
    const s = incomeTaxSettings(years[1]);
    const ss = savingsTaxSettings(years[1]);
    // non-savings £30,000: £17,430 taxable; savings £20,000: £1,000 allowance, £19,000 at 24% = £4,560
    expect(parts(tax(30_000, 20_000, { s, ss }))).toEqual({ starting: 0, nil: 1_000, tier: 'basic', basic: 19_000, higher: 0, additional: 0, tax: 4_560 });
    // non-savings £45,000 + savings £6,000: £500 allowance, £4,770 at 24% and £730 at 44%: £1,144.80 + £321.20 = £1,466
    expect(tax(45_000, 6_000, { s, ss }).tax).toBeCloseTo(1_466, 9);
  });

  it('no savings: nothing', () => {
    expect(parts(tax(40_000, 0))).toEqual({ starting: 0, nil: 0, tier: 'basic', basic: 0, higher: 0, additional: 0, tax: 0 });
  });

  it('rejects negative or missing amounts', () => {
    const nonSavings = incomeTax({ nonSavingsIncome: 20_000 }, S26);
    expect(() => savingsTax({ savingsIncome: -1, nonSavings }, S26, SS26)).toThrow('Savings income must be zero or more');
    expect(() => savingsTax({ savingsIncome: Number.NaN, nonSavings }, S26, SS26)).toThrow('Savings income must be zero or more');
    expect(() => savingsTax({ savingsIncome: 100, nonSavings, taxableIncomeAbove: -5 }, S26, SS26)).toThrow('Income above savings must be zero or more');
  });
});
