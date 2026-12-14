import { z } from 'zod';
import { id, isoDate, requiredText, timestamp } from './common.js';
import type { Asset, AssetOwnership } from './dcPensions.js';

// FAT-107: a business, car, art and collectables, or something else (board AddAsset, "Other assets"). Stored as an
// asset (assets, category business, tangible or other; asset_type business, car, art or other_asset), its owners
// (asset_ownership, shares totalling 1) and its details (other_asset_details); OtherAsset is the three together.
//
// Held at today's value unless "Project its value" is on: then it grows at its own rate (negative for things that lose
// value) or, for a business only, the business growth setting. A sale in a scenario is an asset_sale event. The base
// cost is for capital gains tax on a sale; a car is exempt (TCGA 1992 s263), as is art or another asset marked as a
// wasting asset (s45); art has the chattels exemption (s262). Business relief is for inheritance tax (Phase 8).
// Rulings, 13 December 2026. The limits match the database's checks.

const MAX_MONEY = 999_999_999_999.99; // not-config: numeric(14,2) column
export const OTHER_ASSET_GROWTH_LIMIT = 0.2; // not-config(not a tax figure): input limit (assets.growth_rate check)
/** Shares are stored to 6 decimal places (numeric(7,6)). */
const SHARE_TOLERANCE = 0.0000005; // not-config: half the smallest stored share

/** The asset types (assets.asset_type), in the board's order. */
export const OTHER_ASSET_KINDS = ['business', 'car', 'art', 'other_asset'] as const;
export type OtherAssetKind = (typeof OTHER_ASSET_KINDS)[number];
/** The board's Category pills. */
export const OTHER_ASSET_KIND_LABELS: Record<OtherAssetKind, string> = { business: 'Business', car: 'Car', art: 'Art and collectables', other_asset: 'Other' };
/** assets.category for each type. */
export const OTHER_ASSET_CATEGORY: Record<OtherAssetKind, 'business' | 'tangible' | 'other'> = { business: 'business', car: 'tangible', art: 'tangible', other_asset: 'other' };
/** Only art and other assets can be wasting assets: a car is always exempt, a business never. */
export const canBeWasting = (k: OtherAssetKind) => k === 'art' || k === 'other_asset';

/** A row of other_asset_details. */
export const OtherAssetDetailsSchema = z.object({
  assetId: id,
  ownerId: id,
  caseId: id,
  category: z.enum(['business', 'tangible', 'other']),
  projectValue: z.boolean(),
  baseCost: z.number().nullable(),
  isWasting: z.boolean(),
  businessRelief: z.boolean(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type OtherAssetDetails = z.infer<typeof OtherAssetDetailsSchema>;

export const OtherAssetOwnerSchema = z.object({ personId: id, share: z.number() });

/** A business, car, art or other asset: the asset, its owners and its details together. `id` is the asset's id. */
export const OtherAssetSchema = z.object({
  id,
  ownerId: id,
  caseId: id,
  clientId: id,
  kind: z.enum(OTHER_ASSET_KINDS),
  name: z.string(),
  value: z.number(),
  valueAsAt: isoDate,
  /** Growth a year when projected; null = the business growth setting (a business), else none entered. */
  growthRate: z.number().nullable(),
  /** Off: held at today's value. */
  projectValue: z.boolean(),
  /** For capital gains tax; null = not entered. */
  baseCost: z.number().nullable(),
  isWasting: z.boolean(),
  businessRelief: z.boolean(),
  owners: z.array(OtherAssetOwnerSchema).min(1),
  notes: z.string().nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type OtherAsset = z.infer<typeof OtherAssetSchema>;

/** Create or replace a business, car, art or other asset (every field is saved). */
export const OtherAssetSaveSchema = z
  .object({
    caseId: id,
    clientId: id,
    kind: z.enum(OTHER_ASSET_KINDS, { error: 'Choose the category' }),
    name: requiredText('Name').max(200, 'Name must be 200 characters or fewer'), // not-config: column limit
    value: z.number({ error: 'Enter the value' }).min(0, 'The value can’t be negative').max(MAX_MONEY, 'The value is too large'),
    valueAsAt: isoDate,
    growthRate: z
      .number({ error: 'Enter the growth rate' })
      .min(-OTHER_ASSET_GROWTH_LIMIT, `Growth must be -${OTHER_ASSET_GROWTH_LIMIT * 100}% or more`)
      .max(OTHER_ASSET_GROWTH_LIMIT, `Growth must be ${OTHER_ASSET_GROWTH_LIMIT * 100}% or less`)
      .nullable()
      .default(null),
    projectValue: z.boolean().default(false),
    baseCost: z.number({ error: 'Enter the base cost' }).min(0, 'The base cost can’t be negative').max(MAX_MONEY, 'The base cost is too large').nullable().default(null),
    isWasting: z.boolean().default(false),
    businessRelief: z.boolean().default(false),
    owners: z
      .array(z.object({ personId: id, share: z.number({ error: 'Enter the share' }).gt(0, 'Each share must be more than 0%').max(1, 'A share can’t be more than 100%') }))
      .min(1, 'Choose who owns it'),
    notes: z.string().max(2000, 'Notes must be 2,000 characters or fewer').nullish().transform((v) => (v?.trim() ? v.trim() : null)), // not-config(not a tax figure): column limit
  })
  .superRefine((v, ctx) => {
    const total = v.owners.reduce((t, o) => t + o.share, 0);
    if (v.owners.length > 0 && Math.abs(total - 1) > SHARE_TOLERANCE) ctx.addIssue({ code: 'custom', path: ['owners'], message: 'The shares must add up to 100%' });
    if (new Set(v.owners.map((o) => o.personId)).size !== v.owners.length) ctx.addIssue({ code: 'custom', path: ['owners'], message: 'Each owner can only be listed once' });
    if (v.projectValue && v.growthRate == null && v.kind !== 'business') ctx.addIssue({ code: 'custom', path: ['growthRate'], message: 'Enter the growth rate to project its value' });
    if (v.isWasting && !canBeWasting(v.kind)) ctx.addIssue({ code: 'custom', path: ['isWasting'], message: 'Only art and other assets can be wasting assets' });
    if (v.businessRelief && v.kind !== 'business') ctx.addIssue({ code: 'custom', path: ['businessRelief'], message: 'Business relief is for a business' });
  });
export type OtherAssetSave = z.input<typeof OtherAssetSaveSchema>;

/** The combined record from its rows. */
export function otherAssetFromRows(a: Asset, owners: readonly Pick<AssetOwnership, 'personId' | 'share'>[], d: OtherAssetDetails): OtherAsset {
  return {
    id: a.id, ownerId: a.ownerId, caseId: a.caseId, clientId: a.clientId, kind: a.assetType as OtherAssetKind, name: a.name, value: a.currentValue,
    valueAsAt: a.valueAsAt, growthRate: a.growthRate, projectValue: d.projectValue, baseCost: d.baseCost, isWasting: d.isWasting,
    businessRelief: d.businessRelief,
    owners: [...owners].sort((x, y) => y.share - x.share || x.personId.localeCompare(y.personId)).map((o) => ({ personId: o.personId, share: o.share })),
    notes: a.notes, createdAt: a.createdAt, updatedAt: a.updatedAt,
  };
}
