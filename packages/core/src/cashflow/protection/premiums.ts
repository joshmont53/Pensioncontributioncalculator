import type { RateLookup } from '../escalation.js';
import type { ProtectionPolicy } from '../schemas/protection.js';

// FAT-104: a protection policy's premiums in a tax year. Pure: the projection says when the policy is in force (its
// start, its end, this scenario's changes) and who's alive to pay. Payouts are Phase 8.
// Rulings: docs/superpowers/plans/2026-12-13-protection.md (3, 4, 6).

export type PolicyFacts = Pick<ProtectionPolicy,
  'id' | 'policyType' | 'lifeKind' | 'basis' | 'startDate' | 'endDate' | 'endAge' | 'premiumAmount' | 'premiumFrequency' | 'premiumBasis'
  | 'employmentIncomeId' | 'premiumPaidBy' | 'lives' | 'coverAmount' | 'benefitAmount' | 'coverFallsWith'>;

const MONTHS = 12; // not-config(not a tax figure): months in a year

/** The date a policy is in force from (inclusive) and to (exclusive); null for no limit. */
export interface InForce {
  from: string | null;
  to: string | null;
}

/** The 6th of each month of the tax year starting 6 April `year`: when each monthly premium is due. */
export function premiumDates(year: number): string[] {
  return Array.from({ length: MONTHS }, (_, m) => {
    const month = ((3 + m) % MONTHS) + 1; // not-config(not a tax figure): April first, the calendar
    const y = month >= 4 ? year : year + 1; // not-config(not a tax figure): April starts the tax year
    return `${y}-${String(month).padStart(2, '0')}-06`;
  });
}

/** How many of the year's monthly premiums fall while the policy is in force. */
export function monthsInForce(year: number, f: InForce): number {
  return premiumDates(year).filter((d) => (f.from == null || d >= f.from) && (f.to == null || d < f.to)).length;
}

/** The date someone reaches an age: their birthday that year (29 February is taken as 1 March in other years). */
export function dateAtAge(dateOfBirth: string, age: number): string {
  const y = Number(dateOfBirth.slice(0, 4)) + age; // not-config(not a tax figure): the year of an ISO date
  const md = dateOfBirth.slice(5); // not-config(not a tax figure): the month and day of an ISO date
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; // not-config(not a tax figure): the calendar's leap years
  return `${y}-${md === '02-29' && !leap ? '03-01' : md}`;
}

/**
 * The premium for a full year at `year`'s rate: monthly × 12, or the annual premium. Indexed premiums rise with RPI each
 * year after the case starts; guaranteed and reviewable stay as entered (ruling 6).
 */
export function yearlyPremium(p: Pick<PolicyFacts, 'premiumAmount' | 'premiumFrequency' | 'premiumBasis'>, year: number, base: number, rates: RateLookup): number {
  const amount = p.premiumAmount ?? 0; // none: paid by the employer (FAT-198)
  const yearly = p.premiumFrequency === 'monthly' ? amount * MONTHS : amount;
  if (p.premiumBasis !== 'indexed') return yearly;
  let f = 1;
  for (let y = base + 1; y <= year; y++) f *= 1 + rates('economic.rpi', y);
  return yearly * f;
}

/** The premium paid in the year: a twelfth of the year's premium for each month in force (ruling 3). */
export function premiumInYear(p: PolicyFacts, year: number, base: number, rates: RateLookup, f: InForce): { months: number; premium: number } {
  const months = monthsInForce(year, f);
  return { months, premium: months === 0 ? 0 : (yearlyPremium(p, year, base, rates) * months) / MONTHS };
}
