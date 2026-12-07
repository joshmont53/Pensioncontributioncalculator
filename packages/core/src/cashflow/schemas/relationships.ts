import { z } from 'zod';
import { id, isoDate, optionalText, RELATIONSHIP_TYPES, timestamp } from './common.js';

/** Directional: personId IS THE relationshipType OF relatedPersonId (e.g. Ann is the parent of Ben). */
export const RelationshipSchema = z.object({
  id,
  ownerId: id,
  clientId: id,
  personId: id,
  relatedPersonId: id,
  relationshipType: z.enum(RELATIONSHIP_TYPES),
  startDate: isoDate.nullable(),
  endDate: isoDate.nullable(),
  notes: z.string().nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type Relationship = z.infer<typeof RelationshipSchema>;

const relationshipFields = {
  relationshipType: z.enum(RELATIONSHIP_TYPES, { error: 'Choose a relationship type' }),
  startDate: isoDate.nullish(),
  endDate: isoDate.nullish(),
  notes: optionalText,
};

function checkDates(v: { startDate?: string | null; endDate?: string | null }, ctx: z.RefinementCtx) {
  if (v.startDate && v.endDate && v.endDate < v.startDate) {
    ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'End date cannot be before start date' });
  }
}

export const RelationshipCreateSchema = z
  .object({ clientId: id, personId: id, relatedPersonId: id, ...relationshipFields })
  .superRefine((v, ctx) => {
    if (v.personId === v.relatedPersonId) {
      ctx.addIssue({ code: 'custom', path: ['relatedPersonId'], message: 'Choose two different people' });
    }
    checkDates(v, ctx);
  });
export type RelationshipCreate = z.input<typeof RelationshipCreateSchema>;

/** Who is related can't change; delete and re-create instead. */
export const RelationshipUpdateSchema = z.object(relationshipFields).partial().superRefine(checkDates);
export type RelationshipUpdate = z.input<typeof RelationshipUpdateSchema>;
