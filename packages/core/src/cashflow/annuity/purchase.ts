// FAT-200: buying an annuity from a DC pension. Pure; rates come from the
// resolved settings (annuity/rates.ts) unless the decision gives the quoted
// rate.
//
// At the start of the tax year it's bought (6 April, before growth):
//   1. what's used: all of the pot, an amount or a share of it; uncrystallised
//      money first (it carries tax-free cash), then crystallised (in drawdown);
//      the rest stays invested (withdrawFromPot, step 'annuity');
//   2. tax-free cash: up to the pot's rate (a quarter, or its protected rate)
//      of the uncrystallised money used, or a smaller amount, or none, within
//      what's left of the Lump Sum Allowance; paid to the member's cash;
//   3. the rest, less any charge (a fixed amount or a share of it), is the
//      purchase price; a year's annuity is the price × the rate;
//   4. it's paid as taxable pension income from that year, like an annuity in
//      payment (annuity/income.ts), rising from the next year as chosen. In
//      its first year: all of it when paid in advance; 11 monthly payments
//      when paid monthly in arrears (the 12th falls on 6 April after); none
//      when paid yearly in arrears.
// A lifetime annuity doesn't trigger the money purchase annual allowance. The
// guarantee and the joint-life pension are stored for Phase 8 (FAT-124).

import type { RateLookup } from '../escalation.js';
import { formatMoney } from '../money.js';
import type { AnnuityFrequency, AnnuityTiming, DcAnnuityParams } from '../schemas/scenarioEvents.js';
import { annuityRateFor } from './rates.js';

const MONTHS = 12; // not-config: months in a year

/** The share of a year's annuity paid in its first tax year. */
export function annuityFirstYearShare(frequency: AnnuityFrequency, timing: AnnuityTiming): number {
  if (timing === 'advance') return 1;
  return frequency === 'monthly' ? (MONTHS - 1) / MONTHS : 0;
}

/** "monthly in advance" */
export const annuityPaymentText = (frequency: AnnuityFrequency, timing: AnnuityTiming) =>
  `${frequency === 'monthly' ? 'monthly' : 'yearly'} in ${timing === 'advance' ? 'advance' : 'arrears'}`;

export interface AnnuityPrice {
  /** Used from the pot less the tax-free cash paid. */
  beforeCharge: number;
  charge: number;
  /** What buys the annuity. */
  price: number;
  rate: number;
  /** Where the rate came from. */
  rateText: string;
  /** A year's annuity at purchase. */
  annualAmount: number;
  /** Paid in its first tax year. */
  firstYearAmount: number;
}

/**
 * The annuity bought with what's left of the money used once the tax-free cash is paid: less any charge, at the
 * decision's rate or the setting for the member's age that year.
 */
export function priceAnnuity(beforeCharge: number, params: DcAnnuityParams, age: number, year: number, rates: RateLookup): AnnuityPrice {
  const charge = Math.min(beforeCharge, params.charge === 'amount' ? params.chargeAmount ?? 0 : params.charge === 'percent' ? beforeCharge * (params.chargePercent ?? 0) : 0);
  const price = beforeCharge - charge;
  const fromSettings = params.rate == null ? annuityRateFor(age, params.increase === 'none' ? 'level' : 'rising', year, rates) : null;
  const rate = params.rate ?? fromSettings!.rate;
  const rateText = fromSettings ? `from Settings: ${fromSettings.text}` : 'the quoted rate';
  const annualAmount = price * rate;
  return { beforeCharge, charge, price, rate, rateText, annualAmount, firstYearAmount: annualAmount * annuityFirstYearShare(params.frequency, params.timing) };
}

/** "£2,000 (1%)" */
export const chargeText = (p: AnnuityPrice, params: DcAnnuityParams) =>
  params.charge === 'none' || p.charge === 0 ? '' : `${formatMoney(p.charge)}${params.charge === 'percent' ? ` (${Number(((params.chargePercent ?? 0) * 100).toFixed(2))}%)` : ''}`;
