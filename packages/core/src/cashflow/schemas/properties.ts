import { z } from 'zod';
import { id, isoDate, requiredText, timestamp } from './common.js';
import type { Asset, AssetOwnership } from './dcPensions.js';

// FAT-78: property. Several per case, owned by one person or jointly (in
// shares, e.g. 70/30). Stored as an asset (assets, category property), its
// owners (asset_ownership, shares totalling 1) and its details
// (property_details); Property is the three together, as the app and the
// engine use it. Rental income links to a property and is split by its
// owners' shares (incomes + rental_details). The value grows at its own rate,
// or the property growth setting. The limits match the database's checks.
//
// Purchase price, date and costs, and capital improvements (FAT-90), are the
// base cost for capital gains tax on a sale. Periods lived in as the main
// home (property_residence_periods, FAT-90) give private residence relief; a
// main residence with none is taken as the main home throughout. A property
// bought in the future is a scenario event (Phase 7), so the purchase date
// can't be after the valuation date.

const MAX_MONEY = 999_999_999_999.99; // not-config: numeric(14,2) column
export const PROPERTY_GROWTH_LIMIT = 0.2; // not-config(not a tax figure): input limit (assets.growth_rate check)
/** Shares are stored to 6 decimal places (numeric(7,6)). */
const SHARE_TOLERANCE = 0.0000005; // not-config: half the smallest stored share

export const PROPERTY_USES = ['main_residence', 'second_home', 'buy_to_let', 'holiday_let', 'commercial', 'land', 'overseas'] as const;
export type PropertyUse = (typeof PROPERTY_USES)[number];

/** A row of property_details. */
export const PropertyDetailsSchema = z.object({
  assetId: id,
  ownerId: id,
  caseId: id,
  category: z.literal('property'),
  propertyUse: z.enum(PROPERTY_USES),
  purchasePrice: z.number().nullable(),
  purchaseDate: isoDate.nullable(),
  purchaseCosts: z.number().nullable(),
  capitalImprovements: z.number().nullable(),
  jointTenancy: z.boolean(),
  /** INTERIM until Phase 4's mortgages (FAT-101 removes it): finance costs a year, for Section 24 (FAT-80). */
  annualFinanceCosts: z.number(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type PropertyDetails = z.infer<typeof PropertyDetailsSchema>;

export const PropertyOwnerSchema = z.object({ personId: id, share: z.number() });

/** A period the property was (or will be, to the sale: toDate null) the owners' main home (FAT-90). */
export const ResidencePeriodSchema = z.object({ fromDate: isoDate, toDate: isoDate.nullable() });
export type ResidencePeriod = z.infer<typeof ResidencePeriodSchema>;

/** A row of property_residence_periods. */
export const PropertyResidencePeriodRowSchema = z.object({
  id,
  ownerId: id,
  caseId: id,
  assetId: id,
  fromDate: isoDate,
  toDate: isoDate.nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type PropertyResidencePeriodRow = z.infer<typeof PropertyResidencePeriodRowSchema>;
export type PropertyOwner = z.infer<typeof PropertyOwnerSchema>;

/** A property: the asset, its owners and its details together. `id` is the asset's id. */
export const PropertySchema = z.object({
  id,
  ownerId: id,
  caseId: id,
  clientId: id,
  name: z.string(),
  propertyUse: z.enum(PROPERTY_USES),
  value: z.number(),
  valueAsAt: isoDate,
  /** Growth a year; null = the property growth setting (economic.propertyGrowth). */
  growthRate: z.number().nullable(),
  purchasePrice: z.number().nullable(),
  purchaseDate: isoDate.nullable(),
  purchaseCosts: z.number().nullable(),
  /** Spent improving it (enhancement expenditure, TCGA 1992 s38(1)(b)); part of the base cost. */
  capitalImprovements: z.number().nullable(),
  /** Periods lived in as the main home, in date order; none = a main residence throughout, any other use never. */
  residencePeriods: z.array(ResidencePeriodSchema),
  /** Joint tenants: on death a share passes to the other owners, whatever the will says (Phase 8). */
  jointTenancy: z.boolean(),
  /**
   * Mortgage interest and other finance costs a year, £, flat (FAT-80). INTERIM: Phase 4's mortgages (FAT-101)
   * replace it. On a residential let they give Section 24 relief; on commercial property or land they're an expense.
   */
  annualFinanceCosts: z.number(),
  /** One owner with share 1, or joint owners whose shares total 1. */
  owners: z.array(PropertyOwnerSchema).min(1),
  notes: z.string().nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type Property = z.infer<typeof PropertySchema>;

const optionalMoney = (label: string) =>
  z
    .number({ error: `Enter ${label}` })
    .min(0, `${label[0].toUpperCase()}${label.slice(1)} can’t be negative`)
    .max(MAX_MONEY, `${label[0].toUpperCase()}${label.slice(1)} is too large`)
    .nullable()
    .default(null);

/** Create or replace a property (every field is saved). */
export const PropertySaveSchema = z
  .object({
    caseId: id,
    clientId: id,
    name: requiredText('Name').max(200, 'Name must be 200 characters or fewer'), // not-config: column limit
    propertyUse: z.enum(PROPERTY_USES, { error: 'Choose how the property is used' }),
    value: z.number({ error: 'Enter the value' }).min(0, 'The value can’t be negative').max(MAX_MONEY, 'The value is too large'),
    valueAsAt: isoDate,
    growthRate: z
      .number({ error: 'Enter the growth rate' })
      .min(-PROPERTY_GROWTH_LIMIT, `Growth must be -${PROPERTY_GROWTH_LIMIT * 100}% or more`)
      .max(PROPERTY_GROWTH_LIMIT, `Growth must be ${PROPERTY_GROWTH_LIMIT * 100}% or less`)
      .nullable()
      .default(null),
    purchasePrice: optionalMoney('the purchase price'),
    purchaseDate: isoDate.nullable().default(null),
    purchaseCosts: optionalMoney('the purchase costs'),
    capitalImprovements: optionalMoney('the capital improvements'),
    residencePeriods: z.array(z.object({ fromDate: isoDate, toDate: isoDate.nullable().default(null) })).default([]),
    jointTenancy: z.boolean().default(false),
    annualFinanceCosts: z.number({ error: 'Enter the mortgage interest' }).min(0, 'The mortgage interest can’t be negative').max(MAX_MONEY, 'The mortgage interest is too large').default(0),
    owners: z
      .array(z.object({ personId: id, share: z.number({ error: 'Enter the share' }).gt(0, 'Each share must be more than 0%').max(1, 'A share can’t be more than 100%') }))
      .min(1, 'Choose who owns it'),
    notes: z.string().max(2000, 'Notes must be 2,000 characters or fewer').nullish().transform((v) => (v?.trim() ? v.trim() : null)), // not-config(not a tax figure): column limit
  })
  .superRefine((v, ctx) => {
    const total = v.owners.reduce((t, o) => t + o.share, 0);
    if (v.owners.length > 0 && Math.abs(total - 1) > SHARE_TOLERANCE) ctx.addIssue({ code: 'custom', path: ['owners'], message: 'The shares must add up to 100%' });
    if (new Set(v.owners.map((o) => o.personId)).size !== v.owners.length) ctx.addIssue({ code: 'custom', path: ['owners'], message: 'Each owner can only be listed once' });
    if (v.jointTenancy && (v.owners.length < 2 || v.owners.some((o) => Math.abs(o.share - v.owners[0].share) > SHARE_TOLERANCE))) {
      ctx.addIssue({ code: 'custom', path: ['jointTenancy'], message: 'Joint tenants own a property in equal shares, so it needs two or more owners with the same share' });
    }
    v.residencePeriods.forEach((r, i) => {
      if (r.toDate != null && r.toDate < r.fromDate) ctx.addIssue({ code: 'custom', path: ['residencePeriods', i, 'toDate'], message: 'The end can’t be before the start' });
      if (v.purchaseDate != null && r.fromDate < v.purchaseDate) ctx.addIssue({ code: 'custom', path: ['residencePeriods', i, 'fromDate'], message: 'A period can’t start before the purchase date' });
      if (r.toDate == null && i < v.residencePeriods.length - 1) ctx.addIssue({ code: 'custom', path: ['residencePeriods', i, 'toDate'], message: 'Only the last period can run to the sale' });
      const prev = v.residencePeriods[i - 1];
      if (prev && (prev.toDate == null || r.fromDate < prev.toDate)) ctx.addIssue({ code: 'custom', path: ['residencePeriods', i, 'fromDate'], message: 'Periods must be in date order and not overlap' });
    });
    if (v.residencePeriods.length > 0 && v.purchaseDate == null) {
      ctx.addIssue({ code: 'custom', path: ['purchaseDate'], message: 'Enter the purchase date: relief for the periods lived in is worked out over the time owned' });
    }
    if (v.purchaseDate != null && v.purchaseDate > v.valueAsAt) {
      ctx.addIssue({ code: 'custom', path: ['purchaseDate'], message: 'The purchase date can’t be after the valuation date (a future purchase is a plan, not a fact)' });
    }
  });
export type PropertySave = z.input<typeof PropertySaveSchema>;

/** The combined record from its rows. */
export function propertyFromRows(
  a: Asset, owners: readonly Pick<AssetOwnership, 'personId' | 'share'>[], d: PropertyDetails, periods: readonly Pick<PropertyResidencePeriodRow, 'fromDate' | 'toDate'>[] = [],
): Property {
  return {
    id: a.id, ownerId: a.ownerId, caseId: a.caseId, clientId: a.clientId, name: a.name, propertyUse: d.propertyUse, value: a.currentValue,
    valueAsAt: a.valueAsAt, growthRate: a.growthRate, purchasePrice: d.purchasePrice, purchaseDate: d.purchaseDate, purchaseCosts: d.purchaseCosts,
    capitalImprovements: d.capitalImprovements,
    residencePeriods: [...periods].sort((x, y) => x.fromDate.localeCompare(y.fromDate)).map((r) => ({ fromDate: r.fromDate, toDate: r.toDate })),
    jointTenancy: d.jointTenancy, annualFinanceCosts: d.annualFinanceCosts,
    owners: [...owners].sort((x, y) => y.share - x.share || x.personId.localeCompare(y.personId)).map((o) => ({ personId: o.personId, share: o.share })),
    notes: a.notes, createdAt: a.createdAt, updatedAt: a.updatedAt,
  };
}
