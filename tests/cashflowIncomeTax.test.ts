import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { computeTax, DEFAULT_CONFIG } from '@calc/core';
import {
  incomeTax, incomeTaxSettings, MIXED_TRADING_ALLOWANCE_WARNING, resolveYearConfig, SCOTTISH_TAX_WARNING, settingNumber, sliceBands,
  taxBands, tradingProfit, type AssumptionOverride, type OverrideLevel,
} from '@calc/core/cashflow';
import { CALCULATORS } from './cashflow/golden/calculators';

// FAT-57: income tax on non-savings income (allowance taper, rUK bands) and
// the trading allowance. Expected figures are worked by hand from the
// 2026/27 figures: allowance £12,570 tapering above £100,000, basic rate band
// £37,700 at 20%, higher 40% to £125,140 of taxable income, additional 45%.

const CASE = '00000000-0000-4000-8000-0000000000c1';
const SCEN = '00000000-0000-4000-8000-0000000000d1';
type Row = Pick<AssumptionOverride, 'id' | 'scope' | 'caseId' | 'scenarioId' | 'key' | 'fromTaxYear' | 'toTaxYear' | 'value' | 'note' | 'uprateBy'>;
let n = 0;
const override = (scope: OverrideLevel, key: string, value: number, from: number | null, to: number | null): Row => ({
  id: `o${++n}`, scope, key, value, fromTaxYear: from, toTaxYear: to, note: null, uprateBy: null,
  caseId: scope === 'global' ? null : CASE, scenarioId: scope === 'scenario' ? SCEN : null,
});
const yearConfig = (year: number, overrides: Row[] = []) => resolveYearConfig(year, { overrides, caseId: CASE, scenarioId: SCEN });
const settings = (year = 2026, overrides: Row[] = []) => incomeTaxSettings(yearConfig(year, overrides));
const s2026 = settings();
const taxOn = (income: number, s = s2026) => incomeTax({ nonSavingsIncome: income }, s);

describe('band edges, 2026/27 (£1 below, at and above)', () => {
  it.each([
    // the personal allowance
    [12_569, 12_570, 0, 0],
    [12_570, 12_570, 0, 0],
    [12_571, 12_570, 1, 0.2],
    // the higher rate threshold (allowance + basic rate band)
    [50_269, 12_570, 37_699, 7_539.8],
    [50_270, 12_570, 37_700, 7_540],
    [50_271, 12_570, 37_701, 7_540.4],
    // the taper limit: allowance falls by half of the excess
    [99_999, 12_570, 87_429, 27_431.6],
    [100_000, 12_570, 87_430, 27_432],
    [100_001, 12_569.5, 87_431.5, 27_432.6],
    // where the allowance runs out, which is also the additional rate threshold
    [125_139, 0.5, 125_138.5, 42_515.4],
    [125_140, 0, 125_140, 42_516],
    [125_141, 0, 125_141, 42_516.45],
  ])('£%d: allowance £%d, taxable £%d, tax £%d', (income, allowance, taxable, tax) => {
    const r = taxOn(income);
    expect(r.personalAllowance).toBeCloseTo(allowance, 8);
    expect(r.taxableIncome).toBeCloseTo(taxable, 8);
    expect(r.tax).toBeCloseTo(tax, 8);
    expect(r.bands.reduce((t, b) => t + b.amount, 0)).toBeCloseTo(taxable, 8);
  });

  it('shows all three bands, with what falls in each', () => {
    expect(taxOn(130_000).bands).toEqual([
      { band: 'basic', rate: 0.2, from: 0, to: 37_700, amount: 37_700, tax: 7_540 },
      { band: 'higher', rate: 0.4, from: 37_700, to: 125_140, amount: 87_440, tax: 34_976 },
      { band: 'additional', rate: 0.45, from: 125_140, to: 130_000, amount: 4_860, tax: expect.closeTo(2_187, 8) },
    ]);
    expect(taxOn(10_000).bands.map((b) => b.amount)).toEqual([0, 0, 0]);
  });
});

describe('the allowance taper', () => {
  it('gives a 60% marginal rate between the limit and £125,140, with no 60% band', () => {
    const r = taxOn(110_000);
    expect(r.bands.map((b) => b.band)).toEqual(['basic', 'higher', 'additional']);
    expect(r.personalAllowanceLost).toBe(5_000);
    expect(taxOn(110_001).tax - r.tax).toBeCloseTo(0.6, 8);
    expect(taxOn(125_141).tax - taxOn(125_140).tax).toBeCloseTo(0.45, 8);
  });

  it('never takes the allowance below nil', () => {
    const r = taxOn(400_000);
    expect([r.personalAllowance, r.personalAllowanceLost]).toEqual([0, 12_570]);
    expect(r.tax).toBeCloseTo(7_540 + 34_976 + (400_000 - 125_140) * 0.45, 6);
  });

  it('tapers on adjusted net income, and leaves unused allowance for income stacked on top', () => {
    // later phases: £5,000 of earnings, but savings and dividends take adjusted net income to £110,000
    const r = incomeTax({ nonSavingsIncome: 5_000, adjustedNetIncome: 110_000 }, s2026);
    expect(r).toMatchObject({ personalAllowance: 7_570, personalAllowanceUsed: 5_000, personalAllowanceUnused: 2_570, taxableIncome: 0, tax: 0 });
    // pension contributions take it the other way: back under the limit
    expect(incomeTax({ nonSavingsIncome: 110_000, adjustedNetIncome: 95_000 }, s2026).personalAllowance).toBe(12_570);
  });
});

describe('settings for other years and overrides', () => {
  it('2031/32: the frozen thresholds rise with CPI (2%) and their rounding', () => {
    const s = settings(2031);
    // £12,570 × 1.02 = £12,821.40, rounded up to £12,830; £37,700 × 1.02 = £38,454, rounded up to £38,500
    expect([s.personalAllowance, s.basicRateLimit, s.additionalRateThreshold, s.personalAllowanceIncomeLimit]).toEqual([12_830, 38_500, 125_140, 100_000]);
    // £60,000: £38,500 × 20% + (£60,000 − £12,830 − £38,500) × 40% = £7,700 + £3,468
    expect(taxOn(60_000, s).tax).toBeCloseTo(11_168, 8);
  });

  it('uses a case override of the basic rate for its year; the next published year is unchanged', () => {
    const rows = [override('case', 'incomeTax.basicRate', 0.21, 2026, 2026)];
    expect(taxOn(30_000, settings(2026, rows)).tax).toBeCloseTo(17_430 * 0.21, 8);
    expect(taxOn(30_000, settings(2027, rows)).tax).toBeCloseTo(17_430 * 0.2, 8);
  });

  it('a scenario allowance beats the case one', () => {
    const rows = [override('case', 'incomeTax.personalAllowance', 14_000, null, null), override('scenario', 'incomeTax.personalAllowance', 15_000, 2027, null)];
    expect(taxOn(30_000, settings(2026, rows)).tax).toBeCloseTo(16_000 * 0.2, 8);
    expect(taxOn(30_000, settings(2027, rows)).tax).toBeCloseTo(15_000 * 0.2, 8);
  });

  it('a lower taper limit and additional rate threshold from the adviser defaults', () => {
    const rows = [override('global', 'incomeTax.personalAllowanceIncomeLimit', 90_000, null, null), override('global', 'incomeTax.additionalRateThreshold', 100_000, null, null)];
    const r = taxOn(150_000, settings(2026, rows));
    expect(r.personalAllowance).toBe(0);
    expect(r.tax).toBeCloseTo(37_700 * 0.2 + (100_000 - 37_700) * 0.4 + 50_000 * 0.45, 8);
  });

  it('an additional rate threshold below the basic rate limit leaves the higher band empty', () => {
    const s = { ...s2026, additionalRateThreshold: 20_000 };
    expect(taxOn(70_000, s).bands.map((b) => [b.band, b.amount])).toEqual([['basic', 37_700], ['higher', 0], ['additional', 70_000 - 12_570 - 37_700]]);
  });

  it('refuses a year whose settings are missing', () => {
    const y = yearConfig(2026);
    expect(() => incomeTaxSettings({ year: 2026, values: { ...y.values, 'incomeTax.basicRate': null } })).toThrow('Setting incomeTax.basicRate has no figure for 2026/27');
  });
});

describe('stacking (for savings, dividends and gains later)', () => {
  it('slices income starting part-way up the bands', () => {
    const slices = sliceBands(taxBands(s2026), 37_000, 2_000);
    expect(slices.map((b) => [b.band, b.from, b.to, b.amount])).toEqual([['basic', 37_000, 37_700, 700], ['higher', 37_700, 39_000, 1_300], ['additional', 125_140, 125_140, 0]]);
  });

  it('refuses negative income', () => {
    expect(() => taxOn(-1)).toThrow('Income must be zero or more');
    expect(() => sliceBands(taxBands(s2026), 0, -5)).toThrow('Taxable income can’t be negative');
  });
});

describe('tax residency', () => {
  it('warns that Scottish tax isn’t calculated yet; Wales uses the same rates', () => {
    expect(incomeTax({ nonSavingsIncome: 40_000, taxResidency: 'scotland' }, s2026).warnings).toEqual([SCOTTISH_TAX_WARNING]);
    expect(incomeTax({ nonSavingsIncome: 40_000, taxResidency: 'wales' }, s2026)).toEqual(incomeTax({ nonSavingsIncome: 40_000 }, s2026));
  });
});

describe('agrees with the signed-off golden fixtures and the pension calculator', () => {
  it.each(['income-tax-001', 'income-tax-002'])('%s', (id) => {
    const f = JSON.parse(readFileSync(`tests/cashflow/golden/${id}.json`, 'utf8'));
    const out = CALCULATORS['incomeTax.cashflow']({ nonSavingsIncome: f.input.nonDividendIncome }, f.taxYear);
    for (const line of ['personalAllowance', 'basicRateAmount', 'basicRateTax', 'higherRateAmount', 'higherRateTax', 'additionalRateAmount', 'additionalRateTax', 'totalTax']) {
      expect(out[line], line).toBeCloseTo(f.expected[line], 8);
    }
  });

  it('matches computeTax on earnings (no dividends) from £0 to £300,000', () => {
    for (let income = 0; income <= 300_000; income += 731) {
      expect(taxOn(income).tax, `£${income}`).toBeCloseTo(computeTax(DEFAULT_CONFIG, income, 0).nonDivTax, 6);
    }
  });
});

describe('the trading allowance', () => {
  const allowance2026 = settingNumber(yearConfig(2026), 'trading.tradingAllowance');
  const allowance2027 = settingNumber(yearConfig(2027), 'trading.tradingAllowance');

  it('comes from the settings: £1,000 in 2026/27, £3,000 announced for 2027/28', () => {
    expect([allowance2026, allowance2027]).toEqual([1_000, 3_000]);
  });

  it.each([
    [800, 0], [1_000, 0], [1_001, 1], [3_000, 2_000],
  ])('receipts £%d with no expenses claimed → profit £%d', (receipts, profit) => {
    expect(tradingProfit([{ amount: receipts, usesTradingAllowance: true }], allowance2026)).toMatchObject({ profit, allowanceUsed: Math.min(receipts, 1_000), warnings: [] });
  });

  it('leaves profit (expenses claimed) alone', () => {
    expect(tradingProfit([{ amount: 900, usesTradingAllowance: false }], allowance2026)).toEqual({ profit: 900, allowanceUsed: 0, warnings: [] });
  });

  it('is one allowance across a person’s trades', () => {
    expect(tradingProfit([{ amount: 600, usesTradingAllowance: true }, { amount: 700, usesTradingAllowance: true }], allowance2026).profit).toBe(300);
  });

  it('warns when one trade claims expenses and another the allowance', () => {
    const r = tradingProfit([{ amount: 5_000, usesTradingAllowance: false }, { amount: 2_000, usesTradingAllowance: true }], allowance2026);
    expect(r).toEqual({ profit: 6_000, allowanceUsed: 1_000, warnings: [MIXED_TRADING_ALLOWANCE_WARNING] });
  });

  it('uses the year’s allowance', () => {
    expect(tradingProfit([{ amount: 3_000, usesTradingAllowance: true }], allowance2027).profit).toBe(0);
  });
});
