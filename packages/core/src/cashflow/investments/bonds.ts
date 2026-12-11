// Investment bonds in the projection (FAT-93): their value, withdrawals and the 5% allowance; chargeable events and
// their gains (FAT-94).
//
// Agreed with the adviser (10 Dec 2026):
//   policy years  run from the bond's start (its first premium's date), anniversary to
//                 anniversary (a 29 February start: 28 February in other years). Withdrawals are taken on 6 April of a tax year; each policy
//                 year holds exactly one 6 April, so the policy year a withdrawal falls in
//                 ends before the next 6 April, in the same tax year.
//   allowance     each premium gives `bonds.allowanceRate` (5%) of itself for each policy
//                 year from the one it was paid in, for up to `bonds.allowanceYears` (20)
//                 (ITTOIA 2005 s507). Allowance not used carries forward. A withdrawal is
//                 set against the allowance available in its policy year; any excess over
//                 it is a chargeable event gain at the end of that policy year (s507: the
//                 gain is worked out and taxed from FAT-94 and FAT-95), and it uses up all
//                 the allowance to date, so the count starts again from nothing.
//   history       the allowance available on the valuation date (this policy year's
//                 included) is the provider's figure, else the allowance built up to then
//                 less the withdrawals to date (assuming no excess so far, never below 0).
//   each year     on 6 April the policy years begun since bring their allowance; the
//                 withdrawals come off (each capped at what's left), evenly across the
//                 segments; then growth on what's left, then the annual charge on the value
//                 after growth, as for general investment accounts.
//   owners        are the lives assured: on a death the share passes to the other owners
//                 still living; the bond ends on the last owner's death (projection.ts).
//
// Agreed for FAT-94 (10 Dec 2026):
//   segments      are equal shares of the bond: cashing in k of n takes k/n of its value,
//                 premiums, withdrawals to date, gains to date and allowance (exact for one
//                 premium; with top-ups, an approximation).
//   a plan        takes its withdrawals across all the segments (a part surrender) or by
//                 cashing in whole segments, rounded up to cover the amount (the extra goes
//                 to cash too); or surrenders everything once.
//   gains         s491 for a surrender (of segments, everything, or on the last death);
//                 s507 for an excess, at the end of the policy year. Shared by the owners'
//                 shares (s469) and taxed in FAT-95.

import { addYears } from '../dcPension/fund.js';
import { escalationFactor, type RateLookup } from '../escalation.js';
import type { Bond, BondPremium, BondWrapper } from '../schemas/bonds.js';
import type { BondWithdrawalParams } from '../schemas/scenarioEvents.js';

export type BondFacts = Pick<
  Bond, 'id' | 'name' | 'wrapper' | 'value' | 'valueAsAt' | 'growthRate' | 'annualCharge' | 'premiums' | 'withdrawalsToDate' | 'gainsTaxed' | 'allowanceAvailable' | 'owners'
>;

/** The 5% allowance's settings for a year. */
export interface BondAllowanceSettings {
  /** A share of each premium, for each policy year (5%). */
  rate: number;
  /** For how many policy years from the one the premium was paid in (20). */
  years: number;
}

/** A scenario's withdrawal plan from a bond (a bond_withdrawal event). */
export interface BondWithdrawalFacts {
  id: string;
  bondId: string;
  /** The tax year of the first withdrawal (2026 = 2026/27). */
  firstYear: number;
  sortOrder: number;
  params: BondWithdrawalParams;
}

const HALF_PENNY = 0.005; // not-config: a rounding tolerance

/** The day before an ISO date. */
function dayBefore(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10); // not-config: length of an ISO date (YYYY-MM-DD)
}

/** The bond's start: its first premium's date. */
export function bondStart(premiums: readonly Pick<BondPremium, 'date'>[]): string {
  return premiums.reduce((d, p) => (p.date < d ? p.date : d), premiums[0].date);
}

/** The policy year a date is in (1 = the first, from the start to the day before the first anniversary); 0 before the start. */
export function policyYearOf(start: string, date: string): number {
  if (date < start) return 0;
  let n = Number(date.slice(0, 4)) - Number(start.slice(0, 4)); // not-config: the year in an ISO date
  if (addYears(start, n) > date) n -= 1;
  return n + 1;
}

/** The day after an ISO date. */
function dayAfter(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10); // not-config: length of an ISO date (YYYY-MM-DD)
}

/**
 * N for top-slicing relief (ITTOIA 2005 s536, IPTM3830): complete years the policy ran up to the event, at least 1.
 * A surrender, segments cashed in or a death count from the start. An excess (at the end of a policy year) counts
 * from the start, or from the last excess before it (also at the end of a policy year), so whole policy years.
 */
export function topSlicingYears(e: Pick<BondChargeableEvent, 'kind' | 'date' | 'startDate' | 'previousExcessDate'>): number {
  const complete = (from: string, to: string) => policyYearOf(from, to) - 1;
  const n = e.kind === 'excess'
    ? complete(e.previousExcessDate ? dayAfter(e.previousExcessDate) : e.startDate, dayAfter(e.date))
    : complete(e.startDate, e.date);
  return Math.max(1, n);
}

/** The first and last days of a policy year. */
export function policyYearDates(start: string, n: number): { from: string; to: string } {
  return { from: addYears(start, n - 1), to: dayBefore(addYears(start, n)) };
}

/** Policy years of a premium's allowance begun by `date`: from the one it was paid in, up to the limit. */
export function allowanceYearsBegun(start: string, premiumDate: string, date: string, years: number): number {
  const paidIn = policyYearOf(start, premiumDate);
  return Math.min(years, Math.max(0, policyYearOf(start, date) - paidIn + 1));
}

/** The allowance built up by `date`, every premium's, at one rate. */
export function allowanceBuiltUp(premiums: readonly BondPremium[], date: string, s: BondAllowanceSettings): number {
  const start = bondStart(premiums);
  return premiums.reduce((t, p) => t + p.amount * s.rate * allowanceYearsBegun(start, p.date, date, s.years), 0);
}

/** The allowance available on the valuation date: the provider's figure, or built up less the withdrawals to date (never below 0). */
export function initialAllowance(b: Pick<BondFacts, 'premiums' | 'valueAsAt' | 'withdrawalsToDate' | 'allowanceAvailable'>, s: BondAllowanceSettings): { amount: number; source: 'provider' | 'worked out'; builtUp: number } {
  const builtUp = allowanceBuiltUp(b.premiums, b.valueAsAt, s);
  if (b.allowanceAvailable != null) return { amount: b.allowanceAvailable, source: 'provider', builtUp };
  return { amount: Math.max(0, builtUp - b.withdrawalsToDate), source: 'worked out', builtUp };
}

/** A withdrawal due this year, and how it's taken. */
export interface BondWithdrawalDue {
  withdrawalId: string;
  /** Asked for (ignored when surrendering everything). */
  amount: number;
  /** Across all the segments, by cashing in whole segments, or everything (FAT-94). */
  method: 'across' | 'segments' | 'all';
}

/** The withdrawals due in a year, in their order: an amount (risen since the first year as chosen), a share of the premiums, or everything. */
export function bondWithdrawalsDue(plans: readonly BondWithdrawalFacts[], year: number, premiumsPaid: number, rates: RateLookup): BondWithdrawalDue[] {
  return [...plans]
    .filter((w) => year >= w.firstYear && year <= (w.params.endTaxYear ?? w.firstYear))
    .sort((a, b) => a.firstYear - b.firstYear || a.sortOrder - b.sortOrder || a.id.localeCompare(b.id))
    .map((w): BondWithdrawalDue => {
      const method = w.params.method ?? 'across';
      if (w.params.basis === 'all') return { withdrawalId: w.id, amount: 0, method: 'all' };
      if (w.params.basis === 'premiums') return { withdrawalId: w.id, amount: (w.params.rate ?? 0) * premiumsPaid, method };
      const factor = escalationFactor({ escalationType: w.params.increase, escalationRate: w.params.increaseRate }, w.firstYear, year, rates);
      return { withdrawalId: w.id, amount: (w.params.amount ?? 0) * factor, method };
    });
}

/** The 5% allowance and the bond's history between years. */
export interface BondAllowanceState {
  /** Available and not yet used (carried forward), as at `asAt`. */
  available: number;
  /** The date it's counted to: the valuation date, then each 6 April. */
  asAt: string;
  /** Withdrawals taken to date (part surrenders), before the case and since: of the segments still held. */
  withdrawalsToDate: number;
  /** Gains from chargeable events to date (excesses over the allowance): of the segments still held. */
  gainsTaxed: number;
  /** The end of the policy year of the last excess event, for top-slicing (FAT-95); null if none in the projection. */
  previousExcessDate?: string | null;
}

/** The bond's segments between years (FAT-94): each is an equal share of the bond. */
export interface BondSegmentState {
  /** Segments still held. */
  segments: number;
  /** The premiums of the segments still held. */
  premiums: number;
  /** The segments still held as a share of all the segments bought: the allowance still building up is this share of each premium's. */
  share: number;
}

export interface BondWithdrawalResult {
  withdrawalId: string;
  requested: number;
  /** Paid out: for whole segments, enough segments to cover what was asked, so it can be more. */
  taken: number;
  /** Less was taken than asked, as the bond ran out. */
  capped: boolean;
  method: BondWithdrawalDue['method'];
  /** Whole segments cashed in (method segments or all). */
  segments?: number;
}

/** What makes a chargeable event (ITTOIA 2005 s484): an excess over the allowance, cashing in segments, surrendering everything, or the last life assured's death. */
export type BondEventKind = 'excess' | 'segments' | 'surrender' | 'death';

/**
 * A chargeable event and its gain (FAT-94), for the whole bond; each owner is taxed on their share (s469), in FAT-95.
 * A surrender (of segments, everything, or on death; s491): the proceeds, plus the earlier withdrawals from what's
 * surrendered, less its premiums and its earlier gains. An excess (s507): the withdrawals in the policy year over the
 * allowance.
 */
export interface BondChargeableEvent {
  kind: BondEventKind;
  /** When the gain arises: the end of the policy year for an excess; 6 April for a surrender; the end of the tax year for a death. */
  date: string;
  /** Surrenders: the segments cashed in, of those held. */
  segments?: number;
  segmentsOf?: number;
  /** The working. An excess: withdrawals in the policy year and the allowance available. A surrender: the s491 figures. */
  proceeds: number;
  allowance?: number;
  withdrawalsBefore: number;
  premiums: number;
  gainsBefore: number;
  /** The gain (never negative). */
  gain: number;
  /** A surrender's loss, up to the earlier gains on what's surrendered: may give deficiency relief (s539), in FAT-95. */
  deficiency: number;
  /** For top-slicing (FAT-95): when the bond started, and the end of the policy year of the last excess event before this (null: none). */
  startDate: string;
  previousExcessDate: string | null;
}

/**
 * A surrender of a share of the bond (s491, equal shares): that share of the value, of the withdrawals to date, of the
 * premiums and of the gains to date. A loss gives no gain; up to the earlier gains it's a deficiency.
 */
export function surrenderGain(fraction: number, value: number, h: { withdrawalsToDate: number; premiums: number; gainsTaxed: number }) {
  const proceeds = value * fraction;
  const withdrawalsBefore = h.withdrawalsToDate * fraction;
  const premiums = h.premiums * fraction;
  const gainsBefore = h.gainsTaxed * fraction;
  const raw = proceeds + withdrawalsBefore - premiums - gainsBefore;
  return { proceeds, withdrawalsBefore, premiums, gainsBefore, gain: Math.max(0, raw), deficiency: raw < 0 ? Math.min(-raw, gainsBefore) : 0 };
}

export interface BondAllowanceYear {
  /** The policy year 6 April is in, and its dates. */
  policyYear: number;
  policyYearFrom: string;
  policyYearTo: string;
  /** Carried forward from last year (or the valuation date). */
  broughtForward: number;
  /** Built up by the policy years begun since. */
  added: number;
  /** Available for this policy year's withdrawals (after any segments cashed in take their share). */
  available: number;
  /** Withdrawals across the segments set against it. */
  used: number;
  /** Withdrawals over it: a chargeable event gain at the end of the policy year (none in the year the bond is surrendered). */
  excess: number;
  /** Carried forward to next year (0 after an excess: the count starts again). */
  carriedForward: number;
  /** Allowance still to come from the premiums' remaining policy years, at this year's rate. */
  toCome: number;
  /** Taken from the allowance with segments cashed in (their share of it goes with them). */
  surrendered: number;
  rate: number;
  years: number;
}

export interface BondYearResult {
  opening: number;
  withdrawals: BondWithdrawalResult[];
  /** Paid out this year, all withdrawals and surrenders. */
  withdrawn: number;
  /** What was left after them: growth is on this. */
  invested: number;
  growth: number;
  charges: number;
  closing: number;
  allowance: BondAllowanceYear;
  /** Chargeable events this year, in order. */
  events: BondChargeableEvent[];
  /** Every segment has been cashed in: the bond has ended. */
  ended: boolean;
  /** The state for next year. */
  state: BondAllowanceState;
  segments: BondSegmentState;
}

const METHOD_ORDER: Record<BondWithdrawalDue['method'], number> = { segments: 0, across: 1, all: 2 };

/**
 * One year of a bond: on 6 April, the allowance, then whole segments cashed in, then withdrawals across the segments
 * still held (set against the allowance), then a surrender of everything; then growth and charges on what's left.
 * Segments go first so a part withdrawal isn't counted in the gain on segments cashed in the same day. A surrender of
 * everything comes last, as a final event: the year's part withdrawals count in its gain, and there's no excess event
 * that year (s498).
 */
export function bondYear(
  b: Pick<BondFacts, 'premiums'>,
  start: { value: number; allowance: BondAllowanceState; segments: BondSegmentState },
  year: number,
  due: readonly BondWithdrawalDue[],
  rates: { growth: number; charge: number },
  s: BondAllowanceSettings,
  /** Money paid in this year still out of the market (FAT-175): the value × months out ÷ 12, earning no growth. */
  outOfMarket = 0,
): BondYearResult {
  const sixth = `${year}-04-06`;
  const bondFrom = bondStart(b.premiums);
  const st = start.allowance;
  let seg = { ...start.segments };
  // the policy years begun since the allowance was last counted bring this year's rate of their premiums (of the segments held)
  const added = sixth > st.asAt
    ? seg.share * b.premiums.reduce((t, p) => t + p.amount * s.rate * Math.max(0, allowanceYearsBegun(bondFrom, p.date, sixth, s.years) - allowanceYearsBegun(bondFrom, p.date, st.asAt, s.years)), 0)
    : 0;
  let available = st.available + added;
  let w = st.withdrawalsToDate;
  let g = st.gainsTaxed;
  let previousExcessDate = st.previousExcessDate ?? null;
  const n = policyYearOf(bondFrom, sixth);
  const dates = policyYearDates(bondFrom, Math.max(1, n));

  let value = start.value;
  const withdrawals: BondWithdrawalResult[] = [];
  const events: BondChargeableEvent[] = [];
  let surrendered = 0;
  /** Cash in a share of the bond (whole segments or everything): a final event for those segments. */
  const surrender = (k: number, kind: 'segments' | 'surrender') => {
    const f = k / seg.segments;
    const x = surrenderGain(f, value, { withdrawalsToDate: w, premiums: seg.premiums, gainsTaxed: g });
    events.push({ kind, date: sixth, segments: k, segmentsOf: seg.segments, ...x, startDate: bondFrom, previousExcessDate });
    surrendered += available * f;
    available -= available * f;
    value -= x.proceeds;
    w -= x.withdrawalsBefore;
    g -= x.gainsBefore;
    seg = { segments: seg.segments - k, premiums: seg.premiums - x.premiums, share: seg.share * (1 - f) };
    return x.proceeds;
  };

  let across = 0;
  let final = false;
  for (const d of [...due].sort((a, c) => METHOD_ORDER[a.method] - METHOD_ORDER[c.method])) {
    if (d.method === 'all') {
      const k = seg.segments;
      const taken = k > 0 && value > 0 ? surrender(k, 'surrender') : 0;
      final = final || taken > 0;
      withdrawals.push({ withdrawalId: d.withdrawalId, requested: taken, taken, capped: false, method: 'all', segments: k });
    } else if (d.method === 'segments') {
      const each = seg.segments > 0 ? value / seg.segments : 0;
      const want = each > 0 ? Math.ceil(d.amount / each - 1e-9) : 0; // not-config: a rounding tolerance
      const k = Math.min(seg.segments, Math.max(0, want));
      const taken = k > 0 ? surrender(k, 'segments') : 0;
      if (seg.segments === 0 && taken > 0) final = true;
      withdrawals.push({ withdrawalId: d.withdrawalId, requested: d.amount, taken, capped: d.amount > taken + HALF_PENNY, method: 'segments', segments: k });
    } else {
      const taken = Math.max(0, Math.min(d.amount, value));
      withdrawals.push({ withdrawalId: d.withdrawalId, requested: d.amount, taken, capped: d.amount > taken + HALF_PENNY, method: 'across' });
      value -= taken;
      across += taken;
      w += taken;
    }
  }
  // the year's part withdrawals against the allowance: an excess is a gain at the end of the policy year, unless the bond
  // has been surrendered this year (its gain takes them in)
  const over = across > available + HALF_PENNY ? across - available : 0;
  const excess = final ? 0 : over;
  const used = Math.min(across, available);
  const carriedForward = final ? 0 : excess > 0 ? 0 : Math.max(0, available - across);
  if (excess > 0) {
    events.push({ kind: 'excess', date: dates.to, proceeds: across, allowance: available, withdrawalsBefore: 0, premiums: 0, gainsBefore: 0, gain: excess, deficiency: 0, startDate: bondFrom, previousExcessDate });
    g += excess;
    previousExcessDate = dates.to;
  }

  const invested = value;
  const growth = Math.max(0, invested - outOfMarket) * rates.growth;
  const charges = (invested + growth) * rates.charge;
  const withdrawn = withdrawals.reduce((t, x) => t + x.taken, 0);
  const toCome = seg.share * b.premiums.reduce((t, p) => t + p.amount * s.rate * (s.years - allowanceYearsBegun(bondFrom, p.date, sixth, s.years)), 0);
  return {
    opening: start.value, withdrawals, withdrawn, invested, growth, charges, closing: invested + growth - charges, events, ended: seg.segments === 0,
    allowance: { policyYear: n, policyYearFrom: dates.from, policyYearTo: dates.to, broughtForward: st.available, added, available: available + surrendered, used, excess, carriedForward, toCome, surrendered, rate: s.rate, years: s.years },
    state: { available: carriedForward, asAt: sixth > st.asAt ? sixth : st.asAt, withdrawalsToDate: w, gainsTaxed: g, previousExcessDate },
    segments: seg,
  };
}

/**
 * A premium paid into a bond during the projection (FAT-175: what a bond surrendered into it brings), on 6 April. It
 * buys its segments and builds up its own allowance from the policy year it's paid in. The older premiums' allowance
 * still to build up is only that of the segments still held, so they're taken at that share from now on, and the
 * share starts again at 1. A bond with no premiums starts with this one.
 */
export function addPremium(
  b: Pick<BondFacts, 'premiums'>, start: { value: number; allowance: BondAllowanceState; segments: BondSegmentState }, premium: BondPremium, s: BondAllowanceSettings,
): { premiums: BondPremium[]; value: number; allowance: BondAllowanceState; segments: BondSegmentState } {
  const fresh = b.premiums.length === 0;
  const older = start.segments.share === 1 ? b.premiums : b.premiums.map((p) => ({ ...p, amount: p.amount * start.segments.share }));
  const premiums = [...older, premium];
  // the allowance counts the policy years begun after `asAt`: a new bond's from the day before it starts; if the count
  // has already passed the date it's paid (the first year's valuation date), its policy years to then are added now
  const asAt = fresh ? dayBefore(premium.date) : start.allowance.asAt;
  const begun = fresh ? 0 : allowanceYearsBegun(bondStart(premiums), premium.date, asAt, s.years);
  return {
    premiums,
    value: start.value + premium.amount,
    allowance: { ...start.allowance, asAt, available: start.allowance.available + premium.amount * s.rate * begun },
    segments: { segments: start.segments.segments + premium.segments, premiums: start.segments.premiums + premium.amount, share: 1 },
  };
}

export const BOND_WRAPPER_NAMES: Record<BondWrapper, string> = { onshore_bond: 'onshore bond', offshore_bond: 'offshore bond' };
