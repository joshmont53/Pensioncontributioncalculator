import { z } from 'zod';
import { CASE_STATUSES, id, isoDate, optionalText, requiredText, taxYear, timestamp } from './common.js';
import { taxYearOf } from '../taxYear.js';

/** A dated fact-find, e.g. "Model 2026". Holds the facts; scenarios vary the decisions. */
export const CaseSchema = z.object({
  id,
  ownerId: id,
  clientId: id,
  name: z.string(),
  valuationDate: isoDate,
  startTaxYear: z.number().int(),
  status: z.enum(CASE_STATUSES),
  clonedFromCaseId: id.nullable(),
  notes: z.string().nullable(),
  archivedAt: timestamp.nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type Case = z.infer<typeof CaseSchema>;

/**
 * New case. The first projected tax year defaults to the tax year containing
 * the valuation date. A Base scenario is created with it (see create_case).
 */
export const CaseCreateSchema = z
  .object({
    clientId: id,
    name: requiredText('Case name'),
    valuationDate: isoDate,
    startTaxYear: taxYear.optional(),
    notes: optionalText,
    baseScenarioName: requiredText('Base scenario name').default('Base'),
  })
  .transform((v) => ({ ...v, startTaxYear: v.startTaxYear ?? taxYearOf(v.valuationDate) }));
export type CaseCreate = z.input<typeof CaseCreateSchema>;

/**
 * Cloning a case (clone_case): the new case's name, valuation date and first
 * tax year (defaults to the tax year containing the valuation date). The copy
 * always starts as a draft.
 */
export const CaseCloneSchema = z
  .object({
    name: requiredText('Case name'),
    valuationDate: isoDate,
    startTaxYear: taxYear.optional(),
  })
  .transform((v) => ({ ...v, startTaxYear: v.startTaxYear ?? taxYearOf(v.valuationDate) }));
export type CaseClone = z.input<typeof CaseCloneSchema>;

/**
 * Statuses an adviser can choose. "archived" is still allowed by the database
 * but not offered: archiving uses archived_at, so it means one thing.
 */
export const EDITABLE_CASE_STATUSES = ['draft', 'active'] as const satisfies readonly (typeof CASE_STATUSES)[number][];

export const CaseUpdateSchema = z
  .object({
    name: requiredText('Case name'),
    valuationDate: isoDate,
    startTaxYear: taxYear,
    status: z.enum(CASE_STATUSES, { error: 'Choose a status' }),
    notes: optionalText,
  })
  .partial();
export type CaseUpdate = z.input<typeof CaseUpdateSchema>;
