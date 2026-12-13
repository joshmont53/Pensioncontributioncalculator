// Payments into ISAs, general investment accounts and cash accounts, and bond top-ups (FAT-103). Pure. Plan:
// docs/superpowers/plans/2026-12-12-contributions-allowances.md (rulings 6 to 10).
//
//   When          a payment into an account is made at the end of the tax year (it doesn't grow that year); a bond
//                 top-up on 6 April, as a new premium.
//   How much      the amount at its frequency, rising as chosen, from the first tax year to the last (a one-off: the
//                 first year only). A joint account's owners each pay their share.
//   Paid from     cash, each year (even if that draws on the cash reserve), or only from surplus income: the lesser of
//                 the amount and what's left of the payer's surplus, in the order the payments were entered.
//   ISA allowance payments into ISAs and cash ISAs share isa.annualLimit with Lifetime ISA payments and Bed and ISA
//                 (which come first); under 65, a cash ISA also has isa.cashLimitUnder65. What's over stays in cash.

import { incomeInYear, type RateLookup } from '../escalation.js';
import { formatMoney as money } from '../money.js';
import type { AccountPaymentParams, BondTopUpParams, PaidFrom } from '../schemas/scenarioEvents.js';

/** The age from which the cash ISA limit no longer applies: it's in the setting's name, isa.cashLimitUnder65. */
export const CASH_ISA_LIMIT_AGE = 65; // not-config(not a tax figure): the age is part of the setting's name (isa.cashLimitUnder65)

export interface AccountPaymentFacts {
  id: string;
  /** The account paid into (an investment's or cash account's id). */
  targetId: string;
  /** Who pays: null for a joint account (its owners, by their shares). */
  personId: string | null;
  firstYear: number;
  sortOrder: number;
  params: AccountPaymentParams;
}

export interface BondTopUpFacts {
  id: string;
  bondId: string;
  firstYear: number;
  sortOrder: number;
  params: BondTopUpParams;
}

/** What a payment into an account asks to pay in a year, before any limits (all owners together). */
export function accountPaymentDue(p: Pick<AccountPaymentFacts, 'firstYear' | 'params'>, year: number, base: number, rates: RateLookup): number {
  const x = p.params;
  return incomeInYear({
    amount: x.amount, frequency: x.frequency, startTaxYear: p.firstYear, endTaxYear: x.frequency === 'one_off' ? p.firstYear : x.endTaxYear,
    escalationType: x.increase, escalationRate: x.increaseRate,
  }, year, base, rates).total;
}

/** The premium a bond top-up pays in a year (no increase: the premium entered, each year to the last). */
export function bondTopUpDue(t: Pick<BondTopUpFacts, 'firstYear' | 'params'>, year: number): number {
  const last = t.params.frequency === 'one_off' ? t.firstYear : (t.params.endTaxYear ?? Infinity);
  return year >= t.firstYear && year <= last ? t.params.premium : 0;
}

export type PaymentTargetKind = 'isa' | 'cash_isa' | 'gia' | 'cash';

/** One person's part of a payment this year. */
export interface PaymentClaim {
  paymentId: string;
  targetId: string;
  targetLabel: string;
  kind: PaymentTargetKind;
  paidFrom: PaidFrom;
  /** This person's part of what the payment asks for. */
  requested: number;
}

export interface PaymentPaid extends PaymentClaim {
  paid: number;
  /** Why less than asked was paid in. */
  limitedBy: 'surplus' | 'isa_allowance' | 'cash_isa_limit' | null;
}

export interface PaymentAllocation {
  payments: PaymentPaid[];
  /** Paid in, all accounts. */
  total: number;
  /** Paid into ISAs and cash ISAs (uses the ISA allowance). */
  isa: number;
  warnings: string[];
}

/**
 * A person's payments into accounts this year, in order.
 *
 * @param surplus what's left of their income after everything else this year (negative: a shortfall)
 * @param isaRoom the ISA allowance left after Lifetime ISA payments and Bed and ISA
 * @param cashIsaRoom the cash ISA limit left (null when it doesn't apply, from 65)
 */
export function allocatePayments(claims: readonly PaymentClaim[], surplus: number, isaRoom: number, cashIsaRoom: number | null): PaymentAllocation {
  let left = surplus;
  let room = Math.max(0, isaRoom);
  let cashRoom = cashIsaRoom == null ? Infinity : Math.max(0, cashIsaRoom);
  const warnings: string[] = [];
  const payments = claims.map((c): PaymentPaid => {
    let paid = c.requested;
    let limitedBy: PaymentPaid['limitedBy'] = null;
    if (c.paidFrom === 'surplus' && paid > Math.max(0, left)) { paid = Math.max(0, left); limitedBy = 'surplus'; }
    if (c.kind === 'isa' || c.kind === 'cash_isa') {
      if (paid > room) { paid = room; limitedBy = 'isa_allowance'; }
      if (c.kind === 'cash_isa' && paid > cashRoom) { paid = cashRoom; limitedBy = 'cash_isa_limit'; }
      room -= paid;
      if (c.kind === 'cash_isa') cashRoom -= paid;
    }
    left -= paid;
    if (limitedBy === 'isa_allowance') warnings.push(`${money(c.requested - paid)} of the payment into ${c.targetLabel} is over the ISA allowance left, so it stays in cash.`);
    if (limitedBy === 'cash_isa_limit') warnings.push(`${money(c.requested - paid)} of the payment into ${c.targetLabel} is over the cash ISA limit left, so it stays in cash.`);
    return { ...c, paid, limitedBy };
  });
  return {
    payments,
    total: payments.reduce((t, p) => t + p.paid, 0),
    isa: payments.filter((p) => p.kind === 'isa' || p.kind === 'cash_isa').reduce((t, p) => t + p.paid, 0),
    warnings,
  };
}
