import { describe, expect, it } from 'vitest';
import { computeTax, DEFAULT_CONFIG } from '@calc/core';
import {
  dividendTax, dividendTaxSettings, incomeTax, incomeTaxSettings, savingsTax, resolveConfig, savingsTaxSettings, settingFlag, stackedIncomeTax,
} from '@calc/core/cashflow';

// FAT-75: income tax on dividends (ITA 2007 ss8, 13A, 16), and the order the
// personal allowance is set against income (s25(2), and from 2027/28
// s25(3A)). Every figure is worked by hand from the shipped settings: 2026/27
// personal allowance £12,570 (tapered above £100,000), basic rate band
// £37,700, additional rate from £125,140 of taxable income; dividend allowance
// £500; dividend rates 10.75% / 35.75% / 39.35% (Budget 2026 OOTLAR, Annex A);
// savings as FAT-72.

const years = resolveConfig({ fromYear: 2026, toYear: 2027, overrides: [] }).years;
const at = (y: 0 | 1) => ({
  s: incomeTaxSettings(years[y]), ss: savingsTaxSettings(years[y]), ds: dividendTaxSettings(years[y]),
  rules: { allowancesAgainstOtherIncomeFirst: settingFlag(years[y], 'incomeTax.allowancesAgainstOtherIncomeFirst') },
});
const Y26 = at(0);
const Y27 = at(1);

function tax(nonSavingsIncome: number, savingsIncome: number, dividendIncome: number, y = Y26) {
  return stackedIncomeTax({ nonSavingsIncome, savingsIncome, dividendIncome }, y.s, y.ss, y.ds, y.rules);
}
const div = (r: ReturnType<typeof tax>) => {
  const d = r.dividendTax!;
  return { nil: d.dividendAllowance.amount, ordinary: d.bands[0].amount, upper: d.bands[1].amount, additional: d.bands[2].amount, tax: d.tax };
};

describe('settings', () => {
  it('reads the year’s dividend settings and the allowance order rule', () => {
    expect(Y26.ds).toEqual({ allowance: 500, ordinaryRate: 0.1075, upperRate: 0.3575, additionalRate: 0.3935 });
    expect(Y27.ds).toEqual(Y26.ds);
    expect(Y26.rules.allowancesAgainstOtherIncomeFirst).toBe(false);
    expect(Y27.rules.allowancesAgainstOtherIncomeFirst).toBe(true);
  });
});

describe('dividend tax', () => {
  it('covers small dividends with the personal allowance', () => {
    const r = tax(0, 0, 600);
    expect(r.personalAllowance).toEqual({ nonSavings: 0, property: 0, savings: 0, dividends: 600 });
    expect(r.tax).toBe(0);
  });

  it('owner-director: £12,570 salary and £50,000 dividends', () => {
    // salary uses the allowance; dividends from £0 of taxable income: £500 at 0%, £37,200 × 10.75% = £3,999, £12,300 × 35.75% = £4,397.25
    const r = tax(12_570, 0, 50_000);
    expect(r.incomeTax.tax).toBe(0);
    expect(div(r)).toEqual({ nil: 500, ordinary: 37_200, upper: 12_300, additional: 0, tax: expect.closeTo(8_396.25, 9) });
  });

  it('dividends straddling the basic and higher rate bands', () => {
    // £40,000 salary: £27,430 taxable, £5,486. Dividends from £27,430: £500 at 0%, £9,770 × 10.75% = £1,050.275, £9,730 × 35.75% = £3,478.475
    const r = tax(40_000, 0, 20_000);
    expect(r.incomeTax.tax).toBeCloseTo(5_486, 9);
    expect(div(r)).toEqual({ nil: 500, ordinary: 9_770, upper: 9_730, additional: 0, tax: expect.closeTo(4_528.75, 9) });
    expect(r.tax).toBeCloseTo(10_014.75, 9);
  });

  it('the dividend allowance uses band space: it can push dividends into the higher rate band', () => {
    // 2027/28 (allowance against salary first): £50,000 salary, £37,430 taxable. £500 at 0% (to £37,930), £500 × 35.75% = £178.75
    const r = tax(50_000, 0, 1_000, Y27);
    expect(div(r)).toEqual({ nil: 500, ordinary: 0, upper: 500, additional: 0, tax: expect.closeTo(178.75, 9) });
  });

  it('dividends push income into the allowance taper', () => {
    // £12,570 salary + £100,000 dividends: adjusted net income £112,570, allowance £12,570 − £6,285 = £6,285, all against salary: £6,285 × 20% = £1,257.
    // Dividends from £6,285: £500 at 0%, £30,915 × 10.75% = £3,323.3625, £68,585 × 35.75% = £24,519.1375
    const r = tax(12_570, 0, 100_000);
    expect(r.incomeTax.personalAllowance).toBe(6_285);
    expect(r.incomeTax.tax).toBeCloseTo(1_257, 9);
    expect(div(r)).toEqual({ nil: 500, ordinary: 30_915, upper: 68_585, additional: 0, tax: expect.closeTo(27_842.5, 9) });
    expect(r.tax).toBeCloseTo(29_099.5, 9);
  });

  it('additional rate dividends', () => {
    // £150,000 salary: no allowance; £53,703. Dividends from £150,000: £500 at 0%, £9,500 × 39.35% = £3,738.25
    const r = tax(150_000, 0, 10_000);
    expect(r.incomeTax.personalAllowance).toBe(0);
    expect(r.incomeTax.tax).toBeCloseTo(53_703, 9);
    expect(div(r)).toEqual({ nil: 500, ordinary: 0, upper: 0, additional: 9_500, tax: expect.closeTo(3_738.25, 9) });
  });

  it('dividends at each band edge', () => {
    // salary £50,270 (taxable £37,700, at the higher rate threshold): every rated dividend is at 35.75%
    expect(div(tax(50_270, 0, 2_000, Y27))).toEqual({ nil: 500, ordinary: 0, upper: 1_500, additional: 0, tax: expect.closeTo(536.25, 9) });
    // taxable salary £125,140 (no allowance): every rated dividend is at 39.35%
    expect(div(tax(125_140, 0, 2_000))).toEqual({ nil: 500, ordinary: 0, upper: 0, additional: 1_500, tax: expect.closeTo(590.25, 9) });
    // dividends ending exactly at £37,700 of taxable income: none at the upper rate
    expect(div(tax(20_000, 0, 30_270))).toEqual({ nil: 500, ordinary: 29_770, upper: 0, additional: 0, tax: expect.closeTo(3_200.275, 9) });
  });

  it('works out the dividends alone, given where they start', () => {
    const d = dividendTax({ dividendIncome: 10_000, personalAllowance: 1_000, taxableIncomeBelow: 37_000 }, Y26.s, Y26.ds);
    // £9,000 taxable from £37,000: £500 at 0% (to £37,500), £200 × 10.75%, £8,300 × 35.75%
    expect(d).toMatchObject({ personalAllowanceUsed: 1_000, taxableDividends: 9_000, from: 37_000, dividendAllowance: { allowance: 500, amount: 500 } });
    expect(d.tax).toBeCloseTo(200 * 0.1075 + 8_300 * 0.3575, 9);
    expect(() => dividendTax({ dividendIncome: -1, personalAllowance: 0, taxableIncomeBelow: 0 }, Y26.s, Y26.ds)).toThrow();
  });
});

describe('the order the allowance is set against income (ITA 2007 s25)', () => {
  it('2026/27: against dividends where that frees the starting rate for savings', () => {
    // £5,000 interest, £20,000 dividends, nothing else.
    // Usual order: £5,000 against interest, £7,570 against dividends: £12,430 of dividends, £500 at 0%, £11,930 × 10.75% = £1,282.475.
    // Least tax: all £12,570 against dividends; the interest is then in the 0% starting rate band, and £7,430 of dividends: £500 at 0%, £6,930 × 10.75% = £744.975
    const r = tax(0, 5_000, 20_000);
    expect(r.personalAllowance).toEqual({ nonSavings: 0, property: 0, savings: 0, dividends: 12_570 });
    expect(r.savingsTax!.startingRate.amount).toBe(5_000);
    expect(r.tax).toBeCloseTo(744.975, 9);
  });

  it('2027/28: still free between savings and dividends when there is no other income', () => {
    expect(tax(0, 5_000, 20_000, Y27).tax).toBeCloseTo(744.975, 9);
  });

  it('2026/27: part of the allowance against dividends where the dividend allowance would push them into the higher rate band', () => {
    // £50,000 salary, £10,000 dividends. Usual: salary £37,430 taxable (£7,486); dividends from £37,430: £500 at 0% to £37,930, £9,500 × 35.75% = £3,396.25; £10,882.25.
    // Least tax: £270 of the allowance against dividends: salary £37,700 taxable (£7,540, +£54); dividends from £37,700: £500 at 0%, £9,230 × 35.75% = £3,299.725; £10,839.725
    const r = tax(50_000, 0, 10_000);
    expect(r.personalAllowance.nonSavings).toBeCloseTo(12_300, 6);
    expect(r.personalAllowance.dividends).toBeCloseTo(270, 6);
    expect(r.tax).toBeCloseTo(10_839.725, 6);
  });

  it('2027/28: against other income first (s25(3A))', () => {
    const r = tax(50_000, 0, 10_000, Y27);
    expect(r.personalAllowance).toEqual({ nonSavings: 12_570, property: 0, savings: 0, dividends: 0 });
    expect(r.tax).toBeCloseTo(10_882.25, 9);
  });

  it('dividends count towards the savings allowance tier', () => {
    // £45,000 salary (£32,430 taxable, £6,486), £1,000 interest, £10,000 dividends: taxable income reaches £43,430, in the higher rate band, so the savings allowance is £500.
    // Interest: £500 at 0%, £500 × 20% = £100. Dividends from £33,430: £500 at 0%, £3,770 × 10.75% = £405.275, £5,730 × 35.75% = £2,048.475
    const r = tax(45_000, 1_000, 10_000);
    expect(r.savingsTax!.personalSavingsAllowance).toMatchObject({ tier: 'higher', allowance: 500, amount: 500 });
    expect(r.tax).toBeCloseTo(9_039.75, 9);
  });

  it('income below the allowance with pennies: no allowance is left over for dividends there aren’t (floating point)', () => {
    // £3,000.1462 + £1,350.0226: (N + S) − N − S is 2.3e-13 in floating point, not 0; that crumb once went to dividends and broke the savings calculation
    const r = tax(3_000.1462, 1_350.0226, 0);
    expect(r.tax).toBe(0);
    expect(r.personalAllowance.dividends).toBe(0);
    expect(r.dividendTax).toBeNull();
    for (let i = 0; i < 2_000; i++) expect(tax(3_000 + i * 0.0731, 1_350 + i * 0.0113, 0).tax).toBe(0);
  });

  it('never gives more tax than the usual order, and uses the whole allowance', () => {
    for (const y of [Y26, Y27]) {
      for (const n of [0, 5_000, 12_570, 20_000, 37_000, 50_000, 60_000, 110_000]) {
        for (const sv of [0, 800, 3_000, 9_000]) {
          for (const d of [0, 300, 2_000, 15_000, 60_000]) {
            const r = tax(n, sv, d, y);
            const usual = stackedIncomeTax({ nonSavingsIncome: n, savingsIncome: sv, dividendIncome: d }, y.s, y.ss, y.ds, { allowancesAgainstOtherIncomeFirst: true });
            expect(r.tax).toBeLessThanOrEqual(usual.tax + 1e-9);
            const pa = r.personalAllowance;
            expect(pa.nonSavings + pa.savings + pa.dividends).toBeCloseTo(Math.min(r.incomeTax.personalAllowance, n + sv + d), 6);
            if (y === Y27) expect(pa.nonSavings).toBeCloseTo(Math.min(r.incomeTax.personalAllowance, n), 6);
          }
        }
      }
    }
  });
});

describe('the least-tax split is the least of every split', () => {
  // a brute-force check: every split of the allowance in £50 steps; none may beat the one chosen
  it.each([
    [0, 5_000, 20_000], [8_000, 4_000, 20_000], [50_000, 0, 10_000], [3_000, 2_500, 9_000], [40_000, 2_000, 6_000], [10_000, 12_000, 45_000],
  ])('£%i other income, £%i interest, £%i dividends (2026/27)', (n, sv, d) => {
    const chosen = tax(n, sv, d);
    const P = Math.min(chosen.incomeTax.personalAllowance, n + sv + d);
    let least = Infinity;
    for (let aS = 0; aS <= Math.min(sv, P); aS += 50) {
      for (let aD = 0; aD <= Math.min(d, P - aS); aD += 50) {
        const aN = P - aS - aD;
        if (aN > n) continue;
        const it = incomeTax({ nonSavingsIncome: n, adjustedNetIncome: n + sv + d, personalAllowanceToUse: aN }, Y26.s);
        const st = sv > 0 ? savingsTax({ savingsIncome: sv, nonSavings: { personalAllowanceUnused: aS, taxableIncome: it.taxableIncome }, taxableIncomeAbove: d - aD }, Y26.s, Y26.ss) : null;
        const dt = dividendTax({ dividendIncome: d, personalAllowance: aD, taxableIncomeBelow: it.taxableIncome + (st?.taxableSavings ?? 0) }, Y26.s, Y26.ds);
        least = Math.min(least, it.tax + (st?.tax ?? 0) + dt.tax);
      }
    }
    expect(chosen.tax).toBeLessThanOrEqual(least + 1e-9);
  });
});

describe('matches the pension calculator’s computeTax where they overlap', () => {
  // computeTax sets the allowance against non-dividend income first, as from 2027/28, so compare in that order.
  // Including where the allowance tapers and dividends fall below £50,270 of income (FAT-161).
  it.each([
    [0, 600], [0, 20_000], [5_000, 10_000], [12_570, 50_000], [30_000, 5_000], [40_000, 20_000], [50_000, 10_000], [60_000, 30_000],
    [90_000, 10_000], [105_000, 5_000], [120_000, 10_000], [150_000, 40_000], [12_570, 0], [80_000, 0],
    [12_570, 100_000], [30_000, 80_000], [0, 130_000], [45_000, 70_000], [5_000, 120_000],
  ])('£%i non-dividend income, £%i dividends', (n, d) => {
    const old = computeTax(DEFAULT_CONFIG, n, d);
    const r = stackedIncomeTax({ nonSavingsIncome: n, savingsIncome: 0, dividendIncome: d }, Y26.s, Y26.ss, Y26.ds, { allowancesAgainstOtherIncomeFirst: true });
    expect(r.incomeTax.tax).toBeCloseTo(old.nonDivTax, 6);
    expect(r.dividendTax?.tax ?? 0).toBeCloseTo(old.divTax, 6);
  });
});
