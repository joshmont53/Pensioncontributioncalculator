// Gift Aid donations (FAT-83): one person's donations to charity for a tax
// year. Pure; the basic rate comes from the resolved settings.
//
// A Gift Aid donation is treated as paid after deduction of basic rate tax,
// which the charity claims (ITA 2007 s414(2)(a)): the grossed up amount is
// net / (1 − basic rate), "grossed up by reference to the basic rate" (s58(2)).
// The donor gets the rest of the relief by the basic and higher
// rate limits being increased by the grossed up amount (s414(2)(b)), and by
// the grossed up amount coming off adjusted net income (s58 step 2): both are
// applied in the projection's tax calculation, with relief at source pension
// contributions (FA 2004 s192(4), ITA 2007 s58 step 3).
//
// If the donor's income tax and capital gains tax for the year are less than
// the basic rate tax treated as deducted (amount A), their allowances are
// restricted (s423) and the rest is charged (s424), so the tax they pay is at
// least amount A: see giftAidCharge. Carrying a donation back to the year
// before (s426) isn't modelled. Nothing is rounded.

import { incomeInYear, type RateLookup } from '../escalation.js';
import type { ContributionFacts } from './pension.js';

/** A contribution as the projection takes it: a Gift Aid donation also has its charity. */
export type GiftAidFacts = ContributionFacts & { charityName?: string | null };

/** One Gift Aid donation's year. */
export interface GiftAidDonationYear {
  contributionId: string;
  charityName: string | null;
  /** What the client pays the charity. */
  paid: number;
  /** The grossed up amount: paid / (1 − basic rate). */
  gross: number;
}

export interface GiftAidYear {
  donations: GiftAidDonationYear[];
  /** Paid by the client, from take-home pay. */
  paid: number;
  /** The grossed up amount: extends the basic and higher rate limits and comes off adjusted net income. */
  gross: number;
  /** Basic rate tax treated as deducted, which the charity claims (amount A in ITA 2007 ss423, 424). */
  taxTreatedAsDeducted: number;
}

export const NO_GIFT_AID: GiftAidYear = { donations: [], paid: 0, gross: 0, taxTreatedAsDeducted: 0 };

/** A person's Gift Aid donations for a year (only `gift_aid` contributions are counted). */
export function giftAidYear(
  contributions: readonly GiftAidFacts[], year: number, base: number, rates: RateLookup, basicRate: number,
): GiftAidYear {
  const donations: GiftAidDonationYear[] = [];
  for (const c of contributions) {
    if (c.method !== 'gift_aid' || c.employeeValue == null) continue;
    const paid = incomeInYear(
      { amount: c.employeeValue, frequency: c.frequency, startTaxYear: c.startTaxYear, endTaxYear: c.endTaxYear, escalationType: c.escalationType, escalationRate: c.escalationRate, employment: null },
      year, base, rates,
    ).total;
    if (paid > 0) donations.push({ contributionId: c.id, charityName: c.charityName ?? null, paid, gross: paid / (1 - basicRate) });
  }
  const paid = donations.reduce((t, d) => t + d.paid, 0);
  const gross = donations.reduce((t, d) => t + d.gross, 0);
  return { donations, paid, gross, taxTreatedAsDeducted: gross - paid };
}

/**
 * The Gift Aid charge (ITA 2007 ss423, 424): what takes the donor's income
 * tax and capital gains tax up to the tax treated as deducted from their
 * donations. s423 first restricts their allowances and s424 charges what's
 * still short; together they leave the total equal to amount A, so the
 * difference is the same either way.
 *
 * @param taxCharged income tax for the year after tax reductions (s425), plus any capital gains tax (none until Phase 3h)
 */
export function giftAidCharge(taxTreatedAsDeducted: number, taxCharged: number): number {
  return Math.max(0, taxTreatedAsDeducted - Math.max(0, taxCharged));
}
