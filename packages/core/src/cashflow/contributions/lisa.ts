// Lifetime ISAs (FAT-97): what a client pays in for a tax year, the government
// bonus on it, and the charge on a withdrawal. Pure; every figure comes from the
// resolved settings. Design: docs/superpowers/specs/2026-12-10-lifetime-isa-design.md.
//
//   Paying in    personal_no_relief contributions, from the client's own net income.
//                Only while they're at least isa.lifetimeMinContributionAge (18) and
//                under isa.lifetimeMaxContributionAge (50), taking ages on 6 April as
//                the projection does; and no more than isa.lifetimeLimit (£4,000) a
//                year across all their LISA contributions, in order. What's over isn't
//                paid in (it stays in their cash), with a warning.
//   Bonus        isa.lifetimeBonusRate (25%) of what's paid in; added to the LISA, not
//                income.
//   Withdrawals  free of charge from isa.lifetimeChargeFreeAge (60), for a first home,
//                for terminal illness, or in the year of death; otherwise
//                isa.lifetimeWithdrawalCharge (25%) of the amount taken.
//
// Conditions the adviser is trusted on, not checked: a first home (costing up to
// £450,000, the account open 12 months) and opening the account before 40.

import { incomeInYear, type RateLookup } from '../escalation.js';
import { formatMoney as money } from '../money.js';
import type { YearConfig } from '../config/resolve.js';
import type { LisaWithdrawalReason } from '../schemas/scenarioEvents.js';
import { settingNumber } from '../tax/settings.js';
import type { ContributionFacts } from './pension.js';

export interface LisaSettings {
  /** isa.lifetimeLimit: the most paid in a year. */
  limit: number;
  /** isa.lifetimeBonusRate */
  bonusRate: number;
  /** isa.lifetimeWithdrawalCharge */
  chargeRate: number;
  /** isa.lifetimeMinContributionAge: the youngest age to pay in. */
  minAge: number;
  /** isa.lifetimeMaxContributionAge: no payments in from this age. */
  maxAge: number;
  /** isa.lifetimeChargeFreeAge: withdrawals free of the charge from this age. */
  chargeFreeAge: number;
}

export function lisaSettings(cfg: Pick<YearConfig, 'year' | 'values'>): LisaSettings {
  return {
    limit: settingNumber(cfg, 'isa.lifetimeLimit'),
    bonusRate: settingNumber(cfg, 'isa.lifetimeBonusRate'),
    chargeRate: settingNumber(cfg, 'isa.lifetimeWithdrawalCharge'),
    minAge: settingNumber(cfg, 'isa.lifetimeMinContributionAge'),
    maxAge: settingNumber(cfg, 'isa.lifetimeMaxContributionAge'),
    chargeFreeAge: settingNumber(cfg, 'isa.lifetimeChargeFreeAge'),
  };
}

/** One contribution's year. */
export interface LisaPayment {
  contributionId: string;
  /** The Lifetime ISA it's paid into. */
  assetId: string;
  /** What the contribution asks to pay this year. */
  requested: number;
  /** What's paid in, after the age rule and the limit. */
  paid: number;
  /** The government bonus on it. */
  bonus: number;
}

export interface LisaYear {
  payments: LisaPayment[];
  /** Paid in by the client, from their net income. */
  paid: number;
  bonus: number;
  warnings: string[];
}

/**
 * A person's Lifetime ISA payments for a year (only `personal_no_relief` contributions are counted).
 *
 * @param age the person's age on 6 April; null when their date of birth isn't known (nothing is paid in)
 */
export function lisaContributionsYear(
  contributions: readonly ContributionFacts[], year: number, base: number, rates: RateLookup, age: number | null, s: LisaSettings,
): LisaYear {
  const warnings: string[] = [];
  const asked = contributions
    .filter((c) => c.method === 'personal_no_relief' && c.assetId != null && c.employeeValue != null)
    .map((c) => ({
      c,
      requested: incomeInYear(
        { amount: c.employeeValue!, frequency: c.frequency, startTaxYear: c.startTaxYear, endTaxYear: c.endTaxYear, escalationType: c.escalationType, escalationRate: c.escalationRate, employment: null },
        year, base, rates,
      ).total,
    }))
    .filter((x) => x.requested > 0);
  if (asked.length === 0) return { payments: [], paid: 0, bonus: 0, warnings };

  const total = asked.reduce((t, x) => t + x.requested, 0);
  const canPay = age != null && age >= s.minAge && age < s.maxAge;
  if (!canPay) {
    warnings.push(age == null
      ? `Lifetime ISA payments of ${money(total)} aren’t paid in: the date of birth isn’t known, so the age can’t be checked.`
      : `Lifetime ISA payments of ${money(total)} aren’t paid in: they can only be made from age ${s.minAge} until ${s.maxAge}, and the age on 6 April is ${age}. The money stays in the cash reserve.`);
  }
  let room = canPay ? s.limit : 0;
  const payments = asked.map(({ c, requested }) => {
    const paid = Math.min(requested, room);
    room -= paid;
    return { contributionId: c.id, assetId: c.assetId!, requested, paid, bonus: paid * s.bonusRate };
  });
  const paid = payments.reduce((t, x) => t + x.paid, 0);
  if (canPay && paid < total) {
    warnings.push(`Lifetime ISA payments of ${money(total)} are more than the ${money(s.limit)} limit: ${money(total - paid)} isn’t paid in and stays in the cash reserve.`);
  }
  return { payments, paid, bonus: paid * s.bonusRate, warnings };
}

/**
 * The charge on a Lifetime ISA withdrawal: the rate × the amount, unless the owner is at least the charge-free age
 * on 6 April, the reason is a first home or terminal illness, or they die in the year. An unknown age is charged.
 */
export function lisaWithdrawalCharge(
  amount: number, w: { age: number | null; reason: LisaWithdrawalReason; dying: boolean }, s: LisaSettings,
): number {
  if (w.dying || w.reason !== 'other' || (w.age != null && w.age >= s.chargeFreeAge)) return 0;
  return amount * s.chargeRate;
}
