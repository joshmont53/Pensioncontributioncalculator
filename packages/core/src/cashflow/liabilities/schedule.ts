// FAT-101: how a mortgage, loan or credit card is paid down. Worked out month by month and summed per tax year
// (April to March), so a year's interest and capital match a lender's monthly schedule. Design and rulings:
// docs/superpowers/plans/2026-12-12-liabilities.md.
//
// A month's interest is the balance (less any offset savings) times the yearly rate / 12. A repayment mortgage's
// payment is the level payment that clears the repayment part by the term end, recomputed when the rate changes;
// the interest-only part is paid as interest and repaid at the term end. A loan pays its monthly payment until it's
// cleared, and anything left at its end in one sum. Lump sums (pay off, overpay, the property sold) come at the start
// of a tax year, with the early repayment charge inside a fixed period.

import type { Liability } from '../schemas/liabilities.js';

const MONTHS = 12; // not-config: months in a year
const APRIL = 3; // not-config(not a tax figure): the tax year starts in April (0 = January)
const PENNY = 0.005; // not-config: rounding tolerance, half a penny

export type LiabilityFacts = Pick<Liability,
  'id' | 'category' | 'name' | 'balance' | 'interestRate' | 'repaymentType' | 'interestOnlyPart' | 'termEnd' | 'fixedUntil'
  | 'reversion' | 'reversionMargin' | 'reversionRate' | 'monthlyPayment' | 'overpayYearly' | 'ercRate' | 'clearedMonthly'>;

/** A liability as the projection reads it: the schedule's facts, its borrowers, the property it's on and its offset account. */
export type LiabilityInput = LiabilityFacts & Pick<Liability, 'owners' | 'securedOnAssetId' | 'offsetAssetId' | 'balanceAsAt'>;

/** Where a liability has got to: carried from one tax year to the next. */
export interface LiabilityState {
  balance: number;
  /** The part paid as interest only and repaid at the term end (interest only: all of it; part and part: that part). */
  interestOnly: number;
  /** The monthly payment in use, interest included; null until worked out. */
  payment: number | null;
  /** The rate the payment was worked out at. */
  paymentRate: number | null;
  /** A remortgage's rate (FAT-101 scenario change): from then on, in place of the fixed rate and what follows it. */
  remortgageRate: number | null;
  /** Paid off (or never projected): nothing more happens. */
  closed: boolean;
}

/** What happens to a liability at the start of a tax year, before its monthly payments. */
export type LiabilityLumpSum =
  | { kind: 'pay_off'; reason: 'change' | 'sale' }
  | { kind: 'overpay'; amount: number };

export interface LiabilityYearInput {
  year: number;
  /** The base rate setting this year (economic.baseRate). */
  baseRate: number;
  /** The offset account's balance on 6 April; 0 if none. */
  offset?: number;
  lumpSum?: LiabilityLumpSum;
  /** Remortgaged at this rate from the start of the year. */
  remortgageRate?: number;
}

export interface LiabilityYearDetail {
  opening: number;
  interest: number;
  /** The monthly payments (interest and capital). */
  regular: number;
  /** "Overpay a year". */
  overpaid: number;
  /** A payoff or overpayment at the start of the year, or the balance repaid when the property is sold. */
  lumpSum: number;
  /** The balance repaid at the term end (interest only, part and part) or what's left at a loan's end. */
  finalPayment: number;
  /** The early repayment charge on a lump sum or remortgage inside the fixed period: a cost, not off the debt. */
  earlyRepaymentCharge: number;
  closing: number;
  /** The yearly rates used this year, in order (more than one when it changes). */
  rates: number[];
  /** The monthly payment at the end of the year (or when it was cleared). */
  payment: number;
  /** Why it was cleared this year, if it was. */
  cleared?: 'term' | 'payments' | 'change' | 'sale';
  /** The payment was less than the interest: the debt grew. */
  growing?: boolean;
}

/** A date's month as a count of months (year × 12 + month, January = 0). */
export const monthNumber = (iso: string): number => Number(iso.slice(0, 4)) * MONTHS + Number(iso.slice(5, 7)) - 1; // not-config(not a tax figure): the year and month in YYYY-MM-DD
/** The first month (April) of a tax year. */
const firstMonth = (taxYear: number) => taxYear * MONTHS + APRIL;

/** The level monthly payment that clears `balance` in `months` at `monthlyRate`. */
export function levelPayment(balance: number, monthlyRate: number, months: number): number {
  if (balance <= 0) return 0;
  if (months <= 1) return balance * (1 + monthlyRate);
  if (monthlyRate === 0) return balance / months;
  return (balance * monthlyRate) / (1 - (1 + monthlyRate) ** -months);
}

/** A liability's state on 6 April of the first year: its balance is taken as the balance then. */
export function startLiability(f: LiabilityFacts): LiabilityState {
  const projected = !f.clearedMonthly && f.balance > 0;
  const io = f.category !== 'mortgage' ? 0
    : f.repaymentType === 'interest_only' ? f.balance
      : f.repaymentType === 'part_and_part' ? Math.min(f.interestOnlyPart ?? 0, f.balance) : 0;
  return { balance: projected ? f.balance : 0, interestOnly: projected ? io : 0, payment: null, paymentRate: null, remortgageRate: null, closed: !projected };
}

/** The yearly rate in a month: the rate now, to the month before "Fixed until"; then the base rate plus the margin, or the set rate. */
export function rateInMonth(f: LiabilityFacts, state: Pick<LiabilityState, 'remortgageRate'>, month: number, baseRate: number): number {
  if (state.remortgageRate != null) return state.remortgageRate;
  if (f.category !== 'mortgage' || !f.fixedUntil || month < monthNumber(f.fixedUntil)) return f.interestRate;
  if (f.reversion === 'base') return Math.max(0, baseRate + (f.reversionMargin ?? 0));
  if (f.reversion === 'set') return f.reversionRate ?? f.interestRate;
  return f.interestRate;
}

/** Inside the fixed period at the start of a tax year: lump sums and a remortgage then carry the early repayment charge. */
const insideFix = (f: LiabilityFacts, month: number) => f.category === 'mortgage' && !!f.fixedUntil && month < monthNumber(f.fixedUntil);

/**
 * One tax year of a liability: lump sums at the start, then twelve monthly payments. Changes `state` for the next year.
 */
export function liabilityYear(f: LiabilityFacts, state: LiabilityState, input: LiabilityYearInput): LiabilityYearDetail {
  const opening = state.balance;
  const d: LiabilityYearDetail = { opening, interest: 0, regular: 0, overpaid: 0, lumpSum: 0, finalPayment: 0, earlyRepaymentCharge: 0, closing: opening, rates: [], payment: state.payment ?? 0 };
  if (state.closed) return d;
  const start = firstMonth(input.year);
  const erc = insideFix(f, start) ? (f.ercRate ?? 0) : 0;

  // the start of the year: a remortgage, then any lump sum
  if (input.remortgageRate != null) {
    if (erc > 0) d.earlyRepaymentCharge += state.balance * erc;
    state.remortgageRate = input.remortgageRate;
    state.payment = null;
  }
  if (input.lumpSum) {
    const amount = input.lumpSum.kind === 'pay_off' ? state.balance : Math.min(input.lumpSum.amount, state.balance);
    d.lumpSum = amount;
    // a sale or remortgage pays the charge already, once
    if (erc > 0 && input.remortgageRate == null) d.earlyRepaymentCharge += amount * erc;
    reduce(state, amount);
    if (state.balance <= PENNY) {
      close(state, d, input.lumpSum.kind === 'pay_off' ? input.lumpSum.reason : 'payments');
      return d;
    }
  }

  const term = f.termEnd ? monthNumber(f.termEnd) : null;
  const overpay = (f.overpayYearly ?? 0) / MONTHS;
  for (let i = 0; i < MONTHS && !state.closed; i++) {
    const month = start + i;
    const rate = rateInMonth(f, state, month, input.baseRate);
    if (d.rates[d.rates.length - 1] !== rate) d.rates.push(rate);
    const r = rate / MONTHS;
    // the term ended before this month (a mortgage past its term, a loan past its end): repaid now
    if (term != null && month > term) {
      d.finalPayment += state.balance;
      close(state, d, 'term');
      break;
    }
    // the payment: a mortgage's worked out from the rate and the months left (or the one entered, until the rate first
    // changes); a loan's as entered
    if (f.category === 'mortgage') {
      if (state.payment == null || state.paymentRate !== rate) {
        const entered = state.paymentRate == null && f.monthlyPayment != null;
        const left = term != null ? term - month + 1 : 1;
        state.payment = entered ? f.monthlyPayment! : state.interestOnly * r + levelPayment(state.balance - state.interestOnly, r, left);
        state.paymentRate = rate;
      }
    } else {
      state.payment = f.monthlyPayment ?? 0;
      state.paymentRate = rate;
    }
    const interest = Math.max(0, state.balance - (input.offset ?? 0)) * r;
    const paid = Math.min(state.payment, state.balance + interest);
    if (paid < interest - PENNY) d.growing = true;
    d.interest += interest;
    d.regular += paid;
    state.balance += interest - paid;
    if (paid > interest) state.interestOnly = Math.min(state.interestOnly, state.balance);
    // the yearly overpayment, a twelfth a month, off the repayment part first
    if (overpay > 0 && state.balance > PENNY) {
      const extra = Math.min(overpay, state.balance);
      d.overpaid += extra;
      reduce(state, extra);
    }
    if (term != null && month === term && state.balance > PENNY) {
      d.finalPayment += state.balance;
      close(state, d, 'term');
    } else if (state.balance <= PENNY) {
      close(state, d, term != null && month === term ? 'term' : 'payments');
    }
  }
  d.closing = state.balance;
  d.payment = state.payment ?? 0;
  return d;
}

/** Off the repayment part first, then the interest-only part. */
function reduce(state: LiabilityState, amount: number) {
  state.balance -= amount;
  state.interestOnly = Math.min(state.interestOnly, Math.max(0, state.balance));
}

function close(state: LiabilityState, d: LiabilityYearDetail, why: NonNullable<LiabilityYearDetail['cleared']>) {
  state.balance = 0;
  state.interestOnly = 0;
  state.closed = true;
  d.closing = 0;
  d.cleared = why;
}

/** Everything paid towards the debt in the year: the monthly payments, overpayments, lump sums and final payment. */
export const liabilityRepayments = (d: LiabilityYearDetail): number => d.regular + d.overpaid + d.lumpSum + d.finalPayment;

/** The monthly payment in the first month, for the Liabilities page ("£1,160 a month"); null if it isn't projected. */
export function firstMonthlyPayment(f: LiabilityFacts, firstTaxYear: number, baseRate: number): number | null {
  const state = startLiability(f);
  if (state.closed) return null;
  if (f.category !== 'mortgage' || f.monthlyPayment != null) return f.monthlyPayment;
  const start = firstMonth(firstTaxYear);
  const r = rateInMonth(f, state, start, baseRate) / MONTHS;
  const term = f.termEnd ? monthNumber(f.termEnd) : start;
  return state.interestOnly * r + levelPayment(state.balance - state.interestOnly, r, Math.max(1, term - start + 1));
}
