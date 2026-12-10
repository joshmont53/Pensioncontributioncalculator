import { z } from 'zod';
import { id, isoDate, timestamp } from './common.js';

// FAT-98: a VCT, EIS or SEIS holding's existing subscriptions (subscription_lots), one row each. Each has its own
// holding clock (from its date) for the relief and capital gains tax, and its dates are kept for business property
// relief (FAT-125) and the reliefs in FAT-170. The relief rate is what was claimed (null for none, e.g. shares bought
// second-hand); the relief amount is what was actually given where less than rate × amount (null means rate ×
// amount), and limits any clawback. New subscriptions are scenario events (investment_subscription).

const MAX_MONEY = 999_999_999_999.99; // not-config: numeric(14,2) column
const CLAIM_YEAR_MIN = 2000; // not-config(not a tax figure): input limit (subscription_lots.claim_tax_year check)
const CLAIM_YEAR_MAX = 2100; // not-config(not a tax figure): input limit (subscription_lots.claim_tax_year check)
const PENNY = 0.005; // not-config: half a penny, a rounding tolerance

export const SubscriptionLotSchema = z.object({
  id,
  ownerId: id,
  caseId: id,
  assetId: id,
  subscriptionDate: isoDate,
  amount: z.number(),
  reliefRate: z.number().nullable(),
  reliefAmount: z.number().nullable(),
  claimTaxYear: z.number().int().nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type SubscriptionLot = z.infer<typeof SubscriptionLotSchema>;

/** Create or replace a lot (every field is saved). */
export const SubscriptionLotSaveSchema = z
  .object({
    caseId: id,
    assetId: id,
    subscriptionDate: isoDate,
    amount: z.number({ error: 'Enter the amount' }).gt(0, 'The amount must be more than £0').max(MAX_MONEY, 'The amount is too large'),
    reliefRate: z.number().min(0, 'The relief rate can’t be negative').max(1, 'The relief rate can’t be more than 100%').nullable().default(null),
    reliefAmount: z.number().min(0, 'The relief given can’t be negative').max(MAX_MONEY, 'The relief given is too large').nullable().default(null),
    claimTaxYear: z.number().int('Choose a tax year').min(CLAIM_YEAR_MIN, 'Choose a later tax year').max(CLAIM_YEAR_MAX, 'Choose an earlier tax year').nullable().default(null),
  })
  .superRefine((v, ctx) => {
    if (v.reliefRate != null && v.claimTaxYear == null) ctx.addIssue({ code: 'custom', path: ['claimTaxYear'], message: 'Choose the tax year the relief was claimed in' });
    if (v.reliefAmount != null && v.reliefRate == null) ctx.addIssue({ code: 'custom', path: ['reliefAmount'], message: 'The relief given needs a rate' });
    if (v.reliefAmount != null && v.reliefRate != null && v.reliefAmount > v.reliefRate * v.amount + PENNY) {
      ctx.addIssue({ code: 'custom', path: ['reliefAmount'], message: 'The relief given can’t be more than the rate × the amount' });
    }
  });
export type SubscriptionLotSave = z.input<typeof SubscriptionLotSaveSchema>;
