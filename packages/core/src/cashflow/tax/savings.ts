// Income tax on savings income for England, Wales and Northern Ireland (FAT-72).
//
// Savings income is the highest part of income, after non-savings income (and
// below dividends, Phase 3d) (ITA 2007 s16). Worked out after the non-savings
// calculation (incomeTax), in this order:
//
// 1. Personal allowance: what non-savings income left unused. Allowances go
//    against non-savings income first: from 2027/28 the law says so (Budget
//    2025); before that s25(2) asks for the order that gives the least tax,
//    and with savings taxed at the main rates or less, that's the same order.
//    With dividends too it may not be: stackedIncomeTax (FAT-75) then decides
//    how much of the allowance each part gets, and passes the savings share.
// 2. Starting rate for savings: the savings within the lowest £5,000 of
//    taxable income (after allowances) (s12). Non-savings income uses it up
//    first, £1 for £1; it only covers income that would be at the basic rate.
// 3. Personal savings allowance, the savings nil rate (s12A): the next savings,
//    up to £1,000, £500 or nothing, depending on whether any of the person's
//    income (savings and dividends included, as if the nil rates didn't apply)
//    reaches the higher or additional rate (s12B).
// 4. The rest at the savings basic, higher and additional rates. The starting
//    rate and the allowance still use band space: everything is placed in the
//    bands from where non-savings taxable income ends.
//
// The bands are the income tax settings' own, so the limits extended by
// pension contributions and Gift Aid (Phase 3f) carry through. Rates come from
// the year's settings. Nothing is rounded.

import type { YearConfig } from '../config/resolve.js';
import { sliceBands, taxBands, type BandSlice, type IncomeTaxResult, type IncomeTaxSettings, type TaxBandName } from './incomeTax.js';
import { settingNumber } from './settings.js';

/** Half a penny: income at a band's edge to within this is at the edge. */
const EDGE = 0.005; // not-config(not a tax figure): a rounding tolerance

export interface SavingsTaxSettings {
  /** The starting rate limit for savings, in taxable income. */
  startingRateLimit: number;
  startingRate: number;
  basicRate: number;
  higherRate: number;
  additionalRate: number;
  /** Personal savings allowance when no income is at the higher or additional rate. */
  allowanceBasic: number;
  /** When some income is at the higher rate and none at the additional rate. */
  allowanceHigher: number;
  /** When some income is at the additional rate. */
  allowanceAdditional: number;
}

/** A year's savings tax settings, from the resolved config. */
export function savingsTaxSettings(year: Pick<YearConfig, 'year' | 'values'>): SavingsTaxSettings {
  return {
    startingRateLimit: settingNumber(year, 'savings.startingRateBand'),
    startingRate: settingNumber(year, 'savings.startingRate'),
    basicRate: settingNumber(year, 'savings.basicRate'),
    higherRate: settingNumber(year, 'savings.higherRate'),
    additionalRate: settingNumber(year, 'savings.additionalRate'),
    allowanceBasic: settingNumber(year, 'savings.personalSavingsAllowanceBasic'),
    allowanceHigher: settingNumber(year, 'savings.personalSavingsAllowanceHigher'),
    allowanceAdditional: settingNumber(year, 'savings.personalSavingsAllowanceAdditional'),
  };
}

export interface SavingsTaxInput {
  /** Taxable savings income for the year (interest), £. */
  savingsIncome: number;
  /** The year's non-savings calculation: the allowance it left and where its taxable income ends. */
  nonSavings: Pick<IncomeTaxResult, 'personalAllowanceUnused' | 'taxableIncome'>;
  /** Taxable income above savings (dividends, Phase 3d): only for which savings allowance applies. */
  taxableIncomeAbove?: number;
}

export interface SavingsTaxResult {
  savingsIncome: number;
  /** Personal allowance set against savings. */
  personalAllowanceUsed: number;
  /** Savings after the allowance. */
  taxableSavings: number;
  /** Where the savings start in taxable income (where non-savings taxable income ends). */
  from: number;
  startingRate: {
    /** The starting rate band left after non-savings income. */
    available: number;
    amount: number;
    rate: number;
    tax: number;
  };
  personalSavingsAllowance: {
    /** Which allowance applies: none of the income at the higher rate, some at the higher rate, or some at the additional rate. */
    tier: TaxBandName;
    allowance: number;
    /** Savings taxed at the savings nil rate. */
    amount: number;
  };
  /** The rest, at the savings rates: basic, higher and additional, always all three. */
  bands: BandSlice[];
  tax: number;
}

/** The bands at the savings rates. */
function savingsBands(s: IncomeTaxSettings, ss: SavingsTaxSettings) {
  const rate = { basic: ss.basicRate, higher: ss.higherRate, additional: ss.additionalRate };
  return taxBands(s).map((b) => ({ ...b, rate: rate[b.band] }));
}

/** Income tax on savings income, stacked above non-savings income. */
export function savingsTax(input: SavingsTaxInput, s: IncomeTaxSettings, ss: SavingsTaxSettings): SavingsTaxResult {
  const savings = input.savingsIncome;
  const above = input.taxableIncomeAbove ?? 0;
  if (!(savings >= 0) || !Number.isFinite(savings)) throw new Error('Savings income must be zero or more');
  if (!(above >= 0) || !Number.isFinite(above)) throw new Error('Income above savings must be zero or more');

  const paUsed = Math.min(Math.max(0, input.nonSavings.personalAllowanceUnused), savings);
  const taxable = savings - paUsed;
  const from = input.nonSavings.taxableIncome;
  const bands = savingsBands(s, ss);

  // 2. the starting rate: what's left of the lowest £5,000, within the basic rate band
  const available = Math.max(0, Math.min(ss.startingRateLimit, s.basicRateLimit) - from);
  const starting = Math.min(taxable, available);

  // 3. the savings allowance, by the highest band any income reaches (savings and dividends included)
  const top = from + taxable + above;
  // over a band's start by more than half a penny (FAT-117): income that reaches a band's edge exactly, as a draw within
  // the basic rate band does, is still in the band below, whatever floating point leaves over
  const tier: TaxBandName = top > bands[2].from + EDGE ? 'additional' : top > bands[1].from + EDGE ? 'higher' : 'basic';
  const allowance = { basic: ss.allowanceBasic, higher: ss.allowanceHigher, additional: ss.allowanceAdditional }[tier];
  const nil = Math.min(allowance, taxable - starting);

  // 4. the rest, from where the starting rate and the allowance end
  const slices = sliceBands(bands, from + starting + nil, taxable - starting - nil);
  const startingTax = starting * ss.startingRate;

  return {
    savingsIncome: savings,
    personalAllowanceUsed: paUsed,
    taxableSavings: taxable,
    from,
    startingRate: { available, amount: starting, rate: ss.startingRate, tax: startingTax },
    personalSavingsAllowance: { tier, allowance, amount: nil },
    bands: slices,
    tax: startingTax + slices.reduce((t, b) => t + b.tax, 0),
  };
}
