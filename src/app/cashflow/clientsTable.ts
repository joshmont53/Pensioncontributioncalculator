// The Clients table (FAT-152): one row per household, worked out from the
// bulk reads. No components here, so Vite can hot-reload the page.

import { ageOn, type Case, type Client, type ClientOpen, type Person, type Scenario } from '@calc/core/cashflow';

export interface ClientRow {
  client: Client;
  /** Living clients with their age today, e.g. "Ann 45, Bob 48". */
  people: string;
  currentCase: Case | null;
  /** The current case's base scenario, and how many other scenarios it has. */
  baseScenario: string | null;
  otherScenarios: number;
  lastOpenedAt: string | null;
}

const CASE_STATUS_ORDER: Record<Case['status'], number> = { active: 0, draft: 1, archived: 2 };

/**
 * The case the table shows for a client: not archived, active before draft,
 * then the latest valuation date, then the most recently created.
 */
export function currentCase(cases: Case[]): Case | null {
  const live = cases.filter((c) => !c.archivedAt && c.status !== 'archived');
  live.sort((a, b) =>
    CASE_STATUS_ORDER[a.status] - CASE_STATUS_ORDER[b.status]
    || b.valuationDate.localeCompare(a.valuationDate)
    || b.createdAt.localeCompare(a.createdAt));
  return live[0] ?? null;
}

/** "Ann 45, Bob 48": the household's living clients, with their age today where the date of birth is known. */
export function peopleText(people: Person[], today: string): string {
  const shown = people.filter((p) => p.isClient && !p.archivedAt && !p.dateOfDeath);
  return shown.map((p) => (p.dateOfBirth ? `${p.firstName} ${ageOn(p.dateOfBirth, today)}` : p.firstName)).join(', ');
}

export function clientRows(
  { clients, people, cases, scenarios, opens }: { clients: Client[]; people: Person[]; cases: Case[]; scenarios: Scenario[]; opens: ClientOpen[] },
  today: string,
): ClientRow[] {
  const group = <T, K>(items: T[], key: (t: T) => K) => {
    const m = new Map<K, T[]>();
    for (const i of items) m.set(key(i), [...(m.get(key(i)) ?? []), i]);
    return m;
  };
  const peopleBy = group(people, (p) => p.clientId);
  const casesBy = group(cases, (c) => c.clientId);
  const scenariosBy = group(scenarios.filter((s) => !s.archivedAt), (s) => s.caseId);
  const openedBy = new Map(opens.map((o) => [o.clientId, o.lastOpenedAt]));

  return clients.map((client) => {
    const kase = currentCase(casesBy.get(client.id) ?? []);
    const own = kase ? scenariosBy.get(kase.id) ?? [] : [];
    const base = own.find((s) => s.isBase) ?? null;
    return {
      client,
      people: peopleText(peopleBy.get(client.id) ?? [], today),
      currentCase: kase,
      baseScenario: base?.name ?? null,
      otherScenarios: own.length - (base ? 1 : 0),
      lastOpenedAt: openedBy.get(client.id) ?? null,
    };
  });
}

export type SortKey = 'household' | 'case' | 'lastOpened';
export type SortDir = 'asc' | 'desc';

/** Sorts a copy. Rows with nothing to sort by (no case, never opened) always go last. */
export function sortRows(rows: ClientRow[], key: SortKey, dir: SortDir): ClientRow[] {
  const value = (r: ClientRow): string | null =>
    key === 'household' ? r.client.name : key === 'case' ? r.currentCase?.name ?? null : r.lastOpenedAt;
  const sign = dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const va = value(a), vb = value(b);
    if (va === null || vb === null) return va === vb ? a.client.name.localeCompare(b.client.name) : va === null ? 1 : -1;
    const c = key === 'lastOpened' ? va.localeCompare(vb) : va.localeCompare(vb, 'en-GB', { sensitivity: 'base' });
    return sign * c || a.client.name.localeCompare(b.client.name);
  });
}
