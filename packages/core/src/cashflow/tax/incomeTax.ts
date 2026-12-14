// Income tax for England, Wales and Northern Ireland (FAT-57).
//
// 1. Personal allowance: reduced by half of adjusted net income above the
//    taper limit (£1 for every £2), down to nil (ITA 2007 s35).
// 2. Taxable income = net income less the allowance.
// 3. Bands on TAXABLE income: basic up to the basic rate limit, higher up to
//    the additional rate threshold, additional above (ITA 2007 s10).
//
// There is no 60% band: the 60% marginal rate between the taper limit and
// where the allowance runs out is the higher rate plus the allowance being
// withdrawn, and falls out of steps 1–3.
//
// Stacking: non-savings income fills the bands from the bottom. Savings,
// dividends and gains (later phases) stack on top in that order, using
// sliceBands() from where the income below them ends, and any allowance left
// unused. Nothing is rounded: the engine rounds for display only.

import type { YearConfig } from '../config/resolve.js';
import type { TaxResidency } from '../schemas/common.js';
import { settingNumber } from './settings.js';

export interface IncomeTaxSettings {
  personalAllowance: number;
  /** Adjusted net income above which the allowance tapers. */
  personalAllowanceIncomeLimit: number;
  /** Width of the basic rate band (taxable income). */
  basicRateLimit: number;
  /** Taxable income above which the additional rate applies. */
  additionalRateThreshold: number;
  basicRate: number;
  higherRate: number;
  additionalRate: number;
}

/** The allowance goes down by £1 for every £2 of adjusted net income above the limit (ITA 2007 s35(2)). */
export const PA_TAPER_DIVISOR = 2; // not-config(not a tax figure): the statute's £1 for every £2, not a rate or threshold

/** A year's income tax settings, from the resolved config (adviser, case and scenario overrides included). */
export function incomeTaxSettings(year: Pick<YearConfig, 'year' | 'values'>): IncomeTaxSettings {
  return {
    personalAllowance: settingNumber(year, 'incomeTax.personalAllowance'),
    personalAllowanceIncomeLimit: settingNumber(year, 'incomeTax.personalAllowanceIncomeLimit'),
    basicRateLimit: settingNumber(year, 'incomeTax.basicRateLimit'),
    additionalRateThreshold: settingNumber(year, 'incomeTax.additionalRateThreshold'),
    basicRate: settingNumber(year, 'incomeTax.basicRate'),
    higherRate: settingNumber(year, 'incomeTax.higherRate'),
    additionalRate: settingNumber(year, 'incomeTax.additionalRate'),
  };
}

export type TaxBandName = 'basic' | 'higher' | 'additional';

export interface TaxBand {
  band: TaxBandName;
  rate: number;
  /** Where the band starts and ends, in taxable income (to = Infinity for the additional rate). */
  from: number;
  to: number;
}

/** The rUK bands on taxable income. */
export function taxBands(s: IncomeTaxSettings): TaxBand[] {
  // a threshold below the basic rate limit (only possible through overrides) leaves the higher band empty
  const higherTo = Math.max(s.basicRateLimit, s.additionalRateThreshold);
  return [
    { band: 'basic', rate: s.basicRate, from: 0, to: s.basicRateLimit },
    { band: 'higher', rate: s.higherRate, from: s.basicRateLimit, to: higherTo },
    { band: 'additional', rate: s.additionalRate, from: higherTo, to: Infinity },
  ];
}

export interface BandSlice {
  band: TaxBandName;
  rate: number;
  /** The part of the bands this income occupies, in taxable income. */
  from: number;
  to: number;
  amount: number;
  tax: number;
}

/**
 * How `amount` of taxable income starting at `start` (the taxable income
 * already below it) falls across the bands. One slice per band, in order,
 * including empty ones, so a tax card can always show all three.
 */
export function sliceBands(bands: readonly TaxBand[], start: number, amount: number): BandSlice[] {
  if (!(start >= 0) || !(amount >= 0)) throw new Error('Taxable income can’t be negative');
  const end = start + amount;
  return bands.map((b) => {
    const from = Math.min(Math.max(start, b.from), b.to);
    const to = Math.max(Math.min(end, b.to), from);
    const inBand = to - from;
    return { band: b.band, rate: b.rate, from, to, amount: inBand, tax: inBand * b.rate };
  });
}

export interface IncomeTaxInput {
  /** Taxable non-savings income: earnings, taxable trading and partnership profits, other taxable income. */
  nonSavingsIncome: number;
  /**
   * Adjusted net income, for the allowance taper. Defaults to the non-savings
   * income; later phases add savings and dividends and take off pension
   * contributions and Gift Aid (grossed up).
   */
  adjustedNetIncome?: number;
  taxResidency?: TaxResidency;
  /**
   * How much of the allowance to set against non-savings income. Defaults to
   * as much as it covers; less where the rest does more against savings or
   * dividends (ITA 2007 s25(2), see stackedIncomeTax).
   */
  personalAllowanceToUse?: number;
}

export interface IncomeTaxResult {
  adjustedNetIncome: number;
  /** The allowance before the taper. */
  fullPersonalAllowance: number;
  /** Allowance lost to the taper. */
  personalAllowanceLost: number;
  /** The allowance after the taper. */
  personalAllowance: number;
  /** Allowance used against non-savings income. */
  personalAllowanceUsed: number;
  /** Allowance left for savings and dividends (later phases). */
  personalAllowanceUnused: number;
  /** Non-savings income after the allowance. */
  taxableIncome: number;
  /** Basic, higher and additional, always all three. */
  bands: BandSlice[];
  tax: number;
  /** Things the adviser should know about this figure. */
  warnings: string[];
}

export const SCOTTISH_TAX_WARNING =
  'Scottish income tax isn’t calculated yet (planned for FAT-36). The rates and bands for England and Northern Ireland have been used.';

/** Income tax on non-savings income for a tax year (rUK rates; Welsh rates are currently the same). */
export function incomeTax(input: IncomeTaxInput, s: IncomeTaxSettings): IncomeTaxResult {
  const income = input.nonSavingsIncome;
  const ani = input.adjustedNetIncome ?? income;
  if (!(income >= 0) || !Number.isFinite(income)) throw new Error('Income must be zero or more');
  if (!Number.isFinite(ani)) throw new Error('Adjusted net income must be a number');

  const lost = Math.min(s.personalAllowance, Math.max(0, ani - s.personalAllowanceIncomeLimit) / PA_TAPER_DIVISOR);
  const allowance = s.personalAllowance - lost;
  const toUse = input.personalAllowanceToUse ?? allowance;
  if (!(toUse >= 0) || !Number.isFinite(toUse)) throw new Error('The allowance to use must be zero or more');
  const used = Math.min(allowance, income, toUse);
  const taxable = income - used;
  const bands = sliceBands(taxBands(s), 0, taxable);

  return {
    adjustedNetIncome: ani,
    fullPersonalAllowance: s.personalAllowance,
    personalAllowanceLost: lost,
    personalAllowance: allowance,
    personalAllowanceUsed: used,
    personalAllowanceUnused: allowance - used,
    taxableIncome: taxable,
    bands,
    tax: bands.reduce((t, b) => t + b.tax, 0),
    warnings: input.taxResidency === 'scotland' ? [SCOTTISH_TAX_WARNING] : [],
  };
}
