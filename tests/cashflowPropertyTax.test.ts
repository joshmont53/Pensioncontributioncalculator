import { describe, expect, it } from 'vitest';
import {
  dividendTax, dividendTaxSettings, incomeTax, incomeTaxSettings, propertyTax, propertyTaxSettings, resolveConfig, savingsTax, savingsTaxSettings, settingFlag, stackedIncomeTax,
} from '@calc/core/cashflow';

// FAT-79: income tax on property income (ITA 2007 ss11CA, 16A, 25(3A), as
// inserted by Finance Act 2026 s6 for 2027/28 on). Figures worked by hand
// from the shipped settings: personal allowance £12,570, basic rate band
// £37,700, additional rate from £125,140; main rates 20/40/45%; property
// rates 20/40/45% in 2026/27 (the main rates) and 24/44/49% from 2027/28;
// savings rates 24/44/49% from 2027/28, starting rate band £5,000 at 0%,
// personal savings allowance £1,000 / £500; dividend allowance £500 and
// rates 10.75/35.75/39.35% (Budget 2026 OOTLAR, Annex A).

const years = resolveConfig({ fromYear: 2026, toYear: 2027, overrides: [] }).years;
const at = (y: 0 | 1) => ({
  s: incomeTaxSettings(years[y]), ss: savingsTaxSettings(years[y]), ds: dividendTaxSettings(years[y]), ps: propertyTaxSettings(years[y]),
  rules: { allowancesAgainstOtherIncomeFirst: settingFlag(years[y], 'incomeTax.allowancesAgainstOtherIncomeFirst') },
});
const Y26 = at(0);
const Y27 = at(1);
const tax = (n: number, r: number, sv: number, d: number, y = Y27) =>
  stackedIncomeTax({ nonSavingsIncome: n, propertyIncome: r, savingsIncome: sv, dividendIncome: d }, y.s, y.ss, y.ds, y.rules, y.ps);

describe('settings', () => {
  it('property income is at the main rates in 2026/27 and its own rates from 2027/28', () => {
    expect(Y26.ps).toEqual({ basicRate: 0.2, higherRate: 0.4, additionalRate: 0.45 });
    expect(Y27.ps).toEqual({ basicRate: 0.24, higherRate: 0.44, additionalRate: 0.49 });
  });
});

describe('2026/27: the same tax as other non-savings income', () => {
  it.each([[30_000, 10_000], [45_000, 20_000], [0, 20_000], [110_000, 30_000], [5_000, 3_000]])('£%i other income + £%i property income', (n, r) => {
    const split = tax(n, r, 0, 0, Y26);
    const together = stackedIncomeTax({ nonSavingsIncome: n + r, savingsIncome: 0, dividendIncome: 0 }, Y26.s, Y26.ss, Y26.ds, Y26.rules);
    expect(split.tax).toBeCloseTo(together.tax, 9);
  });

  it('£30,000 salary + £10,000 property income: £5,486', () => {
    const r = tax(30_000, 10_000, 0, 0, Y26);
    expect(r.incomeTax.tax).toBeCloseTo(17_430 * 0.2, 9);
    expect(r.propertyTax!.bands.map((b) => [b.amount, b.rate])).toEqual([[10_000, 0.2], [0, 0.4], [0, 0.45]]);
    expect(r.tax).toBeCloseTo(5_486, 9);
  });
});

describe('2027/28: the property rates, after other income (s11CA, s16A)', () => {
  it('£30,000 salary + £10,000 property income: £3,486 on the salary, £2,400 at 24% on the property income', () => {
    const r = tax(30_000, 10_000, 0, 0);
    expect(r.incomeTax.tax).toBeCloseTo(3_486, 9);
    expect(r.propertyTax!.from).toBe(17_430);
    expect(r.propertyTax!.tax).toBeCloseTo(2_400, 9);
    expect(r.tax).toBeCloseTo(5_886, 9);
    expect(r.personalAllowance).toEqual({ nonSavings: 12_570, property: 0, savings: 0, dividends: 0 });
  });

  it('£45,000 salary + £20,000 property income: the property income straddles the higher rate', () => {
    // salary taxable £32,430 at 20% = £6,486; property from £32,430: £5,270 at 24% = £1,264.80, £14,730 at 44% = £6,481.20
    const r = tax(45_000, 20_000, 0, 0);
    expect(r.propertyTax!.bands.map((b) => b.amount)).toEqual([5_270, 14_730, 0]);
    expect(r.tax).toBeCloseTo(6_486 + 1_264.8 + 6_481.2, 9);
  });

  it('property income alone: the allowance goes against it', () => {
    const r = tax(0, 20_000, 0, 0);
    expect(r.personalAllowance.property).toBe(12_570);
    expect(r.tax).toBeCloseTo(7_430 * 0.24, 9);
  });

  it('£110,000 salary + £30,000 property income: the allowance tapers on all of it, at the additional rate', () => {
    // adjusted net income £140,000: allowance lost in full; salary £110,000: 37,700 × 20% + 72,300 × 40% = £36,460
    // property from £110,000: £15,140 at 44% = £6,661.60, £14,860 at 49% = £7,281.40
    const r = tax(110_000, 30_000, 0, 0);
    expect(r.incomeTax.personalAllowance).toBe(0);
    expect(r.propertyTax!.bands.map((b) => b.amount)).toEqual([0, 15_140, 14_860]);
    expect(r.tax).toBeCloseTo(36_460 + 6_661.6 + 7_281.4, 9);
  });

  it('savings interest comes after property income: £45,000 salary, £10,000 property income, £2,000 interest', () => {
    // property £32,430 to £42,430: £5,270 at 24% + £4,730 at 44% = £3,346; interest from £42,430: higher rate, £500 allowance, £1,500 at 44% = £660
    const r = tax(45_000, 10_000, 2_000, 0);
    expect(r.savingsTax!.from).toBe(42_430);
    expect(r.savingsTax!.personalSavingsAllowance).toMatchObject({ tier: 'higher', allowance: 500, amount: 500 });
    expect(r.tax).toBeCloseTo(6_486 + 3_346 + 660, 9);
  });

  it('property income uses the starting rate band for savings, as other non-savings income does', () => {
    // £14,000 property income: £1,430 taxable at 24% = £343.20, leaving £3,570 of the £5,000 starting rate band for the interest
    const r = tax(0, 14_000, 3_000, 0);
    expect(r.savingsTax!.startingRate).toMatchObject({ available: 3_570, amount: 3_000 });
    expect(r.tax).toBeCloseTo(343.2, 9);
  });

  it('dividends come after property income', () => {
    // £12,570 salary, £20,000 property income (£4,800 at 24%), £10,000 dividends from £20,000: £500 at 0%, £9,500 at 10.75% = £1,021.25
    const r = tax(12_570, 20_000, 0, 10_000);
    expect(r.dividendTax!.from).toBe(20_000);
    expect(r.tax).toBeCloseTo(4_800 + 1_021.25, 9);
  });

  it('s25(3A): other income first, then whichever of property, savings and dividends gives the least tax', () => {
    // £5,000 salary takes £5,000; £7,570 left. Against the property income it saves 24%; against the dividends 10.75%: property
    const r = tax(5_000, 20_000, 0, 10_000);
    expect(r.personalAllowance).toEqual({ nonSavings: 5_000, property: 7_570, savings: 0, dividends: 0 });
  });

  it('a property allowance of the whole income: no tax', () => {
    expect(propertyTax({ propertyIncome: 900, personalAllowance: 12_570, taxableIncomeBelow: 0 }, Y27.s, Y27.ps).tax).toBe(0);
  });
});

describe('the least-tax split is the least of every split', () => {
  // a brute-force check: every split of the allowance in £50 steps (other income first from 2027/28); none may beat the one chosen
  it.each([
    [0, 8_000, 5_000, 20_000, 0], [3_000, 6_000, 4_000, 20_000, 1], [40_000, 10_000, 2_000, 6_000, 1], [0, 15_000, 0, 9_000, 1],
    [8_000, 3_000, 2_500, 9_000, 0], [10_000, 30_000, 12_000, 45_000, 1], [0, 4_000, 6_000, 0, 1], [2_000, 11_000, 3_000, 0, 1],
  ])('£%i other income, £%i property income, £%i interest, £%i dividends (year %i)', (n, r, sv, d, yi) => {
    const y = yi ? Y27 : Y26;
    const chosen = tax(n, r, sv, d, y);
    const P = Math.min(chosen.incomeTax.personalAllowance, n + r + sv + d);
    const leastN = y.rules.allowancesAgainstOtherIncomeFirst ? Math.min(P, n) : 0;
    let least = Infinity;
    for (let aS = 0; aS <= Math.min(sv, P); aS += 50) {
      for (let aD = 0; aD <= Math.min(d, P - aS); aD += 50) {
        const rest = P - aS - aD;
        if (rest > n + r || rest < leastN) continue;
        const aN = Math.min(n, rest);
        const it = incomeTax({ nonSavingsIncome: n, adjustedNetIncome: n + r + sv + d, personalAllowanceToUse: aN }, y.s);
        const pt = r > 0 ? propertyTax({ propertyIncome: r, personalAllowance: rest - aN, taxableIncomeBelow: it.taxableIncome }, y.s, y.ps) : null;
        const below = it.taxableIncome + (pt?.taxableProperty ?? 0);
        const st = sv > 0 ? savingsTax({ savingsIncome: sv, nonSavings: { personalAllowanceUnused: aS, taxableIncome: below }, taxableIncomeAbove: d - aD }, y.s, y.ss) : null;
        const dt = d > 0 ? dividendTax({ dividendIncome: d, personalAllowance: aD, taxableIncomeBelow: below + (st?.taxableSavings ?? 0) }, y.s, y.ds) : null;
        least = Math.min(least, it.tax + (pt?.tax ?? 0) + (st?.tax ?? 0) + (dt?.tax ?? 0));
      }
    }
    expect(chosen.tax).toBeLessThanOrEqual(least + 1e-9);
  });
});
