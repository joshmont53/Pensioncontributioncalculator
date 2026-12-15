// Employee and self-employed National Insurance (FAT-58).
//
// Class 1 (employee, primary): main rate on each job's earnings between the
// primary threshold and the upper earnings limit, upper rate above. Worked out
// on the year's earnings as a whole (the annual basis), job by job: payroll
// uses pay periods, which can differ when pay is uneven.
//   • Two or more jobs: capped at the annual maximum (SSCR 2001 reg 21):
//     53 weeks of the main-rate band at the main rate, plus everything else at
//     the upper rate.
//   • Nothing on earnings from State Pension age (SSCBA 1992 s6(1)). In the
//     year it is reached, earnings are taken to be spread evenly through the
//     year: only the share before that day counts, against the same share of
//     the thresholds (as payroll's pay periods would).
//
// Class 4 (self-employed): main rate on profits between the lower and upper
// profits limits, upper rate above (SSCBA 1992 s15).
//   • Nothing for a year in which the person is over State Pension age at its
//     start (6 April); the year it is reached still pays (SSCR 2001 reg 93).
//   • When Class 1 is also paid, capped at the annual maximum (reg 100):
//     Class 1 at the main rate uses up some of the Class 4 main-rate band.
//
// Class 2 is voluntary only since 6 April 2024, so isn't charged. NI is never
// charged on pensions, dividends, property income, savings or gains: only
// employment earnings and trading profits come in. NI is UK-wide.

import type { YearConfig } from '../config/resolve.js';
import { longDate, type StatePensionAge } from '../statePension/index.js';
import { taxYearLabel } from '../taxYear.js';
import { settingNumber } from './settings.js';

export interface NationalInsuranceSettings {
  primaryThreshold: number;
  upperEarningsLimit: number;
  employeeMainRate: number;
  employeeUpperRate: number;
  class4LowerProfitsLimit: number;
  class4UpperProfitsLimit: number;
  class4MainRate: number;
  class4UpperRate: number;
}

/** A year's NI settings, from the resolved config. */
export function nationalInsuranceSettings(year: Pick<YearConfig, 'year' | 'values'>): NationalInsuranceSettings {
  return {
    primaryThreshold: settingNumber(year, 'ni.primaryThreshold'),
    upperEarningsLimit: settingNumber(year, 'ni.upperEarningsLimit'),
    employeeMainRate: settingNumber(year, 'ni.employeeMainRate'),
    employeeUpperRate: settingNumber(year, 'ni.employeeUpperRate'),
    class4LowerProfitsLimit: settingNumber(year, 'ni.class4LowerProfitsLimit'),
    class4UpperProfitsLimit: settingNumber(year, 'ni.class4UpperProfitsLimit'),
    class4MainRate: settingNumber(year, 'ni.class4MainRate'),
    class4UpperRate: settingNumber(year, 'ni.class4UpperRate'),
  };
}

export interface NationalInsuranceInput {
  /** Tax year (2026 = 2026/27). */
  taxYear: number;
  /** Each job's earnings for the year (salary and bonus), one entry per employment. */
  employmentEarnings: readonly number[];
  /** Trading profits after the trading allowance, plus partnership profit shares. */
  class4Profits: number;
  /** Null when unknown (no date of birth): charged as if under State Pension age all year. */
  statePensionAge: StatePensionAge | null;
}

export interface Class1Job {
  earnings: number;
  /** The share of the earnings before State Pension age: the part NI is charged on. */
  chargeableEarnings: number;
  mainRateAmount: number;
  upperRateAmount: number;
  main: number;
  upper: number;
}

export interface Class1Result {
  jobs: Class1Job[];
  /** Share of the year before State Pension age (1 = all of it, 0 = none). */
  shareOfYearBeforeStatePensionAge: number;
  /** Annual maximum with two or more jobs (reg 21); null with one job. */
  annualMaximum: number | null;
  /** Taken off by the annual maximum. */
  annualMaximumReduction: number;
  /** Paid at the main rate, after the annual maximum (this is what reduces the Class 4 maximum). */
  mainRatePaid: number;
  total: number;
}

export interface Class4Result {
  profits: number;
  /** Over State Pension age at the start of the year: nothing to pay. */
  overStatePensionAge: boolean;
  mainRateAmount: number;
  upperRateAmount: number;
  /** Before the annual maximum. */
  main: number;
  upper: number;
  /** Annual maximum when Class 1 is paid too (reg 100); null when there's no Class 1. */
  annualMaximum: number | null;
  annualMaximumReduction: number;
  total: number;
}

export interface NationalInsuranceResult {
  class1: Class1Result;
  class4: Class4Result;
  total: number;
  /** Things the adviser should know about these figures. */
  notes: string[];
}

export const ANNUAL_BASIS_NOTE =
  'Employee National Insurance is worked out on the year’s earnings as a whole. Payroll works it out each pay period, so a year with uneven pay (a large bonus month, or a job starting part-way through the year) can come out differently.';

/** Said in the year State Pension age is reached, for whichever classes the person pays. */
export function statePensionAgeNote(date: string, year: number, employed: boolean, selfEmployed: boolean): string {
  const parts = [`State Pension age is reached on ${longDate(date)}, during ${taxYearLabel(year)}.`];
  if (employed) parts.push('Employee National Insurance is charged only on earnings before then, taken as spread evenly through the year.');
  if (selfEmployed) parts.push(`Class 4 is still due in full for ${taxYearLabel(year)} and stops from ${taxYearLabel(year + 1)}.`);
  return parts.join(' ');
}

const DAY = 86_400_000; // not-config: milliseconds in a day
const TAX_YEAR_START_MONTH = 3; // not-config(not a tax figure): April (0-based month), the tax year starts 6 April
const TAX_YEAR_START_DAY = 6; // not-config(not a tax figure): the tax year starts 6 April
const WEEKS_IN_ANNUAL_MAXIMUM = 53; // not-config: SSCR 2001 reg 21, step 1
const WEEKS_IN_YEAR = 52; // not-config: weekly thresholds are the annual ones over 52, rounded up to £1 as published

/** Everyone born before 6 October 1954 had reached State Pension age by this date. */
const STATE_PENSION_AGE_ALL_REACHED_BY = '2020-10-06';

const startOf = (year: number) => Date.UTC(year, TAX_YEAR_START_MONTH, TAX_YEAR_START_DAY);
const dateMs = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};

/** Share of the tax year before State Pension age is reached. */
export function shareOfYearBeforeStatePensionAge(year: number, spa: StatePensionAge | null): number {
  if (spa === null) return 1;
  if (spa.date === null) {
    if (startOf(year) < dateMs(STATE_PENSION_AGE_ALL_REACHED_BY)) throw new Error(`State Pension age for people born before 6 October 1954 isn’t worked out, so ${taxYearLabel(year)} can’t be`);
    return 0;
  }
  const start = startOf(year);
  const end = startOf(year + 1);
  const reached = dateMs(spa.date);
  if (reached <= start) return 0;
  if (reached >= end) return 1;
  return Math.round((reached - start) / DAY) / Math.round((end - start) / DAY);
}

const nonNegative = (x: number, what: string) => {
  if (!(x >= 0) || !Number.isFinite(x)) throw new Error(`${what} must be zero or more`);
  return x;
};
const clamp = (x: number, lo: number, hi: number) => Math.min(Math.max(x, lo), Math.max(lo, hi));

function class1(earnings: readonly number[], share: number, s: NationalInsuranceSettings): Class1Result {
  const pt = s.primaryThreshold * share;
  const uel = s.upperEarningsLimit * share;
  const jobs = earnings.map((e): Class1Job => {
    const chargeable = nonNegative(e, 'Earnings') * share;
    const mainRateAmount = clamp(chargeable - pt, 0, uel - pt);
    const upperRateAmount = Math.max(0, chargeable - Math.max(uel, pt));
    return {
      earnings: e, chargeableEarnings: chargeable, mainRateAmount, upperRateAmount,
      main: mainRateAmount * s.employeeMainRate, upper: upperRateAmount * s.employeeUpperRate,
    };
  });
  const main = jobs.reduce((t, j) => t + j.main, 0);
  const normal = main + jobs.reduce((t, j) => t + j.upper, 0);
  if (jobs.length < 2) return { jobs, shareOfYearBeforeStatePensionAge: share, annualMaximum: null, annualMaximumReduction: 0, mainRatePaid: main, total: normal };

  // reg 21: S1 = 53 × (weekly UEL − weekly PT); S2 = S1 at the main rate; S3 = everyone's main-rate band;
  // S5 = (S3 − S1) at the upper rate, if positive; S7 = earnings above the UEL at the upper rate
  const weekly = (annual: number) => Math.ceil(annual / WEEKS_IN_YEAR);
  const s1 = WEEKS_IN_ANNUAL_MAXIMUM * Math.max(0, weekly(s.upperEarningsLimit) - weekly(s.primaryThreshold));
  const s2 = s1 * s.employeeMainRate;
  const s3 = jobs.reduce((t, j) => t + j.mainRateAmount, 0);
  const s5 = Math.max(0, s3 - s1) * s.employeeUpperRate;
  const s7 = jobs.reduce((t, j) => t + j.upperRateAmount, 0) * s.employeeUpperRate;
  const maximum = s2 + s5 + s7;
  const total = Math.min(normal, maximum);
  return {
    jobs, shareOfYearBeforeStatePensionAge: share, annualMaximum: maximum, annualMaximumReduction: normal - total,
    mainRatePaid: Math.min(main, s2), total,
  };
}

function class4(profits: number, overSpa: boolean, class1MainPaid: number, class1Paid: boolean, s: NationalInsuranceSettings): Class4Result {
  const lpl = s.class4LowerProfitsLimit;
  const upl = Math.max(s.class4UpperProfitsLimit, lpl);
  const nil = { profits, overStatePensionAge: overSpa, mainRateAmount: 0, upperRateAmount: 0, main: 0, upper: 0, annualMaximum: null, annualMaximumReduction: 0, total: 0 };
  if (overSpa) return nil;
  const mainRateAmount = clamp(profits - lpl, 0, upl - lpl);
  const upperRateAmount = Math.max(0, profits - upl);
  const main = mainRateAmount * s.class4MainRate;
  const upper = upperRateAmount * s.class4UpperRate;
  const normal = main + upper;
  if (!class1Paid) return { ...nil, mainRateAmount, upperRateAmount, main, upper, total: normal };

  // reg 100: step 4 = the main-rate band at the Class 4 main rate, less Class 1 paid at the main rate.
  // Its profits equivalent (step 5) comes off the main-rate band (steps 6–8); profits above the UPL pay
  // the upper rate (step 9).
  const step4 = (upl - lpl) * s.class4MainRate - class1MainPaid;
  const left = Math.max(0, step4);
  const step5 = left > 0 ? left / s.class4MainRate : 0;
  const step8 = Math.max(0, mainRateAmount - step5) * s.class4UpperRate;
  const maximum = left + step8 + upper;
  const total = Math.min(normal, maximum);
  return { ...nil, mainRateAmount, upperRateAmount, main, upper, annualMaximum: maximum, annualMaximumReduction: normal - total, total };
}

/** A person's employee (Class 1) and self-employed (Class 4) National Insurance for a tax year. */
export function nationalInsurance(input: NationalInsuranceInput, s: NationalInsuranceSettings): NationalInsuranceResult {
  const profits = nonNegative(input.class4Profits, 'Class 4 profits');
  const share = shareOfYearBeforeStatePensionAge(input.taxYear, input.statePensionAge);
  const c1 = class1(input.employmentEarnings, share, s);
  const c4 = class4(profits, share === 0, c1.mainRatePaid, c1.total > 0, s);

  const employed = input.employmentEarnings.some((e) => e > 0);
  const notes: string[] = [];
  if (employed) notes.push(ANNUAL_BASIS_NOTE);
  if (share > 0 && share < 1 && (employed || profits > 0)) {
    notes.push(statePensionAgeNote(input.statePensionAge!.date!, input.taxYear, employed, profits > 0));
  }
  return { class1: c1, class4: c4, total: c1.total + c4.total, notes };
}
