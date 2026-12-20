import { z } from 'zod';
import { id, isoDate, timestamp } from './common.js';

// FAT-104: protection policies (protection_policies + policy_lives). The lists and limits match the database's check
// constraints. Rates are decimals. Design and rulings: docs/superpowers/plans/2026-12-13-protection.md.

export const POLICY_TYPES = ['life', 'family_income_benefit', 'critical_illness', 'income_protection'] as const;
export type PolicyType = (typeof POLICY_TYPES)[number];
/** The board's type tiles, in its order. */
export const POLICY_TYPE_LABELS: Record<PolicyType, string> = {
  life: 'Life cover', family_income_benefit: 'Family income benefit', critical_illness: 'Critical illness', income_protection: 'Income protection',
};

export const LIFE_KINDS = ['level_term', 'decreasing_term', 'whole_of_life'] as const;
export type LifeKind = (typeof LIFE_KINDS)[number];
export const LIFE_KIND_LABELS: Record<LifeKind, string> = { level_term: 'Level term', decreasing_term: 'Decreasing term', whole_of_life: 'Whole of life' };

/** Whose life: one person (in policy_lives), or the first two clients jointly. */
export const POLICY_BASES = ['single', 'joint_first', 'joint_second'] as const;
export type PolicyBasis = (typeof POLICY_BASES)[number];

export const COVER_FALLS_WITH = ['mortgage', 'rate'] as const;
export type CoverFallsWith = (typeof COVER_FALLS_WITH)[number];
export const COVER_SHAPES = ['level', 'decreasing'] as const;
export type CoverShape = (typeof COVER_SHAPES)[number];

export const BENEFIT_INCREASES = ['level', 'rpi', 'rate'] as const;
export type BenefitIncrease = (typeof BENEFIT_INCREASES)[number];
export const BENEFIT_INCREASE_LABELS: Record<BenefitIncrease, string> = { level: 'Level', rpi: 'RPI', rate: 'A set rate' };

/** Income protection's waiting periods, in weeks, as the board. */
export const WAITING_WEEKS = [4, 8, 13, 26, 52] as const; // not-config(not a tax figure): the board's choices (protection_policies.waiting_weeks check)
export const BENEFIT_PERIODS = ['to_age', 'one_year', 'two_years'] as const;
export type BenefitPeriod = (typeof BENEFIT_PERIODS)[number];
export const BENEFIT_PERIOD_LABELS: Record<BenefitPeriod, string> = { to_age: 'At an age', one_year: 'After 1 year', two_years: 'After 2 years' };

export const PREMIUM_FREQUENCIES = ['monthly', 'annual'] as const;
export type PremiumFrequency = (typeof PREMIUM_FREQUENCIES)[number];
export const PREMIUM_FREQUENCY_LABELS: Record<PremiumFrequency, string> = { monthly: 'Monthly', annual: 'Each year' };
export const PREMIUM_BASES = ['guaranteed', 'reviewable', 'indexed'] as const;
export type PremiumBasis = (typeof PREMIUM_BASES)[number];
export const PREMIUM_BASIS_LABELS: Record<PremiumBasis, string> = { guaranteed: 'Guaranteed', reviewable: 'Reviewable', indexed: 'Indexed (rises with RPI)' };

/** Who pays the premium (FAT-198): the client, as an outgoing, or their employer (cover through a job), which costs the household nothing. */
export const PREMIUM_PAYERS = ['me', 'employer'] as const;
export type PremiumPayer = (typeof PREMIUM_PAYERS)[number];
export const PREMIUM_PAYER_LABELS: Record<PremiumPayer, string> = { me: 'Me', employer: 'My employer' };

export const PAYOUT_DESTINATIONS = ['clear_mortgage', 'survivor_cash', 'outside_household'] as const;
export type PayoutDestination = (typeof PAYOUT_DESTINATIONS)[number];
export const PAYOUT_DESTINATION_LABELS: Record<PayoutDestination, string> = {
  clear_mortgage: 'Clear the mortgage, the rest to cash', survivor_cash: 'The survivor’s cash', outside_household: 'Someone outside the household',
};

const MAX_MONEY = 999_999_999_999.99; // not-config: numeric(14,2) column
const MAX_MULTIPLE = 50; // not-config(not a tax figure): input limit (protection_policies.salary_multiple check)
const MIN_END_AGE = 18; // not-config(not a tax figure): input limit (protection_policies.end_age check)
const MAX_END_AGE = 100; // not-config(not a tax figure): input limit (protection_policies.end_age check)

/** A policy_lives row (the drift check matches it to the table; the record carries lives as person ids). */
export const PolicyLifeRowSchema = z.object({ policyId: id, personId: id, ownerId: id, caseId: id, clientId: id, createdAt: timestamp });
export type PolicyLifeRow = z.infer<typeof PolicyLifeRowSchema>;

export const ProtectionPolicySchema = z.object({
  id,
  ownerId: id,
  caseId: id,
  clientId: id,
  policyType: z.enum(POLICY_TYPES),
  lifeKind: z.enum(LIFE_KINDS).nullable(),
  basis: z.enum(POLICY_BASES),
  coverAmount: z.number().nullable(),
  salaryMultiple: z.number().nullable(),
  coverFallsWith: z.enum(COVER_FALLS_WITH).nullable(),
  fallsWithLiabilityId: id.nullable(),
  coverFallRate: z.number().nullable(),
  coverShape: z.enum(COVER_SHAPES).nullable(),
  startDate: isoDate.nullable(),
  endDate: isoDate.nullable(),
  endAge: z.number().nullable(),
  benefitAmount: z.number().nullable(),
  benefitIncrease: z.enum(BENEFIT_INCREASES).nullable(),
  benefitIncreaseRate: z.number().nullable(),
  waitingWeeks: z.number().nullable(),
  benefitPeriod: z.enum(BENEFIT_PERIODS).nullable(),
  ownOccupation: z.boolean().nullable(),
  childrenCover: z.boolean().nullable(),
  /** Null only when the employer pays (FAT-198). */
  premiumAmount: z.number().nullable(),
  premiumFrequency: z.enum(PREMIUM_FREQUENCIES),
  premiumBasis: z.enum(PREMIUM_BASES),
  inTrust: z.boolean().nullable(),
  payoutTo: z.enum(PAYOUT_DESTINATIONS).nullable(),
  employmentIncomeId: id.nullable(),
  premiumPaidBy: z.enum(PREMIUM_PAYERS),
  /** The lives covered: one, or the first two clients for a joint policy. */
  lives: z.array(id),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type ProtectionPolicy = z.infer<typeof ProtectionPolicySchema>;

const money = (label: string) => z.number({ error: `Enter the ${label}` }).gt(0, `Enter the ${label}`).max(MAX_MONEY, `The ${label} is too large`);
const rate = (label: string) => z.number({ error: `Enter the ${label}` }).min(0, `The ${label} can’t be negative`).max(1, `The ${label} is too high`);

/** Which fields each type has (the rest must be blank), as the FactProtection board. */
const FIELDS: Record<PolicyType, readonly string[]> = {
  life: ['lifeKind', 'coverAmount', 'salaryMultiple', 'coverFallsWith', 'fallsWithLiabilityId', 'coverFallRate', 'startDate', 'endDate', 'inTrust', 'payoutTo'],
  family_income_benefit: ['benefitAmount', 'benefitIncrease', 'benefitIncreaseRate', 'endDate', 'inTrust'],
  critical_illness: ['coverAmount', 'coverShape', 'endDate', 'childrenCover'],
  income_protection: ['benefitAmount', 'waitingWeeks', 'benefitPeriod', 'endAge', 'benefitIncrease', 'benefitIncreaseRate', 'ownOccupation'],
};
const OPTIONAL_FIELDS = ['lifeKind', 'coverAmount', 'salaryMultiple', 'coverFallsWith', 'fallsWithLiabilityId', 'coverFallRate', 'coverShape', 'startDate', 'endDate', 'endAge',
  'benefitAmount', 'benefitIncrease', 'benefitIncreaseRate', 'waitingWeeks', 'benefitPeriod', 'ownOccupation', 'childrenCover', 'inTrust', 'payoutTo'] as const;

/** Create or replace a policy and its lives (every field is saved). */
export const ProtectionPolicySaveSchema = z
  .object({
    caseId: id,
    clientId: id,
    policyType: z.enum(POLICY_TYPES, { error: 'Choose the type' }),
    lifeKind: z.enum(LIFE_KINDS).nullable().default(null),
    basis: z.enum(POLICY_BASES, { error: 'Choose whose life' }),
    coverAmount: money('cover').nullable().default(null),
    salaryMultiple: z.number({ error: 'Enter the multiple' }).gt(0, 'Enter the multiple').max(MAX_MULTIPLE, 'The multiple is too high').nullable().default(null),
    coverFallsWith: z.enum(COVER_FALLS_WITH).nullable().default(null),
    fallsWithLiabilityId: id.nullable().default(null),
    coverFallRate: rate('rate').nullable().default(null),
    coverShape: z.enum(COVER_SHAPES).nullable().default(null),
    startDate: isoDate.nullable().default(null),
    endDate: isoDate.nullable().default(null),
    endAge: z.number({ error: 'Enter the age' }).int('Enter a whole age').min(MIN_END_AGE, 'The age is too low').max(MAX_END_AGE, 'The age is too high').nullable().default(null),
    benefitAmount: money('benefit').nullable().default(null),
    benefitIncrease: z.enum(BENEFIT_INCREASES).nullable().default(null),
    benefitIncreaseRate: rate('rate').nullable().default(null),
    waitingWeeks: z.number().refine((w) => (WAITING_WEEKS as readonly number[]).includes(w), 'Choose the waiting period').nullable().default(null),
    benefitPeriod: z.enum(BENEFIT_PERIODS).nullable().default(null),
    ownOccupation: z.boolean().nullable().default(null),
    childrenCover: z.boolean().nullable().default(null),
    premiumAmount: money('premium').nullable().default(null),
    premiumFrequency: z.enum(PREMIUM_FREQUENCIES),
    premiumBasis: z.enum(PREMIUM_BASES),
    inTrust: z.boolean().nullable().default(null),
    payoutTo: z.enum(PAYOUT_DESTINATIONS).nullable().default(null),
    employmentIncomeId: id.nullable().default(null),
    premiumPaidBy: z.enum(PREMIUM_PAYERS, { error: 'Choose who pays the premium' }).default('me'),
    lives: z.array(id).min(1, 'Choose whose life'),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    const has = FIELDS[v.policyType];
    for (const k of OPTIONAL_FIELDS) if (!has.includes(k) && v[k] != null) issue(k, `A ${POLICY_TYPE_LABELS[v.policyType].toLowerCase()} policy doesn’t have this`);
    if (v.basis === 'single' && v.lives.length !== 1) issue('lives', 'Choose one person');
    if (v.basis !== 'single' && (v.lives.length !== 2 || v.lives[0] === v.lives[1])) issue('lives', 'A joint policy covers two people');
    if (v.policyType === 'income_protection' && v.basis !== 'single') issue('basis', 'Income protection covers one person');
    if ((v.policyType === 'family_income_benefit' || v.policyType === 'critical_illness') && v.basis === 'joint_second') issue('basis', 'Only life cover can pay on the second death');
    if (v.premiumPaidBy === 'me' && v.premiumAmount == null) issue('premiumAmount', 'Enter the premium');
    if (v.premiumPaidBy === 'employer' && !v.employmentIncomeId) issue('premiumPaidBy', 'Only cover through a job can be paid by the employer');
    if (v.endDate && v.startDate && v.endDate <= v.startDate) issue('endDate', 'The end must be after the start');
    switch (v.policyType) {
      case 'life':
        if (!v.lifeKind) issue('lifeKind', 'Choose the type');
        if (v.coverAmount == null && v.salaryMultiple == null) issue('coverAmount', 'Enter the cover');
        if (v.salaryMultiple != null && !v.employmentIncomeId) issue('salaryMultiple', 'A salary multiple needs the job');
        if (v.lifeKind === 'whole_of_life' && v.endDate) issue('endDate', 'Whole of life has no end');
        if (v.lifeKind && v.lifeKind !== 'whole_of_life' && !v.endDate) issue('endDate', 'Enter when it ends');
        if (v.lifeKind === 'decreasing_term' && !v.coverFallsWith) issue('coverFallsWith', 'Choose what it falls in line with');
        if (v.lifeKind !== 'decreasing_term' && v.coverFallsWith) issue('coverFallsWith', 'Only decreasing cover falls');
        if (v.coverFallsWith === 'rate' && v.coverFallRate == null) issue('coverFallRate', 'Enter the rate');
        if (v.coverFallsWith !== 'rate' && v.coverFallRate != null) issue('coverFallRate', 'Only a set rate has a rate');
        if (v.coverFallsWith !== 'mortgage' && v.fallsWithLiabilityId) issue('fallsWithLiabilityId', 'Only falling with the mortgage has a mortgage');
        if (v.inTrust == null) issue('inTrust', 'Say whether it’s in trust');
        if (!v.payoutTo) issue('payoutTo', 'Choose where the payout goes');
        break;
      case 'family_income_benefit':
        if (v.benefitAmount == null) issue('benefitAmount', 'Enter the benefit');
        if (!v.benefitIncrease) issue('benefitIncrease', 'Choose how the benefit increases');
        if (!v.endDate) issue('endDate', 'Enter when it’s paid until');
        if (v.inTrust == null) issue('inTrust', 'Say whether it’s in trust');
        break;
      case 'critical_illness':
        if (v.coverAmount == null) issue('coverAmount', 'Enter the cover');
        if (!v.coverShape) issue('coverShape', 'Choose level or decreasing');
        if (!v.endDate) issue('endDate', 'Enter when it ends');
        break;
      case 'income_protection':
        if (v.benefitAmount == null) issue('benefitAmount', 'Enter the benefit');
        if (v.waitingWeeks == null) issue('waitingWeeks', 'Choose the waiting period');
        if (!v.benefitPeriod) issue('benefitPeriod', 'Choose when the benefit stops');
        if (v.endAge == null) issue('endAge', 'Enter the age');
        if (!v.benefitIncrease) issue('benefitIncrease', 'Choose how the benefit increases');
        break;
    }
    if (v.benefitIncrease === 'rate' && v.benefitIncreaseRate == null) issue('benefitIncreaseRate', 'Enter the rate');
    if (v.benefitIncrease !== 'rate' && v.benefitIncreaseRate != null) issue('benefitIncreaseRate', 'Only a set rate has a rate');
  });
export type ProtectionPolicySave = z.input<typeof ProtectionPolicySaveSchema>;

/**
 * A policy's title, as the board's rows (ruling 2): "Bob’s mortgage life cover", "Joint life cover, first death",
 * "Ann’s income protection", "Critical illness, first claim".
 */
export function policyTitle(p: Pick<ProtectionPolicy, 'policyType' | 'lifeKind' | 'basis' | 'coverFallsWith' | 'lives'>, firstName: (personId: string) => string): string {
  const who = p.basis === 'single' && p.lives[0] ? `${firstName(p.lives[0])}’s ` : '';
  switch (p.policyType) {
    case 'life':
      if (p.basis !== 'single') return `Joint life cover, ${p.basis === 'joint_first' ? 'first' : 'second'} death`;
      return `${who}${p.lifeKind === 'decreasing_term' && p.coverFallsWith === 'mortgage' ? 'mortgage ' : ''}life cover`;
    case 'family_income_benefit':
      return p.basis === 'single' ? `${who}family income benefit` : 'Joint family income benefit, first death';
    case 'critical_illness':
      return p.basis === 'single' ? `${who}critical illness cover` : 'Critical illness, first claim';
    case 'income_protection':
      return `${who}income protection`;
  }
}
