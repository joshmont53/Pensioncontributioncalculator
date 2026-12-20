// Annuity income (FAT-65): what an annuity already being paid pays in a tax
// year. Pure; every rate comes from the resolved settings. Written to be used
// as it is by annuities bought in a scenario (FAT-119).
//
//   1. the amount a year at its as-at date rises once in each tax year after
//      that one, by CPI or RPI (each never below 0, and no more than any cap),
//      a fixed rate, or not at all (the same rules as a DB pension's increases);
//   2. paid for life, or to the end date of a fixed-term annuity: the last
//      tax year pays the whole months from 6 April to the day after the end
//      date;
//   3. taxed in full as pension income, with no NI (the caller's job).
// The guarantee period and the joint-life pension apply on death (Phase 8).

import { type RateLookup } from '../escalation.js';
import { indexationFactor, wholeMonthsBetween } from '../dbPension/income.js';
import { MONTHS_IN_A_YEAR } from '../dbPension/rules.js';
import { formatMoney } from '../money.js';
import type { Annuity } from '../schemas/annuities.js';
import { longDate } from '../statePension/index.js';
import { taxYearLabel, taxYearOf } from '../taxYear.js';

export type AnnuityFacts = Pick<Annuity, 'id' | 'personId' | 'provider' | 'annualAmount' | 'amountAsAt' | 'increaseType' | 'increaseRate' | 'increaseCap' | 'endDate'>
  // used on death, from Phase 8; for now only noted
  & Partial<Pick<Annuity, 'jointLifePersonId' | 'jointLifeRate'>>
  // one bought in the projection (FAT-200): paid from its tax year, `firstYearShare` of a year's amount in that year
  & { bought?: { taxYear: number; firstYearShare: number; payment: string } };

export interface AnnuityYear {
  /** Taxable annuity income paid in the year. */
  amount: number;
  explanation: string;
}

const ratio = (n: number) => n.toFixed(4); // not-config: decimal places shown

/** The day after a date. */
function dayAfter(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10); // not-config: the YYYY-MM-DD part
}

/**
 * Whether an annuity is projected at all: one whose end date falls before the
 * projection's first tax year has finished, with a warning.
 */
export function annuityIsProjected(facts: AnnuityFacts, firstYear: number, name: string, warnings: string[]): boolean {
  if (facts.endDate && taxYearOf(facts.endDate) < firstYear) {
    warnings.push(`${name}’s ${facts.provider} annuity ended on ${longDate(facts.endDate)}, before the projection, so it isn’t projected.`);
    return false;
  }
  return true;
}

/**
 * What the annuity pays in `year`. `firstRefYear` is the earliest tax year
 * rates are known for: an amount dated before it rises from there.
 */
export function annuityInYear(facts: AnnuityFacts, year: number, rates: RateLookup, firstRefYear: number): AnnuityYear {
  const endYear = facts.endDate ? taxYearOf(facts.endDate) : null;
  if (endYear != null && year > endYear) return { amount: 0, explanation: '' };
  if (facts.bought && year < facts.bought.taxYear) return { amount: 0, explanation: '' };
  if (facts.bought && year === facts.bought.taxYear) {
    const amount = facts.annualAmount * facts.bought.firstYearShare;
    const paid = facts.bought.firstYearShare === 1 ? 'all of it this year' : facts.bought.firstYearShare === 0 ? 'nothing this year (the first payment is on 6 April)' : `${Math.round(facts.bought.firstYearShare * MONTHS_IN_A_YEAR)} monthly payments this year`;
    return { amount, explanation: `Bought on 6 April ${year}: ${formatMoney(facts.annualAmount)} a year, paid ${facts.bought.payment}, so ${paid}.` };
  }
  const ref = Math.min(year, Math.max(firstRefYear, taxYearOf(facts.amountAsAt)));
  const factor = indexationFactor(facts.increaseType, facts.increaseRate, facts.increaseCap, ref, year, rates);
  const months = year === endYear ? Math.min(MONTHS_IN_A_YEAR, wholeMonthsBetween(`${year}-04-06`, dayAfter(facts.endDate!))) : MONTHS_IN_A_YEAR;
  const amount = (facts.annualAmount * factor * months) / MONTHS_IN_A_YEAR;
  const increase = year > ref && facts.increaseType !== 'none' ? `, × ${ratio(factor)} with increases since ${taxYearLabel(ref)}` : '';
  const ending = year === endYear ? `; ends ${longDate(facts.endDate!)}: ${months} month${months === 1 ? '' : 's'} paid this year` : '';
  return { amount, explanation: `${formatMoney(facts.annualAmount)} a year (${longDate(facts.amountAsAt)})${increase}${ending}.` };
}
