import { z } from 'zod';
import { id, optionalText, requiredText, timestamp } from './common.js';

/** A household, e.g. "Mr & Mrs Smith". */
export const ClientSchema = z.object({
  id,
  ownerId: id,
  name: z.string(),
  adviserReference: z.string().nullable(),
  notes: z.string().nullable(),
  archivedAt: timestamp.nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type Client = z.infer<typeof ClientSchema>;

const clientFields = {
  name: requiredText('Name'),
  adviserReference: optionalText,
  notes: optionalText,
};

export const ClientCreateSchema = z.object(clientFields);
export type ClientCreate = z.input<typeof ClientCreateSchema>;

export const ClientUpdateSchema = z.object(clientFields).partial();
export type ClientUpdate = z.input<typeof ClientUpdateSchema>;

/** When the adviser last opened a client (FAT-152). Written by mark_client_opened. */
export const ClientOpenSchema = z.object({
  clientId: id,
  ownerId: id,
  lastOpenedAt: timestamp,
});
export type ClientOpen = z.infer<typeof ClientOpenSchema>;
