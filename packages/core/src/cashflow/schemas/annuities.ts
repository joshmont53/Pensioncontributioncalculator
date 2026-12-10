import { z } from 'zod';
import { DB_INDEXATION_TYPES, DB_MAX_RATE } from './dbPensions.js';
import { id, isoDate, requiredText, timestamp } from './common.js';

// FAT-65: annuities already being paid. Several per person per case. The lists
// and limits match the database's check constraints (annuities). Increases use
// the same choices as DB pensions.

export const ANNUITY_MAX_GUARANTEE_YEARS = 30; // not-config(not a tax figure): input limit (annuities check)
const MAX_MONEY = 999_999_999_999.99; // not-config: numeric(14,2) column

export const AnnuitySchema = z.object({
  id,
  ownerId: id,
  caseId: id,
  clientId: id,
  personId: id,
  provider: z.string(),
  annualAmount: z.number(),
  amountAsAt: isoDate,
  increaseType: z.enum(DB_INDEXATION_TYPES),
  increaseRate: z.number().nullable(),
  increaseCap: z.number().nullable(),
  endDate: isoDate.nullable(),
  guaranteeYears: z.number().int().nullable(),
  jointLifePersonId: id.nullable(),
  jointLifeRate: z.number().nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type Annuity = z.infer<typeof AnnuitySchema>;

const rate = (label: string) =>
  z.number({ error: `Enter ${label}` }).min(0, `${label[0].toUpperCase()}${label.slice(1)} can’t be negative`).max(DB_MAX_RATE, `${label[0].toUpperCase()}${label.slice(1)} must be ${DB_MAX_RATE * 100}% or less`);

/** Create or replace an annuity (every field is saved). */
export const AnnuitySaveSchema = z
  .object({
    caseId: id,
    clientId: id,
    personId: id,
    provider: requiredText('Provider').max(200, 'Provider must be 200 characters or fewer'), // not-config: column limit
    annualAmount: z.number({ error: 'Enter the amount a year' }).min(0, 'The amount can’t be negative').max(MAX_MONEY, 'The amount is too large'),
    amountAsAt: isoDate,
    increaseType: z.enum(DB_INDEXATION_TYPES).default('none'),
    increaseRate: rate('the increase rate').nullable().default(null),
    increaseCap: rate('the increase cap').nullable().default(null),
    endDate: isoDate.nullable().default(null),
    guaranteeYears: z
      .number({ error: 'Enter the guarantee period' })
      .int('The guarantee period must be whole years')
      .min(0, 'The guarantee period can’t be negative')
      .max(ANNUITY_MAX_GUARANTEE_YEARS, `The guarantee period must be ${ANNUITY_MAX_GUARANTEE_YEARS} years or less`)
      .nullable()
      .default(null),
    jointLifePersonId: id.nullable().default(null),
    jointLifeRate: z
      .number({ error: 'Enter the joint-life pension' })
      .gt(0, 'The joint-life pension must be more than 0%')
      .max(1, 'The joint-life pension can’t be more than 100%')
      .nullable()
      .default(null),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (v.increaseType === 'fixed' && v.increaseRate == null) issue('increaseRate', 'Enter the increase rate');
    if (v.increaseType !== 'fixed' && v.increaseRate != null) issue('increaseRate', 'A rate is only for fixed increases');
    if (v.increaseCap != null && v.increaseType !== 'cpi' && v.increaseType !== 'rpi') issue('increaseCap', 'A cap is only for CPI or RPI increases');
    if (v.endDate != null && v.endDate <= v.amountAsAt) issue('endDate', 'The end date must be after the amount’s date');
    if (v.jointLifePersonId != null && v.jointLifeRate == null) issue('jointLifeRate', 'Enter the share paid on to them');
    if (v.jointLifePersonId == null && v.jointLifeRate != null) issue('jointLifePersonId', 'Choose who it’s paid on to');
    if (v.jointLifePersonId != null && v.jointLifePersonId === v.personId) issue('jointLifePersonId', 'Choose someone else');
  });
export type AnnuitySave = z.input<typeof AnnuitySaveSchema>;
