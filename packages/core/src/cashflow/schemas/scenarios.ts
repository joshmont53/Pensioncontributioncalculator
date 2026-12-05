import { z } from 'zod';
import { id, optionalText, requiredText, timestamp } from './common.js';

/** A set of decisions within a case (drawdown strategy, events, assumption overrides). */
export const ScenarioSchema = z.object({
  id,
  ownerId: id,
  caseId: id,
  name: z.string(),
  isBase: z.boolean(),
  description: z.string().nullable(),
  sortOrder: z.number().int(),
  clonedFromScenarioId: id.nullable(),
  archivedAt: timestamp.nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type Scenario = z.infer<typeof ScenarioSchema>;

const sortOrder = z.number().int().min(0).max(32767); // not-config: smallint column

// The base flag is not set through create or update: the Base scenario comes
// with the case (create_case) and moves with set_base_scenario, so a case
// always has exactly one current base (FAT-47).
const scenarioFields = {
  name: requiredText('Scenario name'),
  description: optionalText,
  sortOrder,
};

/** Extra scenarios. The screen passes the next sort order so new ones go at the end (reordering: Phase 7, FAT-34). */
export const ScenarioCreateSchema = z.object({
  caseId: id,
  ...scenarioFields,
  sortOrder: sortOrder.default(0),
});
export type ScenarioCreate = z.input<typeof ScenarioCreateSchema>;

/** Copy of a scenario within its case (duplicate_scenario). */
export const ScenarioDuplicateSchema = z.object({ name: requiredText('Scenario name') });
export type ScenarioDuplicate = z.input<typeof ScenarioDuplicateSchema>;

export const ScenarioUpdateSchema = z.object(scenarioFields).partial();
export type ScenarioUpdate = z.input<typeof ScenarioUpdateSchema>;
