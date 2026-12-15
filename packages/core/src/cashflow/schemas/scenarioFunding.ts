import { z } from 'zod';
import { FUNDING_LIMITS } from '../funding/strategies.js';
import type { ScenarioFunding } from '../funding/types.js';
import { id, timestamp } from './common.js';

// FAT-113: a scenario's shortfall funding choices. Each plan choice (scenario_funding_plans) leaves a plan out, puts a
// held-back one back, or changes a cash account's "Keep at least"; the custom order (scenario_funding_order) lists
// plans in turn, each with how much that line takes. The strategy itself is a setting (funding.strategy). Saved
// together, replacing what was there (save_scenario_funding). Rules: docs/cashflow/shortfall-rules.md §2 and §7.

const MAX_MONEY = 999_999_999_999.99; // not-config: numeric(14,2) column

/** A row of scenario_funding_plans. */
export const ScenarioFundingPlanSchema = z.object({
  ownerId: id,
  caseId: id,
  scenarioId: id,
  assetId: id,
  excluded: z.boolean(),
  putBack: z.boolean(),
  keepAtLeast: z.number().nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type ScenarioFundingPlan = z.infer<typeof ScenarioFundingPlanSchema>;

/** A row of scenario_funding_order. */
export const ScenarioFundingOrderSchema = z.object({
  ownerId: id,
  caseId: id,
  scenarioId: id,
  position: z.number().int(),
  assetId: id,
  drawLimit: z.enum(FUNDING_LIMITS),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type ScenarioFundingOrder = z.infer<typeof ScenarioFundingOrderSchema>;

/** A case's funding choices, every scenario's: the rows as read. */
export interface ScenarioFundingRows {
  plans: ScenarioFundingPlan[];
  order: ScenarioFundingOrder[];
}

/** Replace a scenario's funding choices. A plan choice that changes nothing isn't kept. */
export const ScenarioFundingSaveSchema = z
  .object({
    plans: z.array(z.object({
      assetId: id,
      excluded: z.boolean().default(false),
      putBack: z.boolean().default(false),
      keepAtLeast: z
        .number({ error: 'Enter the amount to keep' })
        .min(0, 'The amount to keep can’t be negative')
        .max(MAX_MONEY, 'The amount to keep is too large')
        .nullable()
        .default(null),
    })).default([]),
    order: z.array(z.object({ assetId: id, drawLimit: z.enum(FUNDING_LIMITS, { error: 'Choose how much this line takes' }).default('all') })).default([]),
  })
  .superRefine((v, ctx) => {
    if (new Set(v.plans.map((p) => p.assetId)).size !== v.plans.length) ctx.addIssue({ code: 'custom', path: ['plans'], message: 'Each plan can only be listed once' });
    v.plans.forEach((p, k) => {
      if (p.excluded && p.putBack) ctx.addIssue({ code: 'custom', path: ['plans', k, 'putBack'], message: 'A plan left out can’t be put back' });
    });
  });
export type ScenarioFundingSave = z.input<typeof ScenarioFundingSaveSchema>;

/** One scenario's choices, as the engine takes them; undefined when it has none. */
export function scenarioFundingFor(rows: ScenarioFundingRows | undefined, scenarioId: string): ScenarioFunding | undefined {
  if (!rows) return undefined;
  const plans = rows.plans.filter((p) => p.scenarioId === scenarioId)
    .map((p) => ({ planId: p.assetId, ...(p.excluded ? { excluded: true } : {}), ...(p.putBack ? { putBack: true } : {}), ...(p.keepAtLeast != null ? { keepAtLeast: p.keepAtLeast } : {}) }));
  const custom = rows.order.filter((o) => o.scenarioId === scenarioId).sort((a, b) => a.position - b.position).map((o) => ({ planId: o.assetId, limit: o.drawLimit }));
  if (plans.length === 0 && custom.length === 0) return undefined;
  return { ...(plans.length > 0 ? { plans } : {}), ...(custom.length > 0 ? { custom } : {}) };
}
