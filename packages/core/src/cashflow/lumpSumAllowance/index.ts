// Each person's Lump Sum Allowance (LSA) and Lump Sum and Death Benefit
// Allowance (LSDBA) (FAT-69). Pure.
//
// A tax-free lump sum (tax-free cash on crystallising, the tax-free part of an
// UFPLS, a defined benefit pension's tax-free cash) uses up the same amount of
// both allowances, so the most tax-free cash still available is the lower of
// what's left of each. A person starts with what they used before the model
// (from their profile), and their pensions use it up in date order.
//
// The allowances are the standard ones (settings, for the year), unless the
// person has a protection: fixed protection sets them; individual protection
// works them out from the protected amount; primary, enhanced and other
// protections take them from the certificate. A protection only ever raises
// them (PTM176100), so the higher of the protected and standard one is used.

import type { YearConfig } from '../config/resolve.js';

/** A year's resolved settings (only the values are read). */
type YearSettings = Pick<YearConfig, 'year' | 'values'>;
import { formatMoney } from '../money.js';
import type { CasePersonProfile, PensionProtection } from '../schemas/profiles.js';
import { settingNumber } from '../tax/settings.js';
import {
  FIXED_PROTECTION_ALLOWANCES, INDIVIDUAL_PROTECTION_CAPS, IP_LSA_FRACTION, UFPLS_BARRED_PROTECTIONS, UFPLS_PROTECTED_LUMP_SUM_LIMIT,
} from './rules.js';

export type AllowanceFacts = Pick<CasePersonProfile, 'lsaUsed' | 'lsdbaUsed' | 'pensionProtection' | 'protectedAmount' | 'protectedLsa' | 'protectedLsdba'>;

export const NO_ALLOWANCE_FACTS: AllowanceFacts = {
  lsaUsed: 0, lsdbaUsed: 0, pensionProtection: 'none', protectedAmount: null, protectedLsa: null, protectedLsdba: null,
};

export const PROTECTION_NAMES: Record<PensionProtection, string> = {
  none: 'no protection',
  fp2012: 'fixed protection 2012',
  fp2014: 'fixed protection 2014',
  fp2016: 'fixed protection 2016',
  ip2014: 'individual protection 2014',
  ip2016: 'individual protection 2016',
  primary: 'primary protection',
  enhanced: 'enhanced protection',
  other: 'a protection',
};

export interface Allowances {
  lsa: number;
  lsdba: number;
  /** How they were worked out, for the audit trail. */
  basis: string;
}

/** The standard allowances for a year (settings). */
export function standardAllowances(cfg: YearSettings): { lsa: number; lsdba: number } {
  return { lsa: settingNumber(cfg, 'pensions.lumpSumAllowance'), lsdba: settingNumber(cfg, 'pensions.lumpSumDeathBenefitAllowance') };
}

/** A person's allowances for a year, given their protection and the year's standard allowances. */
export function personalAllowances(f: AllowanceFacts, standard: { lsa: number; lsdba: number }): Allowances {
  const std = `the standard allowances (${formatMoney(standard.lsa)} and ${formatMoney(standard.lsdba)})`;
  let lsa: number;
  let lsdba: number;
  let how: string;
  switch (f.pensionProtection) {
    case 'none':
      return { ...standard, basis: std };
    case 'fp2012':
    case 'fp2014':
    case 'fp2016':
      ({ lsa, lsdba } = FIXED_PROTECTION_ALLOWANCES[f.pensionProtection]);
      how = `${formatMoney(lsa)} and ${formatMoney(lsdba)} with ${PROTECTION_NAMES[f.pensionProtection]}`;
      break;
    case 'ip2014':
    case 'ip2016': {
      const cap = INDIVIDUAL_PROTECTION_CAPS[f.pensionProtection];
      const amount = f.protectedAmount ?? 0;
      lsa = Math.min(amount * IP_LSA_FRACTION, cap.lsa);
      lsdba = Math.min(amount, cap.lsdba);
      how = `with ${PROTECTION_NAMES[f.pensionProtection]} on ${formatMoney(amount)}: ${formatMoney(lsa)} (a quarter of it, up to ${formatMoney(cap.lsa)}) and ${formatMoney(lsdba)} (up to ${formatMoney(cap.lsdba)})`;
      break;
    }
    default:
      lsa = f.protectedLsa ?? 0;
      lsdba = f.protectedLsdba ?? 0;
      how = `${formatMoney(lsa)} and ${formatMoney(lsdba)} from the ${PROTECTION_NAMES[f.pensionProtection]} certificate`;
  }
  const out = { lsa: Math.max(lsa, standard.lsa), lsdba: Math.max(lsdba, standard.lsdba) };
  const raised = out.lsa > lsa || out.lsdba > lsdba ? `; a protection never lowers them, so at least ${std}` : '';
  return { ...out, basis: `${how}${raised}` };
}

/** Whether the person's protection bars uncrystallised funds pension lump sums (PTM063300). */
export function ufplsBarred(f: AllowanceFacts): boolean {
  return UFPLS_BARRED_PROTECTIONS.includes(f.pensionProtection) && (f.protectedLsa ?? 0) > UFPLS_PROTECTED_LUMP_SUM_LIMIT;
}

/** What's left of a person's allowances: a running total as their pensions pay tax-free lump sums. */
export class AllowanceAccount {
  lsaUsed: number;
  lsdbaUsed: number;
  /** Tax-free cash paid in each tax year, for the audit trail. */
  readonly paidIn = new Map<number, number>();
  /** Tax-free cash that couldn't be paid tax-free in each tax year. */
  readonly overIn = new Map<number, number>();

  constructor(readonly facts: AllowanceFacts) {
    this.lsaUsed = facts.lsaUsed;
    this.lsdbaUsed = facts.lsdbaUsed;
  }

  allowances(cfg: YearSettings): Allowances {
    return personalAllowances(this.facts, standardAllowances(cfg));
  }

  /** The most tax-free cash still available in a year. */
  left(cfg: YearSettings): number {
    const a = this.allowances(cfg);
    return Math.max(0, Math.min(a.lsa - this.lsaUsed, a.lsdba - this.lsdbaUsed));
  }

  /**
   * Takes up to `wanted` of tax-free cash in `year`: returns how much can be
   * paid tax-free, and uses that much of both allowances.
   */
  take(cfg: YearSettings, year: number, wanted: number): number {
    const paid = Math.min(Math.max(0, wanted), this.left(cfg));
    this.lsaUsed += paid;
    this.lsdbaUsed += paid;
    if (paid > 0) this.paidIn.set(year, (this.paidIn.get(year) ?? 0) + paid);
    if (wanted > paid) this.overIn.set(year, (this.overIn.get(year) ?? 0) + wanted - paid);
    return paid;
  }
}
