import { z } from 'zod';
import { id, timestamp } from './common.js';

// FAT-199: a person's planned retirement age in a scenario (scenario_retirement_ages). The base scenario's is the
// default; another scenario without its own uses the base scenario's. Incomes set to end "at retirement" end on it.

/** The ages the database accepts (its check constraint). */
export const MIN_RETIREMENT_AGE = 16; // not-config(not a tax figure): input limit
export const MAX_RETIREMENT_AGE = 100; // not-config: input limit

/** A row of scenario_retirement_ages. */
export const ScenarioRetirementAgeSchema = z.object({
  ownerId: id,
  caseId: id,
  clientId: id,
  scenarioId: id,
  personId: id,
  retirementAge: z.number().int(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type ScenarioRetirementAge = z.infer<typeof ScenarioRetirementAgeSchema>;

/** Set a person's retirement age in a scenario; null removes it (another scenario then uses the base scenario's). */
export const RetirementAgeSaveSchema = z.object({
  personId: id,
  retirementAge: z
    .number({ error: 'Enter the retirement age' })
    .int('Enter the age in whole years')
    .min(MIN_RETIREMENT_AGE, `The retirement age must be ${MIN_RETIREMENT_AGE} or more`)
    .max(MAX_RETIREMENT_AGE, `The retirement age must be ${MAX_RETIREMENT_AGE} or less`)
    .nullable(),
});
export type RetirementAgeSave = z.input<typeof RetirementAgeSaveSchema>;

/** A person's retirement age in a scenario, and where it comes from. */
export interface RetirementAgeIn {
  age: number;
  /** `scenario`: set in this scenario; `base`: the base scenario's, used here. */
  from: 'scenario' | 'base';
}

/** A person's retirement age in a scenario: its own, else the base scenario's; null if neither has one. */
export function retirementAgeIn(
  rows: readonly Pick<ScenarioRetirementAge, 'scenarioId' | 'personId' | 'retirementAge'>[], scenarioId: string, baseScenarioId: string | null, personId: string,
): RetirementAgeIn | null {
  const own = rows.find((r) => r.scenarioId === scenarioId && r.personId === personId);
  if (own) return { age: own.retirementAge, from: 'scenario' };
  if (baseScenarioId == null || baseScenarioId === scenarioId) return null;
  const base = rows.find((r) => r.scenarioId === baseScenarioId && r.personId === personId);
  return base ? { age: base.retirementAge, from: 'base' } : null;
}

/** Every person's retirement age in a scenario, as the engine takes them (person id → age). */
export function retirementAgesFor(
  rows: readonly Pick<ScenarioRetirementAge, 'scenarioId' | 'personId' | 'retirementAge'>[] | undefined, scenarioId: string, baseScenarioId: string | null,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows ?? []) if (baseScenarioId != null && r.scenarioId === baseScenarioId && r.scenarioId !== scenarioId) out[r.personId] = r.retirementAge;
  for (const r of rows ?? []) if (r.scenarioId === scenarioId) out[r.personId] = r.retirementAge;
  return out;
}
