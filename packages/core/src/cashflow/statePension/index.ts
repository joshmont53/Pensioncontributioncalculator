// State Pension age from date of birth (FAT-58), from the Pensions Act 1995
// Schedule 4 tables in spaTables.ts. A birthday on 29 February falls on
// 1 March in other years, as elsewhere in the tool.

import { birthdayIn } from '../lifeExpectancy/index.js';
import { SPA_66, SPA_67, SPA_FIRST_COVERED_BIRTH, SPA_LATEST, SPA_SOURCE, SPA_TABLE_3, SPA_TABLE_3_AGE, SPA_TABLE_4 } from './spaTables.js';

export { SPA_SOURCE };

export interface StatePensionAge {
  /**
   * The day State Pension age is reached (ISO). Null for people born before
   * 6 October 1954, who reached it before 6 October 2020.
   */
  date: string | null;
  /** For display: "66", "66 and 4 months", "6 May 2044" (a fixed date), or "Reached before October 2020". */
  description: string;
}

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10); // not-config: the YYYY-MM-DD part
const parts = (d: string) => d.split('-').map(Number) as [number, number, number];
const between = (d: string, from: string, to: string) => d >= from && d <= to; // ISO dates compare as text
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** 2044-05-06 → "6 May 2044". */
export const longDate = (d: string) => {
  const [y, m, day] = parts(d);
  return `${day} ${MONTHS[m - 1]} ${y}`;
};

/** `months` after someone's birthday in `year`; a day the month doesn't have becomes its last day. */
function monthsAfterBirthday(dateOfBirth: string, year: number, months: number): string {
  const [, m, d] = parts(dateOfBirth);
  const monthIndex = m - 1 + months;
  const y = year + Math.floor(monthIndex / MONTHS.length);
  const targetMonth = monthIndex % MONTHS.length;
  const lastDay = new Date(Date.UTC(y, targetMonth + 1, 0)).getUTCDate(); // not-config: day 0 of the next month is this month's last day
  return iso(Date.UTC(y, targetMonth, Math.min(d, lastDay)));
}

/** State Pension age for a date of birth (YYYY-MM-DD). */
export function statePensionAge(dateOfBirth: string): StatePensionAge {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) throw new Error(`Expected a YYYY-MM-DD date of birth, got "${dateOfBirth}"`); // not-config: date format
  const [by] = parts(dateOfBirth);
  const atAge = (age: number): StatePensionAge => ({ date: iso(birthdayIn(dateOfBirth, by + age)), description: String(age) });

  if (dateOfBirth < SPA_FIRST_COVERED_BIRTH) return { date: null, description: 'Reached before October 2020' };
  if (between(dateOfBirth, SPA_66.bornFrom, SPA_66.bornTo)) return atAge(SPA_66.age);
  const t3 = SPA_TABLE_3.find((r) => between(dateOfBirth, r.bornFrom, r.bornTo));
  if (t3) {
    return {
      date: monthsAfterBirthday(dateOfBirth, by + SPA_TABLE_3_AGE, t3.months),
      description: `${SPA_TABLE_3_AGE} and ${t3.months} month${t3.months === 1 ? '' : 's'}`,
    };
  }
  if (between(dateOfBirth, SPA_67.bornFrom, SPA_67.bornTo)) return atAge(SPA_67.age);
  const t4 = SPA_TABLE_4.find((r) => between(dateOfBirth, r.bornFrom, r.bornTo));
  if (t4) return { date: t4.date, description: longDate(t4.date) };
  if (dateOfBirth >= SPA_LATEST.bornFrom) return atAge(SPA_LATEST.age);
  throw new Error(`No State Pension age rule covers a birth on ${dateOfBirth}`);
}
