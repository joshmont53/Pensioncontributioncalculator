import { z } from 'zod';
import { id, requiredText, taxYear, timestamp } from './common.js';

// FAT-100: spending (data-model.md, Phase 4). An item of spending is a case fact: `outgoings`, with who pays it
// (`outgoing_shares`: none is joint, split equally between the living clients), a gift's recipient and treatment
// (`gift_details`) and its step changes (`outgoing_steps`). The lists and limits match the database's check
// constraints. What a scenario changes is a scenario event (spending_change, scenarioEvents.ts).

/** Board AddSpending: regular spending, a repeating purchase, a one-off cost, or a gift. */
export const OUTGOING_KINDS = ['regular', 'repeating', 'one_off', 'gift'] as const;
export type OutgoingKind = (typeof OUTGOING_KINDS)[number];

/** The board's six categories. */
export const OUTGOING_CATEGORIES = ['living_costs', 'asset_purchases', 'gifts_support', 'professional_fees', 'housing', 'other'] as const;
export type OutgoingCategory = (typeof OUTGOING_CATEGORIES)[number];

/** Regular: monthly or each year; repeating: each time (every N years); one-off: once; a gift: once or each year. */
export const OUTGOING_FREQUENCIES = ['monthly', 'annual', 'once'] as const;
export type OutgoingFrequency = (typeof OUTGOING_FREQUENCIES)[number];

export const OUTGOING_START_KINDS = ['now', 'tax_year', 'age', 'retirement'] as const;
export type OutgoingStartKind = (typeof OUTGOING_START_KINDS)[number];
export const OUTGOING_END_KINDS = ['never', 'tax_year', 'age', 'first_death', 'second_death'] as const;
export type OutgoingEndKind = (typeof OUTGOING_END_KINDS)[number];
/** A step change starts in a tax year, at an age or at retirement. */
export const OUTGOING_STEP_KINDS = ['tax_year', 'age', 'retirement'] as const;
export type OutgoingStepKind = (typeof OUTGOING_STEP_KINDS)[number];

/** How it rises: CPI, RPI, CPI plus a margin, a set rate, or not at all. */
export const OUTGOING_ESCALATIONS = ['cpi', 'rpi', 'cpi_plus', 'fixed', 'none'] as const;
export type OutgoingEscalation = (typeof OUTGOING_ESCALATIONS)[number];

/** A gift for inheritance tax (applied in Phase 8, FAT-126): a potentially exempt transfer, regular gifts from surplus income, or the annual exemption. */
export const GIFT_TREATMENTS = ['pet', 'normal_expenditure', 'annual_exemption'] as const;
export type GiftTreatment = (typeof GIFT_TREATMENTS)[number];

export const OUTGOING_KIND_LABELS: Record<OutgoingKind, string> = {
  regular: 'Regular spending', repeating: 'Repeating purchase', one_off: 'One-off cost', gift: 'Gift or support',
};
export const OUTGOING_CATEGORY_LABELS: Record<OutgoingCategory, string> = {
  living_costs: 'Living costs', asset_purchases: 'Asset purchases', gifts_support: 'Gifts and support', professional_fees: 'Professional fees', housing: 'Housing', other: 'Other',
};
export const OUTGOING_ESCALATION_LABELS: Record<OutgoingEscalation, string> = {
  cpi: 'CPI', rpi: 'RPI', cpi_plus: 'CPI + a margin', fixed: 'A set rate', none: 'None',
};
export const GIFT_TREATMENT_LABELS: Record<GiftTreatment, string> = {
  pet: 'Gift: starts a seven-year clock', normal_expenditure: 'Regular gift from surplus income', annual_exemption: 'Annual exemption only',
};

const MAX_MONEY = 999_999_999_999.99; // not-config: numeric(14,2) column
export const OUTGOING_EVERY_MIN = 2; // not-config(not a tax figure): input limit (outgoings_every_years check)
export const OUTGOING_EVERY_MAX = 50; // not-config(not a tax figure): input limit
export const OUTGOING_AGE_MAX = 120; // not-config(not a tax figure): input limit
export const OUTGOING_RATE_MIN = -0.1; // not-config(not a tax figure): input limit, as for the economic settings
export const OUTGOING_RATE_MAX = 0.2; // not-config(not a tax figure): input limit, as for the economic settings

// ------------------------------------------------------------------ the stored rows

export const OutgoingRowSchema = z.object({
  id,
  ownerId: id,
  caseId: id,
  clientId: id,
  kind: z.enum(OUTGOING_KINDS),
  description: z.string(),
  category: z.enum(OUTGOING_CATEGORIES),
  isEssential: z.boolean(),
  amount: z.number(),
  frequency: z.enum(OUTGOING_FREQUENCIES),
  everyYears: z.number().int().nullable(),
  startKind: z.enum(OUTGOING_START_KINDS),
  startTaxYear: z.number().int().nullable(),
  startAge: z.number().int().nullable(),
  startAgePersonId: id.nullable(),
  endKind: z.enum(OUTGOING_END_KINDS),
  endTaxYear: z.number().int().nullable(),
  endAge: z.number().int().nullable(),
  endAgePersonId: id.nullable(),
  escalationType: z.enum(OUTGOING_ESCALATIONS),
  escalationRate: z.number().nullable(),
  survivorShare: z.number().nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type OutgoingRow = z.infer<typeof OutgoingRowSchema>;

export const OutgoingShareSchema = z.object({ outgoingId: id, ownerId: id, caseId: id, clientId: id, personId: id, share: z.number() });
export type OutgoingShare = z.infer<typeof OutgoingShareSchema>;

export const GiftDetailsSchema = z.object({
  outgoingId: id,
  ownerId: id,
  caseId: id,
  clientId: id,
  recipientPersonId: id.nullable(),
  recipientName: z.string().nullable(),
  treatment: z.enum(GIFT_TREATMENTS),
});
export type GiftDetails = z.infer<typeof GiftDetailsSchema>;

export const OutgoingStepRowSchema = z.object({
  id,
  outgoingId: id,
  ownerId: id,
  caseId: id,
  clientId: id,
  fromKind: z.enum(OUTGOING_STEP_KINDS),
  fromTaxYear: z.number().int().nullable(),
  fromAge: z.number().int().nullable(),
  personId: id.nullable(),
  amount: z.number(),
  sortOrder: z.number().int(),
});
export type OutgoingStepRow = z.infer<typeof OutgoingStepRowSchema>;

// ------------------------------------------------------------------ the combined record

export interface OutgoingStep {
  fromKind: OutgoingStepKind;
  fromTaxYear: number | null;
  fromAge: number | null;
  /** Whose age (or retirement); null: the item's payer, or for a joint item when both have retired. */
  personId: string | null;
  amount: number;
}

/** An item of spending, as the screens and the engine use it. */
export type Outgoing = OutgoingRow & {
  /** Who pays it: null is joint, split equally between the living clients. */
  personId: string | null;
  gift: { recipientPersonId: string | null; recipientName: string | null; treatment: GiftTreatment } | null;
  steps: OutgoingStep[];
};

export function outgoingFromRows(row: OutgoingRow, shares: readonly OutgoingShare[], gift: GiftDetails | null, steps: readonly OutgoingStepRow[]): Outgoing {
  const own = shares.find((s) => s.share >= 1) ?? (shares.length === 1 ? shares[0] : undefined);
  return {
    ...row,
    personId: own?.personId ?? null,
    gift: gift ? { recipientPersonId: gift.recipientPersonId, recipientName: gift.recipientName, treatment: gift.treatment } : null,
    steps: [...steps].sort((a, b) => a.sortOrder - b.sortOrder).map((s) => ({ fromKind: s.fromKind, fromTaxYear: s.fromTaxYear, fromAge: s.fromAge, personId: s.personId, amount: s.amount })),
  };
}

// ------------------------------------------------------------------ saving

const money = (what: string) => z.number({ error: `Enter the ${what}` }).min(0, `The ${what} can’t be negative`).max(MAX_MONEY, `The ${what} is too large`);
const age = z.number({ error: 'Enter the age' }).int('The age must be whole years').min(0, 'The age can’t be negative').max(OUTGOING_AGE_MAX, `The age must be ${OUTGOING_AGE_MAX} or less`);

export const OutgoingStepSaveSchema = z.object({
  fromKind: z.enum(OUTGOING_STEP_KINDS, { error: 'Choose when it changes' }),
  fromTaxYear: taxYear.nullable().default(null),
  fromAge: age.nullable().default(null),
  personId: id.nullable().default(null),
  amount: money('new amount'),
});
export type OutgoingStepSave = z.input<typeof OutgoingStepSaveSchema>;

/** Create or replace an item of spending, who pays it, its gift details and its steps (every field is saved). */
export const OutgoingSaveSchema = z
  .object({
    caseId: id,
    clientId: id,
    kind: z.enum(OUTGOING_KINDS, { error: 'Choose what it is' }),
    description: requiredText('Description'),
    category: z.enum(OUTGOING_CATEGORIES, { error: 'Choose a category' }),
    isEssential: z.boolean(),
    personId: id.nullable().default(null),
    amount: money('amount').refine((v) => v > 0, 'Enter the amount'),
    frequency: z.enum(OUTGOING_FREQUENCIES),
    everyYears: z.number({ error: 'Enter how often, in years' }).int('Whole years').min(OUTGOING_EVERY_MIN, `At least every ${OUTGOING_EVERY_MIN} years`).max(OUTGOING_EVERY_MAX, `At most every ${OUTGOING_EVERY_MAX} years`).nullable().default(null),
    startKind: z.enum(OUTGOING_START_KINDS),
    startTaxYear: taxYear.nullable().default(null),
    startAge: age.nullable().default(null),
    startAgePersonId: id.nullable().default(null),
    endKind: z.enum(OUTGOING_END_KINDS),
    endTaxYear: taxYear.nullable().default(null),
    endAge: age.nullable().default(null),
    endAgePersonId: id.nullable().default(null),
    escalationType: z.enum(OUTGOING_ESCALATIONS),
    escalationRate: z.number({ error: 'Enter the rate' }).min(OUTGOING_RATE_MIN, 'The rate is too low').max(OUTGOING_RATE_MAX, 'The rate is too high').nullable().default(null),
    survivorShare: z.number({ error: 'Enter the percentage kept' }).min(0, 'It can’t be negative').max(1, 'It can’t be more than 100%').nullable().default(null),
    gift: z.object({
      recipientPersonId: id.nullable().default(null),
      recipientName: z.string().trim().nullish().transform((v) => (v ? v : null)),
      treatment: z.enum(GIFT_TREATMENTS, { error: 'Choose the treatment' }),
    }).nullable().default(null),
    steps: z.array(OutgoingStepSaveSchema).default([]),
  })
  .superRefine((v, ctx) => {
    const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message });
    const allowed: Record<OutgoingKind, OutgoingFrequency[]> = { regular: ['monthly', 'annual'], repeating: ['annual'], one_off: ['once'], gift: ['once', 'annual'] };
    if (!allowed[v.kind].includes(v.frequency)) issue(['frequency'], 'Choose how often');
    if (v.kind === 'repeating' && v.everyYears == null) issue(['everyYears'], 'Enter how often, in years');
    if (v.kind !== 'repeating' && v.everyYears != null) issue(['everyYears'], 'Only a repeating purchase repeats every few years');
    const once = v.frequency === 'once';
    if (once) {
      if (v.startKind !== 'tax_year' || v.startTaxYear == null) issue(['startTaxYear'], 'Choose the tax year');
    } else {
      if (v.startKind === 'tax_year' && v.startTaxYear == null) issue(['startTaxYear'], 'Choose the tax year');
      if (v.startKind === 'age' && v.startAge == null) issue(['startAge'], 'Enter the age');
      if (v.endKind === 'tax_year' && v.endTaxYear == null) issue(['endTaxYear'], 'Choose the tax year');
      if (v.endKind === 'age' && v.endAge == null) issue(['endAge'], 'Enter the age');
      if (v.startKind === 'tax_year' && v.endKind === 'tax_year' && v.startTaxYear != null && v.endTaxYear != null && v.endTaxYear < v.startTaxYear) {
        issue(['endTaxYear'], 'It can’t end before it starts');
      }
    }
    if (v.startKind === 'age' && v.personId == null && v.startAgePersonId == null) issue(['startAgePersonId'], 'Choose whose age');
    if (v.endKind === 'age' && v.personId == null && v.endAgePersonId == null) issue(['endAgePersonId'], 'Choose whose age');
    if ((v.escalationType === 'cpi_plus' || v.escalationType === 'fixed') && v.escalationRate == null) issue(['escalationRate'], 'Enter the margin or rate');
    if (v.kind === 'gift') {
      if (!v.gift) issue(['gift', 'treatment'], 'Choose the treatment');
      else if (!v.gift.recipientPersonId && !v.gift.recipientName) issue(['gift', 'recipientName'], 'Say who gets it');
    } else if (v.gift) {
      issue(['gift'], 'Only a gift has a recipient');
    }
    if (v.steps.length > 0 && v.kind !== 'regular' && v.kind !== 'repeating') issue(['steps'], 'Only regular and repeating spending can change over time');
    v.steps.forEach((s, i) => {
      if (s.fromKind === 'tax_year' && s.fromTaxYear == null) issue(['steps', i, 'fromTaxYear'], 'Choose the tax year');
      if (s.fromKind === 'age' && s.fromAge == null) issue(['steps', i, 'fromAge'], 'Enter the age');
      if (s.fromKind === 'age' && v.personId == null && s.personId == null) issue(['steps', i, 'personId'], 'Choose whose age');
    });
  });
export type OutgoingSave = z.input<typeof OutgoingSaveSchema>;
export type OutgoingSaveValues = z.output<typeof OutgoingSaveSchema>;
