// Income tax on property income (FAT-79).
//
// Property income is the profit of a person's property business, after the
// property allowance or rent-a-room relief and any losses brought forward
// (property/reliefs.ts, property/rental.ts). It is non-savings income, with
// no National Insurance.
//
// From 2027/28 (Finance Act 2026 s6) it has rates of its own: the property
// basic, higher and additional rates (ITA 2007 s11CA), in the same bands as
// other income. It is the part of income just below savings and dividends
// (s16A): after other non-savings income, before savings interest. Allowances
// go against other income first (s25(3A)); stackedIncomeTax works out how
// much of the personal allowance is left for property income.
//
// In 2026/27 property income is charged at the main rates; the settings carry
// the main rates for that year, so the same calculation gives the same tax as
// adding it to other non-savings income.
//
// Not modelled: Scottish taxpayers pay the Scottish rates on property income
// (s11A), but Scottish income tax isn't calculated yet (FAT-36): the caller
// uses the main rates for them, as for their other income. Welsh taxpayers
// pay the Welsh property rates (s11CB); the Welsh Government's 2027-28 draft
// budget sets them at 10p, so the total matches the property rates here.
// Nothing is rounded.

import type { YearConfig } from '../config/resolve.js';
import { sliceBands, taxBands, type BandSlice, type IncomeTaxSettings } from './incomeTax.js';
import { settingNumber } from './settings.js';

export interface PropertyTaxSettings {
  basicRate: number;
  higherRate: number;
  additionalRate: number;
}

/** A year's property income rates, from the resolved config. */
export function propertyTaxSettings(year: Pick<YearConfig, 'year' | 'values'>): PropertyTaxSettings {
  return {
    basicRate: settingNumber(year, 'property.basicRate'),
    higherRate: settingNumber(year, 'property.higherRate'),
    additionalRate: settingNumber(year, 'property.additionalRate'),
  };
}

/** The main rates, for property income taxed as other income (Scottish taxpayers, until FAT-36). */
export function mainRatesAsPropertyRates(s: IncomeTaxSettings): PropertyTaxSettings {
  return { basicRate: s.basicRate, higherRate: s.higherRate, additionalRate: s.additionalRate };
}

export interface PropertyTaxInput {
  /** Taxable property income for the year, £. */
  propertyIncome: number;
  /** Personal allowance set against it. */
  personalAllowance: number;
  /** Taxable non-savings income below it, after allowances. */
  taxableIncomeBelow: number;
}

export interface PropertyTaxResult {
  propertyIncome: number;
  personalAllowanceUsed: number;
  /** Property income after the personal allowance. */
  taxableProperty: number;
  /** Where it starts in taxable income. */
  from: number;
  /** At the property rates: basic, higher and additional, always all three. */
  bands: BandSlice[];
  tax: number;
}

/** Income tax on property income, stacked above other non-savings income. */
export function propertyTax(input: PropertyTaxInput, s: IncomeTaxSettings, ps: PropertyTaxSettings): PropertyTaxResult {
  const { propertyIncome, taxableIncomeBelow: from } = input;
  if (!(propertyIncome >= 0) || !Number.isFinite(propertyIncome)) throw new Error('Property income must be zero or more');
  if (!(input.personalAllowance >= 0) || !Number.isFinite(input.personalAllowance)) throw new Error('The allowance must be zero or more');
  if (!(from >= 0) || !Number.isFinite(from)) throw new Error('Taxable income below property income must be zero or more');

  const paUsed = Math.min(input.personalAllowance, propertyIncome);
  const taxable = propertyIncome - paUsed;
  const rate = { basic: ps.basicRate, higher: ps.higherRate, additional: ps.additionalRate };
  const slices = sliceBands(taxBands(s).map((b) => ({ ...b, rate: rate[b.band] })), from, taxable);
  return { propertyIncome, personalAllowanceUsed: paUsed, taxableProperty: taxable, from, bands: slices, tax: slices.reduce((t, b) => t + b.tax, 0) };
}
