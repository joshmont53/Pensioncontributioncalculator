import { useMemo, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  CaseSchema, ClientSchema, deathTaxYear, resolveYearConfig, scenarioFacts, taxYearLabel,
  type AssumptionOverride, type Case, type OverrideLevel, type CasePersonProfile, type Client, type IncomeWithDetails, type Person, type Relationship, type Scenario, type StatePension, type DbPension, type Annuity, type DcPension, type CashAccount, type Property, type Investment, type SubscriptionLot, type Bond, type ScenarioEvent, type Contribution, type StudentLoan, type Outgoing, type Liability, type OtherAsset, type ProtectionPolicy,
  type ScenarioFundingRows, type ScenarioRetirementAge,
} from '@calc/core/cashflow';
import { Badge, cardClass, ErrorState, LoadingState, Notice, SegmentedControl } from '../../kit';
import { casePath } from '../cases';
import { clientPeoplePath } from '../clients';
import { currentCase } from '../clientsTable';
import { CashFlowChart, type AgeRow } from '../components/CashFlowChart';
import { NetAssetsChart } from '../components/NetAssetsChart';
import { LifeExpectancyPanel } from '../components/LifeExpectancyPanel';
import { SettingsPanel } from '../components/SettingsPanel';
import { drawOrderPath } from '../funding';
import { DrawOrderPage } from './DrawOrderPage';
import { YearDrillDown } from '../components/YearDrillDown';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { formatDate } from '../../format';
import { useLoad } from '../hooks/useLoad';
import { useMarkClientOpened } from '../hooks/useMarkClientOpened';
import { CASE_STATUS_LABELS } from '../labels';
import { lifeExpectancies, livingPeople } from '../lifeExpectancy';
import { boughtAnnuityRecords, chartRows, lifeEvents, scenarioProjection, yearSummary, type Basis } from '../projection';
import { scenarioPath, sortScenarios, yearPath } from '../scenarios';
import { assumptionsPath, firstSettingsYear } from '../settings';
import { IncomePanel } from './IncomePanel';
import { PensionsPanel } from './PensionsPanel';
import { ComparePage } from './ComparePage';
import type { PreviewAnnuity } from '../components/DcAnnuityForm';
import { ContributionsPanel, contributionRowCount } from './ContributionsPanel';
import { AddAssetPage } from './AddAssetPage';
import { AssetsPanel } from './AssetsPanel';
import { LiabilitiesPanel } from './LiabilitiesPanel';
import { ProtectionPanel } from './ProtectionPanel';
import { AddSpendingPage } from './AddSpendingPage';
import { SpendingPanel } from './SpendingPanel';
import { TransfersPanel, milestoneText } from './TransfersPanel';
import { scenarioTransfers } from '../transferPage';
import { PeoplePanel } from './PeoplePanel';
import { ScenarioKpis, WarningsTray, YearPanel } from './ScenarioOverview';
import { laterSection, openingScenario, sectionForPanel, sectionPath, type SectionKey } from './sections';
import { WorkspaceSidebar } from './WorkspaceSidebar';

export type WorkspaceView = 'timeline' | 'assumptions' | 'year' | 'draw-order' | 'people' | 'income' | 'pensions' | 'contributions' | 'assets' | 'add-asset' | 'transfers' | 'liabilities' | 'protection' | 'spending' | 'add-spending' | 'section';

interface WorkspaceData {
  /** The address the data was loaded for (see `loadKey`). */
  key: string;
  client: Client | null;
  /** Everyone in the household, archived included. */
  people: Person[];
  relationships: Relationship[];
  /** All the client's cases, archived included. */
  cases: Case[];
  caseRecord: Case | null;
  scenarios: Scenario[];
  profiles: CasePersonProfile[];
  overrides: AssumptionOverride[];
  incomes: IncomeWithDetails[];
  statePensions: StatePension[];
  dbPensions: DbPension[];
  annuities: Annuity[];
  dcPensions: DcPension[];
  cashAccounts: CashAccount[];
  properties: Property[];
  investments: Investment[];
  /** Existing VCT, EIS and SEIS subscriptions (FAT-98). */
  subscriptionLots: SubscriptionLot[];
  bonds: Bond[];
  contributions: Contribution[];
  studentLoans: StudentLoan[];
  outgoings: Outgoing[];
  liabilities: Liability[];
  protectionPolicies: ProtectionPolicy[];
  /** Businesses, cars, art and other assets (FAT-107). */
  otherAssets: OtherAsset[];
  events: ScenarioEvent[];
  /** The case's shortfall funding choices (FAT-113). */
  funding: ScenarioFundingRows;
  /** The case's retirement ages, every scenario's (FAT-199). */
  retirementAges: ScenarioRetirementAge[];
}

const EMPTY: WorkspaceData = { key: '', client: null, people: [], relationships: [], cases: [], caseRecord: null, scenarios: [], profiles: [], overrides: [], incomes: [], statePensions: [], dbPensions: [], annuities: [], dcPensions: [], cashAccounts: [], properties: [], investments: [], subscriptionLots: [], bonds: [], contributions: [], studentLoans: [], outgoings: [], liabilities: [], protectionPolicies: [], otherAssets: [], events: [], funding: { plans: [], order: [] }, retirementAges: [] };

/**
 * The client workspace (FAT-153), which replaced the separate client, case and scenario pages.
 *   /cash-flow/clients/:clientId           → the current case's base scenario; a client with no case stays here
 *   /cash-flow/clients/:clientId/people    → People on a page of its own (no case yet)
 *   /cash-flow/cases/:caseId               → the case's base scenario
 *   /cash-flow/cases/:caseId/scenarios/:scenarioId[/assumptions|/years/:year|/people|/income|…]
 *   …/:section                              → a section from a later phase ("Arrives in …"), else Page not found
 * Every section is a full page (FAT-185). An old ?panel=<section> address redirects to the section's page.
 * ?money=real shows today's money.
 */
export default function WorkspacePage({ view = 'timeline' }: { view?: WorkspaceView }) {
  const { clientId: clientParam, caseId = '', scenarioId = '', year: yearParam, section: sectionParam = '' } = useParams();
  const location = useLocation();
  const repo = useRepository();
  const navigate = useNavigate();
  const [search, setSearch] = useSearchParams();

  const basis: Basis = search.get('money') === 'real' ? 'real' : 'nominal';
  /** The main chart: cash flow, or net assets (FAT-111, ?chart=assets). */
  const chartMode: 'flow' | 'assets' = search.get('chart') === 'assets' ? 'assets' : 'flow';
  /** Today's money and the chart picked, kept on links to the scenario and its years. */
  const keepMoney = (() => {
    const q = new URLSearchParams();
    if (basis === 'real') q.set('money', 'real');
    if (chartMode === 'assets') q.set('chart', 'assets');
    return q.toString() ? `?${q}` : '';
  })();
  /** How the chart is being looked at (today's money, the picked year), kept through visits to other sections. */
  const chartState = (() => {
    const q = new URLSearchParams();
    if (basis === 'real') q.set('money', 'real');
    if (chartMode === 'assets') q.set('chart', 'assets');
    const y = search.get('year');
    if (y) q.set('year', y);
    return q;
  })();
  const withChartState = (path: string, extra: Record<string, string> = {}) => {
    const q = new URLSearchParams(chartState);
    for (const [k, v] of Object.entries(extra)) q.set(k, v);
    return q.toString() ? `${path}?${q}` : path;
  };
  /** An old slide-over address (before FAT-185), redirected to the section's page below. */
  const panelParam = search.get('panel');
  const update = (fn: (s: URLSearchParams) => void) => {
    const next = new URLSearchParams(search);
    fn(next);
    setSearch(next, { replace: true });
  };
  const setBasis = (b: Basis) => update((s) => (b === 'real' ? s.set('money', 'real') : s.delete('money')));
  const setChartMode = (m: 'flow' | 'assets') => update((s) => (m === 'assets' ? s.set('chart', 'assets') : s.delete('chart')));
  /** A State Pension record, opened from Income or Contributions on the Pensions page. */
  const pensionParam = search.get('pension');
  const assetParam = search.get('asset');
  // Settings: whose settings (?level=defaults|scenario; the case's by default)
  const levelParam = search.get('level');
  const level: OverrideLevel = levelParam === 'defaults' ? 'global' : levelParam === 'scenario' ? 'scenario' : 'case';
  const setLevel = (l: OverrideLevel) => update((s) => (l === 'case' ? s.delete('level') : s.set('level', l === 'global' ? 'defaults' : l)));
  const asYear = (v: string | null | undefined) => (v != null && /^\d{4}$/.test(v) ? Number(v) : null);

  // Moving to another client or case keeps this page mounted, and useLoad keeps the old data on screen while it
  // reloads; data loaded for another address must not be used (it would redirect back to the old case).
  const loadKey = `${clientParam ?? ''}|${caseId}`;
  const state = useLoad<WorkspaceData>(async () => {
    const found = await load();
    return { ...found, key: loadKey };
  }, [repo, clientParam, caseId]);

  async function load(): Promise<WorkspaceData> {
    let caseRecord: Case | null = null;
    let clientId = clientParam ?? '';
    if (clientParam === undefined) {
      if (!CaseSchema.shape.id.safeParse(caseId).success) return EMPTY;
      caseRecord = await repo.cases.get(caseId);
      if (!caseRecord) return EMPTY;
      clientId = caseRecord.clientId;
    }
    // a malformed id can't match; don't send it to the database
    if (!ClientSchema.shape.id.safeParse(clientId).success) return EMPTY;
    const [client, people, relationships, cases] = await Promise.all([
      repo.clients.get(clientId),
      repo.people.listByClient(clientId, { includeArchived: true }),
      repo.relationships.listByClient(clientId),
      repo.cases.listByClient(clientId, { includeArchived: true }),
    ]);
    if (!client) return EMPTY;
    if (!caseRecord) return { ...EMPTY, client, people, relationships, cases };
    const [scenarios, profiles, overrides, incomes, statePensions, dbPensions, annuities, dcPensions, cashAccounts, properties, investments, subscriptionLots, bonds, contributions, studentLoans, outgoings, liabilities, protectionPolicies, otherAssets, events, funding, retirementAges] = await Promise.all([
      repo.scenarios.listByCase(caseRecord.id, { includeArchived: true }),
      repo.profiles.listByCase(caseRecord.id),
      repo.overrides.listForCase(caseRecord.id),
      repo.incomes.listByCase(caseRecord.id),
      repo.statePensions.listByCase(caseRecord.id),
      repo.dbPensions.listByCase(caseRecord.id),
      repo.annuities.listByCase(caseRecord.id),
      repo.dcPensions.listByCase(caseRecord.id),
      repo.cashAccounts.listByCase(caseRecord.id),
      repo.properties.listByCase(caseRecord.id),
      repo.investments.listByCase(caseRecord.id),
      repo.subscriptionLots.listByCase(caseRecord.id),
      repo.bonds.listByCase(caseRecord.id),
      repo.contributions.listByCase(caseRecord.id),
      repo.studentLoans.listByCase(caseRecord.id),
      repo.outgoings.listByCase(caseRecord.id),
      repo.liabilities.listByCase(caseRecord.id),
      repo.protectionPolicies.listByCase(caseRecord.id),
      repo.otherAssets.listByCase(caseRecord.id),
      repo.scenarioEvents.listByCase(caseRecord.id),
      repo.scenarioFunding.listByCase(caseRecord.id),
      repo.retirementAges.listByCase(caseRecord.id),
    ]);
    return { key: '', client, people, relationships, cases, caseRecord, scenarios, profiles, overrides, incomes, statePensions, dbPensions, annuities, dcPensions, cashAccounts, properties, investments, subscriptionLots, bonds, contributions, studentLoans, outgoings, liabilities, protectionPolicies, otherAssets, events, funding, retirementAges };
  }

  const fresh = state.status === 'ready' && state.data.key === loadKey;
  const loaded = fresh ? state.data : EMPTY;
  const { client, caseRecord: c } = loaded;
  useMarkClientOpened(client?.id);
  const scenario = loaded.scenarios.find((s) => s.id === scenarioId) ?? null;
  // FAT-172: the open scenario sees the case's plans and its own, never another scenario's (with no scenario open,
  // only the case's: '' matches no scenario).
  const data = useMemo(() => scenarioFacts(loaded, scenario?.id ?? ''), [loaded, scenario]);
  // The engine gets the household as before: people not archived, clients first, oldest first.
  const active = useMemo(() => data.people.filter((p) => !p.archivedAt), [data.people]);

  // FAT-199: every scenario's retirement ages; one without its own uses the base scenario's
  const retirement = useMemo(
    () => ({ ages: loaded.retirementAges, baseScenarioId: loaded.scenarios.find((s) => s.isBase)?.id ?? null }),
    [loaded.retirementAges, loaded.scenarios],
  );

  const projected = useMemo(() => {
    if (!c || !scenario) return null;
    try {
      const p = scenarioProjection({ caseRecord: c, scenario, people: active, profiles: data.profiles, incomes: data.incomes, statePensions: data.statePensions, dbPensions: data.dbPensions, annuities: data.annuities, dcPensions: data.dcPensions, cashAccounts: data.cashAccounts, properties: data.properties, investments: data.investments, subscriptionLots: data.subscriptionLots, bonds: data.bonds, contributions: data.contributions, studentLoans: data.studentLoans, outgoings: data.outgoings, liabilities: data.liabilities, protectionPolicies: data.protectionPolicies, otherAssets: data.otherAssets, events: data.events, funding: data.funding, retirement, overrides: data.overrides });
      return { projection: p, rows: { nominal: chartRows(p, active, 'nominal'), real: chartRows(p, active, 'real') }, error: null };
    } catch (e) {
      return { projection: null, rows: null, error: e instanceof Error ? e.message : String(e) };
    }
  }, [c, scenario, active, data, retirement]);

  // any scenario's own projection, its events changed if need be (FAT-200's preview, FAT-121's comparison)
  const projectScenario = useMemo(() => {
    if (!c) return null;
    return (sid: string, events?: (own: ScenarioEvent[]) => ScenarioEvent[]) => {
      const sc = loaded.scenarios.find((x) => x.id === sid);
      if (!sc) return null;
      const f = scenarioFacts(loaded, sid);
      return { f, p: scenarioProjection({ ...f, caseRecord: c, scenario: sc, people: f.people.filter((x) => !x.archivedAt), events: events ? events(f.events) : f.events, retirement }) };
    };
  }, [c, loaded, retirement]);
  const compareProject = useMemo(() => (sid: string) => { try { return projectScenario?.(sid)?.p ?? null; } catch { return null; } }, [projectScenario]);

  // FAT-200: what buying an annuity would do in a scenario, from that scenario's projection with the draft in it
  const previewAnnuity = useMemo<PreviewAnnuity | undefined>(() => {
    if (!projectScenario) return undefined;
    return (sid, draft) => {
      try {
        const run = projectScenario(sid, (own) => [...own.filter((e) => e.id !== draft.id && !(e.scenarioId === sid && e.dcPensionId === draft.dcPensionId && e.eventType === 'dc_annuity')), draft]);
        if (!run) return null;
        const { f, p } = run;
        const bought = p.boughtAnnuities?.find((b) => b.eventId === draft.id) ?? null;
        const pot = f.dcPensions.find((d) => d.id === draft.dcPensionId);
        const warnings = pot ? p.warnings.filter((w) => w.includes(`annuity from the ${pot.provider} pension`)) : [];
        const year = bought ? p.years.find((y) => y.year === bought.taxYear) : null;
        const l = year?.people.find((x) => x.personId === draft.personId)?.lumpSumAllowance;
        return { bought, warnings, lsa: l ? { of: l.of, usedBefore: Math.max(0, l.used - l.paidThisYear) } : null };
      } catch {
        return null;
      }
    };
  }, [projectScenario]);

  if (state.status === 'loading' || (state.status === 'ready' && !fresh)) return <Frame><LoadingState /></Frame>;
  if (state.status === 'error') return <Frame><ErrorState message={state.error.message} onRetry={state.reload} /></Frame>;
  if (!client) {
    return (
      <Frame>
        <NotFound what={clientParam !== undefined ? 'Client' : 'Case'} />
      </Frame>
    );
  }

  // Where each address leads.
  if (!c && view === 'timeline') {
    const cur = currentCase(data.cases);
    if (cur) return <Navigate to={casePath(cur.id) + location.search} replace />;
  }
  if (c && !scenarioId) {
    const opening = openingScenario(data.scenarios);
    if (opening) return <Navigate to={scenarioPath(c.id, opening.id) + location.search} replace />;
  }
  if (panelParam !== null) {
    // an old slide-over address: open the section's page instead, keeping the rest of the address
    const key = sectionForPanel(panelParam);
    const target = key === null ? null : c && scenario ? sectionPath(c.id, scenario.id, key) : key === 'people' ? clientPeoplePath(client.id) : null;
    const rest = new URLSearchParams(search);
    rest.delete('panel');
    const query = rest.toString() ? `?${rest}` : '';
    return <Navigate to={(target ?? location.pathname) + query} replace />;
  }

  const sectionHref = (key: SectionKey): string | null =>
    c && scenario ? withChartState(sectionPath(c.id, scenario.id, key)) : key === 'people' ? clientPeoplePath(client.id) : null;
  const currentSection: SectionKey | null =
    view === 'timeline' || view === 'year' ? 'cashflow' : view === 'assumptions' ? null : view === 'section' ? (sectionParam === 'compare' ? 'compare' : laterSection(sectionParam)?.key ?? null) : view === 'add-asset' ? 'assets' : view === 'add-spending' ? 'spending' : view;
  // a scenario in the sidebar always opens its chart; Settings is its own link
  const scenarioHref = (s: Scenario) => (c ? scenarioPath(c.id, s.id) + keepMoney : '');

  const sidebar = (
    <WorkspaceSidebar
      client={client}
      people={data.people}
      cases={data.cases}
      caseRecord={c}
      scenarios={data.scenarios}
      scenarioId={scenario?.id ?? null}
      incomeCount={data.incomes.length}
      pensionCount={data.statePensions.length + data.dbPensions.length + data.annuities.length + data.dcPensions.length}
      assetCount={data.cashAccounts.length + data.properties.length + data.investments.length + data.bonds.length}
      contributionCount={contributionRowCount(data.contributions, data.events, data.scenarios, data.investments)}
      liabilityCount={data.studentLoans.length + data.liabilities.length}
      spendingCount={data.outgoings.length}
      protectionCount={data.protectionPolicies.length}
      transferCount={scenario ? scenarioTransfers(data.events, scenario.id).length : 0}
      current={currentSection}
      sectionHref={sectionHref}
      scenarioHref={scenarioHref}
      settingsHref={c && scenario ? assumptionsPath(c.id, scenario.id) + keepMoney : null}
      settingsCurrent={view === 'assumptions'}
      settingsLevels={view === 'assumptions' && c && scenario ? {
        back: scenarioPath(c.id, scenario.id) + keepMoney,
        levels: [
          { level: 'global', name: 'Your defaults', note: 'Every client' },
          { level: 'case', name: c.name, note: 'This case' },
          { level: 'scenario', name: scenario.name, note: 'This scenario' },
        ],
        current: level,
        onPick: setLevel,
      } : undefined}
      reload={state.reload}
    />
  );

  const peoplePanel = (
    <PeoplePanel
      clientId={client.id} people={data.people} relationships={data.relationships} caseRecord={c} profiles={data.profiles}
      scenarios={data.scenarios} scenarioId={scenario?.id} retirementAges={loaded.retirementAges} incomes={data.incomes} reload={state.reload}
    />
  );
  const openPension = (id: string) => {
    if (c && scenario) navigate(withChartState(sectionPath(c.id, scenario.id, 'pensions'), { pension: id }));
  };
  // FAT-187: a pension's contributions are edited on the Contributions page
  const openContribution = (to: { id: string } | { potId: string } | { assetId: string }) => {
    if (!c || !scenario) return;
    const q = 'id' in to ? { contribution: to.id } : 'potId' in to ? { contribution: 'new', pot: to.potId } : { contribution: 'new', asset: to.assetId };
    navigate(withChartState(sectionPath(c.id, scenario.id, 'contributions'), q));
  };
  // FAT-189: "+ A new plan" on the Transfers page adds one (?from=, the plan the money leaves) and comes back
  const transferFrom = search.get('from');
  const backToTransfers = (to: string) => {
    if (c && scenario && transferFrom) navigate(withChartState(sectionPath(c.id, scenario.id, 'transfers'), { from: transferFrom, to }));
  };
  // FAT-103: "A new account (or bond) in this scenario…" on Contributions adds one (?for=contribution) and comes back
  const forContribution = search.get('for') === 'contribution';
  const openIncome = () => {
    if (c && scenario) navigate(withChartState(sectionPath(c.id, scenario.id, 'income')));
  };
  // FAT-102: a property's linked mortgage opens on Liabilities (?liability=)
  const openLiability = (id: string) => {
    if (c && scenario) navigate(withChartState(sectionPath(c.id, scenario.id, 'liabilities'), { liability: id }));
  };
  const incomePanel = c && (
    <IncomePanel
      caseId={c.id} clientId={client.id} caseStartTaxYear={c.startTaxYear} people={data.people} incomes={data.incomes} properties={data.properties}
      statePensions={data.statePensions} dbPensions={data.dbPensions} annuities={data.annuities} onOpenPension={openPension}
      scenarios={data.scenarios} scenarioId={scenario?.id} retirementAges={loaded.retirementAges} reload={state.reload}
    />
  );
  const pensionsPanel = c && (
    <PensionsPanel
      key={pensionParam ?? ''} caseId={c.id} clientId={client.id} valuationDate={c.valuationDate} caseStartTaxYear={c.startTaxYear} people={data.people}
      statePensions={data.statePensions} dbPensions={data.dbPensions} annuities={data.annuities} dcPensions={data.dcPensions} contributions={data.contributions} incomes={data.incomes} scenario={scenario} events={data.events} overrides={data.overrides} profiles={data.profiles} initialOpen={pensionParam}
      scenarios={data.scenarios} everyDcPension={loaded.dcPensions} onOpenContribution={openContribution} reload={state.reload} previewAnnuity={previewAnnuity}
      addForTransfer={transferFrom != null} onAddedForTransfer={(id) => backToTransfers(id)}
    />
  );

  const contributionsPanel = c && (
    <ContributionsPanel
      caseId={c.id} clientId={client.id} caseStartTaxYear={c.startTaxYear} people={data.people} contributions={data.contributions} dcPensions={data.dcPensions} incomes={data.incomes}
      investments={data.investments} overrides={data.overrides} scenario={scenario} scenarios={data.scenarios} events={data.events}
      cashAccounts={data.cashAccounts} bonds={data.bonds} everyPlan={[...loaded.investments, ...loaded.cashAccounts, ...loaded.bonds].map((x) => ({ id: x.id, name: x.name }))}
      newPlanHref={() => (scenario ? withChartState(`${sectionPath(c.id, scenario.id, 'assets')}/new`, { for: 'contribution' }) : '')}
      addPlanHref={scenario ? `${sectionPath(c.id, scenario.id, 'assets')}/new` : ''}
      initial={{ contribution: search.get('contribution'), pot: search.get('pot'), asset: search.get('asset') }} key={`${search.get('contribution') ?? ''}:${search.get('pot') ?? ''}:${search.get('asset') ?? ''}`} reload={state.reload}
    />
  );

  const assetsPanel = c && (
    <AssetsPanel caseId={c.id} clientId={client.id} valuationDate={c.valuationDate} people={data.people} cashAccounts={data.cashAccounts} properties={data.properties} incomes={data.incomes} investments={data.investments} subscriptionLots={data.subscriptionLots} bonds={data.bonds} otherAssets={data.otherAssets} dcPensions={data.dcPensions} overrides={data.overrides} profiles={data.profiles} scenario={scenario} events={data.events} caseStartTaxYear={c.startTaxYear}
      everyInvestment={loaded.investments} everyCashAccount={loaded.cashAccounts} everyBond={loaded.bonds} everyDcPension={loaded.dcPensions}
      scenarios={data.scenarios} contributions={data.contributions} onOpenContribution={openContribution} onOpenIncome={openIncome}
      liabilities={data.liabilities} studentLoans={data.studentLoans} onOpenLiability={openLiability}
      key={assetParam ?? ''} initialOpen={assetParam} notice={(location.state as { notice?: string } | null)?.notice ?? null} addPath={scenario ? `${sectionPath(c.id, scenario.id, 'assets')}/new` : ''} reload={state.reload} />
  );

  const liabilitiesPanel = c && scenario && (
    <LiabilitiesPanel
      caseId={c.id} clientId={client.id} caseStartTaxYear={c.startTaxYear} valuationDate={c.valuationDate} people={data.people} studentLoans={data.studentLoans}
      liabilities={data.liabilities} properties={data.properties} cashAccounts={data.cashAccounts} scenario={scenario} scenarios={data.scenarios} events={data.events}
      overrides={data.overrides} key={search.get('liability') ?? ''} initialOpen={search.get('liability')} reload={state.reload}
    />
  );

  const main = (() => {
    if (view === 'people') return peoplePanel;
    if (!c) return <NoCase name={client.name} />;
    if (!scenario) return <NotFound what="Scenario" back={{ to: casePath(c.id), label: `Back to ${c.name}` }} />;
    if (view === 'income') return incomePanel;
    if (view === 'assets') return assetsPanel;
    if (view === 'add-asset') {
      const assetsHref = withChartState(sectionPath(c.id, scenario.id, 'assets'));
      const rows = [...data.cashAccounts.map((a) => (a.scenarioId ? 0 : a.balance)), ...data.properties.map((p) => p.value),
        ...data.investments.map((i) => (i.scenarioId ? 0 : i.value)), ...data.bonds.map((b) => (b.scenarioId ? 0 : b.value)), ...data.otherAssets.map((o) => o.value)];
      return (
        <AddAssetPage
          key={`${c.id}:${scenario.id}`} caseId={c.id} clientId={client.id} clientName={client.name} caseName={c.name} valuationDate={c.valuationDate} caseStartTaxYear={c.startTaxYear}
          people={data.people} scenario={scenario} scenarios={data.scenarios} overrides={data.overrides} profiles={data.profiles}
          everyInvestment={loaded.investments} everyCashAccount={loaded.cashAccounts} everyBond={loaded.bonds} everyDcPension={loaded.dcPensions} incomes={data.incomes}
          current={{ count: rows.length, total: rows.reduce((t, v) => t + v, 0) }}
          assetsPath={assetsHref} sectionPath={(key) => withChartState(sectionPath(c.id, scenario.id, key))}
          onSaved={(id, notice) => (transferFrom && !notice ? backToTransfers(id) : forContribution && !notice ? openContribution({ assetId: id })
            : navigate(withChartState(sectionPath(c.id, scenario.id, 'assets'), { asset: id }), { state: notice ? { notice } : null }))}
          forTransfer={transferFrom != null || forContribution}
          reload={state.reload}
        />
      );
    }
    if (view === 'pensions') return pensionsPanel;
    if (view === 'contributions') return contributionsPanel;
    if (view === 'section' && sectionParam === 'compare') {
      return (
        <ComparePage
          scenarios={sortScenarios(loaded.scenarios.filter((x) => !x.archivedAt))} openId={scenario.id} people={active} project={compareProject}
          records={{
            people: loaded.people, statePensions: loaded.statePensions, dbPensions: loaded.dbPensions, dcPensions: loaded.dcPensions, investments: loaded.investments,
            cashAccounts: loaded.cashAccounts, bonds: loaded.bonds, properties: loaded.properties, otherAssets: loaded.otherAssets, outgoings: loaded.outgoings,
            liabilities: loaded.liabilities, protectionPolicies: loaded.protectionPolicies, events: loaded.events, retirementAges: loaded.retirementAges,
          }}
        />
      );
    }
    if (view === 'section') {
      const placeholder = laterSection(sectionParam);
      if (!placeholder?.later) return <NotFound what="Page" back={{ to: scenarioPath(c.id, scenario.id) + keepMoney, label: 'Back to the cash flow' }} />;
      const { when, what } = placeholder.later;
      return (
        <SectionPage title={placeholder.label} description={what}>
          <p className="text-sm font-medium text-ink">{when.startsWith('Phase') ? `Arrives in ${when}` : when}</p>
        </SectionPage>
      );
    }
    if (view === 'liabilities') return liabilitiesPanel;
    if (view === 'protection') {
      return (
        <ProtectionPanel
          caseId={c.id} clientId={client.id} caseStartTaxYear={c.startTaxYear} people={data.people} policies={data.protectionPolicies} incomes={data.incomes}
          liabilities={data.liabilities} properties={data.properties} scenario={scenario} scenarios={data.scenarios} events={data.events} reload={state.reload}
        />
      );
    }
    if (view === 'spending') {
      return (
        <SpendingPanel
          key={search.get('item') ?? ''} caseId={c.id} clientId={client.id} caseStartTaxYear={c.startTaxYear} people={data.people} outgoings={data.outgoings}
          scenario={scenario} scenarios={data.scenarios} events={data.events} projection={projected?.projection ?? null}
          addPath={`${sectionPath(c.id, scenario.id, 'spending')}/new`} initialOpen={search.get('item')}
          notice={(location.state as { notice?: string } | null)?.notice ?? null} reload={state.reload}
        />
      );
    }
    if (view === 'add-spending') {
      return (
        <AddSpendingPage
          key={`${c.id}:${scenario.id}`} caseId={c.id} clientId={client.id} clientName={client.name} caseName={c.name} caseStartTaxYear={c.startTaxYear}
          people={data.people} outgoings={data.outgoings} scenario={scenario} scenarios={data.scenarios} events={data.events} projection={projected?.projection ?? null}
          spendingPath={withChartState(sectionPath(c.id, scenario.id, 'spending'))} sectionPath={(key) => withChartState(sectionPath(c.id, scenario.id, key))}
          onSaved={(id, notice) => navigate(withChartState(sectionPath(c.id, scenario.id, 'spending'), { item: id }), { state: notice ? { notice } : null })}
          reload={state.reload}
        />
      );
    }
    if (view === 'draw-order') {
      const inputs = { caseRecord: c, scenario, people: active, profiles: data.profiles, incomes: data.incomes, statePensions: data.statePensions, dbPensions: data.dbPensions, annuities: data.annuities, dcPensions: data.dcPensions, cashAccounts: data.cashAccounts, properties: data.properties, investments: data.investments, subscriptionLots: data.subscriptionLots, bonds: data.bonds, contributions: data.contributions, studentLoans: data.studentLoans, outgoings: data.outgoings, liabilities: data.liabilities, protectionPolicies: data.protectionPolicies, otherAssets: data.otherAssets, events: data.events, funding: data.funding, retirement };
      return (
        <DrawOrderPage
          key={scenario.id}
          caseRecord={c} scenario={scenario} scenarios={data.scenarios} people={active}
          plans={{ cashAccounts: data.cashAccounts, dcPensions: data.dcPensions, investments: data.investments, bonds: data.bonds }}
          properties={data.properties} otherAssets={data.otherAssets} funding={data.funding} overrides={data.overrides}
          projection={projected?.projection ?? null}
          projectWith={(overrides) => { try { return scenarioProjection({ ...inputs, overrides }); } catch { return null; } }}
          chartHref={scenarioPath(c.id, scenario.id) + keepMoney}
          pageHref={(id) => drawOrderPath(c.id, id)}
          yearHref={(y) => yearPath(c.id, scenario.id, y) + keepMoney}
          reload={state.reload}
        />
      );
    }
    if (view === 'transfers') {
      const years = projected?.projection?.years ?? [];
      const first = years[0]?.year ?? c.startTaxYear;
      const last = years[years.length - 1]?.year ?? c.startTaxYear;
      const living = lifeExpectancies(livingPeople(active), data.profiles, c).filter((e) => e.person.isClient && e.person.dateOfBirth);
      const here = (key: 'assets' | 'pensions') => sectionPath(c.id, scenario.id, key);
      return (
        <TransfersPanel
          key={scenario.id}
          caseId={c.id} caseStartTaxYear={c.startTaxYear} people={data.people} scenario={scenario} scenarios={data.scenarios}
          plans={{ dcPensions: loaded.dcPensions, investments: loaded.investments, cashAccounts: loaded.cashAccounts, bonds: loaded.bonds }}
          events={data.events} overrides={data.overrides}
          yearWarnings={(y) => years.find((x) => x.year === y)?.warnings ?? []}
          span={{ first, last }}
          milestones={milestoneText(lifeEvents(living.map((e) => ({ person: e.person, ageAtDeath: e.ageAtDeath })), first, last))}
          scenarioHref={(id) => withChartState(sectionPath(c.id, id, 'transfers'))}
          newPlanHref={(from) => (from.kind === 'dc' ? withChartState(here('pensions'), { from: from.id }) : withChartState(`${here('assets')}/new`, { from: from.id }))}
          initial={transferFrom ? { from: transferFrom, to: search.get('to') } : null}
          onInitialDone={() => update((q) => { q.delete('from'); q.delete('to'); })}
          reload={state.reload}
        />
      );
    }

    const living = livingPeople(active);
    const expectancies = lifeExpectancies(living, data.profiles, c);

    async function saveAgeAtDeath(personId: string, ageAtDeath: number | null) {
      try {
        await repo.profiles.setAgeAtDeath({ caseId: c!.id, clientId: c!.clientId, personId, ageAtDeath });
      } catch (e) {
        throw toRepositoryError(e);
      }
      state.reload();
    }
    const lifeExpectancy = (
      <LifeExpectancyPanel startTaxYear={c.startTaxYear} expectancies={expectancies.filter((e) => e.person.isClient)} onSave={saveAgeAtDeath} caseName={c.name} />
    );

    if (view === 'year') {
      const selectedYear = asYear(yearParam);
      const year = projected?.projection?.years.find((y) => y.year === selectedYear);
      const years = projected?.projection?.years ?? [];
      const backToChart = (y: number) => `${scenarioPath(c.id, scenario.id)}?${new URLSearchParams({ ...(basis === 'real' ? { money: 'real' } : {}), ...(chartMode === 'assets' ? { chart: 'assets' } : {}), year: String(y) })}`;
      return year ? (
        <YearDrillDown
          year={year} people={living} incomes={data.incomes} dbPensions={data.dbPensions} annuities={[...data.annuities, ...boughtAnnuityRecords(projected?.projection, c, year.year)]} properties={data.properties} liabilities={data.liabilities} subscriptionLots={data.subscriptionLots} years={years} scenarioName={scenario.name}
          settings={resolveYearConfig(year.year, { overrides: data.overrides, caseId: c.id, scenarioId: scenario.id }).values}
          basis={basis} onBasisChange={setBasis} firstYear={c.startTaxYear} onBack={() => navigate(backToChart(year.year))}
          hasPrevious={years[0]?.year < year.year} hasNext={years[years.length - 1]?.year > year.year}
          onStep={(by) => navigate(yearPath(c.id, scenario.id, year.year + by) + keepMoney, { replace: true })}
          drawOrderHref={drawOrderPath(c.id, scenario.id)}
        />
      ) : (
        <div className={`${cardClass} p-8 text-sm`}>
          <p className="mb-2 font-medium text-ink">{projected?.error ? 'The projection couldn’t be worked out' : 'This year isn’t in the projection'}</p>
          <p className="mb-4 text-ink-muted">{projected?.error ?? 'The projection may have changed (for example a new age at death), or the link is wrong.'}</p>
          <Link to={scenarioPath(c.id, scenario.id) + keepMoney} className="underline underline-offset-4">Back to {scenario.name}</Link>
        </div>
      );
    }

    const money = <SegmentedControl tone="dark" label="Money" value={basis} onChange={setBasis} options={[{ value: 'nominal', label: 'Nominal' }, { value: 'real', label: 'Today’s money' }]} />;
    // the CashFlow board's chart switch, beside the money one
    const chartSwitch = <SegmentedControl tone="dark" label="Chart" value={chartMode} onChange={setChartMode} options={[{ value: 'flow', label: 'Cash flow' }, { value: 'assets', label: 'Net assets' }]} />;

    if (view === 'assumptions') {
      const levelLine = {
        global: 'Your defaults: used by every client unless a case or scenario overrides them.',
        case: `${c.name}: changes here apply to every scenario in ${c.name}, unless a scenario overrides them.`,
        scenario: `${scenario.name}: changes here apply only in ${scenario.name}. Anything not overridden comes from the case, your defaults or the shipped figures.`,
      }[level];
      return (
        <>
          <ScenarioHeader caseRecord={c} scenario={scenario} scenarios={data.scenarios} cases={data.cases} expectancies={expectancies} title="Settings and assumptions" />
          <p className="-mt-4 mb-5 text-sm text-ink">{levelLine}</p>
          <SettingsPanel
            ctx={level === 'global' ? { level, caseId: null, scenarioId: null } : { level, caseId: c.id, scenarioId: scenario.id }}
            overrides={data.overrides}
            firstYear={firstSettingsYear(c.startTaxYear)}
            levelText={{
              global: 'Adviser default: applies to every client unless a case or scenario overrides it.',
              case: `This case: applies to every scenario in ${c.name}.`,
              scenario: `This scenario: applies only in ${scenario.name}.`,
            }[level]}
            lifeExpectancy={level === 'global' ? undefined : lifeExpectancy}
            reload={state.reload}
            onLevel={setLevel}
            drawOrderHref={drawOrderPath(c.id, scenario.id)}
          />
        </>
      );
    }

    const p = projected?.projection;
    const years = p?.years ?? [];
    const firstYear = years[0]?.year ?? c.startTaxYear;
    const lastYear = years[years.length - 1]?.year ?? c.startTaxYear;
    // the year picked on the chart (?year=), else the first projected year
    const picked = asYear(search.get('year'));
    const selected = years.find((y) => y.year === picked) ?? years[0];
    const selectYear = (y: number) => update((s) => s.set('year', String(y)));
    const clientsLE = expectancies.filter((e) => e.person.isClient && e.person.dateOfBirth);
    const ageRows: AgeRow[] = clientsLE.map((e) => ({
      personId: e.person.id,
      name: `${e.person.firstName} ${e.person.lastName}`.trim(),
      ages: years.map((y) => y.people.find((py) => py.personId === e.person.id && py.alive)?.age ?? null),
      note: e.ageAtDeath != null
        ? `to age ${e.ageAtDeath}${e.override == null ? ' (ONS)' : ''} · final year ${taxYearLabel(deathTaxYear(e.person.dateOfBirth!, e.ageAtDeath))}`
        : 'no age at death',
    }));
    // the CashFlow board's heading: the scenario, its years and who it runs to
    const chartHeader = (
      <ScenarioHeader
        caseRecord={c} scenario={scenario} scenarios={data.scenarios} cases={data.cases} expectancies={expectancies}
        span={`${taxYearLabel(firstYear)} to ${taxYearLabel(lastYear)}`} actions={<>{chartSwitch}{money}</>}
      />
    );
    const events = lifeEvents(clientsLE.map((e) => ({ person: e.person, ageAtDeath: e.ageAtDeath })), firstYear, lastYear);
    return (
      <>
        {chartHeader}
        {projected?.error && <ErrorState className="mb-6" title="The projection couldn’t be worked out" message={projected.error} />}
        {years.length > 0 && <ScenarioKpis years={years} clients={active.filter((x) => x.isClient)} basis={basis} />}
        {p && <WarningsTray warnings={p.warnings} />}
        {projected?.rows && chartMode === 'assets' && (
          <NetAssetsChart
            rows={projected.rows} firstYear={c.startTaxYear} selectedYear={selected?.year ?? null} basis={basis}
            onSelectYear={selectYear} ageRows={ageRows} events={events}
          />
        )}
        {projected?.rows && chartMode === 'flow' && (
          <CashFlowChart
            rows={projected.rows} firstYear={c.startTaxYear} selectedYear={selected?.year ?? null} basis={basis}
            onSelectYear={selectYear} ageRows={ageRows} events={events}
          />
        )}
        {selected && (
          <YearPanel
            year={yearSummary(selected, active, basis)}
            hasPrevious={selected.year > firstYear} hasNext={selected.year < lastYear}
            onStep={(by) => selectYear(selected.year + by)}
            onOpen={() => navigate(yearPath(c.id, scenario.id, selected.year) + keepMoney)}
          />
        )}
      </>
    );
  })();


  return (
    <div className="flex min-h-full flex-col bg-surface font-app text-ink lg:flex-row">
      {sidebar}
      <main className="min-w-0 flex-1 px-6 pt-[22px] pb-12 md:px-7">
        {client.archivedAt && (
          <Notice role="status" className="mb-4">
            This client was archived on {formatDate(client.archivedAt)}. Restore it from the household menu to show it in the client list again.
          </Notice>
        )}
        {c?.archivedAt && (
          <Notice role="status" className="mb-4">
            {c.name} was archived on {formatDate(c.archivedAt)}. Restore it from the case menu to list it with the client’s cases again.
          </Notice>
        )}
        {main}
      </main>

    </div>
  );
}

/** Page frame while loading, or when nothing was found. */
function Frame({ children }: { children: ReactNode }) {
  return <div className="min-h-full bg-surface px-6 py-8 font-app text-ink md:px-10"><div className="mx-auto max-w-5xl">{children}</div></div>;
}

function NotFound({ what, back = { to: '/cash-flow', label: 'Back to clients' } }: { what: string; back?: { to: string; label: string } }) {
  return (
    <div className={`${cardClass} p-8 text-sm`}>
      <p className="mb-2 font-medium text-ink">{what} not found</p>
      <p className="mb-4 text-ink-muted">It may have been removed, or the link is wrong.</p>
      <Link to={back.to} className="underline underline-offset-4">{back.label}</Link>
    </div>
  );
}

function NoCase({ name }: { name: string }) {
  return (
    <div className={`${cardClass} max-w-2xl p-8 text-sm`}>
      <h1 className="mb-2 text-xl font-semibold text-ink">{name}</h1>
      <p className="mb-1 text-ink">No case yet.</p>
      <p className="text-ink-muted">
        A case is a dated fact-find, e.g. “Model 2026”. Add the household’s people first, then choose <span className="text-ink">New case</span> from the case menu in the sidebar.
      </p>
    </div>
  );
}

/** A section on a full page of its own in the workspace (FAT-185). */
function SectionPage({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  const id = `section-${title.toLowerCase()}`;
  return (
    <section aria-labelledby={id} className="max-w-3xl">
      <h1 id={id} className="text-2xl font-semibold tracking-tight text-ink">{title}</h1>
      <p className="mt-1 mb-6 text-sm text-ink-muted">{description}</p>
      {children}
    </section>
  );
}

/** A scenario called "Base" needn't be marked as the base too. */
const namedBase = (s: Scenario) => s.name.trim().toLowerCase() === 'base';

/** "Base · Model 2026 · 2026/27 to 2070/71 · Ann to 90, Bob to 85". */
function ScenarioHeader({
  caseRecord: c, scenario, scenarios, cases, expectancies, title, actions, span,
}: {
  caseRecord: Case; scenario: Scenario; scenarios: Scenario[]; cases: Case[]; expectancies: ReturnType<typeof lifeExpectancies>; title?: string; actions?: ReactNode;
  /** On the cash flow page (FAT-191), the board's line instead of the case's: "2026/27 to 2070/71 · Ann to 90, Bob to 85". */
  span?: string;
}) {
  const copiedFrom = scenario.clonedFromScenarioId ? scenarios.find((x) => x.id === scenario.clonedFromScenarioId) : undefined;
  const clients = expectancies.filter((e) => e.person.isClient && e.ageAtDeath != null);
  const source = c.clonedFromCaseId ? cases.find((x) => x.id === c.clonedFromCaseId) : undefined;
  const ages = clients.length ? clients.map((e) => `${e.person.firstName} to ${e.ageAtDeath}`).join(', ') : null;
  const parts = span ? [span, ages].filter(Boolean) : [
    `${c.name} (${CASE_STATUS_LABELS[c.status]})`,
    `valued ${formatDate(c.valuationDate)}`,
    `from ${taxYearLabel(c.startTaxYear)}`,
    ages,
  ].filter(Boolean);
  return (
    <div className="mb-6">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">{title ?? scenario.name}</h1>
        {!title && scenario.isBase && !namedBase(scenario) && <Badge tone="brand">Base</Badge>}
        {scenario.archivedAt && <Badge tone="outline">Archived scenario</Badge>}
        {actions && <div className="ml-auto">{actions}</div>}
      </div>
      <p className="mt-1 text-sm text-ink-muted">
        {title ? `${scenario.name} · ` : ''}{parts.join(' · ')}
        {source && !span && <> · cloned from <Link to={casePath(source.id)} className="text-ink underline underline-offset-4">{source.name}</Link></>}
      </p>
      {!title && scenario.description && <p className="mt-2 text-sm text-ink">{scenario.description}</p>}
      {!title && copiedFrom && <p className="mt-1 text-xs text-ink-muted">Copied from {copiedFrom.name}</p>}
    </div>
  );
}

