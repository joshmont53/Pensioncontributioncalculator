// FAT-200: annuity rates for buying an annuity from a DC pension. A year's
// annuity as a share of the purchase price, single life, no guarantee, paid
// monthly in advance, by the age when it's bought: a setting for each age in
// ANNUITY_RATE_AGES, level and rising with RPI or CPI, with per-year
// overrides like every rate. Between two ages the rate is read along the line
// between them; below the first age the first is used, above the last the last.
// A fixed increase, a guarantee or joint life needs the quoted rate (the
// decision's own rate), as agreed with the adviser on 20 Dec 2026.

import type { RateLookup } from '../escalation.js';

/** The ages Settings has annuity rates for. */
export const ANNUITY_RATE_AGES = [55, 60, 65, 70, 75, 80, 85] as const; // not-config(not a tax figure): the table's rows, agreed on the FAT-200 board
export type AnnuityRateAge = (typeof ANNUITY_RATE_AGES)[number];

export const ANNUITY_LEVEL_KEYS = [
  'economic.annuityLevel55', 'economic.annuityLevel60', 'economic.annuityLevel65', 'economic.annuityLevel70',
  'economic.annuityLevel75', 'economic.annuityLevel80', 'economic.annuityLevel85',
] as const;
export const ANNUITY_RISING_KEYS = [
  'economic.annuityRising55', 'economic.annuityRising60', 'economic.annuityRising65', 'economic.annuityRising70',
  'economic.annuityRising75', 'economic.annuityRising80', 'economic.annuityRising85',
] as const;
export type AnnuityRateKey = (typeof ANNUITY_LEVEL_KEYS)[number] | (typeof ANNUITY_RISING_KEYS)[number];
export const ANNUITY_RATE_KEYS: readonly AnnuityRateKey[] = [...ANNUITY_LEVEL_KEYS, ...ANNUITY_RISING_KEYS];

/** The Settings group of the annuity rates. */
export const ANNUITY_RATES_GROUP = 'Annuity rates';

/** Level annuities use the level column; RPI- and CPI-linked ones the rising column. */
export type AnnuityRateBasis = 'level' | 'rising';

/** The annuity rate setting for an age in a tax year, read along the line between the two nearest ages. */
export function annuityRateFor(age: number, basis: AnnuityRateBasis, year: number, rates: RateLookup): { rate: number; text: string } {
  const keys = basis === 'level' ? ANNUITY_LEVEL_KEYS : ANNUITY_RISING_KEYS;
  const ages = ANNUITY_RATE_AGES;
  const what = basis === 'level' ? 'level' : 'rising with RPI or CPI';
  if (age <= ages[0]) return { rate: rates(keys[0], year), text: `the ${what} rate at ${ages[0]}${age < ages[0] ? ` (the youngest in Settings)` : ''}` };
  const last = ages.length - 1;
  if (age >= ages[last]) return { rate: rates(keys[last], year), text: `the ${what} rate at ${ages[last]}${age > ages[last] ? ' (the oldest in Settings)' : ''}` };
  const i = ages.findIndex((a, n) => age >= a && age < ages[n + 1]);
  const lo = rates(keys[i], year);
  if (age === ages[i]) return { rate: lo, text: `the ${what} rate at ${age}` };
  const hi = rates(keys[i + 1], year);
  const t = (age - ages[i]) / (ages[i + 1] - ages[i]);
  return { rate: lo + (hi - lo) * t, text: `the ${what} rate at ${age}, read between ${ages[i]} and ${ages[i + 1]}` };
}
