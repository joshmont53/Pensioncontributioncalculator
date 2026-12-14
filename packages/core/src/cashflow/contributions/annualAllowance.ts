// The pension annual allowance (FAT-103): the taper, carry forward, the money purchase annual allowance (MPAA) and
// the annual allowance charge. Pure; every figure comes from the resolved settings. Plan:
// docs/superpowers/plans/2026-12-12-contributions-allowances.md (rulings 1 to 5).
//
//   Pension input   the year's gross contributions into a person's money purchase pensions: employee (relief at
//                   source grossed up), employer and salary sacrifice. There's no defined benefit accrual in the model
//                   (ruling 1), so DB input is nil.
//   Taper           threshold income over pensions.taperThresholdIncome and adjusted income over
//                   pensions.taperAdjustedIncome: the allowance falls by £1 for each £2 of adjusted income over it,
//                   to no less than pensions.taperMinimumAllowance (FA 2004 s228ZA).
//   Carry forward   unused allowance from the 3 tax years before, oldest first, after this year's own allowance; only
//                   from years the person was a member of a registered pension scheme (FA 2004 s228A).
//   MPAA            once it applies (FAT-70), money purchase input over pensions.moneyPurchaseAnnualAllowance is
//                   excess, and carry forward can't cover it; the rest of the input is tested against the alternative
//                   annual allowance (the allowance less the MPAA), with carry forward (FA 2004 s227ZA, ruling 5).
//   The charge      on the excess, at the rates the person would pay on it as the top slice of their taxable income
//                   (FA 2004 s227(4)), with the bands as extended by relief at source and Gift Aid (ruling 4).

import { settingNumber } from '../tax/settings.js';
import type { YearConfig } from '../config/resolve.js';

export const ANNUAL_ALLOWANCE_SOURCE = {
  title: 'HMRC Pensions Tax Manual PTM050000: annual allowance',
  url: 'https://www.gov.uk/hmrc-internal-manuals/pensions-tax-manual/ptm050000',
  checked: '2026-12-12',
};

/** How many tax years before a year unused allowance can be carried forward from (FA 2004 s228A). */
export const CARRY_FORWARD_YEARS = 3; // not-config(not a tax figure): the number of years is fixed in FA 2004 s228A

export interface AnnualAllowanceSettings {
  /** pensions.annualAllowance */
  annualAllowance: number;
  /** pensions.moneyPurchaseAnnualAllowance */
  mpaa: number;
  /** pensions.taperThresholdIncome */
  taperThreshold: number;
  /** pensions.taperAdjustedIncome */
  taperAdjusted: number;
  /** pensions.taperMinimumAllowance */
  taperMinimum: number;
}

export function annualAllowanceSettings(cfg: Pick<YearConfig, 'year' | 'values'>): AnnualAllowanceSettings {
  return {
    annualAllowance: settingNumber(cfg, 'pensions.annualAllowance'),
    mpaa: settingNumber(cfg, 'pensions.moneyPurchaseAnnualAllowance'),
    taperThreshold: settingNumber(cfg, 'pensions.taperThresholdIncome'),
    taperAdjusted: settingNumber(cfg, 'pensions.taperAdjustedIncome'),
    taperMinimum: settingNumber(cfg, 'pensions.taperMinimumAllowance'),
  };
}

/** Unused allowance from an earlier tax year, to carry forward. */
export interface CarriedYear {
  year: number;
  /** What's unused and still available. */
  unused: number;
}

export interface AnnualAllowanceInput {
  year: number;
  /** Gross money purchase pension input this year. */
  input: number;
  /** FA 2004 s228ZA */
  thresholdIncome: number;
  /** FA 2004 s228ZB */
  adjustedIncome: number;
  /** The MPAA applies this year (FAT-70). */
  mpaaApplies: boolean;
  /** A member of a registered pension scheme this year (ruling 2): only then is this year's unused allowance carried forward. */
  member: boolean;
  /** Unused allowance from the years before, oldest first; any older than 3 years before are ignored. */
  carriedIn: readonly CarriedYear[];
}

export interface AnnualAllowanceYear {
  input: number;
  thresholdIncome: number;
  adjustedIncome: number;
  /** The annual allowance after any taper (before the MPAA). */
  allowance: number;
  /** What the taper took off. */
  taperReduction: number;
  /** The MPAA applies this year. */
  mpaaApplies: boolean;
  /** The MPAA was exceeded, so the alternative annual allowance applies. */
  mpaaExceeded: boolean;
  /** The allowance the input is tested against: the (tapered) allowance, the MPAA, or the alternative allowance. */
  limit: number;
  /** Which allowance limits the input. */
  limitedBy: 'annual_allowance' | 'mpaa';
  /** Carry forward used, by year. */
  carryForwardUsed: CarriedYear[];
  /** Carry forward available before this year (within the 3 years). */
  carryForwardAvailable: number;
  /** Input over the allowance and carry forward: the annual allowance charge is on this. */
  excess: number;
  /** This year's own allowance not used (carried forward if a member). */
  unused: number;
  /** What's carried into next year, oldest first. */
  carriedOut: CarriedYear[];
}

/** A person's annual allowance for the year: the taper, carry forward and the MPAA. */
export function annualAllowanceYear(i: AnnualAllowanceInput, s: AnnualAllowanceSettings): AnnualAllowanceYear {
  const tapered = i.thresholdIncome > s.taperThreshold && i.adjustedIncome > s.taperAdjusted;
  const allowance = tapered ? Math.max(s.taperMinimum, s.annualAllowance - (i.adjustedIncome - s.taperAdjusted) / 2) : s.annualAllowance;
  const taperReduction = s.annualAllowance - allowance;
  // only the 3 years before, oldest first
  const carried = i.carriedIn.filter((c) => c.year >= i.year - CARRY_FORWARD_YEARS && c.year < i.year && c.unused > 0)
    .sort((a, b) => a.year - b.year).map((c) => ({ ...c }));
  const carryForwardAvailable = carried.reduce((t, c) => t + c.unused, 0);

  let mpaaExcess = 0;
  let tested = i.input;
  let own = allowance;
  const mpaaExceeded = i.mpaaApplies && i.input > s.mpaa;
  if (mpaaExceeded) {
    // all the input here is money purchase: what's over the MPAA is excess; the MPAA's worth is tested against it and
    // the rest against the alternative annual allowance, with carry forward
    mpaaExcess = i.input - s.mpaa;
    tested = 0;
    own = Math.max(0, allowance - s.mpaa);
  }
  const ownUsed = Math.min(tested, own);
  let over = tested - ownUsed;
  const used: CarriedYear[] = [];
  for (const c of carried) {
    if (over <= 0) break;
    const take = Math.min(over, c.unused);
    used.push({ year: c.year, unused: take });
    c.unused -= take;
    over -= take;
  }
  const unused = own - ownUsed;
  const carriedOut = [
    ...carried.filter((c) => c.year > i.year - CARRY_FORWARD_YEARS && c.unused > 0),
    ...(i.member && unused > 0 ? [{ year: i.year, unused }] : []),
  ];
  return {
    input: i.input, thresholdIncome: i.thresholdIncome, adjustedIncome: i.adjustedIncome, allowance, taperReduction,
    mpaaApplies: i.mpaaApplies, mpaaExceeded,
    limit: i.mpaaApplies && !mpaaExceeded ? Math.min(allowance, s.mpaa) : i.mpaaApplies ? s.mpaa : allowance,
    limitedBy: i.mpaaApplies ? 'mpaa' : 'annual_allowance',
    carryForwardUsed: used, carryForwardAvailable, excess: mpaaExcess + over, unused, carriedOut,
  };
}

export interface ChargeBands {
  /** Taxable income already charged (everything else, after allowances). */
  taxableIncome: number;
  /** The basic rate limit, extended by relief at source and Gift Aid. */
  basicRateLimit: number;
  /** The additional rate threshold, extended the same way. */
  additionalRateThreshold: number;
  basicRate: number;
  higherRate: number;
  additionalRate: number;
}

export interface AnnualAllowanceCharge {
  charge: number;
  /** The excess in each band. */
  bands: { basic: number; higher: number; additional: number };
}

/** The annual allowance charge on the excess, as the top slice of taxable income (FA 2004 s227(4)). */
export function annualAllowanceCharge(excess: number, b: ChargeBands): AnnualAllowanceCharge {
  if (excess <= 0) return { charge: 0, bands: { basic: 0, higher: 0, additional: 0 } };
  const from = Math.max(0, b.taxableIncome);
  const to = from + excess;
  const within = (lo: number, hi: number) => Math.max(0, Math.min(to, hi) - Math.max(from, lo));
  const higherTo = Math.max(b.basicRateLimit, b.additionalRateThreshold);
  const bands = {
    basic: within(0, b.basicRateLimit),
    higher: within(b.basicRateLimit, higherTo),
    additional: within(higherTo, Infinity),
  };
  return { charge: bands.basic * b.basicRate + bands.higher * b.higherRate + bands.additional * b.additionalRate, bands };
}
