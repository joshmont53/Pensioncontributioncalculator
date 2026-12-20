import { z } from 'zod';
import { id, optionalText, taxYear, timestamp } from './common.js';

// FAT-20 (Phase 2): income facts. The lists must match the database check
// constraints (tests/cashflowSchemas.test.ts compares them).

export const INCOME_TYPES = [
  'employment', 'self_employment', 'partnership', 'company_dividend', 'rental',
  'other_taxable', 'other_tax_free', 'gift_received', 'inheritance_received', 'protection_payout',
] as const;
/**
 * Capital inflows (FAT-99): money received that isn't income. Never taxed, never in gross or net income; paid into the
 * receiver's cash reserve and shown apart on the chart.
 */
export const CAPITAL_INFLOW_TYPES = ['gift_received', 'inheritance_received', 'protection_payout'] as const;
export const FREQUENCIES = ['weekly', 'monthly', 'quarterly', 'semi_annual', 'annual', 'one_off'] as const;
export const ESCALATION_TYPES = ['none', 'cpi', 'rpi', 'earnings', 'salary', 'rental', 'fixed'] as const;
export const CERTAINTIES = ['confirmed', 'expected', 'possible'] as const;

export type IncomeType = (typeof INCOME_TYPES)[number];
export type CapitalInflowType = (typeof CAPITAL_INFLOW_TYPES)[number];
export const isCapitalInflow = (t: IncomeType): t is CapitalInflowType => (CAPITAL_INFLOW_TYPES as readonly string[]).includes(t);
export type Frequency = (typeof FREQUENCIES)[number];
export type EscalationType = (typeof ESCALATION_TYPES)[number];
export type Certainty = (typeof CERTAINTIES)[number];

/** Payments a year for each frequency; a one-off is paid once, in its start year. */
export const PAYMENTS_PER_YEAR: Record<Frequency, number> = {
  weekly: 52, // not-config: calendar fact
  monthly: 12, // not-config: calendar fact
  quarterly: 4, // not-config: calendar fact
  semi_annual: 2,
  annual: 1,
  one_off: 1,
};

/**
 * Types the income screen offers: all of them. Rental income links to a
 * property and is split by its owners' shares (FAT-78); company dividends are
 * taxed as dividends (FAT-76).
 */
export const INCOME_TYPES_ENTERABLE = INCOME_TYPES;

/** Void months are entered in months a year (rental_details.void_months). */
export const MAX_VOID_MONTHS = 12; // not-config: months in a year

/** The escalation a new income of each type starts with. */
export const DEFAULT_ESCALATION: Record<IncomeType, EscalationType> = {
  employment: 'salary',
  self_employment: 'earnings',
  partnership: 'earnings',
  company_dividend: 'cpi',
  rental: 'rental',
  other_taxable: 'cpi',
  other_tax_free: 'cpi',
  gift_received: 'none',
  inheritance_received: 'none',
  protection_payout: 'none',
};

/**
 * Types that can end "at retirement" (FAT-199): a recurring income with a recipient. Not rental income (split by the
 * property's owners) and not money received. The database's incomes_end_at_retirement check says the same.
 */
export const RETIREMENT_END_TYPES: readonly IncomeType[] = ['employment', 'self_employment', 'partnership', 'company_dividend', 'other_taxable', 'other_tax_free'];
export const canEndAtRetirement = (t: IncomeType) => RETIREMENT_END_TYPES.includes(t);

/** Income types whose recipient pays income tax on them. */
export const TAXABLE_INCOME_TYPES: readonly IncomeType[] = ['employment', 'self_employment', 'partnership', 'company_dividend', 'rental', 'other_taxable'];

const MAX_MONEY = 999_999_999_999.99; // not-config: numeric(14,2) column
const money = (label: string) =>
  z
    .number({ error: `Enter ${label}` })
    .min(0, `${label[0].toUpperCase()}${label.slice(1)} can’t be negative`)
    .max(MAX_MONEY, `${label[0].toUpperCase()}${label.slice(1)} is too large`);
const amount = money('an amount');

export const IncomeSchema = z.object({
  id,
  ownerId: id,
  caseId: id,
  clientId: id,
  personId: id.nullable(),
  incomeType: z.enum(INCOME_TYPES),
  description: z.string().nullable(),
  amount: z.number(),
  frequency: z.enum(FREQUENCIES),
  startTaxYear: z.number().int().nullable(),
  endTaxYear: z.number().int().nullable(),
  /** Ends at the person's retirement age in each scenario (FAT-199), in place of an end year. */
  endAtRetirement: z.boolean(),
  escalationType: z.enum(ESCALATION_TYPES),
  escalationRate: z.number().nullable(),
  certainty: z.enum(CERTAINTIES),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type Income = z.infer<typeof IncomeSchema>;

export const EmploymentDetailsSchema = z.object({
  incomeId: id,
  ownerId: id,
  incomeType: z.literal('employment'),
  employmentBasis: z.literal('paye'),
  bonusAmount: z.number(),
  isDirector: z.boolean(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type EmploymentDetails = z.infer<typeof EmploymentDetailsSchema>;

export const SelfEmploymentDetailsSchema = z.object({
  incomeId: id,
  ownerId: id,
  incomeType: z.literal('self_employment'),
  usesTradingAllowance: z.boolean(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type SelfEmploymentDetails = z.infer<typeof SelfEmploymentDetailsSchema>;

/** A row of rental_details (FAT-78): every rental income has one. */
export const RentalDetailsSchema = z.object({
  incomeId: id,
  ownerId: id,
  caseId: id,
  incomeType: z.literal('rental'),
  propertyAssetId: id,
  propertyCategory: z.literal('property'),
  /** Months a year the property is empty; null = the rental void months setting. */
  voidMonths: z.number().nullable(),
  /** Allowable expenses a year, in the case's base-year money; they grow with the rent. */
  annualExpenses: z.number(),
  /** Rooms let in the owner's own home (a lodger): rent-a-room relief (FAT-79). Only counts for a main residence. */
  rentARoom: z.boolean(),
  /** Rent as a gross yield on the property's value (0.05 = 5%; FAT-163): each year, the yield × the value at the start of the year. Null = the income's amount. */
  grossYield: z.number().nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type RentalDetails = z.infer<typeof RentalDetailsSchema>;

/** An income with its type's details (null = none saved, so the defaults apply). */
export type IncomeWithDetails = Income & {
  employment: EmploymentDetails | null;
  selfEmployment: SelfEmploymentDetails | null;
  /** Always present for a rental income. */
  rental?: RentalDetails | null;
};

export const EmploymentDetailsInputSchema = z.object({
  bonusAmount: money('a bonus').default(0),
  isDirector: z.boolean().default(false),
});
export const SelfEmploymentDetailsInputSchema = z.object({
  usesTradingAllowance: z.boolean().default(false),
});
/** Steps the database keeps a yield to: numeric(6,4), 2 decimal places of a percent. */
const YIELD_SCALE = 10_000; // not-config(not a tax figure): the column's scale
const YIELD_TOLERANCE = 1e-6; // not-config: floating point tolerance, not a tax figure

export const RentalDetailsInputSchema = z.object({
  propertyAssetId: id,
  voidMonths: z
    .number({ error: 'Enter the void months' })
    .min(0, 'Void months can’t be negative')
    .max(MAX_VOID_MONTHS, `Void months must be ${MAX_VOID_MONTHS} or fewer`)
    .nullable()
    .default(null),
  annualExpenses: money('the expenses').default(0),
  rentARoom: z.boolean().default(false),
  grossYield: z
    .number({ error: 'Enter the yield' })
    .gt(0, 'The yield must be more than 0%')
    .max(1, 'The yield must be 100% or less')
    // numeric(6,4) in the database: refuse what it would round
    .refine((v) => Math.abs(v * YIELD_SCALE - Math.round(v * YIELD_SCALE)) < YIELD_TOLERANCE, 'Enter the yield to 2 decimal places at most')
    .nullable()
    .default(null),
});

/**
 * Create or replace an income and its details (save_income). The whole record
 * is sent each time. Same rules as the database constraints, so the form can
 * show them before saving.
 */
export const IncomeSaveSchema = z
  .object({
    caseId: id,
    clientId: id,
    personId: id.nullish().transform((v) => v ?? null),
    incomeType: z.enum(INCOME_TYPES, { error: 'Choose a type of income' }),
    description: optionalText,
    amount,
    frequency: z.enum(FREQUENCIES, { error: 'Choose how often it is received' }),
    startTaxYear: taxYear.nullish().transform((v) => v ?? null),
    endTaxYear: taxYear.nullish().transform((v) => v ?? null),
    /** Ends at the person's retirement age in each scenario (FAT-199); no end year then. */
    endAtRetirement: z.boolean().default(false),
    escalationType: z.enum(ESCALATION_TYPES, { error: 'Choose how it increases' }),
    /** Decimal fraction a year (0.03 = 3%), only for a fixed escalation. */
    escalationRate: z.number().min(-1, 'Rate must be -100% or more').max(1, 'Rate must be 100% or less').nullish().transform((v) => v ?? null),
    certainty: z.enum(CERTAINTIES).default('confirmed'),
    employment: EmploymentDetailsInputSchema.nullish().transform((v) => v ?? null),
    selfEmployment: SelfEmploymentDetailsInputSchema.nullish().transform((v) => v ?? null),
    rental: RentalDetailsInputSchema.nullish().transform((v) => v ?? null),
  })
  .superRefine((v, ctx) => {
    if (v.incomeType !== 'rental' && v.personId == null) {
      ctx.addIssue({ code: 'custom', path: ['personId'], message: 'Choose who receives this income' });
    }
    if (v.incomeType === 'rental') {
      // split by the property's owners' shares, so it has no single recipient
      if (v.personId != null) ctx.addIssue({ code: 'custom', path: ['personId'], message: 'Rental income goes to the property’s owners, in their shares' });
      if (!v.rental) ctx.addIssue({ code: 'custom', path: ['rental', 'propertyAssetId'], message: 'Choose the property' });
      if (v.frequency === 'one_off') ctx.addIssue({ code: 'custom', path: ['frequency'], message: 'Rent is received regularly: choose how often' });
    } else if (v.rental) {
      ctx.addIssue({ code: 'custom', path: ['rental'], message: 'Rental details are only for rental income' });
    }
    if (v.startTaxYear != null && v.endTaxYear != null && v.endTaxYear < v.startTaxYear) {
      ctx.addIssue({ code: 'custom', path: ['endTaxYear'], message: 'The last year can’t be before the first year' });
    }
    if (v.frequency === 'one_off' && v.endTaxYear != null && v.endTaxYear !== v.startTaxYear) {
      ctx.addIssue({ code: 'custom', path: ['endTaxYear'], message: 'A one-off is received in a single tax year' });
    }
    if (v.endAtRetirement) {
      if (!canEndAtRetirement(v.incomeType)) ctx.addIssue({ code: 'custom', path: ['endAtRetirement'], message: 'Only earnings and other regular income can end at retirement' });
      else if (v.frequency === 'one_off') ctx.addIssue({ code: 'custom', path: ['endAtRetirement'], message: 'A one-off can’t end at retirement' });
      if (v.endTaxYear != null) ctx.addIssue({ code: 'custom', path: ['endTaxYear'], message: 'An income that ends at retirement has no last tax year' });
    }
    if (v.escalationType === 'fixed' && v.escalationRate == null) {
      ctx.addIssue({ code: 'custom', path: ['escalationRate'], message: 'Enter the yearly increase' });
    }
    if (v.escalationType !== 'fixed' && v.escalationRate != null) {
      ctx.addIssue({ code: 'custom', path: ['escalationRate'], message: 'A rate is only used for a fixed increase' });
    }
    if (v.employment && v.incomeType !== 'employment') {
      ctx.addIssue({ code: 'custom', path: ['employment'], message: 'Employment details are only for employment income' });
    }
    if (v.selfEmployment && v.incomeType !== 'self_employment') {
      ctx.addIssue({ code: 'custom', path: ['selfEmployment'], message: 'Self-employment details are only for self-employment income' });
    }
  });
export type IncomeSave = z.input<typeof IncomeSaveSchema>;
