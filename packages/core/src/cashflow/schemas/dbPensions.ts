import { z } from 'zod';
import { id, isoDate, requiredText, timestamp } from './common.js';

// FAT-64: defined benefit pensions. Several per person per case. The lists and
// limits match the database's check constraints (db_pensions).

export const DB_INDEXATION_TYPES = ['cpi', 'rpi', 'fixed', 'none'] as const;
export const TAX_FREE_CASH_CHOICES = ['none', 'maximum', 'amount'] as const;
export type DbIndexation = (typeof DB_INDEXATION_TYPES)[number];
export type TaxFreeCashChoice = (typeof TAX_FREE_CASH_CHOICES)[number];

export const DB_MIN_NRA = 50; // not-config(not a tax figure): input limit (db_pensions check)
export const DB_MAX_NRA = 75; // not-config(not a tax figure): input limit (db_pensions check)
export const DB_MIN_START_AGE = 50; // not-config(not a tax figure): input limit (db_pensions check)
export const DB_MAX_START_AGE = 80; // not-config: input limit (db_pensions check)
export const DB_MAX_RATE = 0.2; // not-config(not a tax figure): input limit (db_pensions check)
export const DB_MAX_COMMUTATION = 100; // not-config: input limit (db_pensions check)
const MONTHS_MAX = 11; // not-config: months in a year less one
const MAX_MONEY = 999_999_999_999.99; // not-config: numeric(14,2) column

export const DbPensionSchema = z.object({
  id,
  ownerId: id,
  caseId: id,
  clientId: id,
  personId: id,
  schemeName: z.string(),
  annualPension: z.number(),
  pensionAsAt: isoDate,
  inPayment: z.boolean(),
  normalRetirementAge: z.number().int(),
  startAgeYears: z.number().int().nullable(),
  startAgeMonths: z.number().int(),
  revaluationType: z.enum(DB_INDEXATION_TYPES),
  revaluationRate: z.number().nullable(),
  revaluationCap: z.number().nullable(),
  increaseType: z.enum(DB_INDEXATION_TYPES),
  increaseRate: z.number().nullable(),
  increaseCap: z.number().nullable(),
  earlyRetirementFactor: z.number(),
  lateRetirementFactor: z.number(),
  commutationFactor: z.number().nullable(),
  taxFreeCash: z.enum(TAX_FREE_CASH_CHOICES),
  taxFreeCashAmount: z.number().nullable(),
  survivorRate: z.number().nullable(),
  cetv: z.number().nullable(),
  cetvAsAt: isoDate.nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type DbPension = z.infer<typeof DbPensionSchema>;

const money = (label: string) =>
  z.number({ error: `Enter ${label}` }).min(0, `${label[0].toUpperCase()}${label.slice(1)} can’t be negative`).max(MAX_MONEY, `${label[0].toUpperCase()}${label.slice(1)} is too large`);
const rate = (label: string) =>
  z.number({ error: `Enter ${label}` }).min(0, `${label[0].toUpperCase()}${label.slice(1)} can’t be negative`).max(DB_MAX_RATE, `${label[0].toUpperCase()}${label.slice(1)} must be ${DB_MAX_RATE * 100}% or less`);
const age = (label: string, min: number, max: number) =>
  z.number({ error: `Enter ${label}` }).int(`${label[0].toUpperCase()}${label.slice(1)} must be whole years`).min(min, `${label[0].toUpperCase()}${label.slice(1)} must be ${min} or more`).max(max, `${label[0].toUpperCase()}${label.slice(1)} must be ${max} or less`);

/** Create or replace a defined benefit pension (every field is saved). */
export const DbPensionSaveSchema = z
  .object({
    caseId: id,
    clientId: id,
    personId: id,
    schemeName: requiredText('Scheme name').max(200, 'Scheme name must be 200 characters or fewer'), // not-config: column limit
    annualPension: money('the pension a year'),
    pensionAsAt: isoDate,
    inPayment: z.boolean().default(false),
    normalRetirementAge: age('the normal retirement age', DB_MIN_NRA, DB_MAX_NRA),
    startAgeYears: age('the age it’s taken', DB_MIN_START_AGE, DB_MAX_START_AGE).nullable().default(null),
    startAgeMonths: z.number().int().min(0).max(MONTHS_MAX).default(0),
    revaluationType: z.enum(DB_INDEXATION_TYPES).default('cpi'),
    revaluationRate: rate('the revaluation rate').nullable().default(null),
    revaluationCap: rate('the revaluation cap').nullable().default(null),
    increaseType: z.enum(DB_INDEXATION_TYPES).default('cpi'),
    increaseRate: rate('the increase rate').nullable().default(null),
    increaseCap: rate('the increase cap').nullable().default(null),
    earlyRetirementFactor: rate('the early retirement reduction').default(0),
    lateRetirementFactor: rate('the late retirement increase').default(0),
    commutationFactor: z
      .number({ error: 'Enter the commutation factor' })
      .gt(0, 'The commutation factor must be more than 0')
      .max(DB_MAX_COMMUTATION, `The commutation factor must be ${DB_MAX_COMMUTATION} or less`)
      .nullable()
      .default(null),
    taxFreeCash: z.enum(TAX_FREE_CASH_CHOICES).default('none'),
    taxFreeCashAmount: money('the tax-free cash').nullable().default(null),
    survivorRate: z.number({ error: 'Enter the survivor’s pension' }).min(0, 'The survivor’s pension can’t be negative').max(1, 'The survivor’s pension can’t be more than 100%').nullable().default(null),
    cetv: money('the transfer value').nullable().default(null),
    cetvAsAt: isoDate.nullable().default(null),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (v.revaluationType === 'fixed' && v.revaluationRate == null) issue('revaluationRate', 'Enter the revaluation rate');
    if (v.revaluationType !== 'fixed' && v.revaluationRate != null) issue('revaluationRate', 'A rate is only for fixed revaluation');
    if (v.revaluationCap != null && v.revaluationType !== 'cpi' && v.revaluationType !== 'rpi') issue('revaluationCap', 'A cap is only for CPI or RPI revaluation');
    if (v.increaseType === 'fixed' && v.increaseRate == null) issue('increaseRate', 'Enter the increase rate');
    if (v.increaseType !== 'fixed' && v.increaseRate != null) issue('increaseRate', 'A rate is only for fixed increases');
    if (v.increaseCap != null && v.increaseType !== 'cpi' && v.increaseType !== 'rpi') issue('increaseCap', 'A cap is only for CPI or RPI increases');
    if (v.taxFreeCash !== 'none' && v.commutationFactor == null) issue('commutationFactor', 'Enter the commutation factor to take tax-free cash');
    if (v.taxFreeCash === 'amount' && v.taxFreeCashAmount == null) issue('taxFreeCashAmount', 'Enter the tax-free cash');
    if (v.taxFreeCash !== 'amount' && v.taxFreeCashAmount != null) issue('taxFreeCashAmount', 'An amount is only for “an amount” of tax-free cash');
    if (v.inPayment && (v.startAgeYears != null || v.startAgeMonths !== 0)) issue('startAgeYears', 'A pension being paid has already started');
    if (v.inPayment && v.taxFreeCash !== 'none') issue('taxFreeCash', 'A pension being paid can’t take tax-free cash now');
    if ((v.cetv == null) !== (v.cetvAsAt == null)) issue(v.cetv == null ? 'cetv' : 'cetvAsAt', v.cetv == null ? 'Enter the transfer value' : 'Enter the transfer value’s date');
  });
export type DbPensionSave = z.input<typeof DbPensionSaveSchema>;
