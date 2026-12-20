import { describe, expect, it } from 'vitest';
import {
  AssumptionOverrideCreateSchema, AssumptionOverrideUpdateSchema, CONFIG_KEYS, CONFIG_REGISTRY, DEFAULT_PROJECTION_ASSUMPTIONS,
  ECONOMIC_KEYS, TAX_KEYS, TAX_TABLE, checkConfigValue, configKeyDef, economicDefault, renderConfigKeyReport,
} from '@calc/core/cashflow';

// FAT-49: the config key registry and override validation.

const CASE = '00000000-0000-4000-8000-0000000000aa';
const SCEN = '00000000-0000-4000-8000-0000000000bb';
const rate = (fn: number | ((y: number) => number), y: number) => (typeof fn === 'function' ? fn(y) : fn);

describe('registry', () => {
  it('has every tax table key, with its label, group and unit', () => {
    for (const k of TAX_KEYS) {
      const d = CONFIG_REGISTRY[k];
      expect(d, k).toBeDefined();
      expect(d.kind).toBe('tax');
      expect(d.label).toBe(TAX_TABLE[k].label);
      expect(d.group).toBe(TAX_TABLE[k].group);
      expect(d.unit).toBe(TAX_TABLE[k].unit);
    }
  });
  it('has the economic assumptions', () => {
    expect([...ECONOMIC_KEYS].sort()).toEqual([
      // the annuity rates by age (FAT-200)
      ...[55, 60, 65, 70, 75, 80, 85].map((a) => `economic.annuityLevel${a}`), ...[55, 60, 65, 70, 75, 80, 85].map((a) => `economic.annuityRising${a}`),
      'economic.baseRate', 'economic.businessGrowth', 'economic.cashReturn', 'economic.cpi', 'economic.earnings', 'economic.investmentReturn',
      'economic.propertyGrowth', 'economic.propertySaleCosts', 'economic.rentalGrowth', 'economic.rentalVoidMonths',
      'economic.riskReturn1', 'economic.riskReturn2', 'economic.riskReturn3', 'economic.riskReturn4', 'economic.riskReturn5', 'economic.riskReturn6', 'economic.riskReturn7',
      'economic.rpi', 'economic.salaryGrowth', 'economic.tripleLockMinimum',
      // the shortfall funding settings (FAT-113)
      'funding.holdBackBondSurrender', 'funding.holdBackFixedTerm', 'funding.holdBackLisa', 'funding.holdBackVentureCapital',
      'funding.reserveFloor', 'funding.reserveFloorMonths', 'funding.strategy', 'funding.useCashBelowFloors',
    ]);
    expect(CONFIG_KEYS).toHaveLength(TAX_KEYS.length + ECONOMIC_KEYS.length);
  });
  it('every key matches the database key format', () => {
    for (const k of CONFIG_KEYS) expect(k).toMatch(/^[a-z][A-Za-z0-9]*(\.[a-z][A-Za-z0-9]*)+$/);
  });
  it('ranges follow the unit', () => {
    expect(configKeyDef('incomeTax.basicRate')).toMatchObject({ unit: 'rate', min: 0, max: 1 });
    expect(configKeyDef('incomeTax.personalAllowance')).toMatchObject({ unit: 'gbp', min: 0, max: 100_000_000 });
    expect(configKeyDef('pensions.normalMinimumPensionAge')).toMatchObject({ unit: 'age', min: 16, max: 100, integer: true });
    expect(configKeyDef('iht.pensionsInEstate')).toMatchObject({ unit: 'flag', min: 0, max: 1, integer: true });
    expect(configKeyDef('economic.cpi')).toMatchObject({ kind: 'economic', unit: 'rate', min: -0.2, max: 0.2 });
    expect(configKeyDef('nonsense.key')).toBeUndefined();
  });
});

describe('economic defaults', () => {
  it('match the agreed figures', () => {
    const at = (k: string, y: number) => economicDefault(k as never, y);
    expect(at('economic.cpi', 2026)).toBe(0.02);
    expect(at('economic.rpi', 2029)).toBe(0.03);
    expect(at('economic.rpi', 2030)).toBe(0.02); // same as CPI once RPI moves to CPIH
    expect(at('economic.earnings', 2026)).toBe(0.035);
    expect(at('economic.salaryGrowth', 2026)).toBe(0.035);
    expect(at('economic.investmentReturn', 2026)).toBe(0.05);
    // risk levels 1 to 7 (FAT-171): 2% to 8%, Balanced at the FCA intermediate rate
    expect([1, 2, 3, 4, 5, 6, 7].map((n) => at(`economic.riskReturn${n}`, 2026))).toEqual([0.02, 0.03, 0.04, 0.05, 0.06, 0.07, 0.08]);
    // annuity rates (FAT-200): the starting figures approved on the board
    expect([55, 60, 65, 70, 75, 80, 85].map((a) => at(`economic.annuityLevel${a}`, 2026))).toEqual([0.058, 0.064, 0.073, 0.084, 0.098, 0.116, 0.138]);
    expect([55, 60, 65, 70, 75, 80, 85].map((a) => at(`economic.annuityRising${a}`, 2026))).toEqual([0.033, 0.039, 0.047, 0.059, 0.073, 0.091, 0.113]);
    expect(at('economic.cashReturn', 2026)).toBe(0.03);
    expect(at('economic.propertyGrowth', 2026)).toBe(0.03);
    expect(at('economic.rentalGrowth', 2026)).toBe(0.03);
    expect(at('economic.businessGrowth', 2026)).toBe(0.02);
    expect(at('economic.tripleLockMinimum', 2026)).toBe(0.025);
  });
  it('RPI "same as CPI" follows a changed CPI', () => {
    expect(economicDefault('economic.rpi', 2031, (k, y) => (k === 'economic.cpi' && y === 2031 ? 0.045 : undefined))).toBe(0.045);
  });
  it('are within their own ranges in every year', () => {
    for (const k of ECONOMIC_KEYS) for (let y = 2026; y <= 2100; y++) expect(checkConfigValue(k, economicDefault(k, y)), `${k} ${y}`).toBeNull();
  });
  it('drive the tax tables’ uprating (no second copy of the numbers)', () => {
    expect(rate(DEFAULT_PROJECTION_ASSUMPTIONS.cpi, 2040)).toBe(0.02);
    expect(rate(DEFAULT_PROJECTION_ASSUMPTIONS.rpi, 2029)).toBe(0.03);
    expect(rate(DEFAULT_PROJECTION_ASSUMPTIONS.rpi, 2030)).toBe(0.02);
    expect(rate(DEFAULT_PROJECTION_ASSUMPTIONS.earnings, 2040)).toBe(0.035);
  });
});

describe('checkConfigValue', () => {
  it.each([
    ['incomeTax.basicRate', 0.21, null],
    ['incomeTax.basicRate', 1.2, 'Basic rate must be between 0% and 100%'],
    ['economic.cpi', -0.01, null],
    ['economic.cpi', 0.25, 'CPI inflation must be between -20% and 20%'],
    ['incomeTax.personalAllowance', 13000, null],
    ['incomeTax.personalAllowance', -1, 'Personal allowance must be between £0 and £100,000,000'],
    ['pensions.normalMinimumPensionAge', 57, null],
    ['pensions.normalMinimumPensionAge', 57.5, 'Normal minimum pension age must be a whole number'],
    ['iht.pensionsInEstate', 1, null],
    ['iht.pensionsInEstate', 2, 'Unused pension funds and death benefits in the estate must be 1 (yes) or 0 (no)'],
    ['nonsense.key', 1, 'Unknown setting "nonsense.key"'],
    ['economic.cpi', Number.NaN, 'Enter a number'],
  ])('%s = %s', (key, value, error) => {
    expect(checkConfigValue(key, value)).toBe(error);
  });
});

describe('override schemas', () => {
  const ok = { scope: 'case', caseId: CASE, key: 'economic.cpi', fromTaxYear: 2027, toTaxYear: 2027, value: 0.04, note: ' spike ' } as const;
  const err = (v: unknown) => {
    const r = AssumptionOverrideCreateSchema.safeParse(v);
    return r.success ? null : r.error.issues[0].message;
  };

  it('accepts each level, filling blanks with null', () => {
    expect(AssumptionOverrideCreateSchema.parse({ scope: 'global', key: 'economic.cpi', value: 0.025 })).toEqual({
      scope: 'global', caseId: null, scenarioId: null, key: 'economic.cpi', fromTaxYear: null, toTaxYear: null, value: 0.025, uprateBy: null, note: null,
    });
    expect(AssumptionOverrideCreateSchema.parse(ok).note).toBe('spike');
    expect(err({ scope: 'scenario', caseId: CASE, scenarioId: SCEN, key: 'incomeTax.personalAllowance', fromTaxYear: 2031, value: 13000 })).toBeNull();
  });
  it('ties the scope to the ids', () => {
    expect(err({ ...ok, scope: 'global' })).toBe('An adviser default can’t belong to a case or scenario');
    expect(err({ ...ok, caseId: null })).toBe('A case override needs a case');
    expect(err({ ...ok, scope: 'scenario' })).toBe('A scenario override needs its case and scenario');
  });
  it('checks the key, value and years', () => {
    expect(err({ ...ok, key: 'economic.gdp' })).toBe('Unknown setting "economic.gdp"');
    expect(err({ ...ok, value: 0.5 })).toBe('CPI inflation must be between -20% and 20%');
    expect(err({ ...ok, fromTaxYear: 2030, toTaxYear: 2029 })).toBe('The last year can’t be before the first year');
    expect(err({ ...ok, note: 'x'.repeat(501) })).toBe('Note must be 500 characters or fewer');
  });
  it('update: years and note, the value is checked against the row’s key by the repository', () => {
    expect(AssumptionOverrideUpdateSchema.parse({ value: 0.03 })).toEqual({ value: 0.03 });
    expect(AssumptionOverrideUpdateSchema.safeParse({ fromTaxYear: 2030, toTaxYear: 2029 }).success).toBe(false);
  });
});

describe('docs/cashflow/config-keys.md', () => {
  it('matches the registry (run `pnpm docs:config-keys` to update)', async () => {
    await expect(renderConfigKeyReport()).toMatchFileSnapshot('../docs/cashflow/config-keys.md');
  });
});
