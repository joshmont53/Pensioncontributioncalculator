import { z } from 'zod';
import { id, timestamp } from './common.js';

/** How a workspace tab shows its records (FAT-184): cards, a table, or a visual. */
export const ViewModeSchema = z.enum(['cards', 'table', 'visual']);
export type ViewMode = z.infer<typeof ViewModeSchema>;

/** A tab's key, e.g. "facts.income" or "drill.assets". Matches the database check. */
export const ViewKeySchema = z.string().regex(/^[a-z][a-z0-9_.-]{0,63}$/, 'Not a view key'); // not-config(not a tax figure): key format, matches view_preferences_key_format

/** The view an adviser last chose on one tab. One row per adviser per key. */
export const ViewPreferenceSchema = z.object({
  ownerId: id,
  viewKey: ViewKeySchema,
  view: ViewModeSchema,
  updatedAt: timestamp,
});
export type ViewPreference = z.infer<typeof ViewPreferenceSchema>;
