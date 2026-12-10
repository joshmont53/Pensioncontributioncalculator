import { z } from 'zod';
import { id, isoDate, timestamp } from './common.js';

// FAT-63: a person's State Pension facts for a case. One per person per case.
// The rules match the database's check constraints (state_pensions).

export const MAX_QUALIFYING_YEARS = 60; // not-config(not a tax figure): input limit (state_pensions check)
export const MAX_DEFERRAL_YEARS = 20; // not-config(not a tax figure): input limit (state_pensions check)
const MAX_WEEKLY = 999_999.99; // not-config: numeric(8,2) column

export const StatePensionSchema = z.object({
  id,
  ownerId: id,
  caseId: id,
  clientId: id,
  personId: id,
  forecastWeekly: z.number().nullable(),
  basicWeekly: z.number().nullable(),
  additionalWeekly: z.number().nullable(),
  weeklyAsAt: isoDate.nullable(),
  qualifyingYears: z.number().int().nullable(),
  qualifyingYearsAsAt: isoDate.nullable(),
  continueAccruing: z.boolean(),
  deferralYears: z.number().int(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type StatePension = z.infer<typeof StatePensionSchema>;

const weekly = (label: string) =>
  z
    .number({ error: `Enter ${label}` })
    .min(0, `${label[0].toUpperCase()}${label.slice(1)} can’t be negative`)
    .max(MAX_WEEKLY, `${label[0].toUpperCase()}${label.slice(1)} is too large`)
    .nullable();

/** Create or replace a person's State Pension for a case (every field is saved). */
export const StatePensionSaveSchema = z
  .object({
    caseId: id,
    clientId: id,
    personId: id,
    forecastWeekly: weekly('the weekly amount').default(null),
    basicWeekly: weekly('the basic State Pension').default(null),
    additionalWeekly: weekly('the additional State Pension').default(null),
    weeklyAsAt: isoDate.nullable().default(null),
    qualifyingYears: z
      .number({ error: 'Enter the qualifying years' })
      .int('Qualifying years must be a whole number')
      .min(0, 'Qualifying years can’t be negative')
      .max(MAX_QUALIFYING_YEARS, `Qualifying years must be ${MAX_QUALIFYING_YEARS} or fewer`)
      .nullable()
      .default(null),
    qualifyingYearsAsAt: isoDate.nullable().default(null),
    continueAccruing: z.boolean().default(false),
    deferralYears: z
      .number({ error: 'Enter the years to defer' })
      .int('Deferral must be whole years')
      .min(0, 'Deferral can’t be negative')
      .max(MAX_DEFERRAL_YEARS, `Deferral must be ${MAX_DEFERRAL_YEARS} years or fewer`)
      .default(0),
  })
  .superRefine((v, ctx) => {
    const hasWeekly = v.forecastWeekly != null || v.basicWeekly != null || v.additionalWeekly != null;
    if (hasWeekly && v.weeklyAsAt == null) ctx.addIssue({ code: 'custom', path: ['weeklyAsAt'], message: 'Enter the date the weekly amount applies from' });
    if (!hasWeekly && v.weeklyAsAt != null) ctx.addIssue({ code: 'custom', path: ['weeklyAsAt'], message: 'A date needs a weekly amount' });
    if (v.qualifyingYears != null && v.qualifyingYearsAsAt == null) ctx.addIssue({ code: 'custom', path: ['qualifyingYearsAsAt'], message: 'Enter the date the years are counted to' });
    if (v.qualifyingYears == null && v.qualifyingYearsAsAt != null) ctx.addIssue({ code: 'custom', path: ['qualifyingYears'], message: 'Enter the qualifying years' });
    if (v.forecastWeekly != null && (v.basicWeekly != null || v.additionalWeekly != null)) {
      ctx.addIssue({ code: 'custom', path: ['forecastWeekly'], message: 'Enter either the new State Pension or the pre-2016 amounts, not both' });
    }
    if (!hasWeekly && v.qualifyingYears == null) {
      ctx.addIssue({ code: 'custom', path: ['forecastWeekly'], message: 'Enter a weekly amount or the qualifying years' });
    }
  });
export type StatePensionSave = z.input<typeof StatePensionSaveSchema>;
