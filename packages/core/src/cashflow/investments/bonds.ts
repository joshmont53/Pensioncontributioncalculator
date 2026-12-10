// Investment bonds in the projection (FAT-93): their value, withdrawals and the 5% allowance.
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

/** A withdrawal due this year. */
export interface BondWithdrawalDue {
  withdrawalId: string;
  amount: number;
}

/** The withdrawals due in a year, in their order: an amount (risen since the first year as chosen), or a share of the premiums. */
export function bondWithdrawalsDue(plans: readonly BondWithdrawalFacts[], year: number, premiumsPaid: number, rates: RateLookup): BondWithdrawalDue[] {
  return [...plans]
    .filter((w) => year >= w.firstYear && year <= (w.params.endTaxYear ?? w.firstYear))
    .sort((a, b) => a.firstYear - b.firstYear || a.sortOrder - b.sortOrder || a.id.localeCompare(b.id))
    .map((w): BondWithdrawalDue => {
      if (w.params.basis === 'premiums') return { withdrawalId: w.id, amount: (w.params.rate ?? 0) * premiumsPaid };
      const factor = escalationFactor({ escalationType: w.params.increase, escalationRate: w.params.increaseRate }, w.firstYear, year, rates);
      return { withdrawalId: w.id, amount: (w.params.amount ?? 0) * factor };
    });
}

/** The 5% allowance between years. */
export interface BondAllowanceState {
  /** Available and not yet used (carried forward), as at `asAt`. */
  available: number;
  /** The date it's counted to: the valuation date, then each 6 April. */
  asAt: string;
  /** Withdrawals taken to date, before the case and since. */
  withdrawalsToDate: number;
  /** Gains from chargeable events to date (excesses over the allowance). */
  gainsTaxed: number;
}

export interface BondWithdrawalResult {
  withdrawalId: string;
  requested: number;
  taken: number;
  /** Less was taken than asked, as the bond ran out. */
  capped: boolean;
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
  /** Available for this policy year's withdrawals. */
  available: number;
  /** Withdrawals set against it. */
  used: number;
  /** Withdrawals over it: a chargeable event gain at the end of the policy year (worked out and taxed from FAT-94/95). */
  excess: number;
  /** Carried forward to next year (0 after an excess: the count starts again). */
  carriedForward: number;
  /** Allowance still to come from the premiums' remaining policy years, at this year's rate. */
  toCome: number;
  rate: number;
  years: number;
}

export interface BondYearResult {
  opening: number;
  withdrawals: BondWithdrawalResult[];
  /** Taken this year, all withdrawals. */
  withdrawn: number;
  /** What was left after the withdrawals: growth is on this. */
  invested: number;
  growth: number;
  charges: number;
  closing: number;
  allowance: BondAllowanceYear;
  /** The allowance state for next year. */
  state: BondAllowanceState;
}

/** One year of a bond: on 6 April, the allowance and the withdrawals; then growth and charges. */
export function bondYear(
  b: Pick<BondFacts, 'premiums'>,
  start: { value: number; allowance: BondAllowanceState },
  year: number,
  due: readonly BondWithdrawalDue[],
  rates: { growth: number; charge: number },
  s: BondAllowanceSettings,
): BondYearResult {
  const sixth = `${year}-04-06`;
  const bondFrom = bondStart(b.premiums);
  const st = start.allowance;
  // the policy years begun since the allowance was last counted bring this year's rate of their premiums
  const added = sixth > st.asAt
    ? b.premiums.reduce((t, p) => t + p.amount * s.rate * Math.max(0, allowanceYearsBegun(bondFrom, p.date, sixth, s.years) - allowanceYearsBegun(bondFrom, p.date, st.asAt, s.years)), 0)
    : 0;
  const available = st.available + added;

  let value = start.value;
  const withdrawals: BondWithdrawalResult[] = [];
  for (const d of due) {
    const taken = Math.max(0, Math.min(d.amount, value));
    withdrawals.push({ withdrawalId: d.withdrawalId, requested: d.amount, taken, capped: d.amount > taken + HALF_PENNY });
    value -= taken;
  }
  const withdrawn = withdrawals.reduce((t, w) => t + w.taken, 0);
  const excess = withdrawn > available + HALF_PENNY ? withdrawn - available : 0;
  const used = excess > 0 ? available : withdrawn;
  const carriedForward = excess > 0 ? 0 : Math.max(0, available - withdrawn);

  const invested = value;
  const growth = invested * rates.growth;
  const charges = (invested + growth) * rates.charge;
  const n = policyYearOf(bondFrom, sixth);
  const dates = policyYearDates(bondFrom, Math.max(1, n));
  const toCome = b.premiums.reduce((t, p) => t + p.amount * s.rate * (s.years - allowanceYearsBegun(bondFrom, p.date, sixth, s.years)), 0);
  return {
    opening: start.value, withdrawals, withdrawn, invested, growth, charges, closing: invested + growth - charges,
    allowance: { policyYear: n, policyYearFrom: dates.from, policyYearTo: dates.to, broughtForward: st.available, added, available, used, excess, carriedForward, toCome, rate: s.rate, years: s.years },
    state: { available: carriedForward, asAt: sixth > st.asAt ? sixth : st.asAt, withdrawalsToDate: st.withdrawalsToDate + withdrawn, gainsTaxed: st.gainsTaxed + excess },
  };
}

export const BOND_WRAPPER_NAMES: Record<BondWrapper, string> = { onshore_bond: 'onshore bond', offshore_bond: 'offshore bond' };
