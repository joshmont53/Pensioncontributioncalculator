// Default life expectancy (FAT-48): ONS cohort expectation of life, by sex,
// exact age and calendar year. The adviser can override the result per case
// (case_person_profiles.age_at_death).
//
// Method: exact age on the case's valuation date (interpolated between whole
// ages); the table year is the valuation date's calendar year, kept within the
// table's years; from 100 on, the age-100 figure. Age at death is
// round(exact age + expectation).

import type { Sex } from '../schemas/common.js';
import { ageOn } from '../household.js';
import { ONS_COHORT_EX, ONS_COHORT_FIRST_YEAR, ONS_COHORT_LAST_YEAR, ONS_COHORT_MAX_AGE, ONS_COHORT_SOURCE } from './onsCohort.js';

export { ONS_COHORT_EX, ONS_COHORT_FIRST_YEAR, ONS_COHORT_LAST_YEAR, ONS_COHORT_MAX_AGE, ONS_COHORT_SOURCE };

const DAY = 86_400_000; // not-config: milliseconds in a day
const parse = (iso: string) => iso.split('-').map(Number) as [number, number, number];
const utc = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d);
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; // not-config: calendar rule

/** The date of someone's birthday in a given year (29 February → 1 March in non-leap years), as UTC ms. */
export function birthdayIn(dateOfBirth: string, year: number): number {
  const [, m, d] = parse(dateOfBirth);
  return m === 2 && d === 29 && !isLeap(year) ? utc(year, 3, 1) : utc(year, m, d); // not-config(not a tax figure): 29 February moves to 1 March
}

/** Age in years with a fraction: whole years, plus the share of the current birthday-year gone. */
export function exactAgeOn(dateOfBirth: string, onDate: string): number {
  const whole = ageOn(dateOfBirth, onDate);
  const [by] = parse(dateOfBirth);
  const last = birthdayIn(dateOfBirth, by + whole);
  const next = birthdayIn(dateOfBirth, by + whole + 1);
  const [y, m, d] = parse(onDate);
  return whole + (utc(y, m, d) - last) / DAY / ((next - last) / DAY);
}

/** ONS cohort expectation of life (years still to live) at an exact age in a calendar year. */
export function cohortExpectation(sex: Sex, exactAge: number, calendarYear: number): number {
  const year = Math.min(Math.max(calendarYear, ONS_COHORT_FIRST_YEAR), ONS_COHORT_LAST_YEAR);
  const row = ONS_COHORT_EX[sex][year];
  if (exactAge >= ONS_COHORT_MAX_AGE) return row[ONS_COHORT_MAX_AGE];
  const lo = Math.floor(Math.max(exactAge, 0));
  const f = Math.max(exactAge, 0) - lo;
  return f === 0 ? row[lo] : row[lo] * (1 - f) + row[lo + 1] * f;
}

export interface OnsAgeAtDeath {
  ageAtDeath: number;
  exactAge: number;
  expectation: number;
  /** Table year used (the valuation date's calendar year). */
  year: number;
  source: typeof ONS_COHORT_SOURCE;
}

/** The ONS default age at death, as at the case's valuation date. null if not yet born. */
export function onsAgeAtDeath(dateOfBirth: string, sex: Sex, asAt: string): OnsAgeAtDeath | null {
  if (dateOfBirth > asAt) return null;
  const exactAge = exactAgeOn(dateOfBirth, asAt);
  const year = parse(asAt)[0];
  const expectation = cohortExpectation(sex, exactAge, year);
  return { ageAtDeath: Math.round(exactAge + expectation), exactAge, expectation, year, source: ONS_COHORT_SOURCE };
}
