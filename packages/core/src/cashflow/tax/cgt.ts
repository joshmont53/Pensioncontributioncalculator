// Capital gains tax for a person and a tax year (FAT-91).
//
// 1. This year's losses come off this year's gains in full (TCGA 1992 s2(2)(a)).
// 2. Losses brought forward come off what's left only down to the annual exempt
//    amount, so the allowance isn't wasted (s2(2)(b), s3(5)).
// 3. The annual exempt amount comes off what's left (s3).
// 4. The taxable gain is taxed at the basic CGT rate within whatever is left of
//    the basic rate band after all taxable income (savings and dividends
//    included, and the band as extended for relief at source pension
//    contributions and Gift Aid), and at the higher CGT rate above (s1H, s4).
//    The personal allowance is never set against gains.
// 5. Losses not used, this year's and brought forward, are carried forward with
//    no time limit (s2(2)(b)).
//
// Residential property and other gains have had the same rates since 6 April
// 2024, so one pair of rates covers both. Business Asset Disposal Relief,
// investors' relief and founders' relief need business assets, which the model
// doesn't have yet. Scottish taxpayers use the UK bands for CGT (s1H), which is
// what this does. Nothing is rounded: the engine rounds for display only.

import type { YearConfig } from '../config/resolve.js';
import { settingNumber } from './settings.js';

export interface CgtSettings {
  annualExemptAmount: number;
  /** Within the basic rate band. */
  basicRate: number;
  /** Above it. */
  higherRate: number;
}

/** A year's CGT settings, from the resolved config (adviser, case and scenario overrides included). */
export function cgtSettings(year: Pick<YearConfig, 'year' | 'values'>): CgtSettings {
  return {
    annualExemptAmount: settingNumber(year, 'cgt.annualExemptAmount'),
    basicRate: settingNumber(year, 'cgt.basicRate'),
    higherRate: settingNumber(year, 'cgt.higherRate'),
  };
}

export interface CgtInput {
  /** Each disposal's gain this year; negative is an allowable loss. */
  gains: readonly number[];
  /** Allowable losses carried forward from earlier years. */
  lossesBroughtForward: number;
  /** Taxable income (after the personal allowance; income in the 0% savings, savings allowance and dividend allowance bands counts). */
  taxableIncome: number;
  /** The basic rate band's width this year, as extended for relief at source contributions and Gift Aid. */
  basicRateLimit: number;
}

export interface CgtSlice {
  amount: number;
  rate: number;
  tax: number;
}

/** How one disposal's gain was dealt with: its share of the losses, exempt amount and tax. Losses get zeros. */
export interface CgtDisposal {
  gain: number;
  lossesUsed: number;
  broughtForwardUsed: number;
  exemptUsed: number;
  taxable: number;
  tax: number;
}

export interface CgtResult {
  /** This year's gains, and losses (as a positive figure). */
  gains: number;
  losses: number;
  /** Gains less this year's losses, not below nil. */
  netGains: number;
  lossesBroughtForward: number;
  broughtForwardUsed: number;
  annualExemptAmount: number;
  exemptUsed: number;
  exemptLeft: number;
  taxableGains: number;
  /** The basic rate band left after taxable income. */
  basicRateBandLeft: number;
  basic: CgtSlice;
  higher: CgtSlice;
  tax: number;
  /** Losses carried forward to next year: brought forward not used, plus this year's not used. */
  lossesCarriedForward: number;
  /** One per entry in `gains`, in order: the losses, exempt amount and tax shared out in proportion to the gains. */
  disposals: CgtDisposal[];
}

/** Capital gains tax for one person's tax year. */
export function capitalGainsTax(input: CgtInput, s: CgtSettings): CgtResult {
  if (!(input.lossesBroughtForward >= 0) || !(input.taxableIncome >= 0) || !(input.basicRateLimit >= 0)) {
    throw new Error('Losses brought forward, taxable income and the basic rate band can’t be negative');
  }
  const gains = input.gains.reduce((t, g) => t + Math.max(0, g), 0);
  const losses = input.gains.reduce((t, g) => t + Math.max(0, -g), 0);
  const netGains = Math.max(0, gains - losses);
  const lossesUsed = Math.min(gains, losses);
  const aea = Math.max(0, s.annualExemptAmount);
  const broughtForwardUsed = Math.min(input.lossesBroughtForward, Math.max(0, netGains - aea));
  const afterLosses = netGains - broughtForwardUsed;
  const exemptUsed = Math.min(aea, afterLosses);
  const taxableGains = afterLosses - exemptUsed;
  const basicRateBandLeft = Math.max(0, input.basicRateLimit - input.taxableIncome);
  const atBasic = Math.min(taxableGains, basicRateBandLeft);
  const atHigher = taxableGains - atBasic;
  const basic = { amount: atBasic, rate: s.basicRate, tax: atBasic * s.basicRate };
  const higher = { amount: atHigher, rate: s.higherRate, tax: atHigher * s.higherRate };
  const tax = basic.tax + higher.tax;
  // shared out by each gain's part of the gains: the rates are the same for every gain, so how is only for display
  const part = (g: number) => (gains > 0 ? Math.max(0, g) / gains : 0);
  const disposals = input.gains.map((g): CgtDisposal => ({
    gain: g,
    lossesUsed: lossesUsed * part(g),
    broughtForwardUsed: broughtForwardUsed * part(g),
    exemptUsed: exemptUsed * part(g),
    taxable: taxableGains * part(g),
    tax: tax * part(g),
  }));
  return {
    gains, losses, netGains, lossesBroughtForward: input.lossesBroughtForward, broughtForwardUsed,
    annualExemptAmount: aea, exemptUsed, exemptLeft: aea - exemptUsed, taxableGains, basicRateBandLeft,
    basic, higher, tax,
    lossesCarriedForward: input.lossesBroughtForward - broughtForwardUsed + (losses - lossesUsed),
    disposals,
  };
}
