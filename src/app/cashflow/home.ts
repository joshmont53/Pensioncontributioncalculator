// Home (FAT-156): the recently opened client, clients whose projection needs
// attention, and a count of the adviser's book, worked out from bulk reads.
// No components here, so Vite can hot-reload the page.

import type {
  AssumptionOverride, Case, CasePersonProfile, Client, ClientOpen, IncomeWithDetails, Person, Projection, Scenario, StatePension, DbPension, Annuity, DcPension, CashAccount, Property, Investment, SubscriptionLot, Bond, Contribution, StudentLoan, Outgoing, Liability, OtherAsset, ScenarioEvent,
  type ScenarioFundingRows, type ScenarioRetirementAge,
} from '@calc/core/cashflow';
import { currentCase, peopleText } from './clientsTable';
import { scenarioProjection } from './projection';

export interface HomeData {
  /** Not archived. */
  clients: Client[];
  /** Not archived, clients first, oldest first (as listAll orders them). */
  people: Person[];
  /** Not archived. */
  cases: Case[];
  /** Not archived. */
  scenarios: Scenario[];
  opens: ClientOpen[];
  profiles: CasePersonProfile[];
  incomes: IncomeWithDetails[];
  statePensions: StatePension[];
  dbPensions: DbPension[];
  annuities: Annuity[];
  dcPensions: DcPension[];
  cashAccounts: CashAccount[];
  properties: Property[];
  investments: Investment[];
  /** Investment bonds (FAT-93). */
  bonds?: Bond[];
  /** Existing VCT, EIS and SEIS subscriptions (FAT-98). */
  subscriptionLots?: SubscriptionLot[];
  contributions: Contribution[];
  studentLoans: StudentLoan[];
  /** Spending (FAT-100). */
  outgoings?: Outgoing[];
  /** Mortgages, loans and credit (FAT-101). */
  liabilities?: Liability[];
  /** Protection policies (FAT-104). */
  protectionPolicies?: ProtectionPolicy[];
  /** Businesses, cars, art and other assets (FAT-107). */
  otherAssets?: OtherAsset[];
  /** Every case's scenario decisions; each projection uses its scenario's own. */
  events?: ScenarioEvent[];
  /** Shortfall funding choices (FAT-113). */
  funding?: ScenarioFundingRows;
  /** Retirement ages (FAT-199), every case's. */
  retirementAges?: ScenarioRetirementAge[];
  overrides: AssumptionOverride[];
}

/** A client's current case and its base scenario's projection, exactly as the workspace runs it. */
export interface ClientProjection {
  client: Client;
  /** "Ann 45, Bob 48" */
  people: string;
  caseRecord: Case;
  scenario: Scenario;
  projection: Projection | null;
  /** Set if the engine refused the inputs. */
  error: string | null;
}

/**
 * Each client's current case (as the Clients table picks it) and its base scenario, projected with the
 * same inputs the workspace loads for that case: the household's people, the case's profiles, incomes and pensions,
 * and the adviser's defaults plus the case's overrides, each in the same order as the per-case reads.
 * Clients with no case or no base scenario are left out.
 */
export function clientProjections(d: HomeData, today: string): ClientProjection[] {
  const out: ClientProjection[] = [];
  for (const client of d.clients) {
    const kase = currentCase(d.cases.filter((c) => c.clientId === client.id));
    const scenario = kase && d.scenarios.find((s) => s.caseId === kase.id && s.isBase);
    if (!kase || !scenario) continue;
    const people = d.people.filter((p) => p.clientId === client.id);
    let projection: Projection | null = null;
    let error: string | null = null;
    try {
      projection = scenarioProjection({
        caseRecord: kase,
        scenario,
        people,
        profiles: d.profiles.filter((p) => p.caseId === kase.id),
        incomes: d.incomes.filter((i) => i.caseId === kase.id),
        statePensions: d.statePensions.filter((sp) => sp.caseId === kase.id),
        dbPensions: d.dbPensions.filter((x) => x.caseId === kase.id),
        annuities: d.annuities.filter((x) => x.caseId === kase.id),
        dcPensions: d.dcPensions.filter((x) => x.caseId === kase.id),
        cashAccounts: d.cashAccounts.filter((x) => x.caseId === kase.id),
        properties: d.properties.filter((x) => x.caseId === kase.id),
        investments: d.investments.filter((x) => x.caseId === kase.id),
        bonds: (d.bonds ?? []).filter((x) => x.caseId === kase.id),
        subscriptionLots: (d.subscriptionLots ?? []).filter((x) => x.caseId === kase.id),
        contributions: d.contributions.filter((x) => x.caseId === kase.id),
        studentLoans: d.studentLoans.filter((x) => x.caseId === kase.id),
        outgoings: (d.outgoings ?? []).filter((x) => x.caseId === kase.id),
        liabilities: (d.liabilities ?? []).filter((x) => x.caseId === kase.id),
        protectionPolicies: (d.protectionPolicies ?? []).filter((x) => x.caseId === kase.id),
        otherAssets: (d.otherAssets ?? []).filter((x) => x.caseId === kase.id),
        events: (d.events ?? []).filter((x) => x.caseId === kase.id),
        ...(d.funding ? { funding: d.funding } : {}),
        ...(d.retirementAges ? { retirement: { ages: d.retirementAges.filter((r) => r.caseId === kase.id), baseScenarioId: scenario.id } } : {}),
        overrides: d.overrides.filter((o) => o.scope === 'global' || o.caseId === kase.id),
      });
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    out.push({ client, people: peopleText(people, today), caseRecord: kase, scenario, projection, error });
  }
  return out;
}

/** The most recently opened client that is still listed, with its projection if it has one. */
export function recentlyOpened(d: HomeData, projections: ClientProjection[], today: string): { client: Client; people: string; projected: ClientProjection | null } | null {
  for (const o of d.opens) {
    const client = d.clients.find((c) => c.id === o.clientId);
    if (!client) continue; // archived or gone
    const projected = projections.find((p) => p.client.id === client.id) ?? null;
    const people = projected?.people ?? peopleText(d.people.filter((p) => p.clientId === client.id), today);
    return { client, people, projected };
  }
  return null;
}

/** Clients whose projection has warnings (or couldn't be worked out), most warnings first, then A–Z. */
export function needsAttention(projections: ClientProjection[]): { projected: ClientProjection; issues: string[] }[] {
  return projections
    .map((p) => ({ projected: p, issues: p.error ? [`The projection couldn’t be worked out: ${p.error}`] : p.projection?.warnings ?? [] }))
    .filter((x) => x.issues.length > 0)
    .sort((a, b) => b.issues.length - a.issues.length || a.projected.client.name.localeCompare(b.projected.client.name));
}

/** "14 clients · 11 active, 3 draft": households, and their current cases by status. */
export function bookSummary(d: Pick<HomeData, 'clients' | 'cases'>): { clients: number; active: number; draft: number; noCase: number } {
  let active = 0;
  let draft = 0;
  let noCase = 0;
  for (const client of d.clients) {
    const kase = currentCase(d.cases.filter((c) => c.clientId === client.id));
    if (!kase) noCase++;
    else if (kase.status === 'active') active++;
    else draft++;
  }
  return { clients: d.clients.length, active, draft, noCase };
}

/** "Good morning" before noon, "Good afternoon" before 6pm, else "Good evening" (local time). */
export function greeting(now: Date): string {
  const h = now.getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}
