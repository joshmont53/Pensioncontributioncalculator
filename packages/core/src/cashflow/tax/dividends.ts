// Income tax on dividend income for England, Wales and Northern Ireland (FAT-75).
//
// Dividends are the highest part of income: above non-savings and savings
// income (ITA 2007 s16), and below chargeable event gains on life policies
// (Phase 3i). Worked out after the non-savings and savings calculations:
//
// 1. Personal allowance: what's set against dividends (stackedIncomeTax works
//    out how much, ITA 2007 s25).
// 2. Dividend allowance, the dividend nil rate (s13A): the first dividends up
//    to the allowance are taxed at 0%, but still use band space, so they can
//    push other dividends into a higher band.
// 3. The rest at the dividend ordinary, upper and additional rates (s8), in
//    the same bands as other income: from where non-savings and savings
//    taxable income ends.
//
// Dividends are never earnings for National Insurance. Rates come from the
// year's settings. Nothing is rounded.

import type { YearConfig } from '../config/resolve.js';
import { sliceBands, taxBands, type BandSlice, type IncomeTaxSettings } from './incomeTax.js';
import { settingNumber } from './settings.js';

export interface DividendTaxSettings {
  /** The dividend nil rate band, £. */
  allowance: number;
  ordinaryRate: number;
  upperRate: number;
  additionalRate: number;
}

/** A year's dividend settings, from the resolved config (adviser, case and scenario overrides included). */
export function dividendTaxSettings(year: Pick<YearConfig, 'year' | 'values'>): DividendTaxSettings {
  return {
    allowance: settingNumber(year, 'dividends.allowance'),
    ordinaryRate: settingNumber(year, 'dividends.ordinaryRate'),
    upperRate: settingNumber(year, 'dividends.upperRate'),
    additionalRate: settingNumber(year, 'dividends.additionalRate'),
  };
}

export interface DividendTaxInput {
  /** Dividend income for the year, £. */
  dividendIncome: number;
  /** Personal allowance set against the dividends. */
  personalAllowance: number;
  /** Taxable income below the dividends: non-savings and savings, after allowances. */
  taxableIncomeBelow: number;
}

export interface DividendTaxResult {
  dividendIncome: number;
  personalAllowanceUsed: number;
  /** Dividends after the personal allowance. */
  taxableDividends: number;
  /** Where the dividends start in taxable income. */
  from: number;
  /** The dividend allowance and how much of it was used (taxed at 0%). */
  dividendAllowance: { allowance: number; amount: number };
  /** The rest, at the dividend rates: ordinary, upper and additional, always all three. */
  bands: BandSlice[];
  tax: number;
}

/** The bands at the dividend rates. */
function dividendBands(s: IncomeTaxSettings, ds: DividendTaxSettings) {
  const rate = { basic: ds.ordinaryRate, higher: ds.upperRate, additional: ds.additionalRate };
  return taxBands(s).map((b) => ({ ...b, rate: rate[b.band] }));
}

/** Income tax on dividends, stacked above non-savings and savings income. */
export function dividendTax(input: DividendTaxInput, s: IncomeTaxSettings, ds: DividendTaxSettings): DividendTaxResult {
  const { dividendIncome, taxableIncomeBelow: from } = input;
  if (!(dividendIncome >= 0) || !Number.isFinite(dividendIncome)) throw new Error('Dividend income must be zero or more');
  if (!(input.personalAllowance >= 0) || !Number.isFinite(input.personalAllowance)) throw new Error('The allowance must be zero or more');
  if (!(from >= 0) || !Number.isFinite(from)) throw new Error('Taxable income below dividends must be zero or more');

  const paUsed = Math.min(input.personalAllowance, dividendIncome);
  const taxable = dividendIncome - paUsed;
  const nil = Math.min(ds.allowance, taxable);
  const slices = sliceBands(dividendBands(s, ds), from + nil, taxable - nil);
  return {
    dividendIncome,
    personalAllowanceUsed: paUsed,
    taxableDividends: taxable,
    from,
    dividendAllowance: { allowance: ds.allowance, amount: nil },
    bands: slices,
    tax: slices.reduce((t, b) => t + b.tax, 0),
  };
}
