import { z } from 'zod';
import { id, timestamp } from './common.js';

export const MIN_AGE_AT_DEATH = 1;
export const MAX_AGE_AT_DEATH = 125; // not-config: input limit

/** Age at death override: the person dies in the tax year in which they reach it. null = ONS cohort default. */
export const ageAtDeath = z
  .number({ error: 'Enter an age' })
  .int('Age must be a whole number')
  .min(MIN_AGE_AT_DEATH, `Age must be at least ${MIN_AGE_AT_DEATH}`)
  .max(MAX_AGE_AT_DEATH, `Age must be ${MAX_AGE_AT_DEATH} or less`);

/** Per-case facts about a person that change between reviews (FAT-48). Copied by clone_case. */
export const CasePersonProfileSchema = z.object({
  id,
  ownerId: id,
  caseId: id,
  clientId: id,
  personId: id,
  ageAtDeath: z.number().int().nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type CasePersonProfile = z.infer<typeof CasePersonProfileSchema>;

/** Set (a number) or clear (null, back to the ONS default) a person's age at death for a case. */
export const AgeAtDeathSetSchema = z.object({
  caseId: id,
  clientId: id,
  personId: id,
  ageAtDeath: ageAtDeath.nullable(),
});
export type AgeAtDeathSet = z.input<typeof AgeAtDeathSetSchema>;
