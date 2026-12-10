import { describe, expect, it } from 'vitest';
import {
  bondGainsTax, deficiencyRelief, gainsSliceTax, mainRatesAsPropertyRates, stackedIncomeTax, topSlicingRelief,
  type BondGainForTax, type DividendTaxSettings, type IncomeTaxSettings, type SavingsTaxSettings,
} from '@calc/core/cashflow';

// FAT-95: income tax on bond gains, top-slicing relief (ITTOIA 2005 ss535-537), the tax treated as paid on onshore
// gains (s530) and deficiency relief (s539).
//
// HMRC's worked examples (IPTM3850, gains in 2022/23), to the penny. 2022/23: personal allowance £12,570 (tapered
// above £100,000), basic rate band £37,700, additional rate from £150,000, 20/40/45%; savings the same rates, the
// starting rate band £5,000 at 0%, personal savings allowance £1,000 / £500 / nil.

const S: IncomeTaxSettings = {
  personalAllowance: 12_570, personalAllowanceIncomeLimit: 100_000, basicRateLimit: 37_700, additionalRateThreshold: 150_000,
  basicRate: 0.2, higherRate: 0.4, additionalRate: 0.45,
};
const SS: SavingsTaxSettings = {
  startingRateLimit: 5_000, startingRate: 0, basicRate: 0.2, higherRate: 0.4, additionalRate: 0.45, allowanceBasic: 1_000, allowanceHigher: 500, allowanceAdditional: 0,
};
const DS: DividendTaxSettings = { allowance: 2_000, ordinaryRate: 0.0875, upperRate: 0.3375, additionalRate: 0.3935 };
const RULES = { allowancesAgainstOtherIncomeFirst: false };

/** Other income's tax with `gains` of bond gains on top (in adjusted net income, and above everything for the savings allowance). */
const other = (o: { employment?: number; interest?: number; dividends?: number }, gains: number) => {
  const N = o.employment ?? 0;
  const sv = o.interest ?? 0;
  const d = o.dividends ?? 0;
  return stackedIncomeTax({ nonSavingsIncome: N, savingsIncome: sv, dividendIncome: d, adjustedNetIncome: N + sv + d + gains, incomeAbove: gains }, S, SS, DS, RULES);
};
const relieve = (o: Parameters<typeof other>[0]) => (g: number) => ({ stacked: other(o, g), settings: S });
const tax = (o: Parameters<typeof other>[0], gains: BondGainForTax[], deficiency = 0) => {
  const total = gains.reduce((t, g) => t + g.gain, 0);
  const stacked = other(o, total);
  return bondGainsTax({
    gains, deficiency, actual: { stacked, settings: S, property: mainRatesAsPropertyRates(S), charged: stacked.tax }, forRelief: relieve(o), savings: SS, dividends: DS,
  });
};

describe('HMRC’s worked examples (IPTM3850)', () => {
  it('Example 1: one gain, £50,000 over 5 years, on £45,000 of pay', () => {
    const t = topSlicingRelief([{ gain: 50_000, years: 5, onshore: true }], relieve({ employment: 45_000 }), SS);
    // Step 1: £500 savings allowance, £4,770 at 20% = £954, £44,730 at 40% = £17,892
    expect(t.taxOnGains).toBeCloseTo(18_846, 9);
    // Step 2: less £10,000 treated as paid
    expect(t.totalLiability).toBeCloseTo(8_846, 9);
    // Steps 3-4: £10,000 a year: £954 + £1,892 = £2,846, less £2,000, × 5
    expect(t.annualEquivalent).toBe(10_000);
    expect(t.slice.tax).toBeCloseTo(2_846, 9);
    expect(t.relievedLiability).toBeCloseTo(4_230, 9);
    // Step 5
    expect(t.relief).toBeCloseTo(4_616, 9);
  });

  it('Example 2: two gains, £50,000 over 5 years and £10,000 over 4, on £40,000 of pay', () => {
    const t = topSlicingRelief([{ gain: 50_000, years: 5, onshore: true }, { gain: 10_000, years: 4, onshore: true }], relieve({ employment: 40_000 }), SS);
    expect(t.taxOnGains).toBeCloseTo(21_846, 9);
    expect(t.totalLiability).toBeCloseTo(9_846, 9);
    expect(t.annualEquivalent).toBe(12_500);
    expect(t.slice.tax).toBeCloseTo(2_846, 9);
    // (£2,846 − £2,500) × £60,000 ÷ £12,500
    expect(t.relievedLiability).toBeCloseTo(1_660.8, 9);
    expect(t.relief).toBeCloseTo(8_185.2, 9);
  });

  it('Example 3: the personal allowance and savings allowance come back on the slice', () => {
    const t = topSlicingRelief([{ gain: 150_000, years: 5, onshore: true }], relieve({ employment: 50_000 }), SS);
    // with the full gain: no allowance (income over £125,140), an additional rate taxpayer, so no savings allowance
    expect(t.taxOnGains).toBeCloseTo(62_500, 9);
    expect(t.totalLiability).toBeCloseTo(32_500, 9);
    // with the £30,000 slice: income £80,000, the full allowance, £500 savings allowance (£270 basic, £230 higher band)
    expect(t.slice.personalSavingsAllowance).toMatchObject({ tier: 'higher', amount: 500 });
    expect(t.slice.tax).toBeCloseTo(11_800, 9);
    expect(t.relievedLiability).toBeCloseTo(29_000, 9);
    expect(t.relief).toBeCloseTo(3_500, 9);
  });

  it('Example 1 in full: £18,846 on the gain, less £4,616 relief and £10,000 treated as paid', () => {
    const r = tax({ employment: 45_000 }, [{ gain: 50_000, years: 5, onshore: true }]);
    expect(r.otherIncomeTax).toBeCloseTo(6_486, 9);
    expect(r.slice.tax).toBeCloseTo(18_846, 9);
    expect(r.taxTreatedAsPaid).toMatchObject({ rate: 0.2, amount: 10_000, used: 10_000 });
    expect(r.tax).toBeCloseTo(18_846 - 4_616 - 10_000, 9);
    expect(r.totalIncomeTax).toBeCloseTo(6_486 + 4_230, 9);
  });
});

describe('beyond the examples', () => {
  it('offshore: the same relief, but no tax treated as paid', () => {
    const r = tax({ employment: 45_000 }, [{ gain: 50_000, years: 5, onshore: false }]);
    expect(r.topSlicing.relief).toBeCloseTo(4_616, 9);
    expect(r.taxTreatedAsPaid.amount).toBe(0);
    expect(r.tax).toBeCloseTo(18_846 - 4_616, 9);
  });

  it('a basic rate taxpayer: the relief never reaches the tax on other income (agreed with the adviser, 10 Dec 2026)', () => {
    // £20,000 of pay (£1,486 tax), a £10,000 onshore gain over 10 years: £1,000 in the savings allowance, £9,000 at 20%
    const r = tax({ employment: 20_000 }, [{ gain: 10_000, years: 10, onshore: true }]);
    expect(r.slice.personalSavingsAllowance).toMatchObject({ tier: 'basic', amount: 1_000 });
    expect(r.slice.tax).toBeCloseTo(1_800, 9);
    // TL = £1,800 − £2,000 = −£200; each £1,000 slice is in the savings allowance: RL = −£2,000; TL − RL = £1,800, but
    // the tax on the gain (£1,800) less the £2,000 treated as paid leaves nothing to relieve
    expect(r.topSlicing.totalLiability).toBeCloseTo(-200, 9);
    expect(r.topSlicing.relievedLiability).toBeCloseTo(-2_000, 9);
    expect(r.topSlicing.worked).toBeCloseTo(1_800, 9);
    expect(r.topSlicing.limit).toBe(0);
    expect(r.topSlicing.relief).toBe(0);
    // the £2,000 treated as paid covers the £1,800 on the gain and £200 of the tax on pay
    expect(r.taxTreatedAsPaid.used).toBeCloseTo(2_000, 9);
    expect(r.totalIncomeTax).toBeCloseTo(1_286, 9);
  });

  it('offshore, the slice in the allowance: relief up to the whole tax on the gain, not beyond', () => {
    // no other income; £30,000 offshore gain over 10 years: £12,570 allowance, £5,000 starting rate, £1,000 savings allowance, £11,430 at 20%
    const r = tax({}, [{ gain: 30_000, years: 10, onshore: false }]);
    expect(r.slice.tax).toBeCloseTo(2_286, 9);
    // TL = £2,286 − £6,000 (the notional basic rate) = −£3,714; the £3,000 slice is in the allowance: RL = −£6,000; TL − RL = £2,286
    expect(r.topSlicing.worked).toBeCloseTo(2_286, 9);
    expect(r.topSlicing.limit).toBeCloseTo(2_286, 9);
    expect(r.totalIncomeTax).toBeCloseTo(0, 9);
  });

  it('the tax treated as paid isn’t repayable', () => {
    // no other income: the £10,000 gain is mostly in the allowance; £2,000 treated as paid, nothing to set it against
    const r = tax({}, [{ gain: 10_000, years: 1, onshore: true }]);
    expect(r.slice.tax).toBe(0);
    expect(r.taxTreatedAsPaid).toMatchObject({ amount: 2_000, used: 0 });
    expect(r.totalIncomeTax).toBe(0);
  });

  it('gains are the highest part: above dividends, using the band left after them', () => {
    const r = tax({ employment: 30_000, dividends: 10_000 }, [{ gain: 20_000, years: 1, onshore: false }]);
    // taxable: pay £17,430, dividends £10,000: gains from £27,430; top £47,430: higher rate, £500 savings allowance
    expect(r.slice.from).toBe(27_430);
    expect(r.slice.bands.map((b) => b.amount)).toEqual([37_700 - 27_930, 47_430 - 37_700, 0]);
  });

  it('gains taper the personal allowance, and the slice gets it back', () => {
    // £95,000 of pay and a £30,000 gain over 10 years: adjusted net income £125,000, allowance £70 left
    const r = tax({ employment: 95_000 }, [{ gain: 30_000, years: 10, onshore: false }]);
    expect(r.otherIncomeTax).toBeCloseTo((37_700 * 0.2) + (95_000 - 70 - 37_700) * 0.4, 6);
    // the slice: £98,000 of income, the full allowance
    expect(r.topSlicing.slice.from).toBe(95_000 - 12_570);
  });

  it('deficiency relief: income at the higher rates moved down, dividends first (the bigger saving)', () => {
    // £60,000 of pay (£9,730 at the higher rate) and £5,000 of dividends (£2,000 allowance, £3,000 at the upper rate)
    const stacked = other({ employment: 60_000, dividends: 5_000 }, 0);
    const slice = gainsSliceTax(0, stacked, S, SS);
    const d = deficiencyRelief(5_000, stacked, slice, S, mainRatesAsPropertyRates(S), SS, DS);
    expect(d.parts.map((p) => [p.what, p.amount])).toEqual([['dividends', 3_000], ['other income', 2_000]]);
    expect(d.relief).toBeCloseTo(3_000 * 0.25 + 2_000 * 0.2, 9);
    // never more than the income at the higher rates
    expect(deficiencyRelief(50_000, stacked, slice, S, mainRatesAsPropertyRates(S), SS, DS).parts.reduce((t, p) => t + p.amount, 0)).toBeCloseTo(12_730, 9);
  });
});
