import { describe, expect, it } from 'vitest';
import {
  CONFIG_KEYS, ECONOMIC_KEYS, describeSource, economicDefault, inheritedLevels, resolveConfig, resolveTaxYears, resolveYearConfig,
  type AssumptionOverride,
} from '@calc/core/cashflow';

// FAT-50: resolving settings per tax year: scenario > case > adviser default > shipped.

const CASE = '00000000-0000-4000-8000-0000000000c1';
const S1 = '00000000-0000-4000-8000-0000000000d1';
const S2 = '00000000-0000-4000-8000-0000000000d2';
let n = 0;
type O = Pick<AssumptionOverride, 'id' | 'scope' | 'caseId' | 'scenarioId' | 'key' | 'fromTaxYear' | 'toTaxYear' | 'value' | 'note'>;
const o = (scope: O['scope'], key: string, value: number, from: number | null = null, to: number | null = null, note: string | null = null): O => ({
  id: `o${++n}`, scope, key, value, fromTaxYear: from, toTaxYear: to, note,
  caseId: scope === 'global' ? null : CASE, scenarioId: scope === 'scenario' ? S1 : null,
});
const forCase = (overrides: O[], extra: { scenarioId?: string; levels?: ('global' | 'case' | 'scenario')[] } = {}) => ({
  fromYear: 2026, toYear: 2040, overrides, caseId: CASE, ...extra,
});
const val = (r: ReturnType<typeof resolveConfig>, key: string, year: number) => r.years.find((y) => y.year === year)!.values[key as never];
const src = (r: ReturnType<typeof resolveConfig>, key: string, year: number) => r.years.find((y) => y.year === year)!.sources[key as never];

describe('with no overrides', () => {
  const r = resolveConfig(forCase([]));
  it('matches the shipped tax tables and economic defaults exactly', () => {
    const tax = resolveTaxYears(2040);
    for (const y of r.years) {
      const t = tax.find((x) => x.year === y.year)!;
      for (const [k, v] of Object.entries(t.values)) expect(y.values[k as never], `${k} ${y.year}`).toEqual(v);
      for (const k of ECONOMIC_KEYS) expect(y.values[k]).toBe(economicDefault(k, y.year));
    }
    expect(Object.keys(r.years[0].values).sort()).toEqual([...CONFIG_KEYS].sort());
    expect(r.ignored).toEqual([]);
  });
  it('covers the years asked for', () => {
    expect(r.years.map((y) => y.year)).toEqual(Array.from({ length: 15 }, (_, i) => 2026 + i));
    expect(resolveConfig({ fromYear: 2030, toYear: 2032, overrides: [] }).years.map((y) => y.year)).toEqual([2030, 2031, 2032]);
  });
  it('refuses years before the tax tables start, or a backwards range', () => {
    expect(() => resolveConfig({ fromYear: 2025, toYear: 2030, overrides: [] })).toThrow('Settings start in 2026/27');
    expect(() => resolveConfig({ fromYear: 2030, toYear: 2029, overrides: [] })).toThrow();
  });
});

describe('order of priority', () => {
  const rows = [
    o('global', 'economic.cpi', 0.025),
    o('case', 'economic.cpi', 0.03, 2028),
    o('scenario', 'economic.cpi', 0.04, 2030, 2030),
    { ...o('scenario', 'economic.cpi', 0.09), scenarioId: S2 }, // another scenario
  ];
  it('scenario, then case, then adviser default, then shipped', () => {
    const r = resolveConfig(forCase(rows, { scenarioId: S1 }));
    expect([2026, 2027, 2028, 2029, 2030, 2031].map((y) => val(r, 'economic.cpi', y))).toEqual([0.025, 0.025, 0.03, 0.03, 0.04, 0.03]);
    expect(r.ignored).toEqual([]); // other scenarios' rows are expected, not "ignored"
  });
  it('without a scenario, only case and adviser overrides apply', () => {
    expect(val(resolveConfig(forCase(rows)), 'economic.cpi', 2030)).toBe(0.03);
  });
  it('another case’s rows never apply', () => {
    const other = { ...o('case', 'economic.cpi', 0.07), caseId: '00000000-0000-4000-8000-0000000000c9' };
    expect(val(resolveConfig(forCase([other])), 'economic.cpi', 2030)).toBe(0.02);
  });
  it('what each level inherits (for "reset" and the panel)', () => {
    expect(inheritedLevels('scenario')).toEqual(['global', 'case']);
    expect(inheritedLevels('case')).toEqual(['global']);
    expect(inheritedLevels('global')).toEqual([]);
    const inherited = resolveConfig(forCase(rows, { scenarioId: S1, levels: inheritedLevels('scenario') }));
    expect(val(inherited, 'economic.cpi', 2030)).toBe(0.03);
    expect(val(resolveConfig(forCase(rows, { levels: [] })), 'economic.cpi', 2030)).toBe(0.02);
  });
  it('reset: removing an override gives exactly the inherited values', () => {
    const caseRow = o('case', 'incomeTax.personalAllowance', 13000, 2027, 2029);
    const without = resolveConfig(forCase([rows[0]]));
    const inherited = resolveConfig(forCase([rows[0], caseRow], { levels: inheritedLevels('case') }));
    expect(inherited.years.map((y) => y.values)).toEqual(without.years.map((y) => y.values));
  });
});

describe('tax figures', () => {
  it('a published year can be overridden; the published figure returns afterwards', () => {
    const r = resolveConfig(forCase([o('case', 'incomeTax.personalAllowance', 13000, 2027, 2027)]));
    expect([2026, 2027, 2028].map((y) => val(r, 'incomeTax.personalAllowance', y))).toEqual([12570, 13000, 12570]);
    expect(src(r, 'incomeTax.personalAllowance', 2028)).toMatchObject({ kind: 'tax', provenance: { status: 'legislated' } });
  });
  it('projected years carry on from an override (freeze extended to 2032/33)', () => {
    const r = resolveConfig(forCase([o('case', 'incomeTax.personalAllowance', 12570, 2031, 2032)]));
    expect([2030, 2031, 2032, 2033].map((y) => val(r, 'incomeTax.personalAllowance', y))).toEqual([12570, 12570, 12570, 12830]);
    // shipped: 12570 × 1.02 = 12821.4 → £12,830 from 2031/32
    expect(val(resolveConfig(forCase([])), 'incomeTax.personalAllowance', 2031)).toBe(12830);
  });
  it('figures defined as sums follow their parts', () => {
    const r = resolveConfig(forCase([o('case', 'incomeTax.personalAllowance', 12570, 2031, 2032)]));
    expect(val(r, 'ni.primaryThreshold', 2031)).toBe(12570);
    expect(val(r, 'ni.upperEarningsLimit', 2031)).toBe(12570 + 38500); // basic rate limit 37,700 × 1.02 → £38,500
  });
  it('a sum can itself be overridden', () => {
    const r = resolveConfig(forCase([o('case', 'ni.upperEarningsLimit', 60000, 2031)]));
    expect(val(r, 'ni.upperEarningsLimit', 2035)).toBe(60000);
    expect(val(r, 'ni.class4UpperProfitsLimit', 2031)).toBe(12830 + 38500); // unaffected
  });
  it('yes/no settings come back as yes/no', () => {
    const r = resolveConfig(forCase([o('case', 'iht.pensionsInEstate', 0, 2027)]));
    expect(val(resolveConfig(forCase([])), 'iht.pensionsInEstate', 2027)).toBe(true);
    expect(val(r, 'iht.pensionsInEstate', 2027)).toBe(false);
    expect(val(r, 'iht.pensionsInEstate', 2040)).toBe(false);
  });
});

describe('economic assumptions flow into the tax figures', () => {
  it('CPI 4% in 2027/28 lifts the triple-locked basic State Pension, and later years build on it', () => {
    const base = resolveConfig(forCase([]));
    const r = resolveConfig(forCase([o('case', 'economic.cpi', 0.04, 2027, 2027)]));
    // shipped: 184.90 × 1.035 (earnings) = 191.37 → 191.35; then × 1.035 = 198.05
    expect([val(base, 'statePension.basicFullWeekly', 2027), val(base, 'statePension.basicFullWeekly', 2028)]).toEqual([191.35, 198.05]);
    // CPI 4%: 184.90 × 1.04 = 192.296 → 192.30; then × 1.035 = 199.03 → 199.05
    expect([val(r, 'statePension.basicFullWeekly', 2027), val(r, 'statePension.basicFullWeekly', 2028)]).toEqual([192.3, 199.05]);
    expect(val(r, 'economic.cpi', 2028)).toBe(0.02);
  });
  it('CPI changes CPI-indexed thresholds in projected years', () => {
    const r = resolveConfig(forCase([o('case', 'economic.cpi', 0.03, 2031, 2031)]));
    expect(val(r, 'incomeTax.personalAllowance', 2031)).toBe(12950); // 12570 × 1.03 = 12947.1 → £12,950
  });
  it('RPI "same as CPI" follows an overridden CPI', () => {
    const r = resolveConfig(forCase([o('case', 'economic.cpi', 0.05, 2029)]));
    expect(val(r, 'economic.rpi', 2029)).toBe(0.03); // still its own default before 2030/31
    expect(val(r, 'economic.rpi', 2032)).toBe(0.05);
    expect(src(r, 'economic.rpi', 2032)).toEqual({ kind: 'economic', basis: expect.any(String), sameAs: 'economic.cpi' });
  });
  it('the triple lock minimum is a setting', () => {
    expect(val(resolveConfig(forCase([])), 'economic.tripleLockMinimum', 2027)).toBe(0.025);
    const r = resolveConfig(forCase([o('case', 'economic.tripleLockMinimum', 0.05, 2027, 2027)]));
    expect(val(r, 'statePension.basicFullWeekly', 2027)).toBe(194.15); // 184.90 × 1.05 = 194.145
  });
});

describe('rows that can’t be used', () => {
  it('are ignored and reported: unknown settings and values now out of range', () => {
    const gdp = o('case', 'economic.gdp', 0.02);
    const wild = o('case', 'economic.cpi', 0.5);
    const r = resolveConfig(forCase([gdp, wild]));
    expect(r.ignored).toEqual([
      { id: gdp.id, key: 'economic.gdp', reason: 'Unknown setting "economic.gdp"' },
      { id: wild.id, key: 'economic.cpi', reason: 'CPI inflation must be between -20% and 20%' },
    ]);
    expect(val(r, 'economic.cpi', 2030)).toBe(0.02);
  });
});

describe('where each value came from', () => {
  const r = resolveConfig(forCase([
    o('global', 'economic.cashReturn', 0.04),
    o('case', 'economic.cpi', 0.04, 2027, 2027, 'One-off spike'),
    o('case', 'economic.rpi', 0.035, 2028, 2030),
    o('case', 'economic.earnings', 0.03, null, 2029),
    o('scenario', 'incomeTax.personalAllowance', 13000, 2031),
  ], { scenarioId: S1 }));
  it.each([
    ['economic.cashReturn', 2026, 'Adviser default, all years'],
    ['economic.cpi', 2027, 'Case override, 2027/28 only (One-off spike)'],
    ['economic.rpi', 2029, 'Case override, 2028/29 to 2030/31'],
    ['economic.earnings', 2026, 'Case override to 2029/30'],
    ['incomeTax.personalAllowance', 2031, 'Scenario override from 2031/32'],
    ['economic.cpi', 2026, 'Default: Bank of England inflation target'],
    ['economic.rpi', 2032, 'Default: same as CPI inflation'],
    ['incomeTax.basicRateLimit', 2032, 'Projected: CPI'],
    ['statePension.basicFullWeekly', 2030, 'Projected: triple lock'],
    ['ni.upperEarningsLimit', 2032, 'Projected: = incomeTax.personalAllowance + incomeTax.basicRateLimit'],
  ])('%s %s', (key, year, label) => {
    expect(describeSource(src(r, key, year))).toBe(label);
  });
  it('published figures name their source', () => {
    expect(describeSource(src(r, 'incomeTax.personalAllowance', 2026))).toMatch(/^Legislated: .+/);
    expect(describeSource(src(r, 'statePension.newFullWeekly', 2027))).toMatch(/^Announced: .+/);
  });
});

describe('resolveYearConfig', () => {
  it('returns one year', () => {
    const y = resolveYearConfig(2031, forCase([o('case', 'incomeTax.personalAllowance', 12570, 2031, 2032)]));
    expect(y.year).toBe(2031);
    expect(y.values['incomeTax.personalAllowance']).toBe(12570);
  });
});
