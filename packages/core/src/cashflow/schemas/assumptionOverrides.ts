import { z } from 'zod';
import { checkConfigValue } from '../config/registry.js';
import { id, optionalText, taxYear, timestamp } from './common.js';

/** global = the adviser's own defaults; case and scenario override those. */
export const ASSUMPTION_SCOPES = ['global', 'case', 'scenario'] as const;
export type AssumptionScope = (typeof ASSUMPTION_SCOPES)[number];
export const MAX_OVERRIDE_NOTE = 500;

/** An override of one setting for a range of tax years (inclusive; null = no limit). */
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
    note,
  })
  .superRefine((v, ctx) => {
    const scopeError =
      v.scope === 'global' && (v.caseId || v.scenarioId) ? 'An adviser default can’t belong to a case or scenario'
      : v.scope === 'case' && (!v.caseId || v.scenarioId) ? 'A case override needs a case'
      : v.scope === 'scenario' && (!v.caseId || !v.scenarioId) ? 'A scenario override needs its case and scenario'
      : null;
    if (scopeError) ctx.addIssue({ code: 'custom', message: scopeError, path: ['scope'] });
    const valueError = checkConfigValue(v.key, v.value);
    if (valueError) ctx.addIssue({ code: 'custom', message: valueError, path: [valueError.startsWith('Unknown') ? 'key' : 'value'] });
  })
  .refine(yearsInOrder, yearsMessage);
export type AssumptionOverrideCreate = z.input<typeof AssumptionOverrideCreateSchema>;

/** The key and level don't change; the value is checked against the row's key by the repository. */
export const AssumptionOverrideUpdateSchema = z
  .object({
    fromTaxYear: taxYear.nullable(),
    toTaxYear: taxYear.nullable(),
    value: z.number({ error: 'Enter a number' }),
    note,
  })
  .partial()
  .refine(yearsInOrder, yearsMessage);
export type AssumptionOverrideUpdate = z.input<typeof AssumptionOverrideUpdateSchema>;

/** Which level, setting and years to clear (back to the inherited value). */
export const AssumptionOverrideClearSchema = z
  .object({
    scope: z.enum(ASSUMPTION_SCOPES),
    caseId: id.nullish().transform((v) => v ?? null),
    scenarioId: id.nullish().transform((v) => v ?? null),
    key: z.string().min(1),
    ...years,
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
