import { z } from 'zod';
import { DEFAULT_RISK_LEVEL } from '../risk.js';

// Allowed values, defined once. They must match the database check
// constraints in supabase/migrations (the drift check covers columns, these
// lists are covered by tests/cashflowSchemas.test.ts).
export const SEXES = ['female', 'male'] as const;
export const TAX_RESIDENCIES = ['ruk', 'scotland', 'wales'] as const;
export const CASE_STATUSES = ['draft', 'active', 'archived'] as const;
export const RELATIONSHIP_TYPES = [
  'spouse', 'civil_partner', 'cohabiting_partner',
  'child', 'stepchild', 'grandchild', 'parent', 'sibling',
  'other_relative', 'financial_dependant',
  'executor', 'trustee', 'attorney', 'other',
] as const;
/** Relationships that read the same both ways; stored once per pair. */
export const SYMMETRIC_RELATIONSHIP_TYPES = ['spouse', 'civil_partner', 'cohabiting_partner'] as const;

export type Sex = (typeof SEXES)[number];
export type TaxResidency = (typeof TAX_RESIDENCIES)[number];
export type CaseStatus = (typeof CASE_STATUSES)[number];
export type RelationshipType = (typeof RELATIONSHIP_TYPES)[number];

export const MIN_TAX_YEAR = 2000; // not-config(not a tax figure): input limit
export const MAX_TAX_YEAR = 2100; // not-config: input limit

/** Any 8-4-4-4-12 hex id (format only; ownership is enforced by the database). */
export const id = z.guid();
/** Calendar date as YYYY-MM-DD. */
export const isoDate = z.iso.date({ error: 'Enter a valid date' });
/** Timestamps come from the database; kept as strings. */
export const timestamp = z.string();

/** The scenario that created a plan (FAT-172), which only it sees; null for the case's own plans. */
export const scenarioPlanId = id.nullable().default(null);
/** A plan a scenario creates starts at nil: its money comes from transfers (FAT-172). */
export const SCENARIO_PLAN_NIL = 'A new plan in a scenario starts at nil: its money comes from transfers';

export const requiredText = (label: string) =>
  z.string({ error: `${label} is required` }).trim().min(1, `${label} is required`);

/** Optional free text: blank becomes null. */
export const optionalText = z
  .string()
  .trim()
  .nullish()
  .transform((v) => (v ? v : null));

export const taxYear = z
  .number({ error: 'Enter a tax year' })
  .int('Tax year must be a whole year')
  .min(MIN_TAX_YEAR, `Tax year must be ${MIN_TAX_YEAR} or later`)
  .max(MAX_TAX_YEAR, `Tax year must be ${MAX_TAX_YEAR} or earlier`);

/** Create forms treat a missing value as empty; updates treat it as unchanged. */
export type Mode = 'create' | 'update';
export const isMissing = (mode: Mode, v: unknown) => (mode === 'create' ? v == null : v === null);

/** A plan's risk level (FAT-171), 1 to 7; left out, Balanced (4). */
export const riskLevelInput = z
  .number({ error: 'Choose the risk level' })
  .int('Choose the risk level')
  .min(1, 'Choose a risk level from 1 to 7') // not-config: the scale
  .max(7, 'Choose a risk level from 1 to 7') // not-config: the scale
  .default(DEFAULT_RISK_LEVEL);

/** A client's attitude to risk (FAT-171), 1 to 7; null if not recorded. */
export const attitudeToRiskInput = z
  .number({ error: 'Choose the attitude to risk' })
  .int('Choose the attitude to risk')
  .min(1, 'Choose an attitude to risk from 1 to 7') // not-config: the scale
  .max(7, 'Choose an attitude to risk from 1 to 7') // not-config: the scale
  .nullable();
