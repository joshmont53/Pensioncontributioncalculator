// Income tax on investment bond chargeable event gains (FAT-95).
//
// From the law (ITTOIA 2005 Part 4 Chapter 9) and HMRC's manual (IPTM3820-3850), checked 10 Dec 2026:
//
// 1. The gains are savings income and the highest part of income, above dividends (ITTOIA s465A, ITA 2007 s1012).
//    They count in adjusted net income in full, so they can taper the personal allowance and decide the personal
//    savings allowance. Allowance left over by other income goes against them; then the starting rate for savings and
//    any personal savings allowance the interest didn't use; then the savings rates, in the bands from where all other
//    taxable income ends.
// 2. Onshore (UK) bonds: tax at the savings basic rate (the setting; FA 2026 Sch 1 para 44) is treated as
//    paid on the gain (s530). It isn't repayable: it can reduce the year's income tax to nil, no further. Offshore
//    bonds have no such credit.
// 3. Top-slicing relief (ss535-537, as amended by FA 2020 s37):
//      total liability (TL)    = tax on the gains (as the highest part) − savings basic rate × the gains
//      annual equivalent (AE)  = Σ each gain ÷ its N (complete years; at least 1)
//      relieved liability (RL) = (tax on AE as the highest part, with the personal allowance worked out as if the gains
//                                 were AE − savings basic rate × AE) × total gains ÷ AE
//      relief                  = TL − RL, if more than nothing, but never more than the tax on the gains less the tax
//                                treated as paid on them (agreed with the adviser, 10 Dec 2026: the relief never reaches
//                                the tax on other income; RL can be below nil where the slice falls in nil bands)
//    The savings basic rate comes off both, offshore too (IPTM3830). Gift Aid is ignored in both (s535(7)); the
//    allowance goes against other income first (s535(8)). The starting rate and the savings allowance are worked out
//    again with the slice (IPTM3820). With one gain, total gains ÷ AE is N, as in s536.
// 4. Deficiency relief (s539): a loss on a final event, up to the earlier gains, takes that much income out of the
//    higher rates, down to the lower rate beside each (higher → basic; dividend upper → ordinary), the income at the
//    biggest saving first (s539(9)).
//
// Order of reductions (ITA 2007 s23): top-slicing and deficiency relief are tax reductions (Step 6), the onshore tax
// treated as paid comes after and can't make a repayment. Nothing is rounded.

import { sliceBands, taxBands, type BandSlice, type IncomeTaxSettings, type TaxBandName } from './incomeTax.js';
import type { SavingsTaxSettings } from './savings.js';
import type { StackedIncomeTaxResult } from './stacked.js';
import type { DividendTaxSettings } from './dividends.js';
import type { PropertyTaxSettings } from './property.js';

/** Half a penny: income at a band's edge to within this is at the edge. */
const EDGE = 0.005; // not-config(not a tax figure): a rounding tolerance

export interface BondGainForTax {
  gain: number;
  /** N: complete years for top-slicing (at least 1). */
  years: number;
  onshore: boolean;
}

/** The gains taxed as the highest part of income, on top of everything else. */
export interface GainsSliceResult {
  gains: number;
  /** Personal allowance other income left, set against the gains. */
  personalAllowanceUsed: number;
  taxable: number;
  /** Where the gains start in taxable income: where all other taxable income ends. */
  from: number;
  startingRate: { available: number; amount: number; rate: number; tax: number };
  personalSavingsAllowance: { tier: TaxBandName; allowance: number; usedByInterest: number; amount: number };
  /** The rest at the savings rates. */
  bands: BandSlice[];
  tax: number;
}

/** Where other income leaves off: its taxable income, the allowance it didn't use, and the savings allowance the interest used. */
function otherIncome(r: StackedIncomeTaxResult) {
  const a = r.personalAllowance;
  return {
    from: r.incomeTax.taxableIncome + (r.propertyTax?.taxableProperty ?? 0) + (r.savingsTax?.taxableSavings ?? 0) + (r.dividendTax?.taxableDividends ?? 0),
    allowanceLeft: Math.max(0, r.incomeTax.personalAllowance - (a.nonSavings + a.property + a.savings + a.dividends)),
    psaUsed: r.savingsTax?.personalSavingsAllowance.amount ?? 0,
  };
}

/** Tax on `gains` as the highest part of income, above the other income in `other` (worked out with the gains in adjusted net income). */
export function gainsSliceTax(gains: number, other: StackedIncomeTaxResult, s: IncomeTaxSettings, ss: SavingsTaxSettings): GainsSliceResult {
  if (!(gains >= 0) || !Number.isFinite(gains)) throw new Error('Gains must be zero or more');
  const o = otherIncome(other);
  const paUsed = Math.min(o.allowanceLeft, gains);
  const taxable = gains - paUsed;
  const bands = taxBands(s).map((b) => ({ ...b, rate: { basic: ss.basicRate, higher: ss.higherRate, additional: ss.additionalRate }[b.band] }));
  // the starting rate: what's left of the lowest band, where the gains sit
  const available = Math.max(0, Math.min(ss.startingRateLimit, s.basicRateLimit) - o.from);
  const starting = Math.min(taxable, available);
  // the savings allowance by the highest band any income reaches, less what the interest used
  const top = o.from + taxable;
  // over a band's start by more than half a penny (FAT-117): income that reaches a band's edge exactly, as a draw within
  // the basic rate band does, is still in the band below, whatever floating point leaves over
  const tier: TaxBandName = top > bands[2].from + EDGE ? 'additional' : top > bands[1].from + EDGE ? 'higher' : 'basic';
  const allowance = { basic: ss.allowanceBasic, higher: ss.allowanceHigher, additional: ss.allowanceAdditional }[tier];
  const nil = Math.min(Math.max(0, allowance - o.psaUsed), taxable - starting);
  const slices = sliceBands(bands, o.from + starting + nil, taxable - starting - nil);
  const startingTax = starting * ss.startingRate;
  return {
    gains, personalAllowanceUsed: paUsed, taxable, from: o.from,
    startingRate: { available, amount: starting, rate: ss.startingRate, tax: startingTax },
    personalSavingsAllowance: { tier, allowance, usedByInterest: o.psaUsed, amount: nil },
    bands: slices,
    tax: startingTax + slices.reduce((t, b) => t + b.tax, 0),
  };
}

export interface TopSlicingResult {
  /** TL: tax on the gains less the savings basic rate on them. */
  totalLiability: number;
  taxOnGains: number;
  /** The annual equivalent: each gain over its N, added up. */
  annualEquivalent: number;
  /** Tax on the annual equivalent as the highest part, with the allowance worked out on it. */
  slice: GainsSliceResult;
  /** RL: (tax on the slice − savings basic rate on it) × gains ÷ annual equivalent. */
  relievedLiability: number;
  /** The savings basic rate used for the tax treated as paid. */
  rate: number;
  /** TL − RL (if more than nil), and the most relief can be: the tax on the gains less the tax treated as paid on them. */
  worked: number;
  limit: number;
  relief: number;
}

/** Deficiency relief (s539): the income moved down from each higher rate, and the saving. */
export interface DeficiencyReliefResult {
  deficiency: number;
  parts: { what: string; amount: number; from: number; to: number; saving: number }[];
  relief: number;
}

export interface BondGainsTaxInput {
  gains: readonly BondGainForTax[];
  /** Deficiencies this year (their shares), for s539. */
  deficiency: number;
  /** The year's income tax on other income, worked out with the gains in adjusted net income, and its settings. */
  actual: { stacked: StackedIncomeTaxResult; settings: IncomeTaxSettings; property: PropertyTaxSettings; charged: number };
  /**
   * The same, for top-slicing: with `gainsInIncome` of gains in adjusted net income (the gains, then the annual
   * equivalent) and Gift Aid ignored (s535(7)).
   */
  forRelief: (gainsInIncome: number) => { stacked: StackedIncomeTaxResult; settings: IncomeTaxSettings };
  savings: SavingsTaxSettings;
  dividends: DividendTaxSettings;
  /** Other Step 6 reductions this year (FAT-98: VCT, EIS and SEIS relief), after top-slicing and deficiency relief and before the tax treated as paid. */
  otherReductions?: number;
}

export interface BondGainsTaxResult {
  gains: number;
  onshoreGains: number;
  /** The gains taxed as the highest part, at this year's bands. */
  slice: GainsSliceResult;
  topSlicing: TopSlicingResult;
  deficiency: DeficiencyReliefResult | null;
  /** Tax at the savings basic rate treated as paid on onshore gains, and how much of it could be used (it isn't repayable). */
  taxTreatedAsPaid: { rate: number; amount: number; used: number };
  /** Income tax on other income before (the actual figure) and the total after the gains, all reliefs and the tax treated as paid. */
  otherIncomeTax: number;
  totalIncomeTax: number;
  /** The liability after top-slicing and deficiency relief, before any other reduction and the tax treated as paid: what other Step 6 reliefs can reduce. */
  afterBondReliefs: number;
  /** What the gains add to the year's income tax: total − other (can be below 0 where the tax treated as paid covers tax on other income). */
  tax: number;
}

/** Top-slicing relief (ss535-537). */
export function topSlicingRelief(gains: readonly BondGainForTax[], forRelief: BondGainsTaxInput['forRelief'], ss: SavingsTaxSettings): TopSlicingResult {
  const total = gains.reduce((t, g) => t + g.gain, 0);
  const annualEquivalent = gains.reduce((t, g) => t + g.gain / Math.max(1, g.years), 0);
  const rate = ss.basicRate;
  const full = forRelief(total);
  const taxOnGains = gainsSliceTax(total, full.stacked, full.settings, ss).tax;
  const totalLiability = taxOnGains - rate * total;
  const sliced = forRelief(annualEquivalent);
  const slice = gainsSliceTax(annualEquivalent, sliced.stacked, sliced.settings, ss);
  const relievedLiability = annualEquivalent > 0 ? (slice.tax - rate * annualEquivalent) * total / annualEquivalent : 0;
  // never more than the tax on the gains less the tax treated as paid on them (agreed with the adviser, 10 Dec 2026):
  // the relief doesn't reach the tax on other income
  const limit = Math.max(0, taxOnGains - rate * gains.filter((g) => g.onshore).reduce((t, g) => t + g.gain, 0));
  const worked = Math.max(0, totalLiability - relievedLiability);
  return { totalLiability, taxOnGains, annualEquivalent, slice, relievedLiability, rate, worked, limit, relief: Math.min(worked, limit) };
}

/** Deficiency relief (s539): `deficiency` of the income at the higher rates is taxed at the lower rate beside each instead, the biggest saving first. */
export function deficiencyRelief(
  deficiency: number, r: StackedIncomeTaxResult, slice: GainsSliceResult,
  s: IncomeTaxSettings, ps: PropertyTaxSettings, ss: SavingsTaxSettings, ds: DividendTaxSettings,
): DeficiencyReliefResult {
  const higher = (bands: readonly BandSlice[] | undefined) => bands?.find((b) => b.band === 'higher')?.amount ?? 0;
  const pots = [
    { what: 'dividends', amount: higher(r.dividendTax?.bands), from: ds.upperRate, to: ds.ordinaryRate },
    { what: 'other income', amount: higher(r.incomeTax.bands), from: s.higherRate, to: s.basicRate },
    { what: 'property income', amount: higher(r.propertyTax?.bands), from: ps.higherRate, to: ps.basicRate },
    { what: 'savings', amount: higher(r.savingsTax?.bands) + higher(slice.bands), from: ss.higherRate, to: ss.basicRate },
  ].filter((p) => p.amount > 0 && p.from > p.to).sort((a, b) => (b.from - b.to) - (a.from - a.to));
  let left = deficiency;
  const parts: DeficiencyReliefResult['parts'] = [];
  for (const p of pots) {
    if (left <= 0) break;
    const amount = Math.min(left, p.amount);
    parts.push({ what: p.what, amount, from: p.from, to: p.to, saving: amount * (p.from - p.to) });
    left -= amount;
  }
  return { deficiency, parts, relief: parts.reduce((t, p) => t + p.saving, 0) };
}

/** Income tax on a year's bond gains, with top-slicing relief, deficiency relief and the onshore tax treated as paid. */
export function bondGainsTax(input: BondGainsTaxInput): BondGainsTaxResult {
  const { actual, savings: ss } = input;
  const gains = input.gains.reduce((t, g) => t + g.gain, 0);
  const onshoreGains = input.gains.filter((g) => g.onshore).reduce((t, g) => t + g.gain, 0);
  const slice = gainsSliceTax(gains, actual.stacked, actual.settings, ss);
  const topSlicing = gains > 0
    ? topSlicingRelief(input.gains, input.forRelief, ss)
    : { totalLiability: 0, taxOnGains: 0, annualEquivalent: 0, slice, relievedLiability: 0, rate: ss.basicRate, worked: 0, limit: 0, relief: 0 };
  const deficiency = input.deficiency > 0 ? deficiencyRelief(input.deficiency, actual.stacked, slice, actual.settings, actual.property, ss, input.dividends) : null;
  // Step 6 reductions, then the tax treated as paid, never below nil
  const liability = actual.charged + slice.tax;
  const afterBondReliefs = Math.max(0, liability - topSlicing.relief - (deficiency?.relief ?? 0));
  const afterReliefs = Math.max(0, afterBondReliefs - (input.otherReductions ?? 0));
  const treated = ss.basicRate * onshoreGains;
  const used = Math.min(treated, afterReliefs);
  const totalIncomeTax = afterReliefs - used;
  return {
    gains, onshoreGains, slice, topSlicing, deficiency,
    taxTreatedAsPaid: { rate: ss.basicRate, amount: treated, used },
    otherIncomeTax: actual.charged, totalIncomeTax, afterBondReliefs, tax: totalIncomeTax - actual.charged,
  };
}
