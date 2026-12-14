import { z } from 'zod';
import { id, isoDate, requiredText, SCENARIO_PLAN_NIL, scenarioPlanId, timestamp } from './common.js';
import type { Asset, AssetOwnership } from './dcPensions.js';
import { INVESTMENT_CHARGE_LIMIT, INVESTMENT_GROWTH_LIMIT } from './investments.js';

// FAT-93: investment bonds, onshore and offshore. Several per case, owned by one
// person or jointly (in shares); the owners are the lives assured, so the bond
// runs until the last of them dies. Stored as an asset (assets, category
// investment, asset_type the wrapper), its owners (asset_ownership), its details
// (bond_details) and its premiums (bond_premiums); Bond is them together, as the
// app and the engine use it. The limits match the database's checks.
//
// The premiums are those already paid (the first, then any top-ups); future
// top-ups come with Phase 4's contributions. Each premium buys a number of
// segments (separate policies that can be surrendered one by one, FAT-94), and
// has its own 5% allowance for 20 policy years (ITTOIA 2005 s507). The history
// before the case: withdrawals taken to date and gains already taxed (both used
// in the gain on a later surrender, s491), and the 5% allowance available now
// from the provider's statement (null: worked out, assuming no excess so far).
// Withdrawals are scenario events (bond_withdrawal).

const MAX_MONEY = 999_999_999_999.99; // not-config: numeric(14,2) column
export const BOND_SEGMENTS_MAX = 10_000; // not-config(not a tax figure): input limit (bond_premiums.segments check)
const SHARE_TOLERANCE = 0.0000005; // not-config: half the smallest stored share

export const BOND_WRAPPERS = ['onshore_bond', 'offshore_bond'] as const;
export type BondWrapper = (typeof BOND_WRAPPERS)[number];
export const BOND_WRAPPER_LABELS: Record<BondWrapper, string> = { onshore_bond: 'Onshore bond', offshore_bond: 'Offshore bond' };

/** A row of bond_details. */
export const BondDetailsSchema = z.object({
  assetId: id,
  ownerId: id,
  caseId: id,
  category: z.literal('investment'),
  wrapper: z.enum(BOND_WRAPPERS),
  withdrawalsToDate: z.number(),
  gainsTaxed: z.number(),
  allowanceAvailable: z.number().nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type BondDetails = z.infer<typeof BondDetailsSchema>;

/** A row of bond_premiums. */
export const BondPremiumRowSchema = z.object({
  id,
  ownerId: id,
  assetId: id,
  caseId: id,
  premiumDate: isoDate,
  amount: z.number(),
  segments: z.number().int(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type BondPremiumRow = z.infer<typeof BondPremiumRowSchema>;

export const BondPremiumSchema = z.object({ date: isoDate, amount: z.number(), segments: z.number().int() });
export type BondPremium = z.infer<typeof BondPremiumSchema>;

export const BondOwnerSchema = z.object({ personId: id, share: z.number() });
export type BondOwner = z.infer<typeof BondOwnerSchema>;

/** A bond: the asset, its owners, its details and its premiums together. `id` is the asset's id. */
export const BondSchema = z.object({
  id,
  ownerId: id,
  caseId: id,
  clientId: id,
  name: z.string(),
  wrapper: z.enum(BOND_WRAPPERS),
  value: z.number(),
  valueAsAt: isoDate,
  /** Growth a year before charges, net of any tax inside the fund; null = the investment bond return setting (economic.investmentReturn). */
  growthRate: z.number().nullable(),
  /** Charges a year, as a share of the value after growth; null = none. */
  annualCharge: z.number().nullable(),
  /** The premiums paid, oldest first; the first one's date is when the bond started. */
  premiums: z.array(BondPremiumSchema).min(1),
  /** Withdrawals (part surrenders) taken before the valuation date. */
  withdrawalsToDate: z.number(),
  /** Gains from earlier chargeable events (excesses over the 5% allowance). */
  gainsTaxed: z.number(),
  /** The 5% allowance available at the valuation date (this policy year's included), from the provider; null = worked out. */
  allowanceAvailable: z.number().nullable(),
  /** One owner with share 1, or joint owners whose shares total 1. They're the lives assured. */
  owners: z.array(BondOwnerSchema).min(1),
  notes: z.string().nullable(),
  /** The scenario that created it (FAT-172); null for the case's own. */
  scenarioId: scenarioPlanId,
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type Bond = z.infer<typeof BondSchema>;

const rate = (label: string, min: number, max: number) =>
  z
    .number({ error: `Enter the ${label}` })
    .min(min, min === 0 ? `The ${label} can’t be negative` : `The ${label} must be ${min * 100}% or more`)
    .max(max, `The ${label} must be ${max * 100}% or less`);
const money = (label: string) =>
  z.number({ error: `Enter ${label}` }).min(0, `${label[0].toUpperCase()}${label.slice(1)} can’t be negative`).max(MAX_MONEY, `${label[0].toUpperCase()}${label.slice(1)} is too large`);

/** Create or replace a bond (every field is saved; the premiums are replaced). */
export const BondSaveSchema = z
  .object({
    caseId: id,
    clientId: id,
    name: requiredText('Name').max(200, 'Name must be 200 characters or fewer'), // not-config: column limit
    wrapper: z.enum(BOND_WRAPPERS, { error: 'Choose onshore or offshore' }),
    value: z.number({ error: 'Enter the value' }).min(0, 'The value can’t be negative').max(MAX_MONEY, 'The value is too large'),
    valueAsAt: isoDate,
    growthRate: rate('growth rate', -INVESTMENT_GROWTH_LIMIT, INVESTMENT_GROWTH_LIMIT).nullable().default(null),
    annualCharge: rate('annual charge', 0, INVESTMENT_CHARGE_LIMIT).nullable().default(null),
    premiums: z
      .array(z.object({
        date: isoDate,
        amount: z.number({ error: 'Enter the premium' }).gt(0, 'Enter the premium').max(MAX_MONEY, 'The premium is too large'),
        segments: z.number({ error: 'Enter the number of segments' }).int('The number of segments must be a whole number')
          .min(1, 'There must be at least 1 segment').max(BOND_SEGMENTS_MAX, `There can be at most ${BOND_SEGMENTS_MAX.toLocaleString('en-GB')} segments`).default(1),
      }))
      .default([]),
    withdrawalsToDate: money('the withdrawals to date').default(0),
    gainsTaxed: money('the gains already taxed').default(0),
    allowanceAvailable: money('the allowance available').nullable().default(null),
    owners: z
      .array(z.object({ personId: id, share: z.number({ error: 'Enter the share' }).gt(0, 'Each share must be more than 0%').max(1, 'A share can’t be more than 100%') }))
      .min(1, 'Choose who owns it'),
    notes: z.string().max(2000, 'Notes must be 2,000 characters or fewer').nullish().transform((v) => (v?.trim() ? v.trim() : null)), // not-config(not a tax figure): column limit
    scenarioId: scenarioPlanId,
  })
  .superRefine((v, ctx) => {
    // a bond in the case's facts needs its premiums; one a scenario creates has none, its money comes from a transfer (FAT-172)
    if (!v.scenarioId && v.premiums.length === 0) ctx.addIssue({ code: 'custom', path: ['premiums'], message: 'Enter the premium paid' });
    if (v.scenarioId && (v.value !== 0 || v.premiums.length > 0)) ctx.addIssue({ code: 'custom', path: [v.value !== 0 ? 'value' : 'premiums'], message: SCENARIO_PLAN_NIL });
    const total = v.owners.reduce((t, o) => t + o.share, 0);
    if (v.owners.length > 0 && Math.abs(total - 1) > SHARE_TOLERANCE) ctx.addIssue({ code: 'custom', path: ['owners'], message: 'The shares must add up to 100%' });
    if (new Set(v.owners.map((o) => o.personId)).size !== v.owners.length) ctx.addIssue({ code: 'custom', path: ['owners'], message: 'Each owner can only be listed once' });
    v.premiums.forEach((p, i) => {
      if (p.date > v.valueAsAt) ctx.addIssue({ code: 'custom', path: ['premiums', i, 'date'], message: 'A premium can’t be after the valuation date (future top-ups come later)' });
    });
  });
export type BondSave = z.input<typeof BondSaveSchema>;

/** The date the bond started: its first premium's. */
export function bondStartDate(b: Pick<Bond, 'premiums'>): string {
  return b.premiums.reduce((d, p) => (p.date < d ? p.date : d), b.premiums[0].date);
}

/** The combined record from its rows. */
export function bondFromRows(
  a: Asset, owners: readonly Pick<AssetOwnership, 'personId' | 'share'>[], d: BondDetails, premiums: readonly Pick<BondPremiumRow, 'id' | 'premiumDate' | 'amount' | 'segments' | 'createdAt'>[],
): Bond {
  return {
    id: a.id, ownerId: a.ownerId, caseId: a.caseId, clientId: a.clientId, name: a.name, wrapper: d.wrapper, value: a.currentValue,
    valueAsAt: a.valueAsAt, growthRate: a.growthRate, annualCharge: a.annualCharge,
    premiums: [...premiums]
      .sort((x, y) => x.premiumDate.localeCompare(y.premiumDate) || x.createdAt.localeCompare(y.createdAt) || x.id.localeCompare(y.id))
      .map((p) => ({ date: p.premiumDate, amount: p.amount, segments: p.segments })),
    withdrawalsToDate: d.withdrawalsToDate, gainsTaxed: d.gainsTaxed, allowanceAvailable: d.allowanceAvailable,
    owners: [...owners].sort((x, y) => y.share - x.share || x.personId.localeCompare(y.personId)).map((o) => ({ personId: o.personId, share: o.share })),
    notes: a.notes, scenarioId: a.scenarioId, createdAt: a.createdAt, updatedAt: a.updatedAt,
  };
}
