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

const sortOrder = z.number().int().min(0).max(32767);

const scenarioFields = {
  name: requiredText('Scenario name'),
  description: optionalText,
  sortOrder,
  isBase: z.boolean(),
};

/** Extra scenarios; the Base scenario comes with the case. */
export const ScenarioCreateSchema = z.object({
  caseId: id,
  ...scenarioFields,
  sortOrder: sortOrder.default(0),
  isBase: z.boolean().default(false),
});
export type ScenarioCreate = z.input<typeof ScenarioCreateSchema>;

export const ScenarioUpdateSchema = z.object(scenarioFields).partial();
export type ScenarioUpdate = z.input<typeof ScenarioUpdateSchema>;
