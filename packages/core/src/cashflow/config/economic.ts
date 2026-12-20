// Default economic assumptions (FAT-49), agreed with the adviser on 2026-12-04.
// Nominal yearly rates (0.02 = 2%), before charges. The adviser can override
// any of them globally, per case or per scenario, for any range of tax years
// (assumption_overrides); the resolver (FAT-50) applies those on top.

import { RISK_LEVEL_NAMES, RISK_RETURN_KEYS, type RiskReturnKey } from '../risk.js';
import { FUNDING_ASSUMPTIONS, FUNDING_KEYS, type FundingKey } from '../funding/settings.js';
import {
  ANNUITY_LEVEL_KEYS, ANNUITY_RATE_AGES, ANNUITY_RATES_GROUP, ANNUITY_RISING_KEYS, type AnnuityRateKey,
} from '../annuity/rates.js';

export const ECONOMIC_KEYS = [
  'economic.cpi', 'economic.rpi', 'economic.earnings', 'economic.salaryGrowth', 'economic.investmentReturn',
  ...RISK_RETURN_KEYS, 'economic.cashReturn', 'economic.propertyGrowth', 'economic.rentalGrowth', 'economic.businessGrowth',
  'economic.tripleLockMinimum', 'economic.rentalVoidMonths', 'economic.propertySaleCosts', 'economic.baseRate',
  ...FUNDING_KEYS, ...ANNUITY_LEVEL_KEYS, ...ANNUITY_RISING_KEYS,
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
  /** Its group in Settings (default: Economic assumptions). */
  group?: string;
  /** Not a yearly rate (the default): months, a £ amount, yes or no (1 or 0), or one of a list (its index). */
  unit?: 'months' | 'gbp' | 'flag' | 'choice';
  /** A choice's options, by index. */
  options?: readonly string[];
  min?: number;
  max?: number;
}

/** The Settings group of the risk levels' growth (FAT-171). */
export const RISK_LEVELS_GROUP = 'Risk levels';
/** Growth for risk levels 1 to 7 (FAT-171). */
const RISK_RETURN_DEFAULTS = [0.02, 0.03, 0.04, 0.05, 0.06, 0.07, 0.08]; // not-config: the shipped defaults, overridable like every rate
/** Annuity rates at 55 to 85 (FAT-200), level and rising: the starting figures approved on the board, 20 Dec 2026. */
const ANNUITY_LEVEL_DEFAULTS = [0.058, 0.064, 0.073, 0.084, 0.098, 0.116, 0.138]; // not-config: the shipped defaults, overridable like every rate
const ANNUITY_RISING_DEFAULTS = [0.033, 0.039, 0.047, 0.059, 0.073, 0.091, 0.113]; // not-config: the shipped defaults, overridable like every rate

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
    label: 'Investment bond return',
    description: 'Default growth for onshore and offshore investment bonds. Investments and pensions grow at their risk level’s rate (FAT-171).',
    defaults: [{ from: 2026, value: 0.05 }],
    basis: 'FCA intermediate projection rate (COBS 13 Annex 2)',
  },
  ...riskReturns(),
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
  ...FUNDING_ASSUMPTIONS,
  ...annuityRates(),
};
/**
 * Annuity rates (FAT-200): a year's annuity as a share of the purchase price, single life, no guarantee, paid monthly in
 * advance, by the age when it's bought, level and rising with RPI or CPI. Starting figures approved on the FAT-200 board
 * (20 Dec 2026), to be kept in line with current quotes.
 */
function annuityRates(): Record<AnnuityRateKey, EconomicAssumption> {
  const basis = 'Starting figure approved with the FAT-200 design (2026-12-20): typical single-life quotes; review against current quotes';
  const row = (key: AnnuityRateKey, age: number, value: number, rising: boolean): [AnnuityRateKey, EconomicAssumption] => [key, {
    group: ANNUITY_RATES_GROUP,
    label: `Annuity rate at ${age}, ${rising ? 'rising with RPI or CPI' : 'level'}`,
    description: `A year’s ${rising ? 'RPI- or CPI-linked' : 'level'} annuity as a share of the purchase price, bought at ${age}: single life, no guarantee.`,
    defaults: [{ from: 2026, value }],
    basis,
    min: 0,
    max: 0.3, // not-config(not a tax figure): input limit for a year's annuity as a share of its price
  }];
  return Object.fromEntries([
    ...ANNUITY_LEVEL_KEYS.map((k, i) => row(k, ANNUITY_RATE_AGES[i], ANNUITY_LEVEL_DEFAULTS[i], false)),
    ...ANNUITY_RISING_KEYS.map((k, i) => row(k, ANNUITY_RATE_AGES[i], ANNUITY_RISING_DEFAULTS[i], true)),
  ]) as Record<AnnuityRateKey, EconomicAssumption>;
}
/**
 * Growth for each risk level (FAT-171), for investments and DC pensions without their own rate: 2% for level 1
 * up to 8% for level 7, so level 4 (Balanced) is the FCA intermediate rate the investment and pension return
 * settings had (agreed with the adviser 2026-12-14).
 */
function riskReturns(): Record<RiskReturnKey, EconomicAssumption> {
  return Object.fromEntries(RISK_RETURN_KEYS.map((key, i) => {
    const level = (i + 1) as keyof typeof RISK_LEVEL_NAMES;
    return [key, {
      group: RISK_LEVELS_GROUP,
      label: `Risk level ${level}: ${RISK_LEVEL_NAMES[level]}`,
      description: `Growth a year before charges for investments and pensions at risk level ${level}, unless the plan has its own rate.`,
      defaults: [{ from: 2026, value: RISK_RETURN_DEFAULTS[i] }],
      basis: level === 4 ? 'FCA intermediate projection rate (COBS 13 Annex 2); the other levels 1% a step (adviser assumption, 2026-12-14)' : 'Adviser assumption (FAT-171, 2026-12-14): 1% a step from Balanced’s 5%',
    }];
  })) as unknown as Record<RiskReturnKey, EconomicAssumption>;
}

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
