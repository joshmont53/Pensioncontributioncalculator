// Defined benefit pension income (FAT-64): what a scheme pays in a tax year,
// and any tax-free cash when it starts. Pure; every rate comes from the
// resolved settings.
//
// Not yet being paid:
//   1. revaluation: the pension (in its as-at year's terms) rises each tax year
//      after that, up to and including the year it starts, by CPI, RPI (each
//      never below 0, and no more than any cap), a fixed rate, or not at all;
//   2. early or late: less the early retirement factor for each year before
//      normal retirement age, or plus the late factor for each year after,
//      simple and pro rata by month;
//   3. tax-free cash: £1 a year of pension given up buys the commutation
//      factor in cash. The most allowed is a quarter of the benefit's value
//      (20 × the pension left + the cash), so L ≤ ¼·20·P ÷ (1 − ¼ + ¼·20 ÷ c);
//      every choice is also capped at what's left of the person's Lump Sum
//      Allowance when it starts (FAT-69), so less pension is given up;
//   4. paid from the start date: whole months to 5 April in the first year,
//      rising each later year with the increases in payment.
// Already being paid: the amount at its as-at date, rising each later year
// with the increases in payment.

import type { YearConfig } from '../config/resolve.js';
import { ESCALATION_RATE_KEYS, type RateLookup } from '../escalation.js';
import { formatMoney } from '../money.js';
import type { DbIndexation, DbPension } from '../schemas/dbPensions.js';
import { longDate } from '../statePension/index.js';
import { AllowanceAccount, NO_ALLOWANCE_FACTS } from '../lumpSumAllowance/index.js';
import { settingNumber } from '../tax/settings.js';
import { taxYearLabel, taxYearOf } from '../taxYear.js';
import { DB_VALUATION_FACTOR, MONTHS_IN_A_YEAR, PCLS_FRACTION } from './rules.js';

export type DbPensionFacts = Pick<
  DbPension,
  | 'id' | 'personId' | 'schemeName' | 'annualPension' | 'pensionAsAt' | 'inPayment' | 'normalRetirementAge' | 'startAgeYears' | 'startAgeMonths'
  | 'revaluationType' | 'revaluationRate' | 'revaluationCap' | 'increaseType' | 'increaseRate' | 'increaseCap'
  | 'earlyRetirementFactor' | 'lateRetirementFactor' | 'commutationFactor' | 'taxFreeCash' | 'taxFreeCashAmount'
>
  // used on death, from Phase 8; for now only noted
  & Partial<Pick<DbPension, 'survivorRate'>>;

/** Looks up a year's settings (including years before the projection, for an amount's own year). */
export type DbSettingLookup = (year: number) => Pick<YearConfig, 'year' | 'values'>;

const pct = (r: number) => `${Number((r * 100).toFixed(2))}%`; // not-config: as a percentage, to 2 decimal places
const ratio = (n: number) => n.toFixed(4); // not-config: decimal places shown

/** `months` after a date; a day the month doesn't have becomes its last day. */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const index = m - 1 + months;
  const year = y + Math.floor(index / MONTHS_IN_A_YEAR);
  const month = ((index % MONTHS_IN_A_YEAR) + MONTHS_IN_A_YEAR) % MONTHS_IN_A_YEAR;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate(); // not-config: day 0 of the next month is this month's last day
  return new Date(Date.UTC(year, month, Math.min(d, last))).toISOString().slice(0, 10); // not-config: the YYYY-MM-DD part
}

/** Whole months from one date to another (0 if the second is earlier). */
export function wholeMonthsBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  return Math.max(0, (ty - fy) * MONTHS_IN_A_YEAR + (tm - fm) - (td < fd ? 1 : 0));
}

/** One year's rise for revaluation or an increase in payment: CPI or RPI (never below 0, capped), a fixed rate, or none. */
export function indexationRate(type: DbIndexation, rate: number | null, cap: number | null, year: number, rates: RateLookup): number {
  if (type === 'none') return 0;
  if (type === 'fixed') return rate ?? 0;
  const r = Math.max(0, rates(ESCALATION_RATE_KEYS[type], year));
  return cap == null ? r : Math.min(cap, r);
}

/** The compounded rise from `from` to `to` (1 if `to` isn't later). */
export function indexationFactor(type: DbIndexation, rate: number | null, cap: number | null, from: number, to: number, rates: RateLookup): number {
  let f = 1;
  for (let y = from + 1; y <= to; y++) f *= 1 + indexationRate(type, rate, cap, y, rates);
  return f;
}

/**
 * The most tax-free cash for a pension of `pension` a year at commutation factor `c`:
 * L ≤ ¼ × (20 × (P − L/c) + L).
 */
export function maximumTaxFreeCash(pension: number, c: number): number {
  return (PCLS_FRACTION * DB_VALUATION_FACTOR * pension) / (1 - PCLS_FRACTION + (PCLS_FRACTION * DB_VALUATION_FACTOR) / c);
}

/** Early or late: the multiplier for taking it `monthsEarly` before (negative: after) normal retirement age. */
export function earlyLateMultiplier(facts: Pick<DbPensionFacts, 'earlyRetirementFactor' | 'lateRetirementFactor'>, monthsEarly: number): number {
  if (monthsEarly > 0) return Math.max(0, 1 - (facts.earlyRetirementFactor * monthsEarly) / MONTHS_IN_A_YEAR);
  return 1 + (facts.lateRetirementFactor * -monthsEarly) / MONTHS_IN_A_YEAR;
}

export interface DbPensionPlan {
  facts: DbPensionFacts;
  /** The day it starts; null if it's already being paid. */
  start: string | null;
  /** Months before normal retirement age it's taken (negative: after). */
  monthsEarly: number;
  /** Worked out once, the first time it's needed (it depends on the settings). */
  atStart?: DbAtStart;
}

interface DbAtStart {
  startYear: number;
  /** Revaluation to the start, and the early/late multiplier. */
  revaluation: number;
  multiplier: number;
  /** Pension at the start before tax-free cash, the cash, and the pension left. */
  full: number;
  lumpSum: number;
  residual: number;
  explanation: string;
  lumpExplanation: string;
}

/** Plans a scheme for a person born `dateOfBirth`. Problems become warnings (and null when nothing can be projected). */
export function planDbPension(facts: DbPensionFacts, dateOfBirth: string | null, firstYear: number, name: string, warnings: string[]): DbPensionPlan | null {
  if (facts.inPayment) return { facts, start: null, monthsEarly: 0 };
  if (!dateOfBirth) {
    warnings.push(`${name}’s ${facts.schemeName} pension isn’t projected: it needs their date of birth to know when it starts.`);
    return null;
  }
  const nraMonths = facts.normalRetirementAge * MONTHS_IN_A_YEAR;
  const startMonths = facts.startAgeYears == null ? nraMonths : facts.startAgeYears * MONTHS_IN_A_YEAR + facts.startAgeMonths;
  const start = addMonths(dateOfBirth, startMonths);
  if (taxYearOf(start) < firstYear) {
    warnings.push(`${name}’s ${facts.schemeName} pension would have started on ${longDate(start)}, before the projection: mark it as being paid and enter the amount paid. It isn’t projected.`);
    return null;
  }
  return { facts, start, monthsEarly: nraMonths - startMonths };
}

/** Age in years and months, e.g. "62", "62 and 6 months". */
const ageText = (months: number) => {
  const y = Math.floor(months / MONTHS_IN_A_YEAR);
  const m = months % MONTHS_IN_A_YEAR;
  return m ? `${y} and ${m} month${m === 1 ? '' : 's'}` : String(y);
};
/** A length of time, e.g. "3 years", "1 year and 6 months", "4 months". */
const durationText = (months: number) => {
  const y = Math.floor(months / MONTHS_IN_A_YEAR);
  const m = months % MONTHS_IN_A_YEAR;
  const years = y ? `${y} year${y === 1 ? '' : 's'}` : '';
  const ms = m ? `${m} month${m === 1 ? '' : 's'}` : '';
  return [years, ms].filter(Boolean).join(' and ');
};

function workOutStart(
  plan: DbPensionPlan, settings: DbSettingLookup, rates: RateLookup, firstRefYear: number, warnings: string[], name: string, allowance: AllowanceAccount,
): DbAtStart {
  const f = plan.facts;
  const start = plan.start!;
  const startYear = taxYearOf(start);
  const ref = Math.min(startYear, Math.max(firstRefYear, taxYearOf(f.pensionAsAt)));
  const revaluation = indexationFactor(f.revaluationType, f.revaluationRate, f.revaluationCap, ref, startYear, rates);
  const multiplier = earlyLateMultiplier(f, plan.monthsEarly);
  const full = f.annualPension * revaluation * multiplier;

  const cfg = settings(startYear);
  const startAgeMonths = f.normalRetirementAge * MONTHS_IN_A_YEAR - plan.monthsEarly;
  const nmpa = settingNumber(cfg, 'pensions.normalMinimumPensionAge');
  if (startAgeMonths < nmpa * MONTHS_IN_A_YEAR) {
    warnings.push(`${name}’s ${f.schemeName} pension starts at ${ageText(startAgeMonths)}, before the normal minimum pension age (${nmpa} in ${taxYearLabel(startYear)}). That needs a protected pension age or ill health; it’s projected as entered.`);
  }

  let lumpSum = 0;
  let lumpExplanation = '';
  if (f.taxFreeCash !== 'none' && f.commutationFactor) {
    const c = f.commutationFactor;
    const max = maximumTaxFreeCash(full, c);
    lumpSum = f.taxFreeCash === 'maximum' ? max : Math.min(f.taxFreeCashAmount ?? 0, max);
    if (f.taxFreeCash === 'amount' && (f.taxFreeCashAmount ?? 0) > max) {
      warnings.push(`${name}’s ${f.schemeName} tax-free cash of ${formatMoney(f.taxFreeCashAmount!)} is more than the most allowed (${formatMoney(max)}), so the most allowed is used.`);
    }
    const due = lumpSum;
    const left = allowance.left(cfg);
    lumpSum = allowance.take(cfg, startYear, due);
    const capped = lumpSum < due;
    if (capped) {
      warnings.push(lumpSum > 0
        ? `${name}’s ${f.schemeName} tax-free cash is capped at the ${formatMoney(left)} left of their Lump Sum Allowance in ${taxYearLabel(startYear)} (${formatMoney(due)} wanted), so less pension is given up.`
        : `${name}’s ${f.schemeName} pension pays no tax-free cash: their Lump Sum Allowance is used up by ${taxYearLabel(startYear)}, so no pension is given up for it.`);
    }
    const what = `${f.taxFreeCash === 'maximum' ? 'The most allowed' : 'As chosen'}${capped ? `, ${formatMoney(due)}, capped at the ${formatMoney(left)} of the Lump Sum Allowance left` : ''}`;
    lumpExplanation = lumpSum > 0 ? `${what}: ${formatMoney(lumpSum)} for ${formatMoney(lumpSum / c)} a year of pension at a commutation factor of ${c}. Tax-free.` : '';
  }
  const residual = full - (lumpSum && f.commutationFactor ? lumpSum / f.commutationFactor : 0);

  const parts = [`${formatMoney(f.annualPension)} a year at ${f.normalRetirementAge} (${longDate(f.pensionAsAt)})`];
  if (startYear > ref && f.revaluationType !== 'none') parts.push(`revalued × ${ratio(revaluation)} to ${taxYearLabel(startYear)}`);
  if (plan.monthsEarly > 0) parts.push(`taken at ${ageText(startAgeMonths)}, ${durationText(plan.monthsEarly)} early: less ${pct((f.earlyRetirementFactor * plan.monthsEarly) / MONTHS_IN_A_YEAR)}`);
  if (plan.monthsEarly < 0) parts.push(`taken at ${ageText(startAgeMonths)}, ${durationText(-plan.monthsEarly)} late: plus ${pct((f.lateRetirementFactor * -plan.monthsEarly) / MONTHS_IN_A_YEAR)}`);
  if (lumpSum > 0) parts.push(`less ${formatMoney(full - residual)} a year given up for tax-free cash`);
  return { startYear, revaluation, multiplier, full, lumpSum, residual, explanation: `${parts.join('; ')}: ${formatMoney(residual)} a year from ${longDate(start)}`, lumpExplanation };
}

export interface DbPensionYear {
  /** Taxable pension paid in the year. */
  pension: number;
  /** Tax-free cash paid in the year (the start year only). */
  lumpSum: number;
  explanation: string;
  lumpExplanation: string;
}

const NOTHING: DbPensionYear = { pension: 0, lumpSum: 0, explanation: '', lumpExplanation: '' };

/**
 * What the scheme pays in `year`. Warnings about the start (minimum pension
 * age, caps) are added once, the first time it's worked out; that's when any
 * tax-free cash is taken from `allowance` (the person's Lump Sum Allowance
 * account; left out: the standard allowance, with none used).
 */
export function dbPensionInYear(
  plan: DbPensionPlan, year: number, settings: DbSettingLookup, rates: RateLookup, firstRefYear: number, warnings: string[] = [], name = '',
  allowance?: AllowanceAccount,
): DbPensionYear {
  const f = plan.facts;
  const increases = (from: number) => indexationFactor(f.increaseType, f.increaseRate, f.increaseCap, from, year, rates);
  const increaseText = (from: number, factor: number) => (year > from && f.increaseType !== 'none' ? `, × ${ratio(factor)} with increases since ${taxYearLabel(from)}` : '');

  if (!plan.start) {
    const ref = Math.min(year, Math.max(firstRefYear, taxYearOf(f.pensionAsAt)));
    const factor = increases(ref);
    return { pension: f.annualPension * factor, lumpSum: 0, explanation: `Being paid: ${formatMoney(f.annualPension)} a year (${longDate(f.pensionAsAt)})${increaseText(ref, factor)}.`, lumpExplanation: '' };
  }

  if (year < taxYearOf(plan.start)) return NOTHING;
  plan.atStart ??= workOutStart(plan, settings, rates, firstRefYear, warnings, name, allowance ?? new AllowanceAccount(NO_ALLOWANCE_FACTS));
  const s = plan.atStart;
  const factor = increases(s.startYear);
  const months = year === s.startYear ? Math.min(MONTHS_IN_A_YEAR, wholeMonthsBetween(plan.start, `${year + 1}-04-06`)) : MONTHS_IN_A_YEAR;
  const pension = (s.residual * factor * months) / MONTHS_IN_A_YEAR;
  const monthsText = months < MONTHS_IN_A_YEAR ? `; ${months} month${months === 1 ? '' : 's'} paid this year` : '';
  return {
    pension,
    lumpSum: year === s.startYear ? s.lumpSum : 0,
    explanation: `${s.explanation}${increaseText(s.startYear, factor)}${monthsText}.`,
    lumpExplanation: year === s.startYear ? s.lumpExplanation : '',
  };
}
