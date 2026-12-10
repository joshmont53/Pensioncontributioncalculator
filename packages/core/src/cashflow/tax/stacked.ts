// Income tax on all of a person's income together (FAT-75): non-savings,
// property (FAT-79), savings and dividends, each stacked on the one before
// (ITA 2007 ss16, 16A), with the personal allowance set against them in the
// order the law asks for.
//
// The order (ITA 2007 s25):
// - Every year, allowances go against income in the way that gives the least
//   tax (s25(2)). Non-savings income first isn't always that: with £5,000 of
//   interest and £20,000 of dividends and nothing else, the allowance does
//   more against the dividends, as the interest then falls in the 0% starting
//   rate band.
// - From 2027/28 they must go against other income before property, savings
//   and dividends (s25(3A), Finance Act 2026 s6); between those three, still
//   whichever gives the least tax. The setting
//   incomeTax.allowancesAgainstOtherIncomeFirst says which rule a year has.
// - What isn't set against savings or dividends goes against other income
//   first, then property income. Before 2027/28 property income is charged at
//   the main rates, so it makes no difference which of the two it goes
//   against; from 2027/28 s25(3A) requires that order.
//
// The tax is piecewise linear in how the allowance is split, so the least tax
// is at a corner: where some part of the income meets a band edge, the
// starting rate band, the savings or dividend allowance, or the end of its
// own income. Every such split is tried and the least tax kept; a tie keeps
// the usual order (non-savings, then savings, then dividends).

import { dividendTax, type DividendTaxResult, type DividendTaxSettings } from './dividends.js';
import { incomeTax, type IncomeTaxResult, type IncomeTaxSettings } from './incomeTax.js';
import { mainRatesAsPropertyRates, propertyTax, type PropertyTaxResult, type PropertyTaxSettings } from './property.js';
import { savingsTax, type SavingsTaxResult, type SavingsTaxSettings } from './savings.js';
import type { TaxResidency } from '../schemas/common.js';

export interface StackedIncomeTaxInput {
  /** Taxable non-savings income other than property income (see incomeTax). */
  nonSavingsIncome: number;
  /** Taxable property income (FAT-79): after reliefs and losses. Defaults to none. */
  propertyIncome?: number;
  savingsIncome: number;
  dividendIncome: number;
  /** For the allowance taper; defaults to all three incomes together. */
  adjustedNetIncome?: number;
  /**
   * Taxable income above all of these: bond gains, the highest part (FAT-95). Not taxed here (see tax/bonds.ts), but it
   * decides which personal savings allowance the interest gets.
   */
  incomeAbove?: number;
  taxResidency?: TaxResidency;
}

export interface StackedIncomeTaxRules {
  /** s25(3A): allowances against other income before savings and dividends (from 2027/28). */
  allowancesAgainstOtherIncomeFirst: boolean;
}

export interface StackedIncomeTaxResult {
  /** The non-savings calculation (other than property income), with the allowance it was given. */
  incomeTax: IncomeTaxResult;
  /** Null when there is no property income. */
  propertyTax: PropertyTaxResult | null;
  /** Null when there are no savings. */
  savingsTax: SavingsTaxResult | null;
  /** Null when there are no dividends. */
  dividendTax: DividendTaxResult | null;
  /** How the personal allowance was set against the income. */
  personalAllowance: AllowanceSplit;
  /** All of them together. */
  tax: number;
}

/** How the personal allowance is set against each part of income. */
export interface AllowanceSplit { nonSavings: number; property: number; savings: number; dividends: number }

/** Tolerance for comparing splits of the allowance (£). */
const EPSILON = 1e-7; // not-config: floating point tolerance, not a tax figure

function calculate(
  input: StackedIncomeTaxInput, ani: number, split: AllowanceSplit,
  s: IncomeTaxSettings, ss: SavingsTaxSettings, ds: DividendTaxSettings, ps: PropertyTaxSettings,
): StackedIncomeTaxResult {
  const R = input.propertyIncome ?? 0;
  const it = incomeTax({ nonSavingsIncome: input.nonSavingsIncome, adjustedNetIncome: ani, taxResidency: input.taxResidency, personalAllowanceToUse: split.nonSavings }, s);
  const pt = R > 0 ? propertyTax({ propertyIncome: R, personalAllowance: split.property, taxableIncomeBelow: it.taxableIncome }, s, ps) : null;
  const nonSavingsTaxable = it.taxableIncome + (pt?.taxableProperty ?? 0);
  const st = input.savingsIncome > 0
    ? savingsTax({ savingsIncome: input.savingsIncome, nonSavings: { personalAllowanceUnused: split.savings, taxableIncome: nonSavingsTaxable }, taxableIncomeAbove: input.dividendIncome - split.dividends + (input.incomeAbove ?? 0) }, s, ss)
    : null;
  const dt = input.dividendIncome > 0
    ? dividendTax({ dividendIncome: input.dividendIncome, personalAllowance: split.dividends, taxableIncomeBelow: nonSavingsTaxable + (st?.taxableSavings ?? 0) }, s, ds)
    : null;
  return {
    incomeTax: it, propertyTax: pt, savingsTax: st, dividendTax: dt,
    personalAllowance: {
      nonSavings: it.personalAllowanceUsed, property: pt?.personalAllowanceUsed ?? 0, savings: st?.personalAllowanceUsed ?? 0, dividends: dt?.personalAllowanceUsed ?? 0,
    },
    tax: it.tax + (pt?.tax ?? 0) + (st?.tax ?? 0) + (dt?.tax ?? 0),
  };
}

/**
 * Income tax on non-savings, property, savings and dividend income, with the
 * allowance set against them as the law asks. `ps` is the year's property
 * rates; without it property income is taxed at the main rates.
 */
export function stackedIncomeTax(
  input: StackedIncomeTaxInput, s: IncomeTaxSettings, ss: SavingsTaxSettings, ds: DividendTaxSettings, rules: StackedIncomeTaxRules,
  ps: PropertyTaxSettings = mainRatesAsPropertyRates(s),
): StackedIncomeTaxResult {
  const N = input.nonSavingsIncome;
  const R = input.propertyIncome ?? 0;
  const S = input.savingsIncome;
  const D = input.dividendIncome;
  for (const [what, v] of [['Non-savings income', N], ['Property income', R], ['Savings income', S], ['Dividend income', D]] as const) {
    if (!(v >= 0) || !Number.isFinite(v)) throw new Error(`${what} must be zero or more`);
  }
  // other income and property income: the allowance not set against savings or dividends goes against other income first
  const NR = N + R;
  const ani = input.adjustedNetIncome ?? NR + S + D;
  // the usual order: other income, property, then savings, then dividends
  const allowance = incomeTax({ nonSavingsIncome: N, adjustedNetIncome: ani }, s).personalAllowance;
  const P = Math.min(allowance, NR + S + D);
  /** The split, given what is set against savings (x) and dividends (y): the rest against other income, then property income. */
  const splitFor = (x: number, y: number): AllowanceSplit => {
    const savings = Math.min(S, Math.max(0, x));
    const dividends = Math.min(D, Math.max(0, y));
    const rest = Math.max(0, P - savings - dividends);
    const nonSavings = Math.min(N, rest);
    return { nonSavings, property: Math.min(R, Math.max(0, rest - nonSavings)), savings, dividends };
  };

  const usualNR = Math.min(P, NR);
  const usualS = Math.min(P - usualNR, S);
  // what's left, never more than the dividends or below 0: in floating point (N + S) − N − S can be a crumb, not 0
  let best = calculate(input, ani, splitFor(usualS, P - usualNR - usualS), s, ss, ds, ps);

  // without dividends the usual order always gives the least tax (savings rates are never below the main or property rates'), so only search with them
  if (D <= 0 || P <= 0) return best;
  // s25(3A): the allowance covers other income first (property, savings and dividends share what's left)
  const leastNR = rules.allowancesAgainstOtherIncomeFirst ? Math.min(P, N) : 0;

  // the edges where the tax changes rate, in taxable income and in amounts
  const srl = Math.min(ss.startingRateLimit, s.basicRateLimit);
  const higherTo = Math.max(s.basicRateLimit, s.additionalRateThreshold);
  const psa = [ss.allowanceBasic, ss.allowanceHigher, ss.allowanceAdditional];
  const edges = [0, srl, s.basicRateLimit, higherTo, ...psa.map((a) => srl + a)];
  const positions = [...edges, ...[s.basicRateLimit, higherTo].flatMap((e) => [e - ds.allowance, ...psa.map((a) => e - a)])];
  const amounts = [0, ds.allowance, ...psa];

  // candidate splits, as (aS, aD) with aNR = P − aS − aD against other and property income; lines where a part meets an edge:
  //   aS = a:      aS ∈ {0, S}, S' = S − aS ∈ amounts
  //   aD = b:      aD ∈ {0, D}, D' = D − aD ∈ amounts, NR' + S' = NR + S − P + aD ∈ positions
  //   aS + aD = c: aNR = P − c ∈ {0, N, NR}, NR' = NR − P + c ∈ positions, or other income's own top N − aNR ∈ positions
  //                (where it meets a band edge, the band's rate changes from the main rate to the property rate)
  const aS = [0, S, ...amounts.map((k) => S - k)];
  const aD = [0, D, ...amounts.map((k) => D - k), ...positions.map((k) => k - NR - S + P)];
  // with the allowance fixed against other income and no property income, savings and dividends share a fixed amount: one line
  const fixedLine = rules.allowancesAgainstOtherIncomeFirst && R <= 0;
  const sums = fixedLine ? [P - leastNR] : [P, P - N, P - NR, ...positions.map((k) => k - NR + P), ...(R > 0 ? positions.map((k) => k - N + P) : [])];
  const points: [number, number][] = [];
  for (const c of sums) {
    for (const a of aS) points.push([a, c - a]);
    for (const b of aD) points.push([c - b, b]);
  }
  if (!fixedLine) for (const a of aS) for (const b of aD) points.push([a, b]);

  const seen = new Set<string>();
  for (const [x, y] of points) {
    const nr = P - x - y;
    if (x < -EPSILON || y < -EPSILON || nr < -EPSILON || x > S + EPSILON || y > D + EPSILON || nr > NR + EPSILON) continue;
    if (nr < leastNR - EPSILON) continue;
    const split = splitFor(x, y);
    const key = `${split.nonSavings.toFixed(6)}|${split.property.toFixed(6)}|${split.savings.toFixed(6)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const r = calculate(input, ani, split, s, ss, ds, ps);
    // the allowance is deducted in full where there's income for it (s23 Step 3): a split that leaves some unused isn't one
    const a = r.personalAllowance;
    if (Math.abs(a.nonSavings + a.property + a.savings + a.dividends - P) > EPSILON) continue;
    if (r.tax < best.tax - EPSILON) best = r;
  }
  return best;
}
