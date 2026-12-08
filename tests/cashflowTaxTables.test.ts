import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '@calc/core';
import {
  FIRST_TAX_YEAR, renderTaxTableReport, resolveTaxYear, resolveTaxYears, SOURCES, TAX_KEYS, TAX_TABLE,
  type TaxKey, type TaxKeyDef,
} from '@calc/core/cashflow';

// FAT-42: multi-year rUK tax tables. Every year has every key, every value
// has a source, the figures hang together, and projections follow the agreed
// rules (legal defaults after the published years).

const def = (k: TaxKey) => TAX_TABLE[k] as TaxKeyDef;
const LAST_PROJECTED = 2080;
const all = resolveTaxYears(LAST_PROJECTED);
const at = (year: number) => all[year - FIRST_TAX_YEAR];

describe('completeness', () => {
  it('has the expected number of keys', () => {
    expect(TAX_KEYS.length).toBeGreaterThanOrEqual(85);
  });

  it.each(TAX_KEYS)('%s has a value of the right type for every year 2026/27 to 2080/81', (key) => {
    const unit = def(key).unit;
    for (const y of all) {
      const v = y.values[key];
      if (unit === 'flag') expect(typeof v).toBe('boolean');
      else expect(v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0)).toBe(true);
      if (unit === 'rate' && typeof v === 'number') expect(v).toBeLessThanOrEqual(1);
    }
  });

  it.each(TAX_KEYS)('%s: published segments start in 2026/27, are in order, and are covered by knownTo', (key) => {
    const d = def(key);
    // student loan interest rates also have the rate set in September 2025, which 2026/27 blends with (FAT-87)
    if (d.projection.kind === 'rpiPlus') expect(d.segments[0].from).toBe(FIRST_TAX_YEAR - 1);
    else expect(d.segments[0].from).toBe(FIRST_TAX_YEAR);
    expect(d.segments.some((s) => s.from === FIRST_TAX_YEAR)).toBe(true);
    d.segments.forEach((s, i) => i > 0 && expect(s.from).toBeGreaterThan(d.segments[i - 1].from));
    expect(d.knownTo).toBeGreaterThanOrEqual(d.segments.at(-1)!.from);
  });

  it('every value in a published year has a source; every projected value has a rule', () => {
    for (const y of all) {
      for (const key of TAX_KEYS) {
        const p = y.provenance[key];
        if (y.year <= def(key).knownTo) {
          expect(['legislated', 'announced']).toContain(p.status); // never projected, nor pinned without overrides
          if (p.status === 'legislated' || p.status === 'announced') expect(SOURCES[p.source]).toBeDefined();
        } else {
          expect(p).toMatchObject({ status: 'projected', rule: expect.any(String) });
        }
      }
    }
  });

  it('every source is a gov.uk page with a title', () => {
    for (const s of Object.values(SOURCES)) {
      expect(s.url).toMatch(/^https:\/\/([a-z0-9-]+\.)*gov\.uk\//);
      expect(s.title.length).toBeGreaterThan(5);
    }
  });

  it('sum rules only reference real keys that are not themselves sums', () => {
    for (const key of TAX_KEYS) {
      const p = def(key).projection;
      if (p.kind !== 'sum') continue;
      for (const k of p.of) {
        expect(TAX_KEYS).toContain(k);
        expect(def(k as TaxKey).projection.kind).not.toBe('sum');
      }
    }
  });

  it('rejects years before 2026/27', () => {
    expect(() => resolveTaxYear(2025)).toThrow();
    expect(() => resolveTaxYear(2026.5)).toThrow();
  });
});

describe('consistency within each published year', () => {
  for (let year = 2026; year <= 2030; year++) {
    it(`${year}: bands and NI thresholds line up`, () => {
      const v = at(year).values as Record<TaxKey, number>;
      const higherRateThreshold = v['incomeTax.personalAllowance'] + v['incomeTax.basicRateLimit'];
      expect(higherRateThreshold).toBe(50270);
      // the personal allowance is fully tapered away exactly at the additional rate threshold
      expect(v['incomeTax.personalAllowanceIncomeLimit'] + 2 * v['incomeTax.personalAllowance']).toBe(v['incomeTax.additionalRateThreshold']);
      expect(v['ni.primaryThreshold']).toBe(v['incomeTax.personalAllowance']);
      expect(v['ni.class4LowerProfitsLimit']).toBe(v['incomeTax.personalAllowance']);
      expect(v['ni.upperEarningsLimit']).toBe(higherRateThreshold);
      expect(v['ni.class4UpperProfitsLimit']).toBe(higherRateThreshold);
      // 10% of the personal allowance, rounded up to the next £10
      expect(v['incomeTax.marriageAllowance']).toBe(Math.ceil(v['incomeTax.personalAllowance'] / 100) * 10);
    });
  }

  it('rates are ordered basic < higher < additional in every year', () => {
    for (const y of all) {
      const v = y.values as Record<TaxKey, number>;
      for (const g of ['incomeTax', 'savings', 'property'] as const) {
        expect(v[`${g}.basicRate` as TaxKey]).toBeLessThan(v[`${g}.higherRate` as TaxKey]);
        expect(v[`${g}.higherRate` as TaxKey]).toBeLessThan(v[`${g}.additionalRate` as TaxKey]);
      }
      expect(v['dividends.ordinaryRate']).toBeLessThan(v['dividends.upperRate']);
      expect(v['dividends.upperRate']).toBeLessThan(v['dividends.additionalRate']);
    }
  });

  it('frozen thresholds stay frozen to 2030/31', () => {
    for (let year = 2026; year <= 2030; year++) {
      const v = at(year).values;
      expect([v['incomeTax.personalAllowance'], v['incomeTax.basicRateLimit'], v['iht.nilRateBand'], v['iht.residenceNilRateBand']]).toEqual([
        12570, 37700, 325000, 175000,
      ]);
    }
  });
});

describe('headline figures (guard against accidental edits)', () => {
  it('2026/27', () => {
    const v = at(2026).values;
    expect(v).toMatchObject({
      'savings.basicRate': 0.2,
      'property.basicRate': 0.2,
      'dividends.ordinaryRate': 0.1075,
      'dividends.upperRate': 0.3575,
      'cgt.higherRate': 0.24,
      'cgt.badrLifetimeLimit': 1000000,
      'iht.aprBprAllowance': 2500000,
      'iht.pensionsInEstate': false,
      'pensions.normalMinimumPensionAge': 55,
      'pensions.pensionTaxAllowanceThreshold': null,
      'statePension.newFullWeekly': 241.3,
      'trading.tradingAllowance': 1000,
      'ventureCapital.vctRate': 0.2,
      'ni.salarySacrificeNicExemptCap': null,
    });
  });

  it('2027/28 (Budget 2026 changes)', () => {
    const v = at(2027).values;
    expect(v).toMatchObject({
      'savings.basicRate': 0.24,
      'savings.higherRate': 0.44,
      'savings.additionalRate': 0.49,
      'property.basicRate': 0.24,
      'property.higherRate': 0.44,
      'property.additionalRate': 0.49,
      'cgt.badrLifetimeLimit': 500000,
      'cgt.foundersReliefRate': 0.1,
      'iht.pensionsInEstate': true,
      'isa.cashLimitUnder65': 20000,
      'trading.tradingAllowance': 3000,
      'statePension.newFullWeekly': 250.7,
      'studentLoans.plan1Threshold': 28005,
      'studentLoans.plan2Threshold': 29385,
      'studentLoans.plan5Threshold': 26025,
      'pensions.pensionTaxAllowanceThreshold': 13037,
    });
  });

  it('later announced changes', () => {
    expect(at(2028).values['pensions.normalMinimumPensionAge']).toBe(57);
    expect(at(2028).values['ni.salarySacrificeNicExemptCap']).toBeNull();
    expect(at(2029).values['ni.salarySacrificeNicExemptCap']).toBe(2000);
    expect(at(2029).values['pensions.pensionTaxAllowanceThreshold']).toBe(13037);
    expect(at(2030).values['pensions.pensionTaxAllowanceThreshold']).toBeNull();
    expect(at(2031).values['pensions.pensionTaxAllowanceThreshold']).toBeNull();
  });
});

describe('agrees with the existing calculators (DEFAULT_CONFIG, 2026/27)', () => {
  const v = at(2026).values as Record<TaxKey, number>;
  it.each([
    ['personal allowance', v['incomeTax.personalAllowance'], DEFAULT_CONFIG.B0],
    ['higher rate threshold', v['incomeTax.personalAllowance'] + v['incomeTax.basicRateLimit'], DEFAULT_CONFIG.B1],
    ['taper start', v['incomeTax.personalAllowanceIncomeLimit'], DEFAULT_CONFIG.B2],
    ['additional rate threshold', v['incomeTax.additionalRateThreshold'], DEFAULT_CONFIG.B3],
    ['NI primary threshold', v['ni.primaryThreshold'], DEFAULT_CONFIG.NI_L],
    ['NI UEL', v['ni.upperEarningsLimit'], DEFAULT_CONFIG.NI_U],
    ['NI main %', v['ni.employeeMainRate'] * 100, DEFAULT_CONFIG.C1_Main],
    ['NI upper %', v['ni.employeeUpperRate'] * 100, DEFAULT_CONFIG.C1_Upper],
    ['Class 4 main %', v['ni.class4MainRate'] * 100, DEFAULT_CONFIG.C4_Main],
    ['Class 4 upper %', v['ni.class4UpperRate'] * 100, DEFAULT_CONFIG.C4_Upper],
    ['annual allowance', v['pensions.annualAllowance'], DEFAULT_CONFIG.STANDARD_AA],
    ['taper threshold income', v['pensions.taperThresholdIncome'], DEFAULT_CONFIG.TAPER_THRESHOLD],
    ['taper adjusted income', v['pensions.taperAdjustedIncome'], DEFAULT_CONFIG.TAPER_ADJUSTED],
    ['minimum tapered AA', v['pensions.taperMinimumAllowance'], DEFAULT_CONFIG.TAPER_MIN_AA],
    ['PSA basic', v['savings.personalSavingsAllowanceBasic'], DEFAULT_CONFIG.PSA_BASIC],
    ['PSA higher', v['savings.personalSavingsAllowanceHigher'], DEFAULT_CONFIG.PSA_HIGHER],
    ['dividend allowance', v['dividends.allowance'], DEFAULT_CONFIG.DIVIDEND_ALLOWANCE],
    ['dividend ordinary %', v['dividends.ordinaryRate'] * 100, DEFAULT_CONFIG.DIV_ORDINARY],
    ['dividend upper %', v['dividends.upperRate'] * 100, DEFAULT_CONFIG.DIV_UPPER],
    ['dividend additional %', v['dividends.additionalRate'] * 100, DEFAULT_CONFIG.DIV_ADDITIONAL],
    ['Plan 2 threshold', v['studentLoans.plan2Threshold'], DEFAULT_CONFIG.SL_T],
    ['Plan 5 threshold', v['studentLoans.plan5Threshold'], DEFAULT_CONFIG.SL5_T],
    ['student loan rate %', v['studentLoans.repaymentRate'] * 100, DEFAULT_CONFIG.SL_R],
    ['unearned income threshold', v['studentLoans.unearnedIncomeThreshold'], DEFAULT_CONFIG.SL_UNEARNED_THRESHOLD],
  ])('%s', (_label, ours, theirs) => {
    expect(ours).toBeCloseTo(theirs, 9);
  });
});

describe('projection after the published years', () => {
  const opts = { cpi: 0.02, rpi: 0.03, earnings: 0.04 };
  const y30 = resolveTaxYear(2030, opts).values as Record<TaxKey, number>;
  const y31 = resolveTaxYear(2031, opts);
  const v31 = y31.values as Record<TaxKey, number>;

  it('CPI-indexes the personal allowance and basic rate band with statutory rounding', () => {
    expect(v31['incomeTax.personalAllowance']).toBe(12830); // 12570 × 1.02 = 12821.4 → up to £10
    expect(v31['incomeTax.basicRateLimit']).toBe(38500); // 37700 × 1.02 = 38454 → up to £100
    expect(y31.provenance['incomeTax.personalAllowance']).toEqual({ status: 'projected', rule: 'CPI' });
  });

  it('keeps NI limits aligned with the income tax thresholds', () => {
    expect(v31['ni.primaryThreshold']).toBe(12830);
    expect(v31['ni.upperEarningsLimit']).toBe(12830 + 38500);
    expect(v31['ni.class4UpperProfitsLimit']).toBe(12830 + 38500);
  });

  it('CPI-indexes the IHT bands, rounded up to £1,000', () => {
    expect(v31['iht.nilRateBand']).toBe(332000); // 331,500 → 332,000
    expect(v31['iht.residenceNilRateBand']).toBe(179000); // 178,500 → 179,000
  });

  it('keeps unindexed allowances flat', () => {
    for (const k of ['isa.annualLimit', 'dividends.allowance', 'cgt.annualExemptAmount', 'pensions.annualAllowance', 'incomeTax.additionalRateThreshold'] as TaxKey[]) {
      expect(v31[k]).toBe(y30[k]);
    }
  });

  it('applies the triple lock to the State Pension (highest of CPI, earnings, 2.5%)', () => {
    const sp = resolveTaxYears(2028, opts).map((y) => y.values['statePension.newFullWeekly']);
    expect(sp).toEqual([241.3, 250.7, 260.75]); // 250.70 × 1.04 = 260.728 → nearest 5p
    const low = resolveTaxYear(2028, { cpi: 0.01, rpi: 0.01, earnings: 0.015 }).values['statePension.newFullWeekly'];
    expect(low).toBe(256.95); // 250.70 × 1.025 = 256.9675
  });

  it('accepts assumptions that vary by year', () => {
    const v = resolveTaxYear(2032, { cpi: (y) => (y === 2031 ? 0.1 : 0), rpi: 0, earnings: 0 }).values;
    expect(v['incomeTax.personalAllowance']).toBe(13830); // 12570 × 1.1 = 13827 → 13830, then 0%
  });

  it('a value that ends (null) stays ended', () => {
    expect(resolveTaxYear(2040).values['pensions.pensionTaxAllowanceTaperEnd']).toBeNull();
  });
});

describe('review document', () => {
  it('docs/cashflow/tax-tables.md matches the data (run `pnpm docs:tax-tables` to update)', async () => {
    await expect(renderTaxTableReport(2031)).toMatchFileSnapshot('../docs/cashflow/tax-tables.md');
  });
});
