import { z } from 'zod';
import { DB_MAX_START_AGE, DB_MIN_START_AGE, TAX_FREE_CASH_CHOICES } from './dbPensions.js';
import { MAX_DEFERRAL_YEARS } from './statePensions.js';
import { id, timestamp } from './common.js';

// FAT-159: scenario_events, a scenario's decisions (Phase 7 adds more types).
// params is JSONB in the database, checked here by a strict schema per event
// type, on save and when the engine reads it.

export const SCENARIO_EVENT_TYPES = ['defer_state_pension', 'take_db_pension'] as const;
export const EVENT_TRIGGER_KINDS = ['age', 'tax_year'] as const;
export type ScenarioEventType = (typeof SCENARIO_EVENT_TYPES)[number];

const MONTHS_MAX = 11; // not-config: months in a year less one
const MAX_MONEY = 999_999_999_999.99; // not-config: numeric(14,2) range

/** Defer the State Pension by a number of years, in place of the record's default. */
export const DeferStatePensionParamsSchema = z.strictObject({
  deferralYears: z
    .number({ error: 'Enter the years to defer' })
    .int('Deferral must be whole years')
    .min(0, 'Deferral can’t be negative')
    .max(MAX_DEFERRAL_YEARS, `Deferral must be ${MAX_DEFERRAL_YEARS} years or fewer`),
});
export type DeferStatePensionParams = z.infer<typeof DeferStatePensionParamsSchema>;

/** Take a DB pension at a chosen age (null: its normal retirement age), with a chosen tax-free cash, in place of the record's default. */
export const TakeDbPensionParamsSchema = z
  .strictObject({
    startAgeYears: z
      .number({ error: 'Enter the age it’s taken' })
      .int('The age it’s taken must be whole years')
      .min(DB_MIN_START_AGE, `The age it’s taken must be ${DB_MIN_START_AGE} or more`)
      .max(DB_MAX_START_AGE, `The age it’s taken must be ${DB_MAX_START_AGE} or less`)
      .nullable(),
    startAgeMonths: z.number().int().min(0).max(MONTHS_MAX),
    taxFreeCash: z.enum(TAX_FREE_CASH_CHOICES),
    taxFreeCashAmount: z.number({ error: 'Enter the tax-free cash' }).min(0, 'The tax-free cash can’t be negative').max(MAX_MONEY, 'The tax-free cash is too large').nullable(),
  })
  .superRefine((v, ctx) => {
    if (v.startAgeYears == null && v.startAgeMonths !== 0) ctx.addIssue({ code: 'custom', path: ['startAgeMonths'], message: 'Months go with an age' });
    if (v.taxFreeCash === 'amount' && v.taxFreeCashAmount == null) ctx.addIssue({ code: 'custom', path: ['taxFreeCashAmount'], message: 'Enter the tax-free cash' });
    if (v.taxFreeCash !== 'amount' && v.taxFreeCashAmount != null) ctx.addIssue({ code: 'custom', path: ['taxFreeCashAmount'], message: 'An amount is only for “an amount” of tax-free cash' });
  });
export type TakeDbPensionParams = z.infer<typeof TakeDbPensionParamsSchema>;

export const ScenarioEventSchema = z.object({
  id,
  ownerId: id,
  caseId: id,
  scenarioId: id,
  eventType: z.enum(SCENARIO_EVENT_TYPES),
  personId: id.nullable(),
  statePensionId: id.nullable(),
  dbPensionId: id.nullable(),
  triggerKind: z.enum(EVENT_TRIGGER_KINDS).nullable(),
  triggerValue: z.number().int().nullable(),
  /** Checked per event type by the schemas above (see eventParams). */
  params: z.record(z.string(), z.unknown()),
  sortOrder: z.number().int(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type ScenarioEvent = z.infer<typeof ScenarioEventSchema>;

const base = { caseId: id, scenarioId: id, personId: id.nullable().default(null) };

/** Create or replace a scenario's pension choice (every field is saved). */
export const ScenarioEventSaveSchema = z.discriminatedUnion('eventType', [
  z.object({ ...base, eventType: z.literal('defer_state_pension'), statePensionId: id, params: DeferStatePensionParamsSchema }),
  z.object({ ...base, eventType: z.literal('take_db_pension'), dbPensionId: id, params: TakeDbPensionParamsSchema }),
]);
export type ScenarioEventSave = z.input<typeof ScenarioEventSaveSchema>;

/** A stored event's params, checked for its type; null (with the reason) if they don't fit. */
export function eventParams(e: Pick<ScenarioEvent, 'eventType' | 'params'>):
  | { ok: true; eventType: 'defer_state_pension'; params: DeferStatePensionParams }
  | { ok: true; eventType: 'take_db_pension'; params: TakeDbPensionParams }
  | { ok: false; reason: string } {
  const schema = e.eventType === 'defer_state_pension' ? DeferStatePensionParamsSchema : TakeDbPensionParamsSchema;
  const r = schema.safeParse(e.params);
  if (!r.success) return { ok: false, reason: r.error.issues.map((i) => i.message).join('; ') };
  return { ok: true, eventType: e.eventType, params: r.data } as never;
}
