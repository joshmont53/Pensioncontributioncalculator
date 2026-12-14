import { z } from 'zod';
import { id, isoDate, requiredText, SCENARIO_PLAN_NIL, scenarioPlanId, timestamp } from './common.js';
import type { Asset, AssetOwnership } from './dcPensions.js';

// FAT-73: cash accounts. Several per case, owned by one person or jointly.
// Stored as an asset (assets, category cash), its owners (asset_ownership,
// shares totalling 1) and its details (cash_details); CashAccount is the three
// together, as the app and the engine use it. The interest the engine works
// out from the balance and rate is taxed as savings income (FAT-72), except in
// a cash ISA. The limits match the database's check constraints.

const MAX_MONEY = 999_999_999_999.99; // not-config: numeric(14,2) column
export const CASH_INTEREST_LIMIT = 0.2; // not-config(not a tax figure): input limit (cash_details check)
/** Shares are stored to 6 decimal places (numeric(7,6)). */
const SHARE_TOLERANCE = 0.0000005; // not-config: half the smallest stored share

export const CASH_ACCOUNT_TYPES = ['current', 'easy_access', 'notice', 'fixed_term'] as const;
export type CashAccountType = (typeof CASH_ACCOUNT_TYPES)[number];

/** A row of cash_details. */
export const CashDetailsSchema = z.object({
  assetId: id,
  ownerId: id,
  caseId: id,
  category: z.literal('cash'),
  accountType: z.enum(CASH_ACCOUNT_TYPES),
  interestRate: z.number().nullable(),
  isCashIsa: z.boolean(),
  /** Premium Bonds (FAT-107): the rate is the prize rate; prizes are tax-free. Absent on rows read before the column existed. */
  isPremiumBonds: z.boolean().default(false),
  /** Keep at least this much here (FAT-113 §7); absent on rows read before the column existed. */
  keepAtLeast: z.number().nullable().default(null),
  /** A fixed term's end (FAT-113 §7): held back from a shortfall until then. */
  endDate: isoDate.nullable().default(null),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type CashDetails = z.infer<typeof CashDetailsSchema>;

export const CashOwnerSchema = z.object({ personId: id, share: z.number() });
export type CashOwner = z.infer<typeof CashOwnerSchema>;

/** A cash account: the asset, its owners and its details together. `id` is the asset's id. */
export const CashAccountSchema = z.object({
  id,
  ownerId: id,
  caseId: id,
  clientId: id,
  name: z.string(),
  accountType: z.enum(CASH_ACCOUNT_TYPES),
  balance: z.number(),
  valueAsAt: isoDate,
  /** Null: the cash interest setting (economic.cashReturn). */
  interestRate: z.number().nullable(),
  isCashIsa: z.boolean(),
  /** Premium Bonds (FAT-107): tax-free prizes at the rate entered, in one name. */
  isPremiumBonds: z.boolean().default(false),
  /** Keep at least this much here: a shortfall draws only what's above it until everything else has run out (FAT-113 §7). */
  keepAtLeast: z.number().nullable().default(null),
  /** A fixed term's end: held back from a shortfall until then (FAT-113 §7). Null: not known, or not a fixed term. */
  endDate: isoDate.nullable().default(null),
  /** One owner with share 1, or joint owners whose shares total 1. */
  owners: z.array(CashOwnerSchema).min(1),
  /** The scenario that created it (FAT-172); null for the case's own. */
  scenarioId: scenarioPlanId,
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type CashAccount = z.infer<typeof CashAccountSchema>;

/** Create or replace a cash account (every field is saved). */
export const CashAccountSaveSchema = z
  .object({
    caseId: id,
    clientId: id,
    name: requiredText('Name').max(200, 'Name must be 200 characters or fewer'), // not-config: column limit
    accountType: z.enum(CASH_ACCOUNT_TYPES).default('easy_access'),
    balance: z.number({ error: 'Enter the balance' }).min(0, 'The balance can’t be negative').max(MAX_MONEY, 'The balance is too large'),
    valueAsAt: isoDate,
    interestRate: z
      .number({ error: 'Enter the interest rate' })
      .min(0, 'The interest rate can’t be negative')
      .max(CASH_INTEREST_LIMIT, `The interest rate must be ${CASH_INTEREST_LIMIT * 100}% or less`)
      .nullable()
      .default(null),
    isCashIsa: z.boolean().default(false),
    isPremiumBonds: z.boolean().default(false),
    keepAtLeast: z
      .number({ error: 'Enter the amount to keep' })
      .min(0, 'The amount to keep can’t be negative')
      .max(MAX_MONEY, 'The amount to keep is too large')
      .nullable()
      .default(null),
    endDate: isoDate.nullable().default(null),
    owners: z
      .array(z.object({ personId: id, share: z.number({ error: 'Enter the share' }).gt(0, 'Each share must be more than 0%').max(1, 'A share can’t be more than 100%') }))
      .min(1, 'Choose who owns it'),
    scenarioId: scenarioPlanId,
  })
  .superRefine((v, ctx) => {
    if (v.scenarioId && v.balance !== 0) ctx.addIssue({ code: 'custom', path: ['balance'], message: SCENARIO_PLAN_NIL });
    const total = v.owners.reduce((t, o) => t + o.share, 0);
    if (v.owners.length > 0 && Math.abs(total - 1) > SHARE_TOLERANCE) ctx.addIssue({ code: 'custom', path: ['owners'], message: 'The shares must add up to 100%' });
    if (new Set(v.owners.map((o) => o.personId)).size !== v.owners.length) ctx.addIssue({ code: 'custom', path: ['owners'], message: 'Each owner can only be listed once' });
    if (v.isCashIsa && v.owners.length !== 1) ctx.addIssue({ code: 'custom', path: ['owners'], message: 'A cash ISA has one owner' });
    if (v.isPremiumBonds && v.owners.length !== 1) ctx.addIssue({ code: 'custom', path: ['owners'], message: 'Premium Bonds have one owner' });
    if (v.isPremiumBonds && v.isCashIsa) ctx.addIssue({ code: 'custom', path: ['isPremiumBonds'], message: 'Premium Bonds aren’t a cash ISA' });
    if (v.endDate != null && v.accountType !== 'fixed_term') ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'Only a fixed term has an end date' });
  });
export type CashAccountSave = z.input<typeof CashAccountSaveSchema>;

/** The combined record from its rows. */
export function cashAccountFromRows(a: Asset, owners: readonly Pick<AssetOwnership, 'personId' | 'share'>[], d: CashDetails): CashAccount {
  return {
    id: a.id, ownerId: a.ownerId, caseId: a.caseId, clientId: a.clientId, name: a.name, accountType: d.accountType, balance: a.currentValue,
    valueAsAt: a.valueAsAt, interestRate: d.interestRate, isCashIsa: d.isCashIsa, isPremiumBonds: d.isPremiumBonds,
    keepAtLeast: d.keepAtLeast, endDate: d.endDate,
    owners: [...owners].sort((x, y) => y.share - x.share || x.personId.localeCompare(y.personId)).map((o) => ({ personId: o.personId, share: o.share })),
    scenarioId: a.scenarioId, createdAt: a.createdAt, updatedAt: a.updatedAt,
  };
}
