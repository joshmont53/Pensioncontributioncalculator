import { z } from 'zod';
import { DEFAULT_RISK_LEVEL } from '../risk.js';
import { id, isoDate, requiredText, riskLevelInput, SCENARIO_PLAN_NIL, scenarioPlanId, timestamp } from './common.js';
import type { Asset, AssetOwnership } from './dcPensions.js';

// FAT-89: general investment accounts (GIAs). Several per case, owned by one
// person or jointly (in shares). Stored as an asset (assets, category
// investment), its owners (asset_ownership, shares totalling 1) and its details
// (investment_details); Investment is the three together, as the app and the
// engine use it. The limits match the database's checks.
//
// The growth rate is a total return: the yield is part of it, not on top. The
// yield is taxed as dividends; reinvested, it stays in the account and adds to
// the base cost (HMRC CG57707); paid out, it goes to the owners. The base cost
// is the section 104 pool's allowable cost on the valuation date (TCGA 1992
// s104): a sale takes its share of it, and the gain is worked out for capital
// gains tax (taxed from FAT-91). Sales are scenario events (investment_sale).
//
// FAT-167: stocks and shares ISAs (wrapper isa) are investments too, with one
// owner. The same growth, charges, yield and sales, but tax-free: the yield
// isn't dividend income and a sale makes no capital gain, so there's no base
// cost (it's saved as 0). Cash ISAs are cash accounts (FAT-73); bonds have their
// own records (FAT-93).
//
// FAT-98: VCT, EIS and SEIS holdings (wrappers vct, eis, seis) have one owner,
// as the relief is the subscriber's. Their existing subscriptions are lots
// (subscription_lots), each with its cost and holding clock, so there's no
// base cost here (saved as 0); new subscriptions are scenario events.

const MAX_MONEY = 999_999_999_999.99; // not-config: numeric(14,2) column
export const INVESTMENT_GROWTH_LIMIT = 0.2; // not-config(not a tax figure): input limit (assets.growth_rate check)
export const INVESTMENT_CHARGE_LIMIT = 0.1; // not-config(not a tax figure): input limit (assets.annual_charge check)
export const INVESTMENT_YIELD_LIMIT = 0.2; // not-config(not a tax figure): input limit (investment_details.yield_rate check)
/** Shares are stored to 6 decimal places (numeric(7,6)). */
const SHARE_TOLERANCE = 0.0000005; // not-config: half the smallest stored share

/** The tax wrappers: general investment accounts (FAT-89), stocks and shares ISAs (FAT-167), Lifetime ISAs (FAT-97), and VCT, EIS and SEIS holdings (FAT-98). */
export const INVESTMENT_WRAPPERS = ['gia', 'isa', 'lisa', 'vct', 'eis', 'seis'] as const;
export type InvestmentWrapper = (typeof INVESTMENT_WRAPPERS)[number];
export const INVESTMENT_WRAPPER_LABELS: Record<InvestmentWrapper, string> = {
  gia: 'General investment account', isa: 'Stocks and shares ISA', lisa: 'Lifetime ISA', vct: 'VCT', eis: 'EIS', seis: 'SEIS',
};
/** The venture capital schemes (FAT-98): income tax relief on subscriptions, each with its own holding clock. */
export type VentureWrapper = 'vct' | 'eis' | 'seis';
export const isVentureWrapper = (w: InvestmentWrapper): w is VentureWrapper => w === 'vct' || w === 'eis' || w === 'seis';
/** Tax-free wrappers: no tax on the income, no capital gain on a sale, so no base cost. */
export const isTaxFreeWrapper = (w: InvestmentWrapper) => w === 'isa' || w === 'lisa';
/** Wrappers held by one person only: ISAs, and VCT, EIS and SEIS holdings (the relief is the subscriber's). */
export const isOneOwnerWrapper = (w: InvestmentWrapper) => w === 'isa' || w === 'lisa' || isVentureWrapper(w);
/** Wrappers with no base cost to enter: tax-free ones, and venture capital holdings, whose lots carry the cost. */
export const hasNoBaseCost = (w: InvestmentWrapper) => isTaxFreeWrapper(w) || isVentureWrapper(w);
/** What happens to the yield: kept in the account, or paid out to the owners. */
export const INCOME_TREATMENTS = ['reinvest', 'distribute'] as const;
export type IncomeTreatment = (typeof INCOME_TREATMENTS)[number];

/** A row of investment_details. */
export const InvestmentDetailsSchema = z.object({
  assetId: id,
  ownerId: id,
  caseId: id,
  category: z.literal('investment'),
  wrapper: z.enum(INVESTMENT_WRAPPERS),
  baseCost: z.number(),
  yieldRate: z.number(),
  incomeTreatment: z.enum(INCOME_TREATMENTS),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type InvestmentDetails = z.infer<typeof InvestmentDetailsSchema>;

export const InvestmentOwnerSchema = z.object({ personId: id, share: z.number() });
export type InvestmentOwner = z.infer<typeof InvestmentOwnerSchema>;

/** An investment: the asset, its owners and its details together. `id` is the asset's id. */
export const InvestmentSchema = z.object({
  id,
  ownerId: id,
  caseId: id,
  clientId: id,
  name: z.string(),
  wrapper: z.enum(INVESTMENT_WRAPPERS),
  value: z.number(),
  valueAsAt: isoDate,
  /** Total return a year before charges, the yield included; null = its risk level's rate (FAT-171). */
  growthRate: z.number().nullable(),
  /** Charges a year, as a share of the value after growth; null = none. */
  annualCharge: z.number().nullable(),
  /** 1 (very cautious) to 7 (very adventurous) (FAT-171): its growth, unless it has its own rate. */
  riskLevel: z.number().int(),
  /** The section 104 pool's allowable cost on the valuation date (0 for an ISA: no capital gains tax). */
  baseCost: z.number(),
  /** Income a year as a share of the value, part of the growth rate; taxed as dividends (tax-free in an ISA). */
  yieldRate: z.number(),
  incomeTreatment: z.enum(INCOME_TREATMENTS),
  /** One owner with share 1, or joint owners whose shares total 1. */
  owners: z.array(InvestmentOwnerSchema).min(1),
  notes: z.string().nullable(),
  /** The scenario that created it (FAT-172); null for the case's own. */
  scenarioId: scenarioPlanId,
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type Investment = z.infer<typeof InvestmentSchema>;

const rate = (label: string, min: number, max: number) =>
  z
    .number({ error: `Enter the ${label}` })
    .min(min, min === 0 ? `The ${label} can’t be negative` : `The ${label} must be ${min * 100}% or more`)
    .max(max, `The ${label} must be ${max * 100}% or less`);

/** Create or replace an investment (every field is saved). */
export const InvestmentSaveSchema = z
  .object({
    caseId: id,
    clientId: id,
    name: requiredText('Name').max(200, 'Name must be 200 characters or fewer'), // not-config: column limit
    wrapper: z.enum(INVESTMENT_WRAPPERS).default('gia'),
    value: z.number({ error: 'Enter the value' }).min(0, 'The value can’t be negative').max(MAX_MONEY, 'The value is too large'),
    valueAsAt: isoDate,
    growthRate: rate('growth rate', -INVESTMENT_GROWTH_LIMIT, INVESTMENT_GROWTH_LIMIT).nullable().default(null),
    annualCharge: rate('annual charge', 0, INVESTMENT_CHARGE_LIMIT).nullable().default(null),
    riskLevel: riskLevelInput,
    // an ISA has none (no capital gains tax): left out, it's saved as 0
    baseCost: z.number({ error: 'Enter the base cost' }).min(0, 'The base cost can’t be negative').max(MAX_MONEY, 'The base cost is too large').optional(),
    yieldRate: rate('yield', 0, INVESTMENT_YIELD_LIMIT).default(0),
    incomeTreatment: z.enum(INCOME_TREATMENTS).default('reinvest'),
    owners: z
      .array(z.object({ personId: id, share: z.number({ error: 'Enter the share' }).gt(0, 'Each share must be more than 0%').max(1, 'A share can’t be more than 100%') }))
      .min(1, 'Choose who owns it'),
    notes: z.string().max(2000, 'Notes must be 2,000 characters or fewer').nullish().transform((v) => (v?.trim() ? v.trim() : null)), // not-config(not a tax figure): column limit
    scenarioId: scenarioPlanId,
  })
  .superRefine((v, ctx) => {
    if (v.scenarioId && isVentureWrapper(v.wrapper)) ctx.addIssue({ code: 'custom', path: ['wrapper'], message: 'A scenario can’t create a VCT, EIS or SEIS holding: their shares can’t be transferred' });
    if (v.scenarioId && (v.value !== 0 || (v.baseCost ?? 0) !== 0)) ctx.addIssue({ code: 'custom', path: [v.value !== 0 ? 'value' : 'baseCost'], message: SCENARIO_PLAN_NIL });
    const total = v.owners.reduce((t, o) => t + o.share, 0);
    if (v.owners.length > 0 && Math.abs(total - 1) > SHARE_TOLERANCE) ctx.addIssue({ code: 'custom', path: ['owners'], message: 'The shares must add up to 100%' });
    if (new Set(v.owners.map((o) => o.personId)).size !== v.owners.length) ctx.addIssue({ code: 'custom', path: ['owners'], message: 'Each owner can only be listed once' });
    if (isOneOwnerWrapper(v.wrapper) && v.owners.length > 1) ctx.addIssue({ code: 'custom', path: ['owners'], message: isVentureWrapper(v.wrapper) ? 'This account has one owner' : 'An ISA has one owner' });
    if (!hasNoBaseCost(v.wrapper) && v.baseCost == null) ctx.addIssue({ code: 'custom', path: ['baseCost'], message: 'Enter the base cost' });
  })
  .transform((v) => ({ ...v, baseCost: hasNoBaseCost(v.wrapper) ? 0 : v.baseCost! }));
export type InvestmentSave = z.input<typeof InvestmentSaveSchema>;

/** The combined record from its rows. */
export function investmentFromRows(a: Asset, owners: readonly Pick<AssetOwnership, 'personId' | 'share'>[], d: InvestmentDetails): Investment {
  return {
    id: a.id, ownerId: a.ownerId, caseId: a.caseId, clientId: a.clientId, name: a.name, wrapper: d.wrapper, value: a.currentValue,
    valueAsAt: a.valueAsAt, growthRate: a.growthRate, annualCharge: a.annualCharge, riskLevel: a.riskLevel ?? DEFAULT_RISK_LEVEL, baseCost: d.baseCost, yieldRate: d.yieldRate,
    incomeTreatment: d.incomeTreatment,
    owners: [...owners].sort((x, y) => y.share - x.share || x.personId.localeCompare(y.personId)).map((o) => ({ personId: o.personId, share: o.share })),
    notes: a.notes, scenarioId: a.scenarioId, createdAt: a.createdAt, updatedAt: a.updatedAt,
  };
}
