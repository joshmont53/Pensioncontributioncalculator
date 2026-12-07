// The trading allowance (ITTOIA 2005 Part 7A), for income tax and Class 4 NI.
//
// Self-employment amounts are entered as profit (expenses claimed). When "no
// expenses claimed" is ticked the amount is gross receipts, and the allowance
// is deducted instead of expenses, up to the receipts: receipts at or below
// the allowance are wholly relieved. The allowance is one per person, across
// all their trades. Partnership shares can't use it (they have no switch).

export interface TradingIncome {
  /** Profit, or gross receipts when usesTradingAllowance. */
  amount: number;
  usesTradingAllowance: boolean;
}

export interface TradingProfit {
  /** Taxable trading profit for the year, after the allowance. */
  profit: number;
  /** Allowance deducted. */
  allowanceUsed: number;
  warnings: string[];
}

export const MIXED_TRADING_ALLOWANCE_WARNING =
  'The trading allowance covers all of a person’s trades together: it can’t be used for one trade while expenses are claimed for another. The allowance has been taken off only the trades marked “no expenses claimed”.';

/** One person's taxable trading profit in a year, from their self-employment incomes (already annualised and escalated). */
export function tradingProfit(incomes: readonly TradingIncome[], allowance: number): TradingProfit {
  if (!(allowance >= 0)) throw new Error('The trading allowance can’t be negative');
  let profits = 0;
  let receipts = 0;
  for (const i of incomes) {
    if (!(i.amount >= 0)) throw new Error('Trading income can’t be negative');
    if (i.usesTradingAllowance) receipts += i.amount;
    else profits += i.amount;
  }
  const allowanceUsed = Math.min(allowance, receipts);
  const mixed = incomes.some((i) => i.usesTradingAllowance) && incomes.some((i) => !i.usesTradingAllowance);
  return { profit: profits + receipts - allowanceUsed, allowanceUsed, warnings: mixed ? [MIXED_TRADING_ALLOWANCE_WARNING] : [] };
}
