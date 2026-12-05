import { z } from 'zod';
import { UPRATE_METHODS, checkOverrideValue } from '../config/uprating.js';
import { id, optionalText, taxYear, timestamp } from './common.js';

/** global = the adviser's own defaults; case and scenario override those. */
export const ASSUMPTION_SCOPES = ['global', 'case', 'scenario'] as const;
export type AssumptionScope = (typeof ASSUMPTION_SCOPES)[number];
export const MAX_OVERRIDE_NOTE = 500; // not-config(not a tax figure): input limit

/**
 * An override of one setting for a range of tax years (inclusive; null = no
 * limit). Either a value, or (uprateBy set, £ figures only) a rule for how the
 * figure rises each year; a fixed rule's value is its rate, other rules store 0.
 */
export const AssumptionOverrideSchema = z.object({
  id,
  ownerId: id,
  scope: z.enum(ASSUMPTION_SCOPES),
  caseId: id.nullable(),
  scenarioId: id.nullable(),
  key: z.string(),
  fromTaxYear: z.number().int().nullable(),
  toTaxYear: z.number().int().nullable(),
  value: z.number(),
  uprateBy: z.enum(UPRATE_METHODS).nullable(),
  note: z.string().nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type AssumptionOverride = z.infer<typeof AssumptionOverrideSchema>;

const note = optionalText.refine((v) => v == null || v.length <= MAX_OVERRIDE_NOTE, `Note must be ${MAX_OVERRIDE_NOTE} characters or fewer`);
const years = {
  fromTaxYear: taxYear.nullish().transform((v) => v ?? null),
  toTaxYear: taxYear.nullish().transform((v) => v ?? null),
};
const yearsInOrder = (v: { fromTaxYear?: number | null; toTaxYear?: number | null }) =>
  v.fromTaxYear == null || v.toTaxYear == null || v.fromTaxYear <= v.toTaxYear;
const yearsMessage = { message: 'The last year can’t be before the first year', path: ['toTaxYear'] };

export const AssumptionOverrideCreateSchema = z
  .object({
    scope: z.enum(ASSUMPTION_SCOPES),
    caseId: id.nullish().transform((v) => v ?? null),
    scenarioId: id.nullish().transform((v) => v ?? null),
    key: z.string(),
    ...years,
    value: z.number({ error: 'Enter a number' }),
    uprateBy: z.enum(UPRATE_METHODS).nullish().transform((v) => v ?? null),
    note,
  })
  .superRefine((v, ctx) => {
    const scopeError =
      v.scope === 'global' && (v.caseId || v.scenarioId) ? 'An adviser default can’t belong to a case or scenario'
      : v.scope === 'case' && (!v.caseId || v.scenarioId) ? 'A case override needs a case'
      : v.scope === 'scenario' && (!v.caseId || !v.scenarioId) ? 'A scenario override needs its case and scenario'
      : null;
    if (scopeError) ctx.addIssue({ code: 'custom', message: scopeError, path: ['scope'] });
    const valueError = checkOverrideValue(v.key, v.uprateBy, v.value);
    if (valueError) ctx.addIssue({ code: 'custom', message: valueError, path: [valueError.startsWith('Unknown') ? 'key' : 'value'] });
  })
  .refine(yearsInOrder, yearsMessage);
export type AssumptionOverrideCreate = z.input<typeof AssumptionOverrideCreateSchema>;

/**
 * The key, level and kind don't change: a rule can change its method, but a
 * value can't become a rule. The value is checked against the row's key and
 * rule by the repository.
 */
export const AssumptionOverrideUpdateSchema = z
  .object({
    fromTaxYear: taxYear.nullable(),
    toTaxYear: taxYear.nullable(),
    value: z.number({ error: 'Enter a number' }),
    uprateBy: z.enum(UPRATE_METHODS),
    note,
  })
  .partial()
  .refine(yearsInOrder, yearsMessage);
export type AssumptionOverrideUpdate = z.input<typeof AssumptionOverrideUpdateSchema>;

/** Which level, setting and years to clear (back to the inherited value): values, or rules if `rules` is set. */
export const AssumptionOverrideClearSchema = z
  .object({
    scope: z.enum(ASSUMPTION_SCOPES),
    caseId: id.nullish().transform((v) => v ?? null),
    scenarioId: id.nullish().transform((v) => v ?? null),
    key: z.string().min(1),
    ...years,
    rules: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    const ok =
      (v.scope === 'global' && !v.caseId && !v.scenarioId) ||
      (v.scope === 'case' && v.caseId && !v.scenarioId) ||
      (v.scope === 'scenario' && v.caseId && v.scenarioId);
    if (!ok) ctx.addIssue({ code: 'custom', message: 'The level doesn’t match the case and scenario given', path: ['scope'] });
  })
  .refine(yearsInOrder, yearsMessage);
export type AssumptionOverrideClear = z.input<typeof AssumptionOverrideClearSchema>;
