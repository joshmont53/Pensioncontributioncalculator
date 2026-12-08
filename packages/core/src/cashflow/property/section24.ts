// Section 24: finance costs on residential lets (FAT-80).
//
// Mortgage interest and other costs of a dwelling-related loan can't be
// deducted from a property business's profits (ITTOIA 2005 s272A). Instead
// the individual gets a tax reduction (ss274A, 274AA):
//
//   the basic rate (the property basic rate from 2027/28, Finance Act 2026
//   Sch 1 para 40) × the lowest of
//     - the relievable amount: this year's finance costs plus any brought forward,
//     - the adjusted profits: the property business's profits after losses
//       brought forward (ITA 2007 s118),
//     - adjusted total income: net income less savings and dividend income,
//       less the allowances deducted (s274AA(6)).
//
// What isn't relieved (the relievable amount less the amount relieved) is
// carried forward to the next year (s274AA(4)). The reduction can't make the
// tax negative: any excess is lost, not carried forward (HMRC: "can't be used
// to create a tax refund"); the caller caps it at the tax due.
//
// One property business per person (all their UK lets), so s274AA(3)'s
// sharing between businesses doesn't arise. Nothing is rounded.

export interface Section24Input {
  /** This year's finance costs on residential lets (the person's share), £. */
  financeCosts: number;
  /** Finance costs carried forward from earlier years, £. */
  broughtForward: number;
  /** Property business profits after losses brought forward, £. */
  adjustedProfits: number;
  /** Net income less savings and dividends, less the allowances deducted, £. */
  adjustedTotalIncome: number;
  /** The basic rate, or the property basic rate from 2027/28. */
  rate: number;
}

export interface Section24Result extends Section24Input {
  /** Finance costs plus brought forward. */
  relievable: number;
  /** The lowest of the three: what the rate is applied to. */
  relieved: number;
  /** Which of the three it was ('costs' on a tie with the others). */
  limitedBy: 'costs' | 'profits' | 'income';
  /** relieved × rate: the tax reduction before it's capped at the tax due. */
  reduction: number;
  /** relievable − relieved, to the next year. */
  carriedForward: number;
}

/** The Section 24 tax reduction for a year, and the finance costs carried forward. */
export function section24Relief(input: Section24Input): Section24Result {
  for (const [what, v] of [
    ['Finance costs', input.financeCosts], ['Finance costs brought forward', input.broughtForward], ['The rate', input.rate],
  ] as const) {
    if (!(v >= 0) || !Number.isFinite(v)) throw new Error(`${what} must be zero or more`);
  }
  if (!Number.isFinite(input.adjustedProfits) || !Number.isFinite(input.adjustedTotalIncome)) throw new Error('Profits and income must be numbers');
  const relievable = input.financeCosts + input.broughtForward;
  const profits = Math.max(0, input.adjustedProfits);
  const income = Math.max(0, input.adjustedTotalIncome);
  const relieved = Math.min(relievable, profits, income);
  const limitedBy = relieved === relievable ? 'costs' : relieved === profits ? 'profits' : 'income';
  return { ...input, relievable, relieved, limitedBy, reduction: relieved * input.rate, carriedForward: relievable - relieved };
}
