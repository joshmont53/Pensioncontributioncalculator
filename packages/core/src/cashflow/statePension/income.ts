// State Pension income (FAT-63): what a person's State Pension record pays in
// a tax year. Pure; every figure comes from the resolved settings.
//
// New State Pension (reached State Pension age on or after 6 April 2016):
//   * a DWP forecast (or the amount being paid) takes priority. It is in the
//     full rate's terms of its own tax year, so it rises with the full rate:
//     forecast × full rate this year / full rate in the forecast's year.
//   * otherwise from qualifying years: full rate × min(years, 35) / 35, and
//     nothing under 10 years. Years still to come are added before State
//     Pension age (see qualifiesForYear), and stop at the tax year before it.
//   * deferral: claimed `deferralYears` after State Pension age, increased by
//     the deferral setting for every 9 whole weeks put off (pro rata, nothing
//     under 9 weeks). The extra rises with CPI after it is claimed.
// Reached State Pension age before 6 April 2016: the basic State Pension being
// paid rises with the full basic rate (the triple lock), and any additional
// State Pension with CPI.
//
// Paid weekly: a full year is 52 weeks; the first year counts the whole weeks
// from the day it starts to 5 April.

import type { YearConfig } from '../config/resolve.js';
import { escalationFactor, type RateLookup } from '../escalation.js';
import { formatMoney } from '../money.js';
import type { Sex } from '../schemas/common.js';
import type { StatePension } from '../schemas/statePensions.js';
import { settingNumber } from '../tax/settings.js';
import { taxYearLabel, taxYearOf } from '../taxYear.js';
import { longDate, type StatePensionAge } from './index.js';
import {
  DAYS_IN_A_WEEK, DEFERRAL_WEEKS_PER_STEP, FULL_RATE_YEARS, MINIMUM_YEARS, NEW_STATE_PENSION_BORN_FROM, WEEKS_IN_A_YEAR,
} from './rules.js';

export type StatePensionFacts = Pick<
  StatePension,
  'id' | 'personId' | 'forecastWeekly' | 'basicWeekly' | 'additionalWeekly' | 'weeklyAsAt' | 'qualifyingYears' | 'qualifyingYearsAsAt' | 'continueAccruing' | 'deferralYears'
>;

export type StatePensionScheme = 'new' | 'pre2016';

/** Which State Pension someone gets, from date of birth and sex; null if that can't be told. */
export function statePensionScheme(dateOfBirth: string | null, sex: Sex | null): StatePensionScheme | null {
  if (!dateOfBirth) return null;
  const { male, female } = NEW_STATE_PENSION_BORN_FROM;
  const [earliest, latest] = male < female ? [male, female] : [female, male];
  if (dateOfBirth >= latest) return 'new';
  if (dateOfBirth < earliest) return 'pre2016';
  if (!sex) return null;
  return dateOfBirth >= NEW_STATE_PENSION_BORN_FROM[sex] ? 'new' : 'pre2016';
}

/** Whole weeks from one date to another (ISO dates). */
export function wholeWeeksBetween(from: string, to: string): number {
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000; // not-config: ms in a day
  return Math.max(0, Math.floor(days / DAYS_IN_A_WEEK));
}

/** The same day `years` later (29 February → 28 February in other years). */
function addYears(date: string, years: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const target = new Date(Date.UTC(y + years, m - 1, d));
  if (target.getUTCMonth() !== m - 1) target.setUTCDate(0); // not-config: rolled into the next month, so step back to its last day
  return target.toISOString().slice(0, 10); // not-config: the YYYY-MM-DD part
}

/** Weeks paid in `year` for a pension starting on `start` (null: started before the projection). */
export function weeksPaidIn(year: number, start: string | null): number {
  if (start == null || taxYearOf(start) < year) return WEEKS_IN_A_YEAR;
  if (taxYearOf(start) > year) return 0;
  return Math.min(WEEKS_IN_A_YEAR, wholeWeeksBetween(start, `${year + 1}-04-06`));
}

/**
 * Whether a tax year before State Pension age counts as a qualifying year:
 * employment earnings at least the lower earnings limit for 52 weeks, or
 * self-employed profits at least the small profits threshold.
 */
export function qualifiesForYear(earnings: { employment: number; selfEmployedProfits: number }, cfg: Pick<YearConfig, 'year' | 'values'>): { qualifies: boolean; reason: string } {
  const lel = settingNumber(cfg, 'ni.lowerEarningsLimitWeekly') * WEEKS_IN_A_YEAR;
  const spt = settingNumber(cfg, 'ni.class2SmallProfitsThreshold');
  if (earnings.employment > 0 && earnings.employment >= lel) {
    return { qualifies: true, reason: `employment earnings of ${formatMoney(earnings.employment)} reach the lower earnings limit (${formatMoney(lel)} a year)` };
  }
  if (earnings.selfEmployedProfits > 0 && earnings.selfEmployedProfits >= spt) {
    return { qualifies: true, reason: `self-employed profits of ${formatMoney(earnings.selfEmployedProfits)} reach the small profits threshold (${formatMoney(spt)})` };
  }
  return { qualifies: false, reason: '' };
}

/** Everything about a person's State Pension that doesn't change year to year. */
export interface StatePensionPlan {
  facts: StatePensionFacts;
  scheme: StatePensionScheme;
  /** State Pension age (new State Pension only; null date: reached before October 2020). */
  spa: StatePensionAge | null;
  /** The day payment starts (State Pension age plus any deferral); null if it started before the projection could say. */
  start: string | null;
  /** Whole weeks deferred, and the increase that gives (new State Pension). */
  deferredWeeks: number;
  /** The first tax year whose qualifying year is added (from the years' date), and the last (the tax year before State Pension age). */
  accrueFrom: number | null;
  accrueTo: number | null;
  /** Qualifying years so far: the entered years plus those added as the projection runs. */
  years: number | null;
}

/** Plans a record. Problems become warnings (and a null plan when nothing can be projected). */
export function planStatePension(
  facts: StatePensionFacts, scheme: StatePensionScheme, spa: StatePensionAge | null, firstYear: number, name: string, warnings: string[],
): StatePensionPlan | null {
  if (scheme === 'pre2016') {
    if (facts.basicWeekly == null && facts.additionalWeekly == null) {
      warnings.push(`${name} reached State Pension age before 6 April 2016, so their State Pension needs the basic and additional amounts being paid. It isn’t projected.`);
      return null;
    }
    if (facts.deferralYears > 0) warnings.push(`${name} reached State Pension age before 6 April 2016, so their State Pension is treated as being paid now: the deferral entered isn’t used.`);
    return { facts, scheme, spa: null, start: null, deferredWeeks: 0, accrueFrom: null, accrueTo: null, years: null };
  }
  if (facts.forecastWeekly == null && facts.qualifyingYears == null) {
    warnings.push(`${name} is on the new State Pension, which needs a forecast or qualifying years (the pre-2016 amounts entered don’t apply). It isn’t projected.`);
    return null;
  }
  const spaDate = spa?.date ?? null;
  if (spaDate == null && facts.deferralYears > 0) {
    warnings.push(`${name} reached State Pension age before October 2020, so their State Pension is treated as being paid now: the deferral entered isn’t used.`);
  }
  const start = spaDate == null ? null : facts.deferralYears > 0 ? addYears(spaDate, facts.deferralYears) : spaDate;
  const deferredWeeks = spaDate && start ? wholeWeeksBetween(spaDate, start) : 0;

  let accrueFrom: number | null = null;
  let accrueTo: number | null = null;
  if (facts.forecastWeekly == null && facts.qualifyingYears != null && facts.qualifyingYearsAsAt && spaDate) {
    accrueFrom = taxYearOf(facts.qualifyingYearsAsAt);
    accrueTo = taxYearOf(spaDate) - 1;
    if (accrueFrom < firstYear && accrueFrom <= accrueTo) {
      if (!facts.continueAccruing) {
        warnings.push(`${name}’s qualifying years are counted to ${longDate(facts.qualifyingYearsAsAt)}. Tax years from ${taxYearLabel(accrueFrom)} to the start of the projection aren’t added, because no earnings are modelled for them.`);
        accrueFrom = firstYear;
      }
    }
  }
  let years = facts.forecastWeekly == null ? facts.qualifyingYears : null;
  if (years != null && accrueFrom != null && accrueTo != null && accrueFrom < firstYear) {
    // credits or voluntary contributions: the years before the projection count too, added now
    years += Math.max(0, Math.min(accrueTo, firstYear - 1) - accrueFrom + 1);
    accrueFrom = firstYear;
  }
  return { facts, scheme, spa, start, deferredWeeks, accrueFrom, accrueTo, years };
}

/** Whether `year` is one in which a qualifying year can be added. */
export function canAccrueIn(plan: StatePensionPlan, year: number): boolean {
  return plan.accrueFrom != null && plan.accrueTo != null && year >= plan.accrueFrom && year <= plan.accrueTo;
}

export interface StatePensionYear {
  amount: number;
  weekly: number;
  weeks: number;
  explanation: string;
  /** Set when nothing is paid for a reason worth saying (fewer than 10 years). */
  note?: string;
}

/** Looks up a setting in any resolved year (including years before the projection, for a forecast's own year). */
export type SettingLookup = (year: number) => Pick<YearConfig, 'year' | 'values'>;

const ratio = (n: number) => n.toFixed(4); // not-config: decimal places shown

/** What the State Pension pays in `year` (zero before it starts). */
export function statePensionInYear(plan: StatePensionPlan, year: number, settings: SettingLookup, rates: RateLookup, firstRefYear: number): StatePensionYear {
  const weeks = weeksPaidIn(year, plan.start);
  const f = plan.facts;
  const cfg = settings(year);
  const weeksText = weeks === WEEKS_IN_A_YEAR ? `${weeks} weeks` : `${weeks} weeks (from ${longDate(plan.start!)})`;
  /** The tax year a weekly amount is in the terms of (never before the tax tables start, nor after this year). */
  const refYear = (date: string) => Math.min(year, Math.max(firstRefYear, taxYearOf(date)));

  if (plan.scheme === 'pre2016') {
    const ref = refYear(f.weeklyAsAt!);
    const basicFactor = settingNumber(cfg, 'statePension.basicFullWeekly') / settingNumber(settings(ref), 'statePension.basicFullWeekly');
    const cpiFactor = escalationFactor({ escalationType: 'cpi', escalationRate: null }, ref, year, rates);
    const basic = (f.basicWeekly ?? 0) * basicFactor;
    const additional = (f.additionalWeekly ?? 0) * cpiFactor;
    const weekly = basic + additional;
    const parts = [
      f.basicWeekly != null ? `basic ${formatMoney(f.basicWeekly)} a week in ${taxYearLabel(ref)}${year > ref ? `, × ${ratio(basicFactor)} with the full basic rate` : ''}` : null,
      f.additionalWeekly != null ? `additional ${formatMoney(f.additionalWeekly)} a week${year > ref ? `, × ${ratio(cpiFactor)} with CPI` : ''}` : null,
    ].filter(Boolean).join('; ');
    return { amount: weekly * weeks, weekly, weeks, explanation: `Pre-2016 State Pension: ${parts}. ${formatMoney(weekly)} a week × ${weeksText}.` };
  }

  if (weeks === 0) return { amount: 0, weekly: 0, weeks: 0, explanation: '' };
  const full = settingNumber(cfg, 'statePension.newFullWeekly');
  let baseWeekly: number;
  let how: string;
  if (f.forecastWeekly != null) {
    const ref = refYear(f.weeklyAsAt!);
    const factor = full / settingNumber(settings(ref), 'statePension.newFullWeekly');
    baseWeekly = f.forecastWeekly * factor;
    how = `Forecast ${formatMoney(f.forecastWeekly)} a week (${longDate(f.weeklyAsAt!)})${year > ref ? `, × ${ratio(factor)} with the full rate` : ''}`;
  } else {
    const years = plan.years ?? 0;
    if (years < MINIMUM_YEARS) {
      return { amount: 0, weekly: 0, weeks, explanation: '', note: `No State Pension: ${years} qualifying year${years === 1 ? '' : 's'}, fewer than the ${MINIMUM_YEARS} needed.` };
    }
    const counted = Math.min(years, FULL_RATE_YEARS);
    baseWeekly = (full * counted) / FULL_RATE_YEARS;
    how = counted === FULL_RATE_YEARS
      ? `Full rate ${formatMoney(full)} a week (${years} qualifying years)`
      : `${counted} of ${FULL_RATE_YEARS} qualifying years × full rate ${formatMoney(full)} a week`;
  }

  let extra = 0;
  let extraText = '';
  if (plan.deferredWeeks >= DEFERRAL_WEEKS_PER_STEP && plan.start) {
    const claimYear = taxYearOf(plan.start);
    const increase = (plan.deferredWeeks / DEFERRAL_WEEKS_PER_STEP) * settingNumber(settings(claimYear), 'statePension.deferralIncreasePer9Weeks');
    // the extra is fixed when claimed (on that year's weekly amount), then rises with CPI
    const atClaim = year === claimYear ? baseWeekly : statePensionInYear({ ...plan, deferredWeeks: 0 }, claimYear, settings, rates, firstRefYear).weekly;
    const cpi = escalationFactor({ escalationType: 'cpi', escalationRate: null }, claimYear, year, rates);
    extra = atClaim * increase * cpi;
    extraText = `, plus ${formatMoney(extra)} for ${plan.deferredWeeks} weeks deferred (+${(increase * 100).toFixed(2)}%${year > claimYear ? `, × ${ratio(cpi)} with CPI` : ''})`; // not-config: as a percentage
  }
  const weekly = baseWeekly + extra;
  return { amount: weekly * weeks, weekly, weeks, explanation: `${how}${extraText}: ${formatMoney(weekly)} a week × ${weeksText}.` };
}
