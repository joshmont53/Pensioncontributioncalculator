// FAT-199: the words for a person's retirement age in a scenario, on People and Income (boards RetirePeople and
// RetireIncome).

import { lastWorkingYear, retirementAgeIn, taxYearLabel, type ScenarioRetirementAge } from '@calc/core/cashflow';

export interface RetirementContext {
  /** Every scenario's ages in the case. */
  ages: ScenarioRetirementAge[];
  /** The scenario open in the workspace. */
  scenarioId: string;
  baseScenarioId: string | null;
}

/** A person's age in the open scenario (its own, else Base's), or null. */
export const ageInScenario = (r: RetirementContext, personId: string, scenarioId = r.scenarioId) =>
  retirementAgeIn(r.ages, scenarioId, r.baseScenarioId, personId);

/** "last working tax year 2040/41", or null without a date of birth. */
export const lastYearText = (dateOfBirth: string | null, age: number) =>
  dateOfBirth ? `last working tax year ${taxYearLabel(lastWorkingYear(dateOfBirth, age))}` : null;

/** The tag on a client's row on People: "Retires at 60 in this scenario" or "No retirement age". */
export function retirementTag(r: RetirementContext, personId: string): string {
  const a = ageInScenario(r, personId);
  return a ? `Retires at ${a.age} in this scenario` : 'No retirement age';
}

/** How an income that ends at retirement says so: "ends at retirement (60 in this scenario)". */
export function retirementEndText(r: RetirementContext | undefined, personId: string | null): string {
  const a = r && personId ? ageInScenario(r, personId) : null;
  return a ? `ends at retirement (${a.age} in this scenario)` : 'ends at retirement (no retirement age set)';
}
