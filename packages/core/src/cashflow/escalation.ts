// Frequency annualisation and escalation (FAT-55).
//
// Amounts are entered in the case's base-year money (the valuation date, in
// the case's first projected tax year). An amount for a later year is the
// base amount compounded with each later year's own rate, from that one base
// year, whenever the item starts:
//
//   factor(base) = 1;  factor(Y) = factor(Y − 1) × (1 + rate(Y))
//
// the same convention as the tax tables (a figure for 2027/28 is 2026/27's
// uprated by 2027/28's rate). Every rate comes from the resolved settings, so
// per-year overrides at any level (adviser, case, scenario) flow through.
// Nothing here is rounded: the engine rounds only for display (money.ts).
//
// Real terms: a nominal amount divided by the same compounded CPI index, so
// "today's money" means the base year's.

import type { EconomicKey } from './config/economic.js';
import type { YearConfig } from './config/resolve.js';
import { PAYMENTS_PER_YEAR, type EscalationType, type Frequency, type IncomeWithDetails } from './schemas/incomes.js';
import { taxYearLabel } from './taxYear.js';

/** A yearly rate (0.02 = 2%) for a setting in a tax year. */
export type RateLookup = (key: EconomicKey, year: number) => number;

/** Rates from resolved settings (resolveConfig().years). Asking for a year that wasn't resolved is an error, never a guess. */
export function ratesFromConfig(years: readonly Pick<YearConfig, 'year' | 'values'>[]): RateLookup {
  const byYear = new Map(years.map((y) => [y.year, y.values]));
  return (key, year) => {
    const values = byYear.get(year);
    if (!values) throw new Error(`No settings resolved for ${taxYearLabel(year)}`);
    const v = values[key];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`Setting ${key} has no rate for ${taxYearLabel(year)}`);
    return v;
  };
}

/** The setting each index-linked escalation follows. */
export const ESCALATION_RATE_KEYS = {
  cpi: 'economic.cpi',
  rpi: 'economic.rpi',
  earnings: 'economic.earnings',
  salary: 'economic.salaryGrowth',
  rental: 'economic.rentalGrowth',
} as const satisfies Record<Exclude<EscalationType, 'none' | 'fixed'>, EconomicKey>;

export interface Escalation {
  escalationType: EscalationType;
  /** Decimal fraction a year, for a fixed escalation only. */
  escalationRate: number | null;
}

const CPI: Escalation = { escalationType: 'cpi', escalationRate: null };

/** How much the item rises into `year`. */
export function escalationRateIn(e: Escalation, year: number, rates: RateLookup): number {
  switch (e.escalationType) {
    case 'none':
      return 0;
    case 'fixed':
      if (e.escalationRate == null || !Number.isFinite(e.escalationRate)) throw new Error('A fixed escalation needs a rate');
      return e.escalationRate;
    default:
      return rates(ESCALATION_RATE_KEYS[e.escalationType], year);
  }
}

/** Base-year factors for every year from `baseYear` to `toYear`: index 0 is the base year (always 1). */
export function escalationFactors(e: Escalation, baseYear: number, toYear: number, rates: RateLookup): number[] {
  if (toYear < baseYear) throw new Error(`${taxYearLabel(toYear)} is before the base year ${taxYearLabel(baseYear)}`);
  const factors = [1];
  for (let y = baseYear + 1; y <= toYear; y++) factors.push(factors[factors.length - 1] * (1 + escalationRateIn(e, y, rates)));
  return factors;
}

/** What 1 in base-year money becomes by `year`. */
export function escalationFactor(e: Escalation, baseYear: number, year: number, rates: RateLookup): number {
  return escalationFactors(e, baseYear, year, rates).at(-1)!;
}

/** An amount paid at a frequency, as a yearly total. A one-off is its amount (paid once, in its year). */
export function annualise(amount: number, frequency: Frequency): number {
  return amount * PAYMENTS_PER_YEAR[frequency];
}

/** The CPI index: what £1 of base-year money costs in `year`. */
export function cpiDeflator(baseYear: number, year: number, rates: RateLookup): number {
  return escalationFactor(CPI, baseYear, year, rates);
}

/** A nominal amount in `year`, in base-year (today's) money. */
export function toRealTerms(nominal: number, baseYear: number, year: number, rates: RateLookup): number {
  return nominal / cpiDeflator(baseYear, year, rates);
}

export type IncomeTerms = Pick<IncomeWithDetails, 'amount' | 'frequency' | 'startTaxYear' | 'endTaxYear' | 'escalationType' | 'escalationRate'> & {
  employment?: Pick<NonNullable<IncomeWithDetails['employment']>, 'bonusAmount'> | null;
};

export interface IncomeYearAmount {
  /** The amount at its frequency, annualised and escalated. */
  regular: number;
  /** Employment bonus (entered a year), escalated with the salary. */
  bonus: number;
  total: number;
}

const NOTHING: IncomeYearAmount = { regular: 0, bonus: 0, total: 0 };

/**
 * An income's nominal amount in a tax year, from its own terms only. Years
 * before the base year, before its first year or after its last year are
 * nil; no first year means from the base year. A one-off is received in its
 * first year only, so one dated before the base year is in the past. Stopping
 * at retirement or death is the engine's job (FAT-54), not this one's.
 */
export function incomeInYear(income: IncomeTerms, year: number, baseYear: number, rates: RateLookup): IncomeYearAmount {
  const first = income.startTaxYear ?? baseYear;
  if (year < baseYear || year < first || (income.endTaxYear != null && year > income.endTaxYear)) return NOTHING;
  if (income.frequency === 'one_off' && year !== first) return NOTHING;
  const factor = escalationFactor(income, baseYear, year, rates);
  const regular = annualise(income.amount, income.frequency) * factor;
  const bonus = (income.employment?.bonusAmount ?? 0) * factor;
  return { regular, bonus, total: regular + bonus };
}
