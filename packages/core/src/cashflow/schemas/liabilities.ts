import { z } from 'zod';
import { id, isoDate, requiredText, timestamp } from './common.js';

// FAT-101: mortgages, loans and credit (liabilities + liability_ownership). The lists and limits match the database's
// check constraints. Rates are decimals (0.039 = 3.9%). Design and rulings: docs/superpowers/plans/2026-12-12-liabilities.md.

export const LIABILITY_CATEGORIES = ['mortgage', 'personal_loan', 'car_finance', 'credit_card', 'other'] as const;
export type LiabilityCategory = (typeof LIABILITY_CATEGORIES)[number];
/** The loan types on the board's loan form (everything but a mortgage). */
export const LOAN_CATEGORIES = ['personal_loan', 'car_finance', 'credit_card', 'other'] as const satisfies readonly LiabilityCategory[];
export type LoanCategory = (typeof LOAN_CATEGORIES)[number];
export const LIABILITY_CATEGORY_LABELS: Record<LiabilityCategory, string> = {
  mortgage: 'Mortgage', personal_loan: 'Personal loan', car_finance: 'Car finance', credit_card: 'Credit card', other: 'Other',
};

export const REPAYMENT_TYPES = ['repayment', 'interest_only', 'part_and_part'] as const;
export type RepaymentType = (typeof REPAYMENT_TYPES)[number];
export const REPAYMENT_TYPE_LABELS: Record<RepaymentType, string> = { repayment: 'Repayment', interest_only: 'Interest only', part_and_part: 'Part and part' };

/** After the fixed period: follow the base rate (plus a margin), or a set rate. */
export const REVERSIONS = ['base', 'set'] as const;
export type Reversion = (typeof REVERSIONS)[number];
export const REVERSION_LABELS: Record<Reversion, string> = { base: 'Follow the base rate', set: 'A set rate' };

const MAX_MONEY = 999_999_999_999.99; // not-config: numeric(14,2) column
const MAX_MARGIN = 0.2; // not-config(not a tax figure): input limit (liabilities.reversion_margin check)
const MIN_MARGIN = -0.1; // not-config(not a tax figure): input limit (liabilities.reversion_margin check)
const MAX_ERC = 0.2; // not-config(not a tax figure): input limit (liabilities.erc_rate check)

export const LiabilityOwnerSchema = z.object({ personId: id, share: z.number() });
export type LiabilityOwner = z.infer<typeof LiabilityOwnerSchema>;

/** A liability_ownership row (the drift check matches it to the table; the record carries owners as LiabilityOwner). */
export const LiabilityOwnershipRowSchema = z.object({ liabilityId: id, personId: id, ownerId: id, caseId: id, clientId: id, share: z.number(), createdAt: timestamp });
export type LiabilityOwnershipRow = z.infer<typeof LiabilityOwnershipRowSchema>;

export const LiabilitySchema = z.object({
  id,
  ownerId: id,
  caseId: id,
  clientId: id,
  category: z.enum(LIABILITY_CATEGORIES),
  name: z.string(),
  balance: z.number(),
  balanceAsAt: isoDate,
  interestRate: z.number(),
  securedOnAssetId: id.nullable(),
  repaymentType: z.enum(REPAYMENT_TYPES).nullable(),
  interestOnlyPart: z.number().nullable(),
  termEnd: isoDate.nullable(),
  fixedUntil: isoDate.nullable(),
  reversion: z.enum(REVERSIONS).nullable(),
  reversionMargin: z.number().nullable(),
  reversionRate: z.number().nullable(),
  monthlyPayment: z.number().nullable(),
  overpayYearly: z.number().nullable(),
  ercRate: z.number().nullable(),
  offsetAssetId: id.nullable(),
  clearedMonthly: z.boolean(),
  /** The borrowers, shares totalling 1. */
  owners: z.array(LiabilityOwnerSchema),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type Liability = z.infer<typeof LiabilitySchema>;

const money = (label: string) => z.number({ error: `Enter the ${label}` }).max(MAX_MONEY, `The ${label} is too large`);
const rate = (label: string) => z.number({ error: `Enter the ${label}` }).min(0, `The ${label} can’t be negative`).max(1, `The ${label} is too high`);

/** Create or replace a liability and its borrowers (every field is saved). */
export const LiabilitySaveSchema = z
  .object({
    caseId: id,
    clientId: id,
    category: z.enum(LIABILITY_CATEGORIES, { error: 'Choose the type' }),
    name: requiredText('The name'),
    balance: money('balance').min(0, 'The balance can’t be negative'),
    balanceAsAt: isoDate,
    interestRate: rate('rate'),
    securedOnAssetId: id.nullable().default(null),
    repaymentType: z.enum(REPAYMENT_TYPES).nullable().default(null),
    interestOnlyPart: money('interest-only part').gt(0, 'Enter the interest-only part').nullable().default(null),
    termEnd: isoDate.nullable().default(null),
    fixedUntil: isoDate.nullable().default(null),
    reversion: z.enum(REVERSIONS).nullable().default(null),
    reversionMargin: z.number({ error: 'Enter the margin' }).min(MIN_MARGIN, 'The margin is too low').max(MAX_MARGIN, 'The margin is too high').nullable().default(null),
    reversionRate: rate('rate').nullable().default(null),
    monthlyPayment: money('monthly payment').gt(0, 'Enter the monthly payment').nullable().default(null),
    overpayYearly: money('overpayment').gt(0, 'Enter the overpayment').nullable().default(null),
    ercRate: z.number({ error: 'Enter the charge' }).min(0, 'The charge can’t be negative').max(MAX_ERC, 'The charge is too high').nullable().default(null),
    offsetAssetId: id.nullable().default(null),
    clearedMonthly: z.boolean().default(false),
    owners: z.array(LiabilityOwnerSchema).min(1, 'Choose the borrowers'),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    const shares = v.owners.reduce((t, o) => t + o.share, 0);
    if (Math.abs(shares - 1) > 1e-6) issue('owners', 'The shares must add up to 100%'); // not-config: rounding tolerance
    if (v.category === 'mortgage') {
      if (!v.securedOnAssetId) issue('securedOnAssetId', 'Choose the property');
      if (!v.repaymentType) issue('repaymentType', 'Choose the repayment type');
      if (!v.termEnd) issue('termEnd', 'Enter when the term ends');
      if (v.repaymentType === 'part_and_part' && v.interestOnlyPart == null) issue('interestOnlyPart', 'Enter the interest-only part');
      if (v.repaymentType === 'part_and_part' && v.interestOnlyPart != null && v.interestOnlyPart > v.balance) issue('interestOnlyPart', 'The interest-only part can’t be more than the balance');
      if (v.repaymentType !== 'part_and_part' && v.interestOnlyPart != null) issue('interestOnlyPart', 'Only part and part has an interest-only part');
      if (v.reversion && !v.fixedUntil) issue('fixedUntil', 'Enter when the fixed rate ends');
      if (v.reversion === 'base' && v.reversionMargin == null) issue('reversionMargin', 'Enter the margin');
      if (v.reversion === 'set' && v.reversionRate == null) issue('reversionRate', 'Enter the rate');
      if (v.clearedMonthly) issue('clearedMonthly', 'Only a credit card is cleared every month');
    } else {
      for (const k of ['securedOnAssetId', 'repaymentType', 'interestOnlyPart', 'fixedUntil', 'reversion', 'overpayYearly', 'ercRate', 'offsetAssetId'] as const) {
        if (v[k] != null) issue(k, 'Only a mortgage has this');
      }
      if (v.clearedMonthly && v.category !== 'credit_card') issue('clearedMonthly', 'Only a credit card is cleared every month');
      if (!v.clearedMonthly && v.monthlyPayment == null) issue('monthlyPayment', 'Enter the monthly payment');
    }
    if (v.reversion !== 'base' && v.reversionMargin != null) issue('reversionMargin', 'Only following the base rate has a margin');
    if (v.reversion !== 'set' && v.reversionRate != null) issue('reversionRate', 'Only a set rate has a rate');
  });
export type LiabilitySave = z.input<typeof LiabilitySaveSchema>;
