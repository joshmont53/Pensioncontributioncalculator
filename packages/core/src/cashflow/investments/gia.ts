// General investment accounts in the projection (FAT-89).
//
// Each year, in order:
//   1. sales     the scenario's sales come off at the start of the year, in
//                their order, each capped at what's left. Each takes its share
//                of the section 104 pool's cost: cost × amount ÷ value before
//                the sale (TCGA 1992 s104, s38). The gain (or loss) is the
//                proceeds less that cost, split by the owners' shares; it's
//                taxed from FAT-91. The proceeds go to the owners.
//   2. income    the yield on what's left: each owner's share is their dividend
//                income (ITTOIA 2005 s383). Reinvested, it stays in the account
//                and adds to the pool's cost, as new shares are bought with it
//                (HMRC CG57707); paid out, it leaves the account.
//   3. growth    the growth rate is a total return (the yield is part of it),
//                on what's left after the sales; then the annual charge on the
//                value after growth, as for DC pensions. Charges don't change
//                the pool's cost.
//
// On an owner's death their share passes to the other owners or the surviving
// client (as for cash accounts), and the share that passes is rebased to its
// value then: there's no capital gains tax on death, and whoever inherits it
// takes it at that value (TCGA 1992 s62).

import { escalationFactor, type RateLookup } from '../escalation.js';
import { riskReturnKey } from '../risk.js';
import type { Investment, InvestmentOwner } from '../schemas/investments.js';
import type { InvestmentSaleParams, LisaWithdrawalReason } from '../schemas/scenarioEvents.js';

export type InvestmentFacts = Pick<
  Investment, 'id' | 'name' | 'wrapper' | 'value' | 'valueAsAt' | 'growthRate' | 'annualCharge' | 'baseCost' | 'yieldRate' | 'incomeTreatment' | 'owners'
> & Partial<Pick<Investment, 'riskLevel'>>; // left out: Balanced (4)

/** A scenario's sale from an investment (an investment_sale event). */
export interface InvestmentSaleFacts {
  id: string;
  investmentId: string;
  /** The tax year of the first sale (2026 = 2026/27). */
  firstYear: number;
  sortOrder: number;
  /** `reason` (a Lifetime ISA's, FAT-97): left out, it's `other`. */
  params: Omit<InvestmentSaleParams, 'reason'> & { reason?: LisaWithdrawalReason };
}

/** The growth rate for a year (a total return): the investment's own, or its risk level's (FAT-171). */
export function investmentGrowthRate(facts: Pick<InvestmentFacts, 'growthRate' | 'riskLevel'>, year: number, rates: RateLookup): number {
  return facts.growthRate ?? rates(riskReturnKey(facts.riskLevel), year);
}

/** A sale due this year: an amount (risen since the first year as chosen), or everything. */
export type SaleDue = { saleId: string; all: true } | { saleId: string; all: false; amount: number };

/** The sales due in a year, in their order. A sale with no last year is once, in its first year. */
export function salesDue(sales: readonly InvestmentSaleFacts[], year: number, rates: RateLookup): SaleDue[] {
  return [...sales]
    .filter((s) => year >= s.firstYear && year <= (s.params.endTaxYear ?? s.firstYear))
    .sort((a, b) => a.firstYear - b.firstYear || a.sortOrder - b.sortOrder || a.id.localeCompare(b.id))
    .map((s): SaleDue => {
      if (s.params.sell === 'all') return { saleId: s.id, all: true };
      const factor = escalationFactor({ escalationType: s.params.increase, escalationRate: s.params.increaseRate }, s.firstYear, year, rates);
      return { saleId: s.id, all: false, amount: (s.params.amount ?? 0) * factor };
    });
}

export interface SaleResult {
  saleId: string;
  /** What the sale asked for (the value then, for everything). */
  requested: number;
  /** What was sold: the proceeds. */
  sold: number;
  /** The pool's cost taken by the sale. */
  cost: number;
  /** Proceeds less cost; negative for a loss. */
  gain: number;
  /** Less was sold than asked, as the account ran out. */
  capped: boolean;
}

export interface InvestmentYearResult {
  opening: number;
  /** The pool's cost at the start of the year. */
  openingCost: number;
  sales: SaleResult[];
  /** What was left after the sales: the income and growth are on this. */
  invested: number;
  /** The year's income (yield × invested), all of it. */
  income: number;
  /** Paid out of the account (income paid out to the owners who receive it). */
  paidOut: number;
  /** Kept in the account and added to the pool's cost. */
  reinvested: number;
  growth: number;
  charges: number;
  closing: number;
  closingCost: number;
}

/**
 * One year of an investment. `paidOutShare` is the part of the income that's paid out: the shares of the owners who
 * receive it, when the income is paid out (0 when it's reinvested). The rest stays in the account.
 */
export function investmentYear(
  start: { value: number; cost: number },
  due: readonly SaleDue[],
  rates: { growth: number; charge: number; yield: number },
  paidOutShare: number,
  /** Money transferred in this year that was out of the market (FAT-174): it earns no income or growth. */
  outOfMarket = 0,
): InvestmentYearResult {
  let value = start.value;
  let cost = start.cost;
  const sales: SaleResult[] = [];
  for (const d of due) {
    const requested = d.all ? value : d.amount;
    const sold = Math.max(0, Math.min(requested, value));
    // the sale's share of the pool (TCGA 1992 s42: cost × A ÷ (A + B), where A is sold and B what's left)
    const taken = value > 0 ? cost * (sold / value) : 0;
    sales.push({ saleId: d.saleId, requested, sold, cost: taken, gain: sold - taken, capped: !d.all && requested > sold + 0.005 }); // not-config: half a penny, a rounding tolerance
    value -= sold;
    cost -= taken;
  }
  const invested = value;
  const earning = Math.max(0, invested - outOfMarket);
  const income = earning * rates.yield;
  const growth = earning * rates.growth;
  const charges = (invested + growth) * rates.charge;
  // never pay out more than is there (only possible with a large fall in value)
  const paidOut = Math.min(income * paidOutShare, Math.max(0, invested + growth - charges));
  const reinvested = income - paidOut;
  return {
    opening: start.value, openingCost: start.cost, sales, invested, income, paidOut, reinvested, growth, charges,
    closing: invested + growth - charges - paidOut,
    closingCost: cost + reinvested,
  };
}

/**
 * The pool's cost after an owner's share passes on their death: that share is rebased to its value then (TCGA 1992
 * s62), the rest keeps its cost.
 */
export function rebaseOnDeath(cost: number, value: number, share: number): number {
  return cost * (1 - share) + value * share;
}

export type { InvestmentOwner };
