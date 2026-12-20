// Defined contribution pension funds (FAT-67): the fund year by year. Pure;
// every rate comes from the resolved settings.
//
//   1. The fund value entered is taken as the fund at the start of the case's
//      first tax year (6 April), split into its crystallised part (already in
//      drawdown) and the rest, uncrystallised.
//   2. Each year both parts grow at the same rate: the pot's own growth rate,
//      or its risk level's setting for the year (FAT-171). The pot's annual
//      charge (a share of the fund) is then taken off the fund after growth.
//   3. Withdrawals and crystallisation (FAT-68) come at the start of the
//      year, before growth, so money taken doesn't grow that year (cautious).
//      Contributions (Phase 3f) come at the end, so they don't grow that year
//      either.
//   4. Money can be taken from the date the person reaches the minimum
//      pension age: the pot's protected pension age, or the normal minimum
//      pension age setting in force on that date (55, then 57 from 6 April 2028).

import { type RateLookup } from '../escalation.js';
import { riskReturnKey } from '../risk.js';
import type { DcPension } from '../schemas/dcPensions.js';
import { taxYearOf } from '../taxYear.js';

export type DcPensionFacts = Pick<
  DcPension,
  'id' | 'personId' | 'provider' | 'fundValue' | 'valueAsAt' | 'crystallisedValue' | 'growthRate' | 'annualCharge' | 'protectedPensionAge'
> & Partial<Pick<DcPension, 'tfcRate' | 'pensionType' | 'hasGuaranteedAnnuityRate' | 'scenarioId' | 'riskLevel'>>; // riskLevel (FAT-171) left out: Balanced (4) // pensionType: occupational or not, for small pots (FAT-160); missing counts as personal. A guaranteed annuity rate and the scenario that created it, for transfers (FAT-173)

/** One part of a pot (crystallised or uncrystallised) for one year. */
export interface DcPart {
  opening: number;
  growth: number;
  charges: number;
  contributions: number;
  withdrawals: number;
  transfersIn: number;
  transfersOut: number;
  closing: number;
}

/** A pot's two parts for a year, and what moved between them. */
export interface DcPotParts {
  crystallised: DcPart;
  uncrystallised: DcPart;
  /** Moved from the uncrystallised part to the crystallised part this year (FAT-68). */
  crystallisedInYear: number;
}

/** The growth rate for a pot in a year: its own, or its risk level's (FAT-171). */
export function dcGrowthRate(facts: Pick<DcPensionFacts, 'growthRate' | 'riskLevel'>, year: number, rates: RateLookup): number {
  return facts.growthRate ?? rates(riskReturnKey(facts.riskLevel), year);
}

/** What leaves or moves at the start of the year, before growth (FAT-68). */
export interface DcStartOfYearFlows {
  /** Paid out of each part to the member. */
  withdrawals: { crystallised: number; uncrystallised: number };
  /** Moved from the uncrystallised part to the crystallised part (net of tax-free cash taken). */
  crystallisedInYear: number;
  /**
   * Transfers to and from other pots (FAT-173), before the withdrawals: by part, what left and what arrived, and the
   * money arriving × the months out of the market ÷ 12, which earns no growth.
   */
  transfers?: { in: { crystallised: number; uncrystallised: number }; out: { crystallised: number; uncrystallised: number }; outOfMarket: { crystallised: number; uncrystallised: number } };
  /** Paid out of each part to buy an annuity (FAT-200): a transfer out, not a withdrawal (the member gets an annuity, not cash). */
  annuityPurchase?: { crystallised: number; uncrystallised: number };
}

const NO_FLOWS: DcStartOfYearFlows = { withdrawals: { crystallised: 0, uncrystallised: 0 }, crystallisedInYear: 0 };

const part = (opening: number, withdrawals: number, moved: number, rate: number, charge: number, transfersIn = 0, transfersOut = 0, outOfMarket = 0): DcPart => {
  const invested = opening - transfersOut + transfersIn - withdrawals + moved;
  // what's withdrawn takes its share of the money out of the market with it: never more out than is left (FAT-108)
  const growth = (invested - Math.min(outOfMarket, Math.max(0, invested))) * rate;
  const charges = (invested + growth) * charge;
  const closing = invested + growth - charges;
  return { opening, growth, charges, contributions: 0, withdrawals, transfersIn, transfersOut, closing };
};

/**
 * A pot's year: transfers to and from other pots (FAT-173) first, then what's withdrawn or crystallised at the start
 * of the year, then what's left grows (less the money out of the market) and is charged.
 */
export function growDcPot(opening: { crystallised: number; uncrystallised: number }, rate: number, charge: number, flows: DcStartOfYearFlows = NO_FLOWS): DcPotParts {
  const moved = flows.crystallisedInYear;
  const t = flows.transfers;
  // money out of the market stays out wherever it goes (FAT-108): if crystallising takes more than the rest of the
  // uncrystallised part, the excess went with what moved to the crystallised part, or with the tax-free cash paid out
  let oomUnc = t?.outOfMarket.uncrystallised ?? 0;
  let oomCry = t?.outOfMarket.crystallised ?? 0;
  if (t && oomUnc > 0) {
    const left = Math.max(0, opening.uncrystallised - t.out.uncrystallised + t.in.uncrystallised - flows.withdrawals.uncrystallised - (flows.annuityPurchase?.uncrystallised ?? 0) - moved);
    const excess = Math.max(0, oomUnc - left);
    const leaving = moved + flows.withdrawals.uncrystallised;
    oomUnc -= excess;
    if (leaving > 0) oomCry += (excess * moved) / leaving;
  }
  return {
    crystallised: part(opening.crystallised, flows.withdrawals.crystallised, moved, rate, charge, t?.in.crystallised, (t?.out.crystallised ?? 0) + (flows.annuityPurchase?.crystallised ?? 0), oomCry),
    uncrystallised: part(opening.uncrystallised, flows.withdrawals.uncrystallised, -moved, rate, charge, t?.in.uncrystallised, (t?.out.uncrystallised ?? 0) + (flows.annuityPurchase?.uncrystallised ?? 0), oomUnc),
    crystallisedInYear: moved,
  };
}

/** The pot as a whole: the sum of its parts, field by field. */
export function dcPotTotals(p: DcPotParts): DcPart {
  const sum = (f: keyof DcPart) => p.crystallised[f] + p.uncrystallised[f];
  return {
    opening: sum('opening'), growth: sum('growth'), charges: sum('charges'), contributions: sum('contributions'), withdrawals: sum('withdrawals'),
    transfersIn: sum('transfersIn'), transfersOut: sum('transfersOut'), closing: sum('closing'),
  };
}

/** The same day `years` later (29 February → 28 February in other years). */
export function addYears(date: string, years: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const target = new Date(Date.UTC(y + years, m - 1, d));
  if (target.getUTCMonth() !== m - 1) target.setUTCDate(0); // not-config: rolled into the next month, so step back to its last day
  return target.toISOString().slice(0, 10); // not-config: the YYYY-MM-DD part
}

/** Age in whole years on a date. */
function ageOn(dateOfBirth: string, date: string): number {
  const [by, bm, bd] = dateOfBirth.split('-').map(Number);
  const [y, m, d] = date.split('-').map(Number);
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

export interface PensionAccess {
  /** The date money can first be taken and stays available (null: not within the years given). */
  from: string | null;
  /** The minimum pension age that applies on that date, and whether it's the pot's protected age. */
  age: number | null;
  protected: boolean;
}

/**
 * When a pot can first be drawn on, from `fromYear` to `toYear`: the first
 * date from which the person is at least the minimum pension age on every
 * later date in those years. The minimum is the pot's protected pension age,
 * or the normal minimum pension age setting for the tax year of each date (so
 * someone who is 55 before 6 April 2028 but not yet 57 then waits until 57).
 */
export function pensionAccessFrom(
  dateOfBirth: string, protectedAge: number | null, minimumAgeIn: (year: number) => number, fromYear: number, toYear: number,
): PensionAccess {
  const minimumOn = (date: string) => protectedAge ?? minimumAgeIn(taxYearOf(date));
  const canDraw = (date: string) => ageOn(dateOfBirth, date) >= minimumOn(date);
  // the dates on which the answer can change: each 6 April and each birthday
  const dates = new Set<string>();
  for (let y = fromYear; y <= toYear; y++) dates.add(`${y}-04-06`);
  const firstAge = ageOn(dateOfBirth, `${fromYear}-04-06`);
  for (let a = firstAge + 1; ; a++) {
    const birthday = addYears(dateOfBirth, a);
    if (taxYearOf(birthday) > toYear) break;
    dates.add(birthday);
  }
  const sorted = [...dates].sort();
  let from: string | null = null;
  for (const d of sorted) {
    if (!canDraw(d)) from = null;
    else from ??= d;
  }
  return { from, age: from ? minimumOn(from) : null, protected: protectedAge != null };
}
