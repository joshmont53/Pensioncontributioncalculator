import { z } from 'zod';
import { NON_OCCUPATIONAL_SMALL_POTS } from '../dcPension/rules.js';
import { attitudeToRiskInput, id, isoDate, timestamp } from './common.js';

export const MIN_AGE_AT_DEATH = 1;
export const MAX_AGE_AT_DEATH = 125; // not-config: input limit

/** Age at death override: the person dies in the tax year in which they reach it. null = ONS cohort default. */
export const ageAtDeath = z
  .number({ error: 'Enter an age' })
  .int('Age must be a whole number')
  .min(MIN_AGE_AT_DEATH, `Age must be at least ${MIN_AGE_AT_DEATH}`)
  .max(MAX_AGE_AT_DEATH, `Age must be ${MAX_AGE_AT_DEATH} or less`);

/** Protections from the lifetime allowance era that set higher lump sum allowances. */
export const PENSION_PROTECTIONS = ['none', 'fp2012', 'fp2014', 'fp2016', 'ip2014', 'ip2016', 'primary', 'enhanced', 'other'] as const;
export type PensionProtection = (typeof PENSION_PROTECTIONS)[number];
/** Protections whose allowances come from the protected amount on the certificate. */
export const IP_PROTECTIONS = ['ip2014', 'ip2016'] as const satisfies readonly PensionProtection[];
/** Protections whose allowances are taken from the certificate as they stand. */
export const CERTIFICATE_PROTECTIONS = ['primary', 'enhanced', 'other'] as const satisfies readonly PensionProtection[];

/** Per-case facts about a person that change between reviews (FAT-48; lump sum allowances, FAT-69). Copied by clone_case. */
export const CasePersonProfileSchema = z.object({
  id,
  ownerId: id,
  caseId: id,
  clientId: id,
  personId: id,
  ageAtDeath: z.number().int().nullable(),
  lsaUsed: z.number(),
  lsdbaUsed: z.number(),
  pensionProtection: z.enum(PENSION_PROTECTIONS),
  protectedAmount: z.number().nullable(),
  protectedLsa: z.number().nullable(),
  protectedLsdba: z.number().nullable(),
  mpaaTriggeredOn: z.string().nullable(),
  smallPotsTaken: z.number().int(),
  /** Residential finance costs not yet given Section 24 relief before the case, carried forward (FAT-80). */
  section24FinanceCostsBf: z.number(),
  /** Allowable capital losses not yet used before the case, carried forward (FAT-91). */
  capitalLossesBf: z.number(),
  /** Unused pension annual allowance 1, 2 and 3 tax years before the case (FAT-103); null: not a member then, or none. */
  unusedAa1: z.number().nullable().default(null),
  unusedAa2: z.number().nullable().default(null),
  unusedAa3: z.number().nullable().default(null),
  /** Attitude to risk, 1 (very cautious) to 7 (very adventurous) (FAT-171); null: not recorded. Plans above it are flagged. */
  attitudeToRisk: z.number().int().nullable().default(null),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type CasePersonProfile = z.infer<typeof CasePersonProfileSchema>;

/** Set (a number) or clear (null, back to the ONS default) a person's age at death for a case. */
export const AgeAtDeathSetSchema = z.object({
  caseId: id,
  clientId: id,
  personId: id,
  ageAtDeath: ageAtDeath.nullable(),
});
export type AgeAtDeathSet = z.input<typeof AgeAtDeathSetSchema>;

// FAT-69: each person's lump sum allowances, on their case profile.

const MAX_MONEY = 999_999_999_999.99; // not-config: numeric(14,2) column
/** The money purchase annual allowance began on 6 April 2015 (Taxation of Pensions Act 2014). */
export const MPAA_FIRST_DATE = '2015-04-06';
const used = (what: string) =>
  z.number({ error: `Enter the ${what} used, or 0` }).min(0, `The ${what} used can’t be negative`).max(MAX_MONEY, `The ${what} used is too large`);
const positive = (what: string) => z.number({ error: `Enter the ${what}` }).gt(0, `Enter the ${what}`).max(MAX_MONEY, `The ${what} is too large`);

/** Set a person's lump sum allowance facts for a case (every field is saved). */
export const PensionAllowancesSetSchema = z
  .object({
    caseId: id,
    clientId: id,
    personId: id,
    lsaUsed: used('Lump Sum Allowance'),
    lsdbaUsed: used('Lump Sum and Death Benefit Allowance'),
    pensionProtection: z.enum(PENSION_PROTECTIONS),
    protectedAmount: positive('protected amount').nullable(),
    protectedLsa: positive('lump sum allowance').nullable(),
    protectedLsdba: positive('lump sum and death benefit allowance').nullable(),
    /** When the MPAA was triggered before the projection, if it was (FAT-70). */
    mpaaTriggeredOn: isoDate.refine((d) => d >= MPAA_FIRST_DATE, 'The MPAA began on 6 April 2015').nullable(),
    /** Non-occupational small pot lump sums taken before the case (FAT-160). */
    smallPotsTaken: z
      .number({ error: 'Enter how many, from 0 to 3' })
      .int('Enter a whole number')
      .min(0, 'Enter how many, from 0 to 3')
      .max(NON_OCCUPATIONAL_SMALL_POTS, `No more than ${NON_OCCUPATIONAL_SMALL_POTS} can be taken`),
  })
  .superRefine((v, ctx) => {
    const ip = (IP_PROTECTIONS as readonly string[]).includes(v.pensionProtection);
    const cert = (CERTIFICATE_PROTECTIONS as readonly string[]).includes(v.pensionProtection);
    const need = (k: 'protectedAmount' | 'protectedLsa' | 'protectedLsdba', wanted: boolean, message: string) => {
      if (wanted && v[k] == null) ctx.addIssue({ code: 'custom', path: [k], message });
      if (!wanted && v[k] != null) ctx.addIssue({ code: 'custom', path: [k], message: 'Not used for this protection' });
    };
    need('protectedAmount', ip, 'Enter the protected amount on the certificate');
    need('protectedLsa', cert, 'Enter the lump sum allowance on the certificate');
    need('protectedLsdba', cert, 'Enter the lump sum and death benefit allowance on the certificate');
    if (cert && v.protectedLsa != null && v.protectedLsdba != null && v.protectedLsdba < v.protectedLsa) {
      ctx.addIssue({ code: 'custom', path: ['protectedLsdba'], message: 'This can’t be less than the lump sum allowance' });
    }
  });
export type PensionAllowancesSet = z.input<typeof PensionAllowancesSetSchema>;

/** Sets a person's Section 24 finance costs brought forward from before the case (FAT-80). Only this column is written. */
export const Section24BroughtForwardSetSchema = z.object({
  caseId: id,
  clientId: id,
  personId: id,
  section24FinanceCostsBf: z
    .number({ error: 'Enter the finance costs brought forward, or 0' })
    .min(0, 'The finance costs brought forward can’t be negative')
    .max(MAX_MONEY, 'The finance costs brought forward are too large'),
});
export type Section24BroughtForwardSet = z.input<typeof Section24BroughtForwardSetSchema>;

/** Sets a person's capital losses brought forward from before the case (FAT-91). Only this column is written. */
export const CapitalLossesBroughtForwardSetSchema = z.object({
  caseId: id,
  clientId: id,
  personId: id,
  capitalLossesBf: z
    .number({ error: 'Enter the losses brought forward, or 0' })
    .min(0, 'The losses brought forward can’t be negative')
    .max(MAX_MONEY, 'The losses brought forward are too large'),
});
export type CapitalLossesBroughtForwardSet = z.input<typeof CapitalLossesBroughtForwardSetSchema>;

const unusedAa = z.number({ error: 'Enter the unused allowance, or leave it blank' }).min(0, 'The unused allowance can’t be negative').max(MAX_MONEY, 'The unused allowance is too large').nullable();

/**
 * Sets a person's unused pension annual allowance for the 3 tax years before the case (FAT-103), to carry forward.
 * Blank (null) means they weren't a member of a registered pension scheme then, or there's none. Only these columns are written.
 */
export const UnusedAnnualAllowanceSetSchema = z.object({
  caseId: id,
  clientId: id,
  personId: id,
  unusedAa1: unusedAa,
  unusedAa2: unusedAa,
  unusedAa3: unusedAa,
});
export type UnusedAnnualAllowanceSet = z.input<typeof UnusedAnnualAllowanceSetSchema>;

/** Sets a client's attitude to risk (FAT-171); null clears it. Only that column is written. */
export const AttitudeToRiskSetSchema = z.object({
  caseId: id,
  clientId: id,
  personId: id,
  attitudeToRisk: attitudeToRiskInput,
});
export type AttitudeToRiskSet = z.input<typeof AttitudeToRiskSetSchema>;
