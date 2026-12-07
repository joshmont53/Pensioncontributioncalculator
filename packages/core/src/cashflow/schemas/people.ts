import { z } from 'zod';
import { id, isMissing, isoDate, optionalText, requiredText, SEXES, TAX_RESIDENCIES, timestamp, type Mode } from './common.js';

/** Identity facts about someone in a household (client, child, beneficiary, contact). */
export const PersonSchema = z.object({
  id,
  ownerId: id,
  clientId: id,
  firstName: z.string(),
  lastName: z.string().nullable(),
  dateOfBirth: isoDate.nullable(),
  sex: z.enum(SEXES).nullable(),
  taxResidency: z.enum(TAX_RESIDENCIES),
  isClient: z.boolean(),
  dateOfDeath: isoDate.nullable(),
  notes: z.string().nullable(),
  archivedAt: timestamp.nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type Person = z.infer<typeof PersonSchema>;

const personFields = {
  firstName: requiredText('First name'),
  lastName: optionalText,
  dateOfBirth: isoDate.nullish(),
  sex: z.enum(SEXES, { error: 'Choose female or male' }).nullish(),
  taxResidency: z.enum(TAX_RESIDENCIES, { error: 'Choose a tax residency' }),
  isClient: z.boolean(),
  dateOfDeath: isoDate.nullish(),
  notes: optionalText,
};

type PersonChecked = {
  isClient?: boolean;
  dateOfBirth?: string | null;
  sex?: string | null;
  dateOfDeath?: string | null;
};

// Same rules as the database constraints people_client_needs_dob_and_sex and
// people_death_after_birth, so the form can show them before saving.
function checkPerson(mode: Mode) {
  return (v: PersonChecked, ctx: z.RefinementCtx) => {
    if (v.isClient === true) {
      if (isMissing(mode, v.dateOfBirth)) {
        ctx.addIssue({ code: 'custom', path: ['dateOfBirth'], message: 'A client needs a date of birth' });
      }
      if (isMissing(mode, v.sex)) {
        ctx.addIssue({ code: 'custom', path: ['sex'], message: 'A client needs a sex (used for life expectancy and State Pension age)' });
      }
    }
    if (v.dateOfBirth && v.dateOfDeath && v.dateOfDeath < v.dateOfBirth) {
      ctx.addIssue({ code: 'custom', path: ['dateOfDeath'], message: 'Date of death cannot be before date of birth' });
    }
  };
}

export const PersonCreateSchema = z
  .object({
    clientId: id,
    ...personFields,
    taxResidency: personFields.taxResidency.default('ruk'),
    isClient: personFields.isClient.default(false),
  })
  .superRefine(checkPerson('create'));
export type PersonCreate = z.input<typeof PersonCreateSchema>;

export const PersonUpdateSchema = z.object(personFields).partial().superRefine(checkPerson('update'));
export type PersonUpdate = z.input<typeof PersonUpdateSchema>;
