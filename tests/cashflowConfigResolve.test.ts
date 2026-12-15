import { describe, expect, it } from 'vitest';
import {
  AssumptionOverrideClearSchema, AssumptionOverrideCreateSchema, CONFIG_KEYS, CONFIG_REGISTRY, ECONOMIC_KEYS, canHaveUpratingRule, describeShippedUprating,
  publishedYearsIn, describeSource, economicDefault, inheritedLevels, resolveConfig, resolveTaxYears, resolveYearConfig,
  type AssumptionOverride,
} from '@calc/core/cashflow';

// FAT-50: resolving settings per tax year: scenario > case > adviser default > shipped.

const CASE = '00000000-0000-4000-8000-0000000000c1';
const S1 = '00000000-0000-4000-8000-0000000000d1';
const S2 = '00000000-0000-4000-8000-0000000000d2';
let n = 0;
type O = Pick<AssumptionOverride, 'id' | 'scope' | 'caseId' | 'scenarioId' | 'key' | 'fromTaxYear' | 'toTaxYear' | 'value' | 'note' | 'uprateBy'>;
const o = (scope: O['scope'], key: string, value: number, from: number | null = null, to: number | null = null, note: string | null = null): O => ({
  id: `o${++n}`, scope, key, value, fromTaxYear: from, toTaxYear: to, note, uprateBy: null,
  caseId: scope === 'global' ? null : CASE, scenarioId: scope === 'scenario' ? S1 : null,
});
const rule = (scope: O['scope'], key: string, uprateBy: NonNullable<O['uprateBy']>, from: number | null, to: number | null = null, rate = 0): O => ({
  ...o(scope, key, rate, from, to), uprateBy,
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
      // a yes/no assumption (FAT-113) resolves to a boolean
      for (const k of ECONOMIC_KEYS) expect(y.values[k]).toBe(CONFIG_REGISTRY[k].unit === 'flag' ? economicDefault(k, y.year) === 1 : economicDefault(k, y.year));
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
  it('an override ends at its last year: the freeze extended to 2032/33, then the usual path (FAT-147)', () => {
    const r = resolveConfig(forCase([o('case', 'incomeTax.personalAllowance', 12570, 2031, 2032)]));
    // usual path: £12,830 (2031/32), £13,090, then £13,090 × 1.02 = £13,351.80 → £13,360
    expect([2030, 2031, 2032, 2033].map((y) => val(r, 'incomeTax.personalAllowance', y))).toEqual([12570, 12570, 12570, 13360]);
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

describe('uprating rules (FAT-145)', () => {
  const pa = 'incomeTax.personalAllowance';
  const isa = 'isa.annualLimit';
  const run = (rows: O[], extra: { scenarioId?: string } = {}) => resolveConfig(forCase(rows, extra));
  const series = (r: ReturnType<typeof resolveConfig>, key: string, from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => val(r, key, from + i));

  it('example: the ISA limit rises with CPI from 2028/29 (nearest £1, as it has no rounding rule)', () => {
    const r = run([rule('case', isa, 'cpi', 2028)]);
    expect(series(run([]), isa, 2026, 2030)).toEqual([20000, 20000, 20000, 20000, 20000]);
    expect(series(r, isa, 2026, 2030)).toEqual([20000, 20000, 20400, 20808, 21224]); // 20,808 × 1.02 = 21,224.16
    expect(describeSource(src(r, isa, 2028))).toBe('Case rule from 2028/29: CPI');
  });

  it('example: the ISA limit at £25,000 in 2028/29, then 3% a year', () => {
    const r = run([o('case', isa, 25000, 2028, 2028), rule('case', isa, 'fixed', 2029, null, 0.03)]);
    expect(series(r, isa, 2027, 2031)).toEqual([20000, 25000, 25750, 26523, 27319]); // 26,522.50 → 26,523; 27,318.69 → 27,319
    expect(describeSource(src(r, isa, 2029))).toBe('Case rule from 2029/30: 3% a year');
  });

  it('example: the personal allowance rises with CPI from 2028/29, replacing the legislated freeze', () => {
    const r = run([rule('case', pa, 'cpi', 2028)]);
    // statutory rounding kept (up to £10): 12,821.40 → 12,830; 13,086.60 → 13,090; 13,351.80 → 13,360; then CPI as shipped
    expect(series(r, pa, 2027, 2031)).toEqual([12570, 12830, 13090, 13360, 13630]);
    expect(val(r, 'ni.primaryThreshold', 2029)).toBe(12570); // published NI figure isn't tied to the PA until 2031/32
    expect(val(r, 'ni.primaryThreshold', 2031)).toBe(13630); // then follows it
    expect(publishedYearsIn(pa, 2028, null)).toEqual([2028, 2030]);
    expect(publishedYearsIn(isa, 2029, null)).toBeNull();
  });

  it('a frozen rule stops uprating; a rule for a range then goes back to the usual path (FAT-147)', () => {
    expect(series(run([rule('case', pa, 'none', 2031)]), pa, 2030, 2033)).toEqual([12570, 12570, 12570, 12570]);
    const r = run([rule('case', pa, 'none', 2031, 2032)]);
    expect(series(r, pa, 2031, 2034)).toEqual([12570, 12570, 13360, 13630]); // as if never frozen: 13,360 × 1.02 = 13,627.20 → 13,630
  });

  it('within a level a value beats a rule; between levels the most specific level wins', () => {
    const caseRule = rule('case', pa, 'cpi', 2028);
    const caseValue = o('case', pa, 13000, 2029, 2029);
    expect(series(run([caseRule, caseValue]), pa, 2028, 2030)).toEqual([12830, 13000, 13260]);
    const scenFrozen = rule('scenario', pa, 'none', 2028);
    expect(series(run([caseRule, caseValue, scenFrozen], { scenarioId: S1 }), pa, 2028, 2030)).toEqual([12570, 12570, 12570]);
    const scenValue = o('scenario', pa, 14000, 2030, 2030);
    expect(series(run([caseValue, scenFrozen, scenValue], { scenarioId: S1 }), pa, 2029, 2031)).toEqual([12570, 14000, 14000]);
  });

  it('each method uses the resolved assumptions', () => {
    const at = (by: NonNullable<O['uprateBy']>, extra: O[] = []) => val(run([rule('case', isa, by, 2030, 2030, by === 'fixed' ? 0.1 : 0), ...extra]), isa, 2030);
    expect(at('cpi', [o('case', 'economic.cpi', 0.05, 2030, 2030)])).toBe(21000);
    expect(at('rpi')).toBe(20400); // RPI = CPI from 2030/31
    expect(at('earnings')).toBe(20700);
    expect(at('tripleLock', [o('case', 'economic.tripleLockMinimum', 0.06, 2030, 2030)])).toBe(21200);
    expect(at('fixed')).toBe(22000);
    expect(at('none')).toBe(20000);
  });

  it('a rule from the first year keeps that year’s figure and uprates from the next', () => {
    expect(series(run([rule('case', isa, 'fixed', 2026, null, 0.1)]), isa, 2026, 2027)).toEqual([20000, 22000]);
  });

  it('rules for figures that aren’t £, or with a rate out of range, are ignored and reported', () => {
    const bad1 = rule('case', 'incomeTax.basicRate', 'cpi', 2030);
    const bad2 = rule('case', isa, 'fixed', 2030, null, 0.5);
    expect(run([bad1, bad2]).ignored).toEqual([
      { id: bad1.id, key: 'incomeTax.basicRate', reason: 'Only £ figures can have an uprating rule' },
      { id: bad2.id, key: isa, reason: 'Rate must be between -20% and 20% a year' },
    ]);
  });

  it('describes the shipped rule', () => {
    expect(canHaveUpratingRule(isa)).toBe(true);
    expect(canHaveUpratingRule('economic.cpi')).toBe(false);
    expect(describeShippedUprating(isa)).toBe('Unchanged after 2027/28');
    expect(describeShippedUprating(pa)).toBe('Rises with CPI after 2030/31');
    expect(describeShippedUprating('statePension.newFullWeekly')).toBe('Rises with the triple lock after 2027/28');
    expect(describeShippedUprating('ni.upperEarningsLimit')).toBe('Personal allowance + Basic rate band (above the personal allowance) after 2030/31');
  });

  it('describes rule sources at each level', () => {
    const r = run([rule('global', isa, 'none', null), rule('scenario', pa, 'earnings', 2031, 2031)], { scenarioId: S1 });
    expect(describeSource(src(r, isa, 2030))).toBe('Adviser rule, all years: frozen');
    expect(describeSource(src(r, pa, 2031))).toBe('Scenario rule, 2031/32 only: earnings');
  });

  it('schemas: a rule needs a £ figure and, for fixed, a rate in range; other methods store 0', () => {
    const base = { scope: 'case', caseId: CASE, key: isa, fromTaxYear: 2028 } as const;
    expect(AssumptionOverrideCreateSchema.parse({ ...base, uprateBy: 'cpi', value: 0 }).uprateBy).toBe('cpi');
    expect(AssumptionOverrideCreateSchema.parse({ ...base, value: 25000 }).uprateBy).toBeNull();
    const err = (v: object) => {
      const p = AssumptionOverrideCreateSchema.safeParse(v);
      return p.success ? null : p.error.issues[0].message;
    };
    expect(err({ ...base, key: 'economic.cpi', uprateBy: 'cpi', value: 0 })).toBe('Only £ figures can have an uprating rule');
    expect(err({ ...base, uprateBy: 'fixed', value: 0.3 })).toBe('Rate must be between -20% and 20% a year');
    expect(err({ ...base, uprateBy: 'cpi', value: 0.03 })).toBe('Only a fixed rule has a rate');
    expect(AssumptionOverrideClearSchema.parse({ scope: 'global', key: isa }).rules).toBe(false);
  });
});

describe('overrides end at their last year (FAT-147)', () => {
  const pa = 'incomeTax.personalAllowance';
  const isa = 'isa.annualLimit';
  const run = (rows: O[], extra: { scenarioId?: string } = {}) => resolveConfig(forCase(rows, extra));
  const series = (r: ReturnType<typeof resolveConfig>, key: string, from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => val(r, key, from + i));

  it('example: basic rate 21% for 2027/28 only, then 20% again', () => {
    expect(series(run([o('case', 'incomeTax.basicRate', 0.21, 2027, 2027)]), 'incomeTax.basicRate', 2026, 2030)).toEqual([0.2, 0.21, 0.2, 0.2, 0.2]);
  });

  it('example: personal allowance £13,000 for 2031/32 only, then the usual path', () => {
    const r = run([o('case', pa, 13000, 2031, 2031)]);
    expect(series(r, pa, 2030, 2033)).toEqual([12570, 13000, 13090, 13360]);
    // figures tied to it follow, year by year
    expect(series(r, 'ni.primaryThreshold', 2031, 2032)).toEqual([13000, 13090]);
  });

  it('“from this year onwards” is unchanged: it lasts', () => {
    expect(series(run([o('case', pa, 13000, 2031, null)]), pa, 2031, 2033)).toEqual([13000, 13000, 13000]);
  });

  it('example: a scenario override ending inside a case override goes back to the case figure', () => {
    const rows = [o('case', pa, 14000, 2031, 2035), o('scenario', pa, 15000, 2032, 2032)];
    expect(series(run(rows, { scenarioId: S1 }), pa, 2031, 2034)).toEqual([14000, 15000, 14000, 14000]);
    // after the case override ends (2035/36), the usual path, as if neither had been set
    expect(series(run(rows, { scenarioId: S1 }), pa, 2036, 2040)).toEqual(series(run([]), pa, 2036, 2040));
  });

  it('example: a rule with an end year stops at it', () => {
    const r = run([rule('case', isa, 'fixed', 2028, 2029, 0.1)]);
    expect(series(r, isa, 2027, 2031)).toEqual([20000, 22000, 24200, 20000, 20000]);
  });

  it('a rule still rises from the actual previous figure, even one set for a single year at another level', () => {
    const r = run([rule('case', isa, 'fixed', 2028, null, 0.1), o('scenario', isa, 30000, 2030, 2030)], { scenarioId: S1 });
    expect(series(r, isa, 2029, 2031)).toEqual([24200, 30000, 33000]);
  });

  it('a one-year CPI change still lasts in figures that rise with CPI', () => {
    const r = run([o('case', 'economic.cpi', 0.1, 2031, 2031)]);
    // £12,570 × 1.10 = £13,827 → £13,830; then × 1.02 = £14,106.60 → £14,110
    expect(series(r, pa, 2031, 2032)).toEqual([13830, 14110]);
    expect(val(r, 'economic.cpi', 2032)).toBe(0.02);
  });
});
