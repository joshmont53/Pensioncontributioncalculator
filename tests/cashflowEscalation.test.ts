import { describe, expect, it } from 'vitest';
import {
  annualise, cpiDeflator, escalationFactor, escalationFactors, incomeInYear, ratesFromConfig, resolveConfig, toRealTerms,
  type AssumptionOverride, type Escalation, type EscalationType, type IncomeTerms, type OverrideLevel,
} from '@calc/core/cashflow';

// FAT-55: frequency annualisation, escalation and the real-terms deflator.
// Expected figures are written out as products of the yearly rates, worked
// out from the shipped defaults (CPI 2%; RPI 3% to 2029/30 then = CPI;
// earnings and salary growth 3.5%) and the overrides in each test.

const BASE = 2026;
const CASE = '00000000-0000-4000-8000-0000000000c1';
const SCEN = '00000000-0000-4000-8000-0000000000d1';

type Row = Pick<AssumptionOverride, 'id' | 'scope' | 'caseId' | 'scenarioId' | 'key' | 'fromTaxYear' | 'toTaxYear' | 'value' | 'note' | 'uprateBy'>;
let n = 0;
const override = (scope: OverrideLevel, key: string, value: number, from: number | null, to: number | null): Row => ({
  id: `o${++n}`, scope, key, value, fromTaxYear: from, toTaxYear: to, note: null, uprateBy: null,
  caseId: scope === 'global' ? null : CASE, scenarioId: scope === 'scenario' ? SCEN : null,
});
/** Rates as the engine will get them: resolved settings for the scenario, BASE to `to`. */
const rates = (overrides: Row[] = [], to = 2040) =>
  ratesFromConfig(resolveConfig({ fromYear: BASE, toYear: to, overrides, caseId: CASE, scenarioId: SCEN }).years);
const defaults = rates();
const esc = (escalationType: EscalationType, escalationRate: number | null = null): Escalation => ({ escalationType, escalationRate });
const pow = (x: number, k: number) => x ** k;

describe('annualise', () => {
  it.each([
    ['weekly', 1000, 52000],
    ['monthly', 4000, 48000],
    ['quarterly', 2500, 10000],
    ['semi_annual', 6000, 12000],
    ['annual', 55000, 55000],
    ['one_off', 10000, 10000],
  ] as const)('%s: %d → %d a year', (frequency, amount, expected) => {
    expect(annualise(amount, frequency)).toBe(expected);
  });

  it('keeps pence (no rounding inside the engine)', () => {
    expect(annualise(123.45, 'monthly')).toBeCloseTo(1481.4, 10);
  });
});

describe('escalation with the shipped defaults', () => {
  it.each([
    ['none', esc('none'), 1],
    ['CPI 2%', esc('cpi'), pow(1.02, 5)],
    // 2027/28 to 2029/30 at 3%, then the same as CPI (2%) for 2030/31 and 2031/32
    ['RPI', esc('rpi'), pow(1.03, 3) * pow(1.02, 2)],
    ['average earnings 3.5%', esc('earnings'), pow(1.035, 5)],
    ['salary growth 3.5%', esc('salary'), pow(1.035, 5)],
    ['fixed 4%', esc('fixed', 0.04), pow(1.04, 5)],
    ['fixed −1%', esc('fixed', -0.01), pow(0.99, 5)],
  ] as const)('%s: 2026/27 → 2031/32', (_label, e, expected) => {
    expect(escalationFactor(e, BASE, 2031, defaults)).toBeCloseTo(expected, 12);
  });

  it('is 1 in the base year, whatever the type', () => {
    for (const e of [esc('none'), esc('cpi'), esc('rpi'), esc('earnings'), esc('salary'), esc('fixed', 0.1)]) {
      expect(escalationFactor(e, BASE, BASE, defaults)).toBe(1);
    }
  });

  it('gives every year’s factor at once, matching one at a time', () => {
    const all = escalationFactors(esc('rpi'), BASE, 2035, defaults);
    expect(all).toHaveLength(10);
    all.forEach((f, i) => expect(f).toBe(escalationFactor(esc('rpi'), BASE, BASE + i, defaults)));
  });

  it('compounds from the base year, using each year’s own rate', () => {
    // 2027/28's figure is 2026/27's uprated by 2027/28's rate, as in the tax tables
    const r = rates([override('case', 'economic.cpi', 0.1, 2027, 2027)]);
    expect(escalationFactor(esc('cpi'), BASE, 2027, r)).toBeCloseTo(1.1, 12);
    expect(escalationFactor(esc('cpi'), BASE, 2028, r)).toBeCloseTo(1.1 * 1.02, 12);
  });
});

describe('escalation with per-year rates from the advanced settings', () => {
  it('CPI changed for one year at case level', () => {
    const r = rates([override('case', 'economic.cpi', 0.05, 2028, 2028)]);
    expect(escalationFactor(esc('cpi'), BASE, 2029, r)).toBeCloseTo(1.02 * 1.05 * 1.02, 12);
  });

  it('RPI follows an overridden CPI from 2030/31', () => {
    const r = rates([override('case', 'economic.cpi', 0.04, 2030, null)]);
    expect(escalationFactor(esc('rpi'), BASE, 2031, r)).toBeCloseTo(pow(1.03, 3) * pow(1.04, 2), 12);
  });

  it('RPI overridden directly', () => {
    const r = rates([override('case', 'economic.rpi', 0.045, 2027, 2028)]);
    expect(escalationFactor(esc('rpi'), BASE, 2030, r)).toBeCloseTo(1.045 * 1.045 * 1.03 * 1.02, 12);
  });

  it('salary growth: a scenario pay freeze on top of a case rate', () => {
    const r = rates([override('case', 'economic.salaryGrowth', 0.03, null, null), override('scenario', 'economic.salaryGrowth', 0, 2027, 2028)]);
    expect(escalationFactors(esc('salary'), BASE, 2030, r).map((f) => Number(f.toFixed(10)))).toEqual([1, 1, 1, 1.03, Number((1.03 * 1.03).toFixed(10))]);
  });

  it('average earnings: adviser default, with a case override for one year', () => {
    const r = rates([override('global', 'economic.earnings', 0.04, null, null), override('case', 'economic.earnings', 0.01, 2029, 2029)]);
    expect(escalationFactor(esc('earnings'), BASE, 2030, r)).toBeCloseTo(1.04 * 1.04 * 1.01 * 1.04, 12);
  });

  it('each type follows only its own setting', () => {
    const r = rates([override('case', 'economic.salaryGrowth', 0.1, null, null)]);
    expect(escalationFactor(esc('salary'), BASE, 2028, r)).toBeCloseTo(1.1 * 1.1, 12);
    expect(escalationFactor(esc('earnings'), BASE, 2028, r)).toBeCloseTo(pow(1.035, 2), 12);
    expect(escalationFactor(esc('cpi'), BASE, 2028, r)).toBeCloseTo(pow(1.02, 2), 12);
    expect(escalationFactor(esc('fixed', 0.03), BASE, 2028, r)).toBeCloseTo(pow(1.03, 2), 12);
    expect(escalationFactor(esc('none'), BASE, 2028, r)).toBe(1);
  });
});

describe('real terms', () => {
  it('the deflator is the compounded CPI index', () => {
    const r = rates([override('case', 'economic.cpi', 0.06, 2027, 2027)]);
    expect(cpiDeflator(BASE, BASE, r)).toBe(1);
    expect(cpiDeflator(BASE, 2028, r)).toBeCloseTo(1.06 * 1.02, 12);
  });

  it('a CPI-linked amount is the same in today’s money every year', () => {
    const r = rates([override('case', 'economic.cpi', 0.07, 2029, 2031)]);
    for (let y = BASE; y <= 2040; y++) {
      const nominal = 30000 * escalationFactor(esc('cpi'), BASE, y, r);
      expect(toRealTerms(nominal, BASE, y, r)).toBeCloseTo(30000, 8);
    }
  });

  it('salary growing faster than CPI rises in real terms; a frozen amount falls', () => {
    expect(toRealTerms(50000 * 1.035, BASE, 2027, defaults)).toBeCloseTo((50000 * 1.035) / 1.02, 8);
    expect(toRealTerms(50000, BASE, 2028, defaults)).toBeCloseTo(50000 / pow(1.02, 2), 8);
  });
});

describe('an income in a tax year', () => {
  const salary: IncomeTerms = {
    amount: 4000, frequency: 'monthly', startTaxYear: null, endTaxYear: 2028, escalationType: 'salary', escalationRate: null,
    employment: { bonusAmount: 8000 },
  };

  it('is annualised and escalated, with the bonus rising with the salary', () => {
    expect(incomeInYear(salary, 2026, BASE, defaults)).toEqual({ regular: 48000, bonus: 8000, total: 56000 });
    const y = incomeInYear(salary, 2027, BASE, defaults);
    expect(y.regular).toBeCloseTo(48000 * 1.035, 8);
    expect(y.bonus).toBeCloseTo(8000 * 1.035, 8);
    expect(y.total).toBeCloseTo(56000 * 1.035, 8);
  });

  it('is nil before the base year and after its last year', () => {
    expect(incomeInYear(salary, 2025, BASE, defaults).total).toBe(0);
    expect(incomeInYear(salary, 2028, BASE, defaults).total).toBeGreaterThan(0);
    expect(incomeInYear(salary, 2029, BASE, defaults).total).toBe(0);
  });

  it('starting later, is still escalated from the base year (amounts are in today’s money)', () => {
    const later: IncomeTerms = { ...salary, startTaxYear: 2030, endTaxYear: null, employment: null };
    expect(incomeInYear(later, 2029, BASE, defaults).total).toBe(0);
    expect(incomeInYear(later, 2030, BASE, defaults).total).toBeCloseTo(48000 * pow(1.035, 4), 8);
  });

  it('dated from before the base year, runs from the base year at today’s amount', () => {
    const earlier: IncomeTerms = { ...salary, startTaxYear: 2024, employment: null };
    expect(incomeInYear(earlier, 2026, BASE, defaults).total).toBe(48000);
  });

  it('a one-off is received once, in its year, uprated to that year', () => {
    const gift: IncomeTerms = { amount: 10000, frequency: 'one_off', startTaxYear: 2028, endTaxYear: null, escalationType: 'cpi', escalationRate: null };
    expect([2027, 2028, 2029].map((y) => incomeInYear(gift, y, BASE, defaults).total)).toEqual([0, 10000 * pow(1.02, 2), 0].map((v) => expect.closeTo(v, 8)));
    // no year: received in the base year
    expect(incomeInYear({ ...gift, startTaxYear: null }, BASE, BASE, defaults).total).toBe(10000);
    expect(incomeInYear({ ...gift, startTaxYear: null }, 2027, BASE, defaults).total).toBe(0);
    // dated before the base year: already received
    for (let y = BASE; y <= 2030; y++) expect(incomeInYear({ ...gift, startTaxYear: 2025 }, y, BASE, defaults).total).toBe(0);
  });

  it('a fixed increase uses its own rate, not the settings', () => {
    const fixed: IncomeTerms = { amount: 1000, frequency: 'quarterly', startTaxYear: null, endTaxYear: null, escalationType: 'fixed', escalationRate: 0.025 };
    expect(incomeInYear(fixed, 2028, BASE, rates([override('case', 'economic.cpi', 0.2, null, null)])).total).toBeCloseTo(4000 * pow(1.025, 2), 8);
  });
});

describe('refuses to guess', () => {
  it('a fixed escalation without a rate', () => {
    expect(() => escalationFactor(esc('fixed'), BASE, 2027, defaults)).toThrow('A fixed escalation needs a rate');
  });

  it('a year before the base year', () => {
    expect(() => escalationFactor(esc('cpi'), BASE, 2025, defaults)).toThrow('2025/26 is before the base year 2026/27');
  });

  it('a year the settings weren’t resolved for', () => {
    expect(() => escalationFactor(esc('cpi'), BASE, 2031, rates([], 2030))).toThrow('No settings resolved for 2031/32');
  });
});
