// Default economic assumptions (FAT-49), agreed with the adviser on 2026-12-04.
// Nominal yearly rates (0.02 = 2%), before charges. The adviser can override
// any of them globally, per case or per scenario, for any range of tax years
// (assumption_overrides); the resolver (FAT-50) applies those on top.

export const ECONOMIC_KEYS = [
  'economic.cpi', 'economic.rpi', 'economic.earnings', 'economic.salaryGrowth', 'economic.investmentReturn',
  'economic.pensionReturn', 'economic.cashReturn', 'economic.propertyGrowth', 'economic.rentalGrowth', 'economic.businessGrowth',
  'economic.tripleLockMinimum', 'economic.rentalVoidMonths', 'economic.propertySaleCosts', 'economic.baseRate',
] as const;
export type EconomicKey = (typeof ECONOMIC_KEYS)[number];

export type EconomicDefault = { from: number; value: number } | { from: number; sameAs: EconomicKey };

export interface EconomicAssumption {
  label: string;
  description: string;
  /** Each applies from its tax year until the next. */
  defaults: readonly EconomicDefault[];
  /** Why this default. */
  basis: string;
  /** Not a yearly rate (the default): months a year, with its own range. */
  unit?: 'months';
  min?: number;
  max?: number;
}

export const ECONOMIC_ASSUMPTIONS: Record<EconomicKey, EconomicAssumption> = {
  'economic.cpi': {
    label: 'CPI inflation',
    description: 'Consumer prices. Uprates CPI-linked allowances, State Pension (triple lock) and CPI-linked income and spending.',
    defaults: [{ from: 2026, value: 0.02 }],
    basis: 'Bank of England inflation target',
  },
  'economic.rpi': {
    label: 'RPI inflation',
    description: 'Retail prices. Uprates RPI-linked items (e.g. student loan thresholds, some DB pensions and annuities).',
    defaults: [
      { from: 2026, value: 0.03 },
      { from: 2030, sameAs: 'economic.cpi' },
    ],
    basis: 'About CPI + 1% until RPI’s method is aligned with CPIH from February 2030; the same as CPI from 2030/31',
  },
  'economic.earnings': {
    label: 'Average earnings growth',
    description: 'National average earnings. Used for the triple lock and earnings-linked figures.',
    defaults: [{ from: 2026, value: 0.035 }],
    basis: 'Long-run earnings growth assumption',
  },
  'economic.salaryGrowth': {
    label: 'Salary growth',
    description: 'Default growth for the client’s own employment income.',
    defaults: [{ from: 2026, value: 0.035 }],
    basis: 'In line with average earnings growth',
  },
  'economic.investmentReturn': {
    label: 'Investment return (ISA, GIA)',
    description: 'Default growth for investment accounts.',
    defaults: [{ from: 2026, value: 0.05 }],
    basis: 'FCA intermediate projection rate (COBS 13 Annex 2)',
  },
  'economic.pensionReturn': {
    label: 'Pension fund return',
    description: 'Default growth for defined contribution pensions.',
    defaults: [{ from: 2026, value: 0.05 }],
    basis: 'FCA intermediate projection rate (COBS 13 Annex 2)',
  },
  'economic.cashReturn': {
    label: 'Cash interest',
    description: 'Default interest on cash and savings accounts.',
    defaults: [{ from: 2026, value: 0.03 }],
    basis: 'Adviser assumption',
  },
  'economic.propertyGrowth': {
    label: 'Property growth',
    description: 'Default growth for residential and investment property values.',
    defaults: [{ from: 2026, value: 0.03 }],
    basis: 'Adviser assumption',
  },
  'economic.rentalGrowth': {
    label: 'Rental growth',
    description: 'Default growth in rent received.',
    defaults: [{ from: 2026, value: 0.03 }],
    basis: 'Adviser assumption',
  },
  'economic.businessGrowth': {
    label: 'Business value growth',
    description: 'Default growth for business interests.',
    defaults: [{ from: 2026, value: 0.02 }],
    basis: 'Adviser assumption',
  },
  'economic.tripleLockMinimum': {
    label: 'Triple lock minimum increase',
    description: 'The State Pension rises each year by the highest of CPI, average earnings growth and this.',
    defaults: [{ from: 2026, value: 0.025 }],
    basis: 'Triple lock policy',
  },
  'economic.rentalVoidMonths': {
    label: 'Rental void months',
    description: 'Months a year a let property is empty, for rentals without their own figure. No rent is received for them.',
    defaults: [{ from: 2026, value: 0 }],
    basis: 'Adviser assumption (agreed 2026-12-08): no void unless the adviser enters one',
    unit: 'months',
    min: 0,
    max: 12, // not-config: months in a year
  },
  'economic.propertySaleCosts': {
    label: 'Property sale costs',
    description: 'Estate agent, legal and other costs of selling a property, as a share of the price, for sales without their own figure. Taken off the proceeds and allowed for capital gains tax.',
    defaults: [{ from: 2026, value: 0.02 }],
    basis: 'Adviser assumption (agreed 2026-12-09)',
    min: 0,
  },
  'economic.baseRate': {
    label: 'Bank of England base rate',
    description: 'The base rate a mortgage follows after its fixed rate ends, plus its margin (FAT-101).',
    defaults: [{ from: 2026, value: 0.0375 }],
    basis: 'Adviser assumption (FAT-101, 2026-12-12): about the Bank Rate in 2026; review against the Bank of England',
    min: 0,
  },
};
export const ECONOMIC_MIN_RATE = -0.2;
export const ECONOMIC_MAX_RATE = 0.2;

/**
 * The shipped default for a year. A "same as" default follows the other key;
 * `lookup` lets the resolver supply that key's overridden value (undefined =
 * use its default).
 */
export function economicDefault(
  key: EconomicKey,
  year: number,
  lookup: (key: EconomicKey, year: number) => number | undefined = () => undefined,
): number {
  const defaults = ECONOMIC_ASSUMPTIONS[key].defaults;
  const d = [...defaults].reverse().find((x) => x.from <= year) ?? defaults[0];
  if ('value' in d) return d.value;
  return lookup(d.sameAs, year) ?? economicDefault(d.sameAs, year, lookup);
}

/** A constant number when the default never changes, otherwise a function of the tax year. */
export function economicDefaultRate(key: EconomicKey): number | ((year: number) => number) {
  const d = ECONOMIC_ASSUMPTIONS[key].defaults;
  return d.length === 1 && 'value' in d[0] ? d[0].value : (year: number) => economicDefault(key, year);
}
