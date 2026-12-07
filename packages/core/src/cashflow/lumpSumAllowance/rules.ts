// Allowances under the protections kept from the lifetime allowance era
// (FAT-69). Law, not assumptions, so they are data here. The standard Lump Sum
// Allowance and Lump Sum and Death Benefit Allowance are settings.

import type { PensionProtection } from '../schemas/profiles.js';

export const LUMP_SUM_ALLOWANCE_SOURCES = {
  protections: {
    title: 'GOV.UK: Taking higher tax-free lump sums with protected allowances',
    url: 'https://www.gov.uk/guidance/taking-higher-tax-free-lump-sums-with-protected-allowances',
    checked: '2026-12-07',
  },
  overview: {
    title: 'HMRC Pensions Tax Manual PTM176100: protections increase the allowances above the standard ones',
    url: 'https://www.gov.uk/hmrc-internal-manuals/pensions-tax-manual/ptm176100',
    checked: '2026-12-07',
  },
  fixed: {
    title: 'HMRC Pensions Tax Manual PTM176410: fixed protection 2012, 2014 and 2016',
    url: 'https://www.gov.uk/hmrc-internal-manuals/pensions-tax-manual/ptm176410',
    checked: '2026-12-07',
  },
  individual: {
    title: 'HMRC Pensions Tax Manual PTM176510: individual protection 2014 and 2016',
    url: 'https://www.gov.uk/hmrc-internal-manuals/pensions-tax-manual/ptm176510',
    checked: '2026-12-07',
  },
  lsa: {
    title: 'HMRC Pensions Tax Manual PTM171000: the lump sum allowance (tax-free lump sums count against both allowances)',
    url: 'https://www.gov.uk/hmrc-internal-manuals/pensions-tax-manual/ptm171000',
    checked: '2026-12-07',
  },
  ufpls: {
    title: 'HMRC Pensions Tax Manual PTM063300: no UFPLS with primary or enhanced protection and lump sum rights over £375,000',
    url: 'https://www.gov.uk/hmrc-internal-manuals/pensions-tax-manual/ptm063300',
    checked: '2026-12-07',
  },
};

/** Fixed protection: set allowances, whatever the person's savings. */
export const FIXED_PROTECTION_ALLOWANCES: Record<'fp2012' | 'fp2014' | 'fp2016', { lsa: number; lsdba: number }> = {
  fp2012: { lsa: 450_000, lsdba: 1_800_000 },
  fp2014: { lsa: 375_000, lsdba: 1_500_000 },
  fp2016: { lsa: 312_500, lsdba: 1_250_000 },
};

/**
 * Individual protection: the Lump Sum Allowance is the lower of this share of
 * the protected amount and the cap; the Lump Sum and Death Benefit Allowance is
 * the protected amount, up to the cap.
 */
export const IP_LSA_FRACTION = 0.25;
export const INDIVIDUAL_PROTECTION_CAPS: Record<'ip2014' | 'ip2016', { lsa: number; lsdba: number }> = {
  ip2014: { lsa: 375_000, lsdba: 1_500_000 },
  ip2016: { lsa: 312_500, lsdba: 1_250_000 },
};

/**
 * No uncrystallised funds pension lump sum can be paid to someone with primary
 * or enhanced protection whose protected lump sum rights are more than this.
 */
export const UFPLS_PROTECTED_LUMP_SUM_LIMIT = 375_000;
export const UFPLS_BARRED_PROTECTIONS: readonly PensionProtection[] = ['primary', 'enhanced'];
