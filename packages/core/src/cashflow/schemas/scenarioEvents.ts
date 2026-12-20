import { z } from 'zod';
import { DB_MAX_START_AGE, DB_MIN_START_AGE, TAX_FREE_CASH_CHOICES } from './dbPensions.js';
import { MAX_DEFERRAL_YEARS } from './statePensions.js';
import { BOND_SEGMENTS_MAX } from './bonds.js';
import { id, timestamp } from './common.js';

// FAT-159: scenario_events, a scenario's decisions (Phase 7 adds more types).
// params is JSONB in the database, checked here by a strict schema per event
// type, on save and when the engine reads it.
//
// FAT-68 adds DC pension withdrawal plans: each names its pot (dcPensionId)
// and starts at an age (triggerKind 'age', triggerValue the age). Unlike the
// pension choices, the base scenario has them too.
//
// FAT-89 adds investment sales: each names its investment (investmentId) and
// starts in a tax year (triggerKind 'tax_year', triggerValue the year, 2026 =
// 2026/27). The base scenario has them too.
//
// FAT-90 adds property sales: each names its property (propertyId) and is in a
// tax year (triggerKind 'tax_year'), at most one per property per scenario.
//
// FAT-93 adds bond withdrawals: each names its bond (bondId) and starts in a
// tax year (triggerKind 'tax_year'). The base scenario has them too.
//
// FAT-173 adds transfers: each names its source plan (assetId) and receiving
// plan (targetAssetId), an existing plan or one the scenario creates, and is in
// a tax year (triggerKind 'tax_year'). The base scenario can have them too.
//
// FAT-100 adds spending changes: each names an item of spending (outgoingId) and changes it in this scenario: a
// different amount, a later start or an earlier stop from a tax year (triggerKind 'tax_year'), or leaves it out
// (no trigger). The base scenario can have them too.
//
// FAT-101 adds changes to a liability: each names a mortgage, loan or credit card (liabilityId) and, from the start of a
// tax year (triggerKind 'tax_year'), pays it off, overpays it, remortgages it at a new rate, or moves it with the home
// when its property is sold. The base scenario can have them too.
//
// FAT-103 adds payments into an ISA, general investment account or cash account (account_payment) and bond top-ups
// (bond_top_up): each names the plan it's paid into (targetAssetId), the payer (personId; null for a joint plan, paid
// by its owners in their shares) and its first tax year (triggerKind 'tax_year'). Saved once for each scenario ticked.
//
// FAT-104 adds changes to a protection policy (protection_change): each names the policy (policyId) and, from the start
// of a tax year (triggerKind 'tax_year'), stops paying it or takes it out. The base scenario can have them too.
//
// FAT-107 adds sales of a business, car, art or other asset (asset_sale): each names the asset (assetId) and sells all
// of it at the start of a tax year (triggerKind 'tax_year'), at most one per asset per scenario.
//
// FAT-200 adds buying an annuity from a DC pension (dc_annuity): it names the pot (dcPensionId) and is bought at the
// start of a tax year, given as the member's age (triggerKind 'age') or the year itself ('tax_year'); at most one per
// pot per scenario. The base scenario can have one too.

export const PENSION_CHOICE_TYPES = ['defer_state_pension', 'take_db_pension'] as const;
export const DC_WITHDRAWAL_TYPES = ['dc_drawdown', 'dc_ufpls', 'dc_tfc_only', 'dc_small_pot'] as const;
export const INVESTMENT_SALE_TYPES = ['investment_sale'] as const;
/** A new VCT, EIS or SEIS subscription (FAT-98). */
export const INVESTMENT_SUBSCRIPTION_TYPES = ['investment_subscription'] as const;
export const PROPERTY_SALE_TYPES = ['property_sale'] as const;
export const BOND_WITHDRAWAL_TYPES = ['bond_withdrawal'] as const;
/** Move a plan, all of it or an amount, into another (FAT-173). */
export const TRANSFER_TYPES = ['transfer'] as const;
/** How a GIA moves to another GIA (FAT-174): as it is (not a disposal), or sold and the cash moved. */
export const TRANSFER_METHODS = ['in_specie', 'cash', 'surrender', 'assign_to_spouse'] as const;
export type TransferMethod = (typeof TRANSFER_METHODS)[number];
/** Change an item of spending in this scenario (FAT-100). */
export const SPENDING_CHANGE_TYPES = ['spending_change'] as const;
/** Change a mortgage, loan or credit card in this scenario (FAT-101). */
export const LIABILITY_CHANGE_TYPES = ['liability_change'] as const;
/** FAT-103: payments into an ISA, general investment account or cash account, and bond top-ups. */
export const ACCOUNT_PAYMENT_TYPES = ['account_payment'] as const;
export const BOND_TOP_UP_TYPES = ['bond_top_up'] as const;
/** Stop paying a protection policy, or take it out, from a tax year (FAT-104). */
export const PROTECTION_CHANGE_TYPES = ['protection_change'] as const;
/** Sell a business, car, art or other asset (FAT-107). */
export const ASSET_SALE_TYPES = ['asset_sale'] as const;
/** Buy an annuity from a DC pension (FAT-200). */
export const DC_ANNUITY_TYPES = ['dc_annuity'] as const;
export const SCENARIO_EVENT_TYPES = [...PENSION_CHOICE_TYPES, ...DC_WITHDRAWAL_TYPES, ...INVESTMENT_SALE_TYPES, ...PROPERTY_SALE_TYPES, ...BOND_WITHDRAWAL_TYPES, ...INVESTMENT_SUBSCRIPTION_TYPES, ...TRANSFER_TYPES, ...SPENDING_CHANGE_TYPES, ...LIABILITY_CHANGE_TYPES, ...ACCOUNT_PAYMENT_TYPES, ...BOND_TOP_UP_TYPES, ...PROTECTION_CHANGE_TYPES, ...ASSET_SALE_TYPES, ...DC_ANNUITY_TYPES] as const;
export type PensionChoiceType = (typeof PENSION_CHOICE_TYPES)[number];
export type DcWithdrawalType = (typeof DC_WITHDRAWAL_TYPES)[number];
export const EVENT_TRIGGER_KINDS = ['age', 'tax_year'] as const;
export type ScenarioEventType = (typeof SCENARIO_EVENT_TYPES)[number];

const MONTHS_MAX = 11; // not-config: months in a year less one
const MAX_MONEY = 999_999_999_999.99; // not-config: numeric(14,2) range
export const DC_PLAN_AGE_MIN = 40; // not-config(not a tax figure): input limit (scenario_events_dc_withdrawal check)
export const DC_PLAN_AGE_MAX = 100; // not-config: input limit (scenario_events_dc_withdrawal check)
export const DC_PLAN_MAX_INCREASE = 0.2; // not-config(not a tax figure): input limit, as for the economic settings
export const SALE_YEAR_MIN = 2000; // not-config(not a tax figure): input limit (scenario_events_investment_sale check)
export const SALE_YEAR_MAX = 2100; // not-config(not a tax figure): input limit (scenario_events_investment_sale check)
export const SALE_COSTS_MAX = 0.2; // not-config(not a tax figure): input limit, as for the economic settings
export const BOND_WITHDRAWAL_RATE_MAX = 1; // not-config(not a tax figure): input limit, all the premiums
export const TRANSFER_CHARGE_RATE_MAX = 1; // not-config(not a tax figure): input limit, all of what's moved
export const TRANSFER_MONTHS_MAX = 12; // not-config: months in a year

/** Defer the State Pension by a number of years, in place of the record's default. */
export const DeferStatePensionParamsSchema = z.strictObject({
  deferralYears: z
    .number({ error: 'Enter the years to defer' })
    .int('Deferral must be whole years')
    .min(0, 'Deferral can’t be negative')
    .max(MAX_DEFERRAL_YEARS, `Deferral must be ${MAX_DEFERRAL_YEARS} years or fewer`),
});
export type DeferStatePensionParams = z.infer<typeof DeferStatePensionParamsSchema>;

/** Take a DB pension at a chosen age (null: its normal retirement age), with a chosen tax-free cash, in place of the record's default. */
export const TakeDbPensionParamsSchema = z
  .strictObject({
    startAgeYears: z
      .number({ error: 'Enter the age it’s taken' })
      .int('The age it’s taken must be whole years')
      .min(DB_MIN_START_AGE, `The age it’s taken must be ${DB_MIN_START_AGE} or more`)
      .max(DB_MAX_START_AGE, `The age it’s taken must be ${DB_MAX_START_AGE} or less`)
      .nullable(),
    startAgeMonths: z.number().int().min(0).max(MONTHS_MAX),
    taxFreeCash: z.enum(TAX_FREE_CASH_CHOICES),
    taxFreeCashAmount: z.number({ error: 'Enter the tax-free cash' }).min(0, 'The tax-free cash can’t be negative').max(MAX_MONEY, 'The tax-free cash is too large').nullable(),
  })
  .superRefine((v, ctx) => {
    if (v.startAgeYears == null && v.startAgeMonths !== 0) ctx.addIssue({ code: 'custom', path: ['startAgeMonths'], message: 'Months go with an age' });
    if (v.taxFreeCash === 'amount' && v.taxFreeCashAmount == null) ctx.addIssue({ code: 'custom', path: ['taxFreeCashAmount'], message: 'Enter the tax-free cash' });
    if (v.taxFreeCash !== 'amount' && v.taxFreeCashAmount != null) ctx.addIssue({ code: 'custom', path: ['taxFreeCashAmount'], message: 'An amount is only for “an amount” of tax-free cash' });
  });
export type TakeDbPensionParams = z.infer<typeof TakeDbPensionParamsSchema>;

const planAge = (what: string) =>
  z
    .number({ error: `Enter the ${what}` })
    .int(`The ${what} must be whole years`)
    .min(DC_PLAN_AGE_MIN, `The ${what} must be ${DC_PLAN_AGE_MIN} or more`)
    .max(DC_PLAN_AGE_MAX, `The ${what} must be ${DC_PLAN_AGE_MAX} or less`);
const planMoney = (what: string) =>
  z.number({ error: `Enter ${what}` }).min(0, `${what[0].toUpperCase()}${what.slice(1)} can’t be negative`).max(MAX_MONEY, `${what[0].toUpperCase()}${what.slice(1)} is too large`);

/** How a regular amount rises each year after the plan's first: not at all, with CPI, or at a fixed rate. */
export const PLAN_INCREASE_TYPES = ['none', 'cpi', 'fixed'] as const;
export type PlanIncreaseType = (typeof PLAN_INCREASE_TYPES)[number];
const increase = {
  increase: z.enum(PLAN_INCREASE_TYPES),
  increaseRate: z
    .number({ error: 'Enter the increase' })
    .min(0, 'The increase can’t be negative')
    .max(DC_PLAN_MAX_INCREASE, `The increase must be ${DC_PLAN_MAX_INCREASE * 100}% or less`)
    .nullable(),
};
type IncreaseFields = { increase: PlanIncreaseType; increaseRate: number | null };
function checkIncrease(v: IncreaseFields, ctx: z.RefinementCtx) {
  if (v.increase === 'fixed' && v.increaseRate == null) ctx.addIssue({ code: 'custom', path: ['increaseRate'], message: 'Enter the increase' });
  if (v.increase !== 'fixed' && v.increaseRate != null) ctx.addIssue({ code: 'custom', path: ['increaseRate'], message: 'A rate is only for a fixed increase' });
}
/** What to crystallise when a plan starts: the whole uncrystallised fund, an amount of it, or (drawdown only) nothing more. */
export const CRYSTALLISE_CHOICES = ['all', 'amount', 'none'] as const;
export type CrystalliseChoice = (typeof CRYSTALLISE_CHOICES)[number];
type CrystalliseFields = { crystallise: CrystalliseChoice; crystalliseAmount: number | null };
function checkCrystallise(v: CrystalliseFields, ctx: z.RefinementCtx) {
  if (v.crystallise === 'amount' && !v.crystalliseAmount) ctx.addIssue({ code: 'custom', path: ['crystalliseAmount'], message: 'Enter the amount to crystallise' });
  if (v.crystallise !== 'amount' && v.crystalliseAmount != null) ctx.addIssue({ code: 'custom', path: ['crystalliseAmount'], message: 'An amount is only for crystallising “an amount”' });
}

/**
 * Flexi-access drawdown (FAT-68): when the plan starts, crystallise all or an
 * amount of the uncrystallised fund (or nothing more) and take its tax-free
 * cash; then taxable income a year from the crystallised fund, from the start
 * age to the end age (null: for life).
 */
export const DcDrawdownParamsSchema = z
  .strictObject({
    crystallise: z.enum(CRYSTALLISE_CHOICES),
    crystalliseAmount: planMoney('the amount to crystallise').nullable(),
    annualIncome: planMoney('the income a year'),
    endAge: planAge('end age').nullable(),
    ...increase,
  })
  .superRefine((v, ctx) => {
    checkCrystallise(v, ctx);
    checkIncrease(v, ctx);
    if (v.crystallise === 'none' && v.annualIncome === 0) ctx.addIssue({ code: 'custom', path: ['annualIncome'], message: 'Enter the income a year, or something to crystallise' });
  });
export type DcDrawdownParams = z.infer<typeof DcDrawdownParamsSchema>;

/** Uncrystallised funds pension lump sums (FAT-68): an amount a year from the uncrystallised fund, a quarter of each tax-free. */
export const DcUfplsParamsSchema = z
  .strictObject({
    annualAmount: planMoney('the amount a year').gt(0, 'Enter the amount a year'),
    endAge: planAge('end age').nullable(),
    ...increase,
  })
  .superRefine(checkIncrease);
export type DcUfplsParams = z.infer<typeof DcUfplsParamsSchema>;

/** Tax-free cash only (FAT-68): when the plan starts, crystallise all or an amount and take its tax-free cash, with no income. */
export const DcTfcOnlyParamsSchema = z
  .strictObject({
    crystallise: z.enum(['all', 'amount']),
    crystalliseAmount: planMoney('the amount to crystallise').nullable(),
  })
  .superRefine(checkCrystallise);
export type DcTfcOnlyParams = z.infer<typeof DcTfcOnlyParamsSchema>;

/** Small pot lump sum (FAT-160): the whole pot paid as one lump sum at the start age. Nothing more to choose. */
export const DcSmallPotParamsSchema = z.strictObject({});
export type DcSmallPotParams = z.infer<typeof DcSmallPotParamsSchema>;

/** How much of the pot buys an annuity (FAT-200): all of it, an amount or a share; the rest stays invested. */
export const ANNUITY_PORTIONS = ['all', 'amount', 'percent'] as const;
export type AnnuityPortion = (typeof ANNUITY_PORTIONS)[number];
/** The tax-free cash taken when it's bought: the most allowed, an amount up to that, or none. */
export const ANNUITY_TAX_FREE_CASH = ['max', 'amount', 'none'] as const;
export type AnnuityTaxFreeCash = (typeof ANNUITY_TAX_FREE_CASH)[number];
/** How a bought annuity rises: not at all (level), with RPI or CPI, or at a fixed rate. The same values as an annuity in payment. */
export const BOUGHT_ANNUITY_INCREASES = ['none', 'rpi', 'cpi', 'fixed'] as const;
export type BoughtAnnuityIncrease = (typeof BOUGHT_ANNUITY_INCREASES)[number];
export const ANNUITY_FREQUENCIES = ['monthly', 'annual'] as const;
export type AnnuityFrequency = (typeof ANNUITY_FREQUENCIES)[number];
export const ANNUITY_TIMINGS = ['advance', 'arrears'] as const;
export type AnnuityTiming = (typeof ANNUITY_TIMINGS)[number];
/** Guarantee periods offered (years; 0 = none). */
export const ANNUITY_GUARANTEES = [0, 5, 10] as const; // not-config(not a tax figure): the choices on the form (FAT-200)
export const ANNUITY_CHARGES = ['none', 'amount', 'percent'] as const;
export type AnnuityCharge = (typeof ANNUITY_CHARGES)[number];
export const ANNUITY_RATE_MAX = 1; // not-config(not a tax figure): input limit, a year's annuity at most the price
export const ANNUITY_PROVIDER_MAX = 200; // not-config: as an annuity's provider

const share = (what: string) =>
  z.number({ error: `Enter ${what}` }).gt(0, `${what[0].toUpperCase()}${what.slice(1)} must be more than 0%`).max(1, `${what[0].toUpperCase()}${what.slice(1)} can’t be more than 100%`);

/**
 * Buy an annuity from a DC pension (FAT-200), at the start of the tax year: all of the pot, an amount or a share of it
 * (uncrystallised money first, then crystallised), with the most tax-free cash, an amount or none (within the Lump Sum
 * Allowance); the rest, less any charge, buys an annuity at `rate` (null: the annuity rate setting for the member's age,
 * level or rising). The guarantee and the joint-life pension are stored for Phase 8.
 */
export const DcAnnuityParamsSchema = z
  .strictObject({
    portion: z.enum(ANNUITY_PORTIONS),
    portionAmount: planMoney('the amount').gt(0, 'Enter the amount').nullable(),
    portionPercent: share('the percentage').nullable(),
    taxFreeCash: z.enum(ANNUITY_TAX_FREE_CASH),
    taxFreeCashAmount: planMoney('the tax-free cash').nullable(),
    increase: z.enum(BOUGHT_ANNUITY_INCREASES),
    increaseRate: z
      .number({ error: 'Enter the increase' })
      .min(0, 'The increase can’t be negative')
      .max(DC_PLAN_MAX_INCREASE, `The increase must be ${DC_PLAN_MAX_INCREASE * 100}% or less`)
      .nullable(),
    rate: z.number({ error: 'Enter the annuity rate' }).gt(0, 'The annuity rate must be more than 0%').max(ANNUITY_RATE_MAX, `The annuity rate must be ${ANNUITY_RATE_MAX * 100}% or less`).nullable(),
    provider: z.string().trim().max(ANNUITY_PROVIDER_MAX, `Provider must be ${ANNUITY_PROVIDER_MAX} characters or fewer`).nullable(),
    frequency: z.enum(ANNUITY_FREQUENCIES),
    timing: z.enum(ANNUITY_TIMINGS),
    guaranteeYears: z.number({ error: 'Choose the guarantee period' }).int().refine((n) => (ANNUITY_GUARANTEES as readonly number[]).includes(n), 'The guarantee period must be none, 5 or 10 years'),
    /** The person it's paid on to: a person's id (checked against the household where it's used). */
    jointLifePersonId: z.string().min(1, 'Choose who it’s paid on to').nullable(),
    jointLifeRate: share('the joint-life pension').nullable(),
    charge: z.enum(ANNUITY_CHARGES),
    chargeAmount: planMoney('the charge').nullable(),
    chargePercent: z.number({ error: 'Enter the charge' }).min(0, 'The charge can’t be negative').max(1, 'The charge can’t be more than 100%').nullable(),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (v.portion === 'amount' && v.portionAmount == null) issue('portionAmount', 'Enter the amount');
    if (v.portion !== 'amount' && v.portionAmount != null) issue('portionAmount', 'An amount is only for “an amount” of the pot');
    if (v.portion === 'percent' && v.portionPercent == null) issue('portionPercent', 'Enter the percentage');
    if (v.portion !== 'percent' && v.portionPercent != null) issue('portionPercent', 'A percentage is only for “a percentage” of the pot');
    if (v.taxFreeCash === 'amount' && !v.taxFreeCashAmount) issue('taxFreeCashAmount', 'Enter the tax-free cash');
    if (v.taxFreeCash !== 'amount' && v.taxFreeCashAmount != null) issue('taxFreeCashAmount', 'An amount is only for “an amount” of tax-free cash');
    if (v.increase === 'fixed' && v.increaseRate == null) issue('increaseRate', 'Enter the increase');
    if (v.increase !== 'fixed' && v.increaseRate != null) issue('increaseRate', 'A rate is only for a fixed increase');
    if (v.rate == null && v.increase === 'fixed') issue('rate', 'Enter the quoted rate: Settings’ rates are level or rising with RPI or CPI');
    if (v.rate == null && v.guaranteeYears > 0) issue('rate', 'Enter the quoted rate: Settings’ rates have no guarantee');
    if (v.rate == null && v.jointLifePersonId != null) issue('rate', 'Enter the quoted rate: Settings’ rates are single life');
    if (v.jointLifePersonId != null && v.jointLifeRate == null) issue('jointLifeRate', 'Enter the share paid on to them');
    if (v.jointLifePersonId == null && v.jointLifeRate != null) issue('jointLifePersonId', 'Choose who it’s paid on to');
    if (v.charge === 'amount' && v.chargeAmount == null) issue('chargeAmount', 'Enter the charge');
    if (v.charge !== 'amount' && v.chargeAmount != null) issue('chargeAmount', 'An amount is only for a charge of “an amount”');
    if (v.charge === 'percent' && v.chargePercent == null) issue('chargePercent', 'Enter the charge');
    if (v.charge !== 'percent' && v.chargePercent != null) issue('chargePercent', 'A percentage is only for a charge of “a percentage”');
  });
export type DcAnnuityParams = z.infer<typeof DcAnnuityParamsSchema>;

/** What a sale takes: an amount (each year, if it has an end year), or everything, once. */
export const SALE_CHOICES = ['amount', 'all'] as const;
export type SaleChoice = (typeof SALE_CHOICES)[number];
const saleYear = (what: string) =>
  z
    .number({ error: `Enter the ${what}` })
    .int(`The ${what} must be a tax year`)
    .min(SALE_YEAR_MIN, `The ${what} must be ${SALE_YEAR_MIN}/${String(SALE_YEAR_MIN + 1).slice(2)} or later`)
    .max(SALE_YEAR_MAX, `The ${what} must be ${SALE_YEAR_MAX}/${String(SALE_YEAR_MAX + 1).slice(2)} or earlier`);

/** Why money comes out of a Lifetime ISA (FAT-97): a first home or terminal illness is free of the withdrawal charge. */
export const LISA_WITHDRAWAL_REASONS = ['first_home', 'terminal_illness', 'other'] as const;
export type LisaWithdrawalReason = (typeof LISA_WITHDRAWAL_REASONS)[number];
export const LISA_WITHDRAWAL_REASON_LABELS: Record<LisaWithdrawalReason, string> = { first_home: 'First home', terminal_illness: 'Terminal illness', other: 'Other' };

/**
 * Sell from an investment (FAT-89), at the start of the tax year: an amount, in that year only (no end year) or each
 * year to the end year, rising as chosen; or everything, once. Proceeds go to the owners' cash reserves by their shares.
 * `reason` is for a Lifetime ISA (FAT-97) and ignored for other accounts.
 */
export const InvestmentSaleParamsSchema = z
  .strictObject({
    sell: z.enum(SALE_CHOICES),
    amount: planMoney('the amount to sell').nullable(),
    endTaxYear: saleYear('last year').nullable(),
    ...increase,
    reason: z.enum(LISA_WITHDRAWAL_REASONS).default('other'),
  })
  .superRefine((v, ctx) => {
    checkIncrease(v, ctx);
    if (v.sell === 'amount' && !v.amount) ctx.addIssue({ code: 'custom', path: ['amount'], message: 'Enter the amount to sell' });
    if (v.sell === 'all' && v.amount != null) ctx.addIssue({ code: 'custom', path: ['amount'], message: 'An amount is only for selling “an amount”' });
    if (v.sell === 'all' && v.endTaxYear != null) ctx.addIssue({ code: 'custom', path: ['endTaxYear'], message: 'Selling everything happens once, so it has no last year' });
    if (v.sell === 'all' && v.increase !== 'none') ctx.addIssue({ code: 'custom', path: ['increase'], message: 'Selling everything has no increase' });
  });
export type InvestmentSaleParams = z.infer<typeof InvestmentSaleParamsSchema>;

/**
 * Subscribe to a VCT, EIS or SEIS holding (FAT-98), at the start of the tax year, after any sales: an amount, in that
 * year only (no end year) or each year to the end year, rising as chosen. `carryBack` claims an EIS or SEIS
 * subscription's relief in the year before (ignored for a VCT, which can't be carried back).
 */
export const InvestmentSubscriptionParamsSchema = z
  .strictObject({
    amount: planMoney('the amount to subscribe'),
    endTaxYear: saleYear('last year').nullable(),
    ...increase,
    carryBack: z.boolean().default(false),
  })
  .superRefine((v, ctx) => checkIncrease(v, ctx));
export type InvestmentSubscriptionParams = z.infer<typeof InvestmentSubscriptionParamsSchema>;

/**
 * Sell a property (FAT-90), all of it, at the start of the tax year: at its projected value then (price null) or at
 * a price in that year's money, less sale costs as a share of the price (null: the property sale costs setting).
 */
export const PropertySaleParamsSchema = z.strictObject({
  price: planMoney('the price').gt(0, 'Enter the price').nullable(),
  saleCostsRate: z
    .number({ error: 'Enter the sale costs' })
    .min(0, 'Sale costs can’t be negative')
    .max(SALE_COSTS_MAX, `Sale costs must be ${SALE_COSTS_MAX * 100}% or less`)
    .nullable(),
});
export type PropertySaleParams = z.infer<typeof PropertySaleParamsSchema>;

/**
 * Sell a business, car, art or other asset (FAT-107), all of it, at the start of the tax year: at its value then (price
 * null) or at a price in that year's money, less sale costs as a share of the price (null: none).
 */
export const AssetSaleParamsSchema = z.strictObject({
  price: planMoney('the price').min(0, 'The price can’t be negative').nullable(),
  saleCostsRate: z
    .number({ error: 'Enter the sale costs' })
    .min(0, 'Sale costs can’t be negative')
    .max(SALE_COSTS_MAX, `Sale costs must be ${SALE_COSTS_MAX * 100}% or less`)
    .nullable(),
});
export type AssetSaleParams = z.infer<typeof AssetSaleParamsSchema>;

/**
 * What a bond withdrawal takes each year: an amount, or a share of the premiums paid (5% = the yearly allowance); or
 * everything, surrendering the bond (FAT-94).
 */
export const BOND_WITHDRAWAL_BASES = ['amount', 'premiums', 'all'] as const;
export type BondWithdrawalBasis = (typeof BOND_WITHDRAWAL_BASES)[number];

/**
 * How a withdrawal is taken (FAT-94): evenly across all the segments (a part surrender, set against the allowance), or
 * by cashing in whole segments, enough to cover it (each a full surrender of that segment, with its own gain).
 */
export const BOND_WITHDRAWAL_METHODS = ['across', 'segments'] as const;
export type BondWithdrawalMethod = (typeof BOND_WITHDRAWAL_METHODS)[number];

/**
 * Withdraw from a bond (FAT-93, FAT-94), on 6 April of the tax year: an amount, or a share of the premiums paid, in that
 * year only (no last year) or each year to the last year, taken across the segments or by cashing in whole segments; or
 * everything, once. An amount can rise as chosen; a share of the premiums stays the same. Paid to the owners' cash
 * reserves by their shares. Plans saved before FAT-94 have no method: across the segments.
 */
export const BondWithdrawalParamsSchema = z
  .strictObject({
    basis: z.enum(BOND_WITHDRAWAL_BASES),
    amount: planMoney('the amount to withdraw').nullable(),
    rate: z
      .number({ error: 'Enter the share of the premiums' })
      .gt(0, 'Enter the share of the premiums')
      .max(BOND_WITHDRAWAL_RATE_MAX, `The share of the premiums must be ${BOND_WITHDRAWAL_RATE_MAX * 100}% or less`)
      .nullable(),
    endTaxYear: saleYear('last year').nullable(),
    ...increase,
    method: z.enum(BOND_WITHDRAWAL_METHODS).default('across'),
  })
  .superRefine((v, ctx) => {
    checkIncrease(v, ctx);
    if (v.basis === 'all') {
      if (v.amount != null) ctx.addIssue({ code: 'custom', path: ['amount'], message: 'An amount is only for withdrawing “an amount”' });
      if (v.rate != null) ctx.addIssue({ code: 'custom', path: ['rate'], message: 'A share of the premiums is only for withdrawing “a share of the premiums”' });
      if (v.endTaxYear != null) ctx.addIssue({ code: 'custom', path: ['endTaxYear'], message: 'Surrendering everything happens once, so it has no last year' });
      if (v.increase !== 'none') ctx.addIssue({ code: 'custom', path: ['increase'], message: 'Surrendering everything has no increase' });
      if (v.method !== 'across') ctx.addIssue({ code: 'custom', path: ['method'], message: 'Surrendering everything cashes in every segment' });
      return;
    }
    if (v.basis === 'amount' && !v.amount) ctx.addIssue({ code: 'custom', path: ['amount'], message: 'Enter the amount to withdraw' });
    if (v.basis === 'amount' && v.rate != null) ctx.addIssue({ code: 'custom', path: ['rate'], message: 'A share of the premiums is only for withdrawing “a share of the premiums”' });
    if (v.basis === 'premiums' && v.rate == null) ctx.addIssue({ code: 'custom', path: ['rate'], message: 'Enter the share of the premiums' });
    if (v.basis === 'premiums' && v.amount != null) ctx.addIssue({ code: 'custom', path: ['amount'], message: 'An amount is only for withdrawing “an amount”' });
    if (v.basis === 'premiums' && v.increase !== 'none') ctx.addIssue({ code: 'custom', path: ['increase'], message: 'A share of the premiums doesn’t increase' });
  });
export type BondWithdrawalParams = z.infer<typeof BondWithdrawalParamsSchema>;

/** How an exit charge or adviser fee is given (FAT-173): a share of what leaves the plan, or an amount. */
export const TRANSFER_CHARGE_BASES = ['rate', 'amount'] as const;
export type TransferChargeBasis = (typeof TRANSFER_CHARGE_BASES)[number];
const transferCharge = (what: string) =>
  z
    .strictObject({
      basis: z.enum(TRANSFER_CHARGE_BASES),
      value: z.number({ error: `Enter the ${what}` }).gt(0, `Enter the ${what}`).max(MAX_MONEY, `The ${what} is too large`),
    })
    .superRefine((v, ctx) => {
      if (v.basis === 'rate' && v.value > TRANSFER_CHARGE_RATE_MAX) ctx.addIssue({ code: 'custom', path: ['value'], message: `The ${what} must be ${TRANSFER_CHARGE_RATE_MAX * 100}% or less` });
    })
    .nullable()
    .default(null);

/**
 * Transfer a plan (FAT-173), all of it or an amount, at the start of the tax year, into another plan of the same person.
 * An exit charge and an initial adviser fee are a share of what leaves the plan or an amount; the fee comes from the
 * transfer or is paid from the client's cash. The money moved can be out of the market for some months. After a full
 * transfer the plan's contributions can follow the money; a block transfer (everything, into a new plan with no other
 * money transferred in) keeps protected tax-free cash and a protected pension age.
 */
export const TransferParamsSchema = z
  .strictObject({
    amount: z.union([z.literal('all'), planMoney('the amount to transfer').gt(0, 'Enter the amount to transfer')], { error: 'Enter the amount to transfer' }),
    exitCharge: transferCharge('exit charge'),
    adviserFee: transferCharge('adviser fee'),
    feeFrom: z.enum(['transfer', 'cash']).default('transfer'),
    monthsOutOfMarket: z
      .number({ error: 'Enter the months out of the market' })
      .int('Months out of the market must be 0 to 12')
      .min(0, 'Months out of the market must be 0 to 12')
      .max(TRANSFER_MONTHS_MAX, 'Months out of the market must be 0 to 12')
      .default(0),
    redirectContributions: z.boolean().default(true),
    blockTransfer: z.boolean().default(false),
    /** GIA to GIA (FAT-174): in specie or in cash (null: in specie). Bond to bond (FAT-175): surrender, or assign to a spouse. Other plans ignore it. */
    method: z.enum(TRANSFER_METHODS).nullable().default(null),
    /** A bond surrender (FAT-175): the segments the receiving bond's new premium buys. Null: as many as the bond surrendered held. */
    segments: z
      .number({ error: 'Enter the number of segments' })
      .int('The number of segments must be a whole number')
      .min(1, 'There must be at least 1 segment')
      .max(BOND_SEGMENTS_MAX, `There can be at most ${BOND_SEGMENTS_MAX.toLocaleString('en-GB')} segments`)
      .nullable()
      .default(null),
  })
  .superRefine((v, ctx) => {
    if (v.blockTransfer && v.amount !== 'all') ctx.addIssue({ code: 'custom', path: ['blockTransfer'], message: 'A block transfer moves everything' });
  });
export type TransferParams = z.infer<typeof TransferParamsSchema>;

/** What a scenario changes about an item of spending (board AddSpending, "Different in a scenario"). */
export const SPENDING_CHANGES = ['amount', 'later_start', 'earlier_stop', 'left_out'] as const;
export type SpendingChange = (typeof SPENDING_CHANGES)[number];
export const SPENDING_CHANGE_LABELS: Record<SpendingChange, string> = {
  amount: 'A different amount', later_start: 'Starts later', earlier_stop: 'Stops earlier', left_out: 'Left out',
};

/** A different amount (in the case's base-year money, from the tax year in the trigger), a later start, an earlier stop, or left out. */
export const SpendingChangeParamsSchema = z
  .strictObject({
    change: z.enum(SPENDING_CHANGES, { error: 'Choose what’s different' }),
    amount: z.number({ error: 'Enter the amount' }).min(0, 'The amount can’t be negative').max(MAX_MONEY, 'The amount is too large').nullable().default(null),
  })
  .superRefine((v, ctx) => {
    if (v.change === 'amount' && v.amount == null) ctx.addIssue({ code: 'custom', path: ['amount'], message: 'Enter the amount' });
    if (v.change !== 'amount' && v.amount != null) ctx.addIssue({ code: 'custom', path: ['amount'], message: 'Only a different amount has an amount' });
  });
export type SpendingChangeParams = z.infer<typeof SpendingChangeParamsSchema>;

/** What a scenario changes about a liability (board FactLiabilities, "Changes in each scenario"). */
export const LIABILITY_CHANGES = ['pay_off', 'overpay', 'remortgage', 'move_with_home'] as const;
export type LiabilityChange = (typeof LIABILITY_CHANGES)[number];
export const LIABILITY_CHANGE_LABELS: Record<LiabilityChange, string> = {
  pay_off: 'Pay off', overpay: 'Overpay', remortgage: 'Remortgage', move_with_home: 'Move with the home',
};
/** Where a payoff or overpayment comes from: the cash reserves, or investments by the draw order (Phase 6). */
export const LIABILITY_PAID_FROM = ['cash', 'investments'] as const;
export type LiabilityPaidFrom = (typeof LIABILITY_PAID_FROM)[number];
export const LIABILITY_PAID_FROM_LABELS: Record<LiabilityPaidFrom, string> = { cash: 'Cash', investments: 'Investments by the draw order' };

/** Pay off, overpay (an amount), remortgage (a new rate) or move with the home, from the start of the trigger's tax year. */
export const LiabilityChangeParamsSchema = z
  .strictObject({
    change: z.enum(LIABILITY_CHANGES, { error: 'Choose the change' }),
    amount: z.number({ error: 'Enter the amount' }).gt(0, 'Enter the amount').max(MAX_MONEY, 'The amount is too large').nullable().default(null),
    paidFrom: z.enum(LIABILITY_PAID_FROM).nullable().default(null),
    rate: z.number({ error: 'Enter the new rate' }).min(0, 'The rate can’t be negative').max(1, 'The rate is too high').nullable().default(null),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (v.change === 'overpay' && v.amount == null) issue('amount', 'Enter the amount');
    if (v.change !== 'overpay' && v.amount != null) issue('amount', 'Only an overpayment has an amount');
    if (v.change === 'remortgage' && v.rate == null) issue('rate', 'Enter the new rate');
    if (v.change !== 'remortgage' && v.rate != null) issue('rate', 'Only a remortgage has a new rate');
    const paid = v.change === 'pay_off' || v.change === 'overpay';
    if (paid && v.paidFrom == null) issue('paidFrom', 'Choose where it’s paid from');
    if (!paid && v.paidFrom != null) issue('paidFrom', 'Only a payoff or overpayment is paid from somewhere');
  });
export type LiabilityChangeParams = z.infer<typeof LiabilityChangeParamsSchema>;

/** How often a payment into an account is made (FAT-103). */
export const PAYMENT_FREQUENCIES = ['annual', 'monthly', 'one_off'] as const;
export type PaymentFrequency = (typeof PAYMENT_FREQUENCIES)[number];
export const PAYMENT_FREQUENCY_LABELS: Record<PaymentFrequency, string> = { annual: 'Each year', monthly: 'Monthly', one_off: 'One-off' };
/** Where a payment comes from: cash each year, or only from surplus income, up to the amount (FAT-103 ruling 7). */
export const PAID_FROM_CHOICES = ['cash', 'surplus'] as const;
export type PaidFrom = (typeof PAID_FROM_CHOICES)[number];
/** How a payment rises each year after its first. */
export const PAYMENT_INCREASE_TYPES = ['none', 'cpi', 'earnings', 'fixed'] as const;
export type PaymentIncreaseType = (typeof PAYMENT_INCREASE_TYPES)[number];

/**
 * Pay into an ISA, general investment account or cash account (FAT-103), at the end of each tax year from the first
 * (triggerValue) to the last (null: no end): an amount at a frequency, rising as chosen, from cash or only from surplus
 * income. Within the ISA allowance; what's over it stays in cash.
 */
export const AccountPaymentParamsSchema = z
  .strictObject({
    amount: planMoney('the amount').gt(0, 'Enter the amount'),
    frequency: z.enum(PAYMENT_FREQUENCIES),
    endTaxYear: saleYear('last year').nullable(),
    increase: z.enum(PAYMENT_INCREASE_TYPES),
    increaseRate: increase.increaseRate,
    paidFrom: z.enum(PAID_FROM_CHOICES),
  })
  .superRefine((v, ctx) => {
    if (v.increase === 'fixed' && v.increaseRate == null) ctx.addIssue({ code: 'custom', path: ['increaseRate'], message: 'Enter the increase' });
    if (v.increase !== 'fixed' && v.increaseRate != null) ctx.addIssue({ code: 'custom', path: ['increaseRate'], message: 'A rate is only for a fixed increase' });
    if (v.frequency === 'one_off' && v.endTaxYear != null) ctx.addIssue({ code: 'custom', path: ['endTaxYear'], message: 'A one-off has no last year' });
  });
export type AccountPaymentParams = z.infer<typeof AccountPaymentParamsSchema>;

export const BOND_TOP_UP_FREQUENCIES = ['one_off', 'annual'] as const;
export type BondTopUpFrequency = (typeof BOND_TOP_UP_FREQUENCIES)[number];

/**
 * Top up a bond (FAT-103) on 6 April of the first tax year, or each year to the last: a new premium with its own
 * segments, starting its own 5% allowance from the year it's paid. Paid from cash by the bond's owners in their shares.
 */
export const BondTopUpParamsSchema = z
  .strictObject({
    premium: planMoney('the premium').gt(0, 'Enter the premium'),
    segments: z.number({ error: 'Enter the segments' }).int('Segments must be a whole number').min(1, 'There must be at least 1 segment').max(BOND_SEGMENTS_MAX, `There can be at most ${BOND_SEGMENTS_MAX.toLocaleString('en-GB')} segments`),
    frequency: z.enum(BOND_TOP_UP_FREQUENCIES),
    endTaxYear: saleYear('last year').nullable(),
  })
  .superRefine((v, ctx) => {
    if (v.frequency === 'one_off' && v.endTaxYear != null) ctx.addIssue({ code: 'custom', path: ['endTaxYear'], message: 'A one-off has no last year' });
  });
export type BondTopUpParams = z.infer<typeof BondTopUpParamsSchema>;

/** What a scenario changes about a protection policy (board FactProtection, "Changes in each scenario"). */
export const PROTECTION_CHANGES = ['stop_paying', 'take_out'] as const;
export type ProtectionChange = (typeof PROTECTION_CHANGES)[number];
export const PROTECTION_CHANGE_LABELS: Record<ProtectionChange, string> = { stop_paying: 'Stop paying from', take_out: 'Take out from' };

/** Stop paying the policy (it ends) or take it out (it starts), on 6 April of the trigger's tax year. */
export const ProtectionChangeParamsSchema = z.strictObject({ change: z.enum(PROTECTION_CHANGES, { error: 'Choose the change' }) });
export type ProtectionChangeParams = z.infer<typeof ProtectionChangeParamsSchema>;

export const ScenarioEventSchema = z.object({
  id,
  ownerId: id,
  caseId: id,
  scenarioId: id,
  eventType: z.enum(SCENARIO_EVENT_TYPES),
  personId: id.nullable(),
  statePensionId: id.nullable(),
  dbPensionId: id.nullable(),
  dcPensionId: id.nullable(),
  /** The investment a sale is from (FAT-89). */
  investmentId: id.nullable(),
  /** The property a sale is of (FAT-90). */
  propertyId: id.nullable(),
  /** The bond a withdrawal is from (FAT-93). */
  bondId: id.nullable(),
  /** A transfer's source plan and receiving plan (FAT-173); the asset an asset_sale sells (FAT-107). */
  assetId: id.nullable(),
  targetAssetId: id.nullable(),
  /** The item of spending a change is to (FAT-100); absent on rows read before the column existed. */
  outgoingId: id.nullable().default(null),
  /** The liability a change is to (FAT-101); absent on rows read before the column existed. */
  liabilityId: id.nullable().default(null),
  /** The protection policy a change is to (FAT-104); absent on rows read before the column existed. */
  policyId: id.nullable().default(null),
  triggerKind: z.enum(EVENT_TRIGGER_KINDS).nullable(),
  triggerValue: z.number().int().nullable(),
  /** Checked per event type by the schemas above (see eventParams). */
  params: z.record(z.string(), z.unknown()),
  sortOrder: z.number().int(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type ScenarioEvent = z.infer<typeof ScenarioEventSchema>;

const base = { caseId: id, scenarioId: id, personId: id.nullable().default(null) };

const plan = { ...base, dcPensionId: id, triggerKind: z.literal('age').default('age'), triggerValue: planAge('start age') };
const endAfterStart = (v: { triggerValue: number; params: { endAge: number | null } }, ctx: z.RefinementCtx) => {
  if (v.params.endAge != null && v.params.endAge < v.triggerValue) ctx.addIssue({ code: 'custom', path: ['params', 'endAge'], message: 'The end age can’t be before the start age' });
};

const sale = { ...base, investmentId: id, triggerKind: z.literal('tax_year').default('tax_year'), triggerValue: saleYear('first year') };
const lastAfterFirst = (v: { triggerValue: number; params: { endTaxYear: number | null } }, ctx: z.RefinementCtx) => {
  if (v.params.endTaxYear != null && v.params.endTaxYear < v.triggerValue) ctx.addIssue({ code: 'custom', path: ['params', 'endTaxYear'], message: 'The last year can’t be before the first' });
};

const propertySale = { ...base, propertyId: id, triggerKind: z.literal('tax_year').default('tax_year'), triggerValue: saleYear('tax year') };

const bondWithdrawal = { ...base, bondId: id, triggerKind: z.literal('tax_year').default('tax_year'), triggerValue: saleYear('first year') };

const transfer = { ...base, assetId: id, targetAssetId: id, triggerKind: z.literal('tax_year').default('tax_year'), triggerValue: saleYear('tax year') };
const notIntoItself = (v: { assetId: string; targetAssetId: string }, ctx: z.RefinementCtx) => {
  if (v.assetId === v.targetAssetId) ctx.addIssue({ code: 'custom', path: ['targetAssetId'], message: 'A plan can’t be transferred into itself' });
};

const spendingChange = { ...base, outgoingId: id, triggerKind: z.literal('tax_year').nullable().default(null), triggerValue: saleYear('tax year').nullable().default(null) };
const yearUnlessLeftOut = (v: { triggerKind: 'tax_year' | null; triggerValue: number | null; params: { change: SpendingChange } }, ctx: z.RefinementCtx) => {
  if (v.params.change === 'left_out' && (v.triggerKind != null || v.triggerValue != null)) ctx.addIssue({ code: 'custom', path: ['triggerValue'], message: 'Left out has no tax year' });
  if (v.params.change !== 'left_out' && (v.triggerKind !== 'tax_year' || v.triggerValue == null)) ctx.addIssue({ code: 'custom', path: ['triggerValue'], message: 'Choose the tax year' });
};

const liabilityChange = { ...base, liabilityId: id, triggerKind: z.literal('tax_year').default('tax_year'), triggerValue: saleYear('tax year') };

const protectionChange = { ...base, policyId: id, triggerKind: z.literal('tax_year').default('tax_year'), triggerValue: saleYear('tax year') };

const assetSale = { ...base, assetId: id, triggerKind: z.literal('tax_year').default('tax_year'), triggerValue: saleYear('tax year') };

/** An annuity is bought at an age (40 to 100) or in a tax year. */
const annuityPurchase = { ...base, dcPensionId: id, triggerKind: z.enum(EVENT_TRIGGER_KINDS), triggerValue: z.number({ error: 'Enter when it’s bought' }).int('Enter a whole number') };
const purchaseWhen = (v: { triggerKind: 'age' | 'tax_year'; triggerValue: number; personId: string | null; params: DcAnnuityParams }, ctx: z.RefinementCtx) => {
  const r = (v.triggerKind === 'age' ? planAge('age') : saleYear('tax year')).safeParse(v.triggerValue);
  if (!r.success) ctx.addIssue({ code: 'custom', path: ['triggerValue'], message: r.error.issues[0].message });
  if (v.params.jointLifePersonId != null && v.params.jointLifePersonId === v.personId) ctx.addIssue({ code: 'custom', path: ['params', 'jointLifePersonId'], message: 'Choose someone else' });
};

const payment = { ...base, targetAssetId: id, triggerKind: z.literal('tax_year').default('tax_year'), triggerValue: saleYear('first year') };

/** Create or replace a scenario's pension choice, DC withdrawal plan, investment sale, property sale or bond withdrawal (every field is saved). */
export const ScenarioEventSaveSchema = z.discriminatedUnion('eventType', [
  z.object({ ...base, eventType: z.literal('defer_state_pension'), statePensionId: id, params: DeferStatePensionParamsSchema }),
  z.object({ ...base, eventType: z.literal('take_db_pension'), dbPensionId: id, params: TakeDbPensionParamsSchema }),
  z.object({ ...plan, eventType: z.literal('dc_drawdown'), params: DcDrawdownParamsSchema }).superRefine(endAfterStart),
  z.object({ ...plan, eventType: z.literal('dc_ufpls'), params: DcUfplsParamsSchema }).superRefine(endAfterStart),
  z.object({ ...plan, eventType: z.literal('dc_tfc_only'), params: DcTfcOnlyParamsSchema }),
  z.object({ ...plan, eventType: z.literal('dc_small_pot'), params: DcSmallPotParamsSchema }),
  z.object({ ...sale, eventType: z.literal('investment_sale'), params: InvestmentSaleParamsSchema }).superRefine(lastAfterFirst),
  z.object({ ...propertySale, eventType: z.literal('property_sale'), params: PropertySaleParamsSchema }),
  z.object({ ...bondWithdrawal, eventType: z.literal('bond_withdrawal'), params: BondWithdrawalParamsSchema }).superRefine(lastAfterFirst),
  z.object({ ...sale, eventType: z.literal('investment_subscription'), params: InvestmentSubscriptionParamsSchema }).superRefine(lastAfterFirst),
  z.object({ ...transfer, eventType: z.literal('transfer'), params: TransferParamsSchema }).superRefine(notIntoItself),
  z.object({ ...spendingChange, eventType: z.literal('spending_change'), params: SpendingChangeParamsSchema }).superRefine(yearUnlessLeftOut),
  z.object({ ...liabilityChange, eventType: z.literal('liability_change'), params: LiabilityChangeParamsSchema }),
  z.object({ ...payment, eventType: z.literal('account_payment'), params: AccountPaymentParamsSchema }).superRefine(lastAfterFirst),
  z.object({ ...payment, eventType: z.literal('bond_top_up'), params: BondTopUpParamsSchema }).superRefine(lastAfterFirst),
  z.object({ ...protectionChange, eventType: z.literal('protection_change'), params: ProtectionChangeParamsSchema }),
  z.object({ ...assetSale, eventType: z.literal('asset_sale'), params: AssetSaleParamsSchema }),
  z.object({ ...annuityPurchase, eventType: z.literal('dc_annuity'), params: DcAnnuityParamsSchema }).superRefine(purchaseWhen),
]);
export type ScenarioEventSave = z.input<typeof ScenarioEventSaveSchema>;

/** A stored event's params, checked for its type. */
export type EventParams =
  | { ok: true; eventType: 'defer_state_pension'; params: DeferStatePensionParams }
  | { ok: true; eventType: 'take_db_pension'; params: TakeDbPensionParams }
  | { ok: true; eventType: 'dc_drawdown'; params: DcDrawdownParams }
  | { ok: true; eventType: 'dc_ufpls'; params: DcUfplsParams }
  | { ok: true; eventType: 'dc_tfc_only'; params: DcTfcOnlyParams }
  | { ok: true; eventType: 'dc_small_pot'; params: DcSmallPotParams }
  | { ok: true; eventType: 'investment_sale'; params: InvestmentSaleParams }
  | { ok: true; eventType: 'property_sale'; params: PropertySaleParams }
  | { ok: true; eventType: 'bond_withdrawal'; params: BondWithdrawalParams }
  | { ok: true; eventType: 'investment_subscription'; params: InvestmentSubscriptionParams }
  | { ok: true; eventType: 'transfer'; params: TransferParams }
  | { ok: true; eventType: 'spending_change'; params: SpendingChangeParams }
  | { ok: true; eventType: 'liability_change'; params: LiabilityChangeParams }
  | { ok: true; eventType: 'account_payment'; params: AccountPaymentParams }
  | { ok: true; eventType: 'bond_top_up'; params: BondTopUpParams }
  | { ok: true; eventType: 'protection_change'; params: ProtectionChangeParams }
  | { ok: true; eventType: 'asset_sale'; params: AssetSaleParams }
  | { ok: true; eventType: 'dc_annuity'; params: DcAnnuityParams };

const PARAMS_SCHEMAS = {
  defer_state_pension: DeferStatePensionParamsSchema,
  take_db_pension: TakeDbPensionParamsSchema,
  dc_drawdown: DcDrawdownParamsSchema,
  dc_ufpls: DcUfplsParamsSchema,
  dc_tfc_only: DcTfcOnlyParamsSchema,
  dc_small_pot: DcSmallPotParamsSchema,
  investment_sale: InvestmentSaleParamsSchema,
  property_sale: PropertySaleParamsSchema,
  bond_withdrawal: BondWithdrawalParamsSchema,
  investment_subscription: InvestmentSubscriptionParamsSchema,
  transfer: TransferParamsSchema,
  spending_change: SpendingChangeParamsSchema,
  liability_change: LiabilityChangeParamsSchema,
  account_payment: AccountPaymentParamsSchema,
  bond_top_up: BondTopUpParamsSchema,
  protection_change: ProtectionChangeParamsSchema,
  asset_sale: AssetSaleParamsSchema,
  dc_annuity: DcAnnuityParamsSchema,
} as const satisfies Record<ScenarioEventType, z.ZodType>;

/** A stored event's params, checked for its type; null (with the reason) if they don't fit. */
export function eventParams(e: Pick<ScenarioEvent, 'eventType' | 'params'>): EventParams | { ok: false; reason: string } {
  const r = PARAMS_SCHEMAS[e.eventType].safeParse(e.params);
  if (!r.success) return { ok: false, reason: r.error.issues.map((i) => i.message).join('; ') };
  return { ok: true, eventType: e.eventType, params: r.data } as EventParams;
}

export const isPensionChoice = (t: ScenarioEventType): t is PensionChoiceType => (PENSION_CHOICE_TYPES as readonly string[]).includes(t);
export const isDcWithdrawal = (t: ScenarioEventType): t is DcWithdrawalType => (DC_WITHDRAWAL_TYPES as readonly string[]).includes(t);
export const isInvestmentSubscription = (t: ScenarioEventType): t is (typeof INVESTMENT_SUBSCRIPTION_TYPES)[number] => (INVESTMENT_SUBSCRIPTION_TYPES as readonly string[]).includes(t);
export const isInvestmentSale = (t: ScenarioEventType): t is (typeof INVESTMENT_SALE_TYPES)[number] => (INVESTMENT_SALE_TYPES as readonly string[]).includes(t);
export const isPropertySale = (t: ScenarioEventType): t is (typeof PROPERTY_SALE_TYPES)[number] => (PROPERTY_SALE_TYPES as readonly string[]).includes(t);
export const isTransfer = (t: ScenarioEventType): t is (typeof TRANSFER_TYPES)[number] => (TRANSFER_TYPES as readonly string[]).includes(t);
export const isBondWithdrawal = (t: ScenarioEventType): t is (typeof BOND_WITHDRAWAL_TYPES)[number] => (BOND_WITHDRAWAL_TYPES as readonly string[]).includes(t);
export const isSpendingChange = (t: ScenarioEventType): t is (typeof SPENDING_CHANGE_TYPES)[number] => (SPENDING_CHANGE_TYPES as readonly string[]).includes(t);
export const isLiabilityChange = (t: ScenarioEventType): t is (typeof LIABILITY_CHANGE_TYPES)[number] => (LIABILITY_CHANGE_TYPES as readonly string[]).includes(t);
export const isAccountPayment = (t: ScenarioEventType): t is (typeof ACCOUNT_PAYMENT_TYPES)[number] => (ACCOUNT_PAYMENT_TYPES as readonly string[]).includes(t);
export const isBondTopUp = (t: ScenarioEventType): t is (typeof BOND_TOP_UP_TYPES)[number] => (BOND_TOP_UP_TYPES as readonly string[]).includes(t);
export const isProtectionChange = (t: ScenarioEventType): t is (typeof PROTECTION_CHANGE_TYPES)[number] => (PROTECTION_CHANGE_TYPES as readonly string[]).includes(t);
export const isAssetSale = (t: ScenarioEventType): t is (typeof ASSET_SALE_TYPES)[number] => (ASSET_SALE_TYPES as readonly string[]).includes(t);
export const isDcAnnuity = (t: ScenarioEventType): t is (typeof DC_ANNUITY_TYPES)[number] => (DC_ANNUITY_TYPES as readonly string[]).includes(t);
