// The projection's year axis (FAT-48). Each year is a UK tax year; a person's
// age for a year is their age on 6 April. A client dies in the tax year in
// which they reach their age at death, and the axis runs to the last client's
// final year. Other people show ages only.

import { ageOn } from './household.js';
import { birthdayIn } from './lifeExpectancy/index.js';
import { taxYearLabel, taxYearOf } from './taxYear.js';

/** Age on 6 April at the start of a tax year. */
export const ageOn6April = (dateOfBirth: string, taxYear: number) => ageOn(dateOfBirth, `${taxYear}-04-06`);

/** The tax year in which someone reaches an age (a 29 February birthday counts as 1 March in other years). */
export function deathTaxYear(dateOfBirth: string, ageAtDeath: number): number {
  const by = Number(dateOfBirth.slice(0, 4)); // not-config: date part
  return taxYearOf(new Date(birthdayIn(dateOfBirth, by + ageAtDeath)).toISOString().slice(0, 10)); // not-config: date part
}

/** The lowest age at death that still falls in or after the first tax year: the age reached during it. */
export const minAgeAtDeath = (dateOfBirth: string, startTaxYear: number) => ageOn(dateOfBirth, `${startTaxYear + 1}-04-05`);

export interface TimelinePerson {
  id: string;
  dateOfBirth: string | null;
  isClient: boolean;
  /** Resolved age at death (override or ONS default); null if it can't be worked out. */
  ageAtDeath: number | null;
}

export interface TimelineYear {
  taxYear: number;
  label: string;
  /** Age on 6 April; null with no date of birth, before birth, or after a client's final year. */
  ages: Record<string, number | null>;
  /** Clients for whom this is the last modelled year. */
  finalYearOf: string[];
}

export interface Timeline {
  years: TimelineYear[];
  /** Final tax year per client (only clients with a date of birth and an age at death). */
  finalYear: Record<string, number>;
}

export function buildTimeline(startTaxYear: number, people: TimelinePerson[]): Timeline {
  const finalYear: Record<string, number> = {};
  for (const p of people) {
    if (p.isClient && p.dateOfBirth && p.ageAtDeath != null) finalYear[p.id] = deathTaxYear(p.dateOfBirth, p.ageAtDeath);
  }
  const end = Math.max(startTaxYear, ...Object.values(finalYear));
  const years: TimelineYear[] = [];
  for (let y = startTaxYear; y <= end; y++) {
    const ages: Record<string, number | null> = {};
    for (const p of people) {
      const after = p.id in finalYear && y > finalYear[p.id];
      const age = p.dateOfBirth ? ageOn6April(p.dateOfBirth, y) : null;
      ages[p.id] = after || age == null || age < 0 ? null : age;
    }
    years.push({ taxYear: y, label: taxYearLabel(y), ages, finalYearOf: Object.keys(finalYear).filter((id) => finalYear[id] === y) });
  }
  return { years, finalYear };
}
