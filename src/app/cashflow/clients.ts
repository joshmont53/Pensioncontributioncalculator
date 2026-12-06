import type { Client, Person } from '@calc/core/cashflow';

// Small helpers for the client screens (kept out of the page files so Vite
// can hot-reload them).

export const clientPath = (id: string) => `/cash-flow/clients/${id}`;
/** The household's people on a page of their own, for a client with no case yet (FAT-153). */
export const clientPeoplePath = (id: string) => `${clientPath(id)}/people`;

export const fullName = (p: Pick<Person, 'firstName' | 'lastName'>) => [p.firstName, p.lastName].filter(Boolean).join(' ');

/** Search by name or adviser reference, ignoring case and extra spaces. */
export function matchesSearch(client: Pick<Client, 'name' | 'adviserReference'>, search: string): boolean {
  const q = search.trim().toLowerCase();
  if (!q) return true;
  return client.name.toLowerCase().includes(q) || (client.adviserReference ?? '').toLowerCase().includes(q);
}
