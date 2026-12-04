// Life expectancy for the scenario screen (FAT-48): the ONS default, the
// case's override, and the result the timeline uses. No components here, so
// Vite can hot-reload the screens.

import {
  ageAtDeath, buildTimeline, minAgeAtDeath, onsAgeAtDeath, taxYearLabel,
  type Case, type CasePersonProfile, type OnsAgeAtDeath, type Person, type Timeline,
} from '@calc/core/cashflow';

export interface LifeExpectancy {
  person: Person;
  ons: OnsAgeAtDeath | null;
  override: number | null;
  /** What the timeline uses: the override, else the ONS default. */
  ageAtDeath: number | null;
  /** Lowest allowed override (the age reached in the first projected tax year). */
  minAge: number | null;
}

/** Living people in the household, clients first, otherwise in the order given (as on the client page). */
export function livingPeople(people: Person[]): Person[] {
  return people.filter((p) => !p.archivedAt && !p.dateOfDeath).sort((a, b) => Number(b.isClient) - Number(a.isClient));
}

export function lifeExpectancies(people: Person[], profiles: CasePersonProfile[], c: Pick<Case, 'valuationDate' | 'startTaxYear'>): LifeExpectancy[] {
  return people.map((person) => {
    const ons = person.dateOfBirth && person.sex ? onsAgeAtDeath(person.dateOfBirth, person.sex, c.valuationDate) : null;
    const override = profiles.find((p) => p.personId === person.id)?.ageAtDeath ?? null;
    return {
      person,
      ons,
      override,
      ageAtDeath: person.dateOfBirth ? (override ?? ons?.ageAtDeath ?? null) : null,
      minAge: person.dateOfBirth ? minAgeAtDeath(person.dateOfBirth, c.startTaxYear) : null,
    };
  });
}

export function caseTimeline(startTaxYear: number, expectancies: LifeExpectancy[]): Timeline {
  return buildTimeline(
    startTaxYear,
    expectancies.map((e) => ({ id: e.person.id, dateOfBirth: e.person.dateOfBirth, isClient: e.person.isClient, ageAtDeath: e.ageAtDeath })),
  );
}

/** Checks an override typed into the panel. Returns the age, or an error message. */
export function parseAgeAtDeath(text: string, e: LifeExpectancy, startTaxYear: number): { age: number } | { error: string } {
  const value = text.trim() === '' ? NaN : Number(text);
  const r = ageAtDeath.safeParse(value);
  if (!r.success) return { error: Number.isNaN(value) ? 'Enter an age' : r.error.issues[0].message };
  if (e.minAge != null && r.data < e.minAge) {
    return { error: `${e.person.firstName} reaches ${e.minAge} in ${taxYearLabel(startTaxYear)}, so the age must be at least ${e.minAge}.` };
  }
  return { age: r.data };
}
