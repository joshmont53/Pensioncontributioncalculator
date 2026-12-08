// Income tax on all of a person's income together (FAT-75): non-savings,
// savings and dividends, each stacked on the one before (ITA 2007 s16), with
// the personal allowance set against them in the order the law asks for.
//
// The order (ITA 2007 s25):
// - Every year, allowances go against income in the way that gives the least
//   tax (s25(2)). Non-savings income first isn't always that: with £5,000 of
//   interest and £20,000 of dividends and nothing else, the allowance does
//   more against the dividends, as the interest then falls in the 0% starting
//   rate band.
// - From 2027/28 they must go against other income before savings and
//   dividends (s25(3A), Finance Act 2026 s6); between savings and dividends,
//   still whichever gives the least tax. The setting
//   incomeTax.allowancesAgainstOtherIncomeFirst says which rule a year has.
//
// The tax is piecewise linear in how the allowance is split, so the least tax
// is at a corner: where some part of the income meets a band edge, the
// starting rate band, the savings or dividend allowance, or the end of its
// own income. Every such split is tried and the least tax kept; a tie keeps
// the usual order (non-savings, then savings, then dividends).

import { dividendTax, type DividendTaxResult, type DividendTaxSettings } from './dividends.js';
import { incomeTax, type IncomeTaxResult, type IncomeTaxSettings } from './incomeTax.js';
import { savingsTax, type SavingsTaxResult, type SavingsTaxSettings } from './savings.js';
import type { TaxResidency } from '../schemas/common.js';

export interface StackedIncomeTaxInput {
  /** Taxable non-savings income (see incomeTax). */
  nonSavingsIncome: number;
  savingsIncome: number;
  dividendIncome: number;
  /** For the allowance taper; defaults to all three incomes together. */
  adjustedNetIncome?: number;
  taxResidency?: TaxResidency;
}

export interface StackedIncomeTaxRules {
  /** s25(3A): allowances against other income before savings and dividends (from 2027/28). */
  allowancesAgainstOtherIncomeFirst: boolean;
}

export interface StackedIncomeTaxResult {
  /** The non-savings calculation, with the allowance it was given. */
  incomeTax: IncomeTaxResult;
  /** Null when there are no savings. */
  savingsTax: SavingsTaxResult | null;
  /** Null when there are no dividends. */
  dividendTax: DividendTaxResult | null;
  /** How the personal allowance was set against the income. */
  personalAllowance: { nonSavings: number; savings: number; dividends: number };
  /** All three together. */
  tax: number;
}

/** Tolerance for comparing splits of the allowance (£). */
const EPSILON = 1e-7; // not-config: floating point tolerance, not a tax figure

function calculate(
  input: StackedIncomeTaxInput, ani: number, split: { nonSavings: number; savings: number; dividends: number },
  s: IncomeTaxSettings, ss: SavingsTaxSettings, ds: DividendTaxSettings,
): StackedIncomeTaxResult {
  const it = incomeTax({ nonSavingsIncome: input.nonSavingsIncome, adjustedNetIncome: ani, taxResidency: input.taxResidency, personalAllowanceToUse: split.nonSavings }, s);
  const st = input.savingsIncome > 0
    ? savingsTax({ savingsIncome: input.savingsIncome, nonSavings: { personalAllowanceUnused: split.savings, taxableIncome: it.taxableIncome }, taxableIncomeAbove: input.dividendIncome - split.dividends }, s, ss)
    : null;
  const dt = input.dividendIncome > 0
    ? dividendTax({ dividendIncome: input.dividendIncome, personalAllowance: split.dividends, taxableIncomeBelow: it.taxableIncome + (st?.taxableSavings ?? 0) }, s, ds)
    : null;
  return {
    incomeTax: it, savingsTax: st, dividendTax: dt,
    personalAllowance: { nonSavings: it.personalAllowanceUsed, savings: st?.personalAllowanceUsed ?? 0, dividends: dt?.personalAllowanceUsed ?? 0 },
    tax: it.tax + (st?.tax ?? 0) + (dt?.tax ?? 0),
  };
}

/** Income tax on non-savings, savings and dividend income, with the allowance set against them as the law asks. */
export function stackedIncomeTax(
  input: StackedIncomeTaxInput, s: IncomeTaxSettings, ss: SavingsTaxSettings, ds: DividendTaxSettings, rules: StackedIncomeTaxRules,
): StackedIncomeTaxResult {
  const N = input.nonSavingsIncome;
  const S = input.savingsIncome;
  const D = input.dividendIncome;
  for (const [what, v] of [['Non-savings income', N], ['Savings income', S], ['Dividend income', D]] as const) {
    if (!(v >= 0) || !Number.isFinite(v)) throw new Error(`${what} must be zero or more`);
  }
  const ani = input.adjustedNetIncome ?? N + S + D;

  // the usual order: non-savings, then savings, then dividends
  const allowance = incomeTax({ nonSavingsIncome: N, adjustedNetIncome: ani }, s).personalAllowance;
  const P = Math.min(allowance, N + S + D);
  const usualN = Math.min(P, N);
  const usualS = Math.min(P - usualN, S);
  // what's left, never more than the dividends or below 0: in floating point (N + S) − N − S can be a crumb, not 0
  const usualD = Math.min(D, Math.max(0, P - usualN - usualS));
  let best = calculate(input, ani, { nonSavings: usualN, savings: usualS, dividends: usualD }, s, ss, ds);

  // without dividends the usual order always gives the least tax (savings rates are never below the main rates'), so only search with them
  if (D <= 0 || P <= 0) return best;
  // s25(3A): the allowance covers other income first, then is split between savings and dividends
  const fixedN = rules.allowancesAgainstOtherIncomeFirst ? usualN : null;

  // the edges where the tax changes rate, in taxable income and in amounts
  const srl = Math.min(ss.startingRateLimit, s.basicRateLimit);
  const higherTo = Math.max(s.basicRateLimit, s.additionalRateThreshold);
  const psa = [ss.allowanceBasic, ss.allowanceHigher, ss.allowanceAdditional];
  const edges = [0, srl, s.basicRateLimit, higherTo, ...psa.map((a) => srl + a)];
  const positions = [...edges, ...[s.basicRateLimit, higherTo].flatMap((e) => [e - ds.allowance, ...psa.map((a) => e - a)])];
  const amounts = [0, ds.allowance, ...psa];

  // candidate splits, as (aS, aD) with aN = P − aS − aD; lines where a part meets an edge:
  //   aS = a:      aS ∈ {0, S}, S' = S − aS ∈ amounts
  //   aD = b:      aD ∈ {0, D}, D' = D − aD ∈ amounts, N' + S' = N + S − P + aD ∈ positions
  //   aS + aD = c: aN = P − c ∈ {0, N}, N' = N − P + c ∈ positions
  const aS = [0, S, ...amounts.map((k) => S - k)];
  const aD = [0, D, ...amounts.map((k) => D - k), ...positions.map((k) => k - N - S + P)];
  const sums = fixedN != null ? [P - fixedN] : [P, P - N, ...positions.map((k) => k - N + P)];
  const points: [number, number][] = [];
  for (const c of sums) {
    for (const a of aS) points.push([a, c - a]);
    for (const b of aD) points.push([c - b, b]);
  }
  if (fixedN == null) for (const a of aS) for (const b of aD) points.push([a, b]);

  const seen = new Set<string>();
  for (const [x, y] of points) {
    const n = P - x - y;
    if (x < -EPSILON || y < -EPSILON || n < -EPSILON || x > S + EPSILON || y > D + EPSILON || n > N + EPSILON) continue;
    if (fixedN != null && Math.abs(n - fixedN) > EPSILON) continue;
    const split = { savings: Math.min(S, Math.max(0, x)), dividends: Math.min(D, Math.max(0, y)), nonSavings: 0 };
    split.nonSavings = Math.min(N, Math.max(0, P - split.savings - split.dividends));
    const key = `${split.nonSavings.toFixed(6)}|${split.savings.toFixed(6)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const r = calculate(input, ani, split, s, ss, ds);
    // the allowance is deducted in full where there's income for it (s23 Step 3): a split that leaves some unused isn't one
    const used = r.personalAllowance.nonSavings + r.personalAllowance.savings + r.personalAllowance.dividends;
    if (Math.abs(used - P) > EPSILON) continue;
    if (r.tax < best.tax - EPSILON) best = r;
  }
  return best;
}
