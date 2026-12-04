// In-memory stand-in for createCashFlowRepository(), for screen tests.
// Validates with the same Zod schemas and throws RepositoryError like the real
// one. Every method is a vi.fn, so a test can make one fail with
// mockRejectedValueOnce.

import { vi } from 'vitest';
import {
  ClientCreateSchema, ClientUpdateSchema,
  type Case, type Client, type ClientCreate, type ClientUpdate, type Person, type Relationship,
} from '@calc/core/cashflow';
import { RepositoryError, toRepositoryError } from '../../src/app/cashflow/data/errors';
import type { CashFlowRepository } from '../../src/app/cashflow/data/repository';

export const OWNER = '00000000-0000-4000-8000-000000000001';
let seq = 0;
export const newId = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
let clock = Date.parse('2026-12-01T09:00:00Z');
const tick = () => new Date((clock += 60_000)).toISOString();

export function makeClient(over: Partial<Client> = {}): Client {
  const t = tick();
  return { id: newId(), ownerId: OWNER, name: 'Client', adviserReference: null, notes: null, archivedAt: null, createdAt: t, updatedAt: t, ...over };
}

export function makePerson(clientId: string, over: Partial<Person> = {}): Person {
  const t = tick();
  return {
    id: newId(), ownerId: OWNER, clientId, firstName: 'Person', lastName: null, dateOfBirth: null, sex: null,
    taxResidency: 'ruk', isClient: false, dateOfDeath: null, notes: null, archivedAt: null, createdAt: t, updatedAt: t, ...over,
  };
}

export function makeCase(clientId: string, over: Partial<Case> = {}): Case {
  const t = tick();
  return {
    id: newId(), ownerId: OWNER, clientId, name: 'Model 2026', valuationDate: '2026-12-01', startTaxYear: 2026,
    status: 'draft', clonedFromCaseId: null, notes: null, archivedAt: null, createdAt: t, updatedAt: t, ...over,
  };
}

export function makeRelationship(clientId: string, personId: string, relatedPersonId: string, over: Partial<Relationship> = {}): Relationship {
  const t = tick();
  return {
    id: newId(), ownerId: OWNER, clientId, personId, relatedPersonId, relationshipType: 'spouse',
    startDate: null, endDate: null, notes: null, createdAt: t, updatedAt: t, ...over,
  };
}

export interface FakeData {
  clients?: Client[];
  people?: Person[];
  relationships?: Relationship[];
  cases?: Case[];
}

function check<T>(schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: unknown } }, v: unknown): T {
  const r = schema.safeParse(v);
  if (!r.success) throw toRepositoryError(r.error);
  return r.data;
}

export function fakeRepository(initial: FakeData = {}) {
  const db = {
    clients: [...(initial.clients ?? [])],
    people: [...(initial.people ?? [])],
    relationships: [...(initial.relationships ?? [])],
    cases: [...(initial.cases ?? [])],
  };

  const findClient = (id: string) => {
    const c = db.clients.find((x) => x.id === id);
    if (!c) throw new RepositoryError('not_found', 'Record not found.');
    return c;
  };
  const patchClient = (id: string, patch: Partial<Client>) => {
    const c = findClient(id);
    Object.assign(c, patch, { updatedAt: tick() });
    return { ...c };
  };

  const repo = {
    clients: {
      list: vi.fn(async ({ includeArchived = false } = {}) =>
        db.clients
          .filter((c) => includeArchived || !c.archivedAt)
          .map((c) => ({ ...c }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      ),
      get: vi.fn(async (id: string) => {
        const c = db.clients.find((x) => x.id === id);
        return c ? { ...c } : null;
      }),
      create: vi.fn(async (input: ClientCreate) => {
        const v = check(ClientCreateSchema, input);
        const c = makeClient(v);
        db.clients.push(c);
        return { ...c };
      }),
      update: vi.fn(async (id: string, patch: ClientUpdate) => patchClient(id, check(ClientUpdateSchema, patch))),
      archive: vi.fn(async (id: string) => patchClient(id, { archivedAt: tick() })),
      restore: vi.fn(async (id: string) => patchClient(id, { archivedAt: null })),
    },
    people: {
      listByClient: vi.fn(async (clientId: string) => db.people.filter((p) => p.clientId === clientId && !p.archivedAt)),
    },
    relationships: {
      listByClient: vi.fn(async (clientId: string) => db.relationships.filter((r) => r.clientId === clientId)),
    },
    cases: {
      listByClient: vi.fn(async (clientId: string) => db.cases.filter((c) => c.clientId === clientId && !c.archivedAt)),
    },
  };

  return { repo, db, repository: repo as unknown as CashFlowRepository };
}
