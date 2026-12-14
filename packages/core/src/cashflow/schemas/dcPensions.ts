import { z } from 'zod';
import { DEFAULT_RISK_LEVEL } from '../risk.js';
import { id, isoDate, requiredText, riskLevelInput, SCENARIO_PLAN_NIL, scenarioPlanId, timestamp } from './common.js';

// FAT-67: defined contribution pensions. Several per person per case. Stored
// as an asset (assets), its one owner (asset_ownership, share 1) and its
// details (dc_pension_details); DcPension is the three together, as the app
// and the engine use it. The limits match the database's check constraints.

const MAX_MONEY = 999_999_999_999.99; // not-config: numeric(14,2) column
export const DC_GROWTH_LIMIT = 0.2; // not-config(not a tax figure): input limit (assets check), as for the economic settings
export const DC_MAX_CHARGE = 0.1; // not-config(not a tax figure): input limit (assets check)
export const DC_PROTECTED_AGE_MIN = 40; // not-config(not a tax figure): input limit (dc_pension_details check)
export const DC_PROTECTED_AGE_MAX = 60; // not-config(not a tax figure): input limit (dc_pension_details check)

export const ASSET_CATEGORIES = ['property', 'cash', 'investment', 'pension', 'business', 'tangible', 'other'] as const;
export const DC_PENSION_TYPES = ['sipp', 'personal', 'workplace', 'gpp', 'ssas', 'other'] as const;
export type DcPensionType = (typeof DC_PENSION_TYPES)[number];

/** A row of assets. */
export const AssetSchema = z.object({
  id,
  ownerId: id,
  caseId: id,
  clientId: id,
  category: z.enum(ASSET_CATEGORIES),
  assetType: z.string(),
  name: z.string(),
  currentValue: z.number(),
  valueAsAt: isoDate,
  growthRate: z.number().nullable(),
  annualCharge: z.number().nullable(),
  /** 1 to 7 for an investment or DC pension (FAT-171); null for other assets. */
  riskLevel: z.number().int().nullable().default(null),
  notes: z.string().nullable(),
  scenarioId: scenarioPlanId,
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type Asset = z.infer<typeof AssetSchema>;

/** A row of asset_ownership. */
export const AssetOwnershipSchema = z.object({
  assetId: id,
  personId: id,
  ownerId: id,
  caseId: id,
  clientId: id,
  share: z.number(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type AssetOwnership = z.infer<typeof AssetOwnershipSchema>;

/** A row of dc_pension_details. */
export const DcPensionDetailsSchema = z.object({
  assetId: id,
  ownerId: id,
  caseId: id,
  category: z.literal('pension'),
  pensionType: z.enum(DC_PENSION_TYPES),
  crystallisedValue: z.number(),
  tfcRate: z.number().nullable(),
  protectedPensionAge: z.number().int().nullable(),
  hasGuaranteedAnnuityRate: z.boolean(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type DcPensionDetails = z.infer<typeof DcPensionDetailsSchema>;

/** A DC pension: the asset, its owner and its details together. `id` is the asset's id. */
export const DcPensionSchema = z.object({
  id,
  ownerId: id,
  caseId: id,
  clientId: id,
  personId: id,
  provider: z.string(),
  pensionType: z.enum(DC_PENSION_TYPES),
  fundValue: z.number(),
  valueAsAt: isoDate,
  crystallisedValue: z.number(),
  /** Growth a year before charges; null = its risk level's rate (FAT-171). */
  growthRate: z.number().nullable(),
  annualCharge: z.number().nullable(),
  /** 1 (very cautious) to 7 (very adventurous) (FAT-171): its growth, unless it has its own rate. */
  riskLevel: z.number().int(),
  tfcRate: z.number().nullable(),
  protectedPensionAge: z.number().int().nullable(),
  /** A guaranteed annuity rate (FAT-173): always lost on a transfer. */
  hasGuaranteedAnnuityRate: z.boolean(),
  /** The scenario that created it (FAT-172); null for the case's own. */
  scenarioId: scenarioPlanId,
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type DcPension = z.infer<typeof DcPensionSchema>;

const money = (label: string) =>
  z.number({ error: `Enter ${label}` }).min(0, `${label[0].toUpperCase()}${label.slice(1)} can’t be negative`).max(MAX_MONEY, `${label[0].toUpperCase()}${label.slice(1)} is too large`);

/** Create or replace a DC pension (every field is saved). */
export const DcPensionSaveSchema = z
  .object({
    caseId: id,
    clientId: id,
    personId: id,
    provider: requiredText('Provider').max(200, 'Provider must be 200 characters or fewer'), // not-config: column limit
    pensionType: z.enum(DC_PENSION_TYPES).default('personal'),
    fundValue: money('the fund value'),
    valueAsAt: isoDate,
    crystallisedValue: money('the crystallised amount').default(0),
    growthRate: z
      .number({ error: 'Enter the growth rate' })
      .min(-DC_GROWTH_LIMIT, `Growth must be −${DC_GROWTH_LIMIT * 100}% or more`)
      .max(DC_GROWTH_LIMIT, `Growth must be ${DC_GROWTH_LIMIT * 100}% or less`)
      .nullable()
      .default(null),
    riskLevel: riskLevelInput,
    annualCharge: z
      .number({ error: 'Enter the charge' })
      .min(0, 'The charge can’t be negative')
      .max(DC_MAX_CHARGE, `The charge must be ${DC_MAX_CHARGE * 100}% or less`)
      .nullable()
      .default(null),
    tfcRate: z
      .number({ error: 'Enter the protected tax-free cash' })
      .gt(0, 'The protected tax-free cash must be more than 0%')
      .max(1, 'The protected tax-free cash can’t be more than 100%')
      .nullable()
      .default(null),
    protectedPensionAge: z
      .number({ error: 'Enter the protected pension age' })
      .int('The protected pension age must be whole years')
      .min(DC_PROTECTED_AGE_MIN, `The protected pension age must be ${DC_PROTECTED_AGE_MIN} or more`)
      .max(DC_PROTECTED_AGE_MAX, `The protected pension age must be ${DC_PROTECTED_AGE_MAX} or less`)
      .nullable()
      .default(null),
    hasGuaranteedAnnuityRate: z.boolean().default(false),
    scenarioId: scenarioPlanId,
  })
  .superRefine((v, ctx) => {
    if (v.crystallisedValue > v.fundValue) {
      ctx.addIssue({ code: 'custom', path: ['crystallisedValue'], message: 'The crystallised amount can’t be more than the fund value' });
    }
    if (v.scenarioId && v.fundValue !== 0) ctx.addIssue({ code: 'custom', path: ['fundValue'], message: SCENARIO_PLAN_NIL });
  });
export type DcPensionSave = z.input<typeof DcPensionSaveSchema>;

/** The combined record from its three rows. */
export function dcPensionFromRows(a: Asset, owner: Pick<AssetOwnership, 'personId'>, d: DcPensionDetails): DcPension {
  return {
    id: a.id, ownerId: a.ownerId, caseId: a.caseId, clientId: a.clientId, personId: owner.personId, provider: a.name, pensionType: d.pensionType,
    fundValue: a.currentValue, valueAsAt: a.valueAsAt, crystallisedValue: d.crystallisedValue, growthRate: a.growthRate, annualCharge: a.annualCharge,
    riskLevel: a.riskLevel ?? DEFAULT_RISK_LEVEL, tfcRate: d.tfcRate, protectedPensionAge: d.protectedPensionAge, hasGuaranteedAnnuityRate: d.hasGuaranteedAnnuityRate, scenarioId: a.scenarioId, createdAt: a.createdAt, updatedAt: a.updatedAt,
  };
}
