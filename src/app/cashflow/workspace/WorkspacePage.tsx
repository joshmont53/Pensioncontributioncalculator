import { useMemo, type ReactNode } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  CaseSchema, ClientSchema, deathTaxYear, scenarioFacts, taxYearLabel,
  type AssumptionOverride, type Case, type OverrideLevel, type CasePersonProfile, type Client, type IncomeWithDetails, type Person, type Relationship, type Scenario, type StatePension, type DbPension, type Annuity, type DcPension, type CashAccount, type Property, type Investment, type SubscriptionLot, type Bond, type ScenarioEvent, type Contribution, type StudentLoan,
} from '@calc/core/cashflow';
import { Badge, cardClass, ErrorState, LoadingState, Notice, SegmentedControl, SlideOver } from '../../kit';
import { casePath } from '../cases';
import { clientPeoplePath } from '../clients';
import { currentCase } from '../clientsTable';
import { CashFlowChart, type AgeRow } from '../components/CashFlowChart';
import { LifeExpectancyPanel } from '../components/LifeExpectancyPanel';
import { SettingsPanel } from '../components/SettingsPanel';
import { YearDrillDown } from '../components/YearDrillDown';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { formatDate } from '../../format';
import { useLoad } from '../hooks/useLoad';
import { useMarkClientOpened } from '../hooks/useMarkClientOpened';
import { CASE_STATUS_LABELS } from '../labels';
import { lifeExpectancies, livingPeople } from '../lifeExpectancy';
import { chartRows, lifeEvents, scenarioProjection, yearSummary, type Basis } from '../projection';
import { scenarioPath, sectionPath, yearPath } from '../scenarios';
import { assumptionsPath, firstSettingsYear } from '../settings';
import { IncomePanel } from './IncomePanel';
import { PensionsPanel } from './PensionsPanel';
import { ContributionsPanel } from './ContributionsPanel';
import { AssetsPanel } from './AssetsPanel';
import { LiabilitiesPanel } from './LiabilitiesPanel';
import { NewTabIcon } from './icons';
import { PeoplePanel } from './PeoplePanel';
import { KeyFigures, WarningsTray, YearPanel } from './ScenarioOverview';
import { FACT_SECTIONS, isFactSection, openingScenario, type FactSection, type PageSection } from './sections';
import { WorkspaceSidebar } from './WorkspaceSidebar';

export type WorkspaceView = 'timeline' | 'assumptions' | 'year' | 'people' | 'income' | 'pensions' | 'contributions' | 'assets' | 'liabilities';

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
  events: ScenarioEvent[];
}

const EMPTY: WorkspaceData = { key: '', client: null, people: [], relationships: [], cases: [], caseRecord: null, scenarios: [], profiles: [], overrides: [], incomes: [], statePensions: [], dbPensions: [], annuities: [], dcPensions: [], cashAccounts: [], properties: [], investments: [], subscriptionLots: [], bonds: [], contributions: [], studentLoans: [], events: [] };

/**
 * The client workspace (FAT-153), which replaced the separate client, case and scenario pages.
 *   /cash-flow/clients/:clientId           → the current case's base scenario; a client with no case stays here
 *   /cash-flow/clients/:clientId/people    → People on a page of its own (no case yet)
 *   /cash-flow/cases/:caseId               → the case's base scenario
 *   /cash-flow/cases/:caseId/scenarios/:scenarioId[/assumptions|/years/:year|/people|/income]
 * ?panel=people|income|… opens a fact section in the slide-over; ?money=real shows today's money.
 */
export default function WorkspacePage({ view = 'timeline' }: { view?: WorkspaceView }) {
  const { clientId: clientParam, caseId = '', scenarioId = '', year: yearParam } = useParams();
  const repo = useRepository();
  const navigate = useNavigate();
  const [search, setSearch] = useSearchParams();

  const basis: Basis = search.get('money') === 'real' ? 'real' : 'nominal';
  const keepMoney = basis === 'real' ? '?money=real' : '';
  const panelParam = search.get('panel');
  const panel = isFactSection(panelParam) ? panelParam : null;
  const update = (fn: (s: URLSearchParams) => void) => {
    const next = new URLSearchParams(search);
    fn(next);
    setSearch(next, { replace: true });
  };
  const setBasis = (b: Basis) => update((s) => (b === 'real' ? s.set('money', 'real') : s.delete('money')));
  const openSection = (p: FactSection | null) => update((s) => {
    s.delete('pension');
    if (p) s.set('panel', p);
    else s.delete('panel');
  });
  /** A State Pension record, opened from Income: in the slide-over, or on the Pensions page from the Income page. */
  const pensionParam = search.get('pension');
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
    const [scenarios, profiles, overrides, incomes, statePensions, dbPensions, annuities, dcPensions, cashAccounts, properties, investments, subscriptionLots, bonds, contributions, studentLoans, events] = await Promise.all([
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
      repo.scenarioEvents.listByCase(caseRecord.id),
    ]);
    return { key: '', client, people, relationships, cases, caseRecord, scenarios, profiles, overrides, incomes, statePensions, dbPensions, annuities, dcPensions, cashAccounts, properties, investments, subscriptionLots, bonds, contributions, studentLoans, events };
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

  const projected = useMemo(() => {
    if (!c || !scenario) return null;
    try {
      const p = scenarioProjection({ caseRecord: c, scenario, people: active, profiles: data.profiles, incomes: data.incomes, statePensions: data.statePensions, dbPensions: data.dbPensions, annuities: data.annuities, dcPensions: data.dcPensions, cashAccounts: data.cashAccounts, properties: data.properties, investments: data.investments, subscriptionLots: data.subscriptionLots, bonds: data.bonds, contributions: data.contributions, studentLoans: data.studentLoans, events: data.events, overrides: data.overrides });
      return { projection: p, rows: { nominal: chartRows(p, active, 'nominal'), real: chartRows(p, active, 'real') }, error: null };
    } catch (e) {
      return { projection: null, rows: null, error: e instanceof Error ? e.message : String(e) };
    }
  }, [c, scenario, active, data]);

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
    if (cur) return <Navigate to={casePath(cur.id)} replace />;
  }
  if (c && !scenarioId) {
    const opening = openingScenario(data.scenarios);
    if (opening) return <Navigate to={scenarioPath(c.id, opening.id)} replace />;
  }

  const sectionHref = (s: PageSection) =>
    c && scenario ? sectionPath(c.id, scenario.id, s) : s === 'people' ? clientPeoplePath(client.id) : null;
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
      contributionCount={data.contributions.length}
      liabilityCount={data.studentLoans.length}
      panel={panel}
      onOpenSection={openSection}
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
    <PeoplePanel clientId={client.id} people={data.people} relationships={data.relationships} caseRecord={c} profiles={data.profiles} reload={state.reload} />
  );
  const openPension = (id: string) => {
    if ((view === 'income' || view === 'contributions') && c && scenario) navigate(`${sectionPath(c.id, scenario.id, 'pensions')}?pension=${id}`);
    else update((s) => { s.set('panel', 'pensions'); s.set('pension', id); });
  };
  const incomePanel = c && (
    <IncomePanel
      caseId={c.id} clientId={client.id} caseStartTaxYear={c.startTaxYear} people={data.people} incomes={data.incomes} properties={data.properties}
      statePensions={data.statePensions} dbPensions={data.dbPensions} annuities={data.annuities} onOpenPension={openPension} reload={state.reload}
    />
  );
  const pensionsPanel = c && (
    <PensionsPanel
      key={pensionParam ?? ''} caseId={c.id} clientId={client.id} valuationDate={c.valuationDate} caseStartTaxYear={c.startTaxYear} people={data.people}
      statePensions={data.statePensions} dbPensions={data.dbPensions} annuities={data.annuities} dcPensions={data.dcPensions} contributions={data.contributions} incomes={data.incomes} profiles={data.profiles} scenario={scenario} events={data.events} initialOpen={pensionParam} reload={state.reload}
    />
  );

  const contributionsPanel = c && (
    <ContributionsPanel
      caseId={c.id} clientId={client.id} caseStartTaxYear={c.startTaxYear} people={data.people} contributions={data.contributions} dcPensions={data.dcPensions} incomes={data.incomes}
      onOpenPension={openPension} investments={data.investments} overrides={data.overrides} scenarioId={scenario?.id ?? null} reload={state.reload}
    />
  );

  const assetsPanel = c && (
    <AssetsPanel caseId={c.id} clientId={client.id} valuationDate={c.valuationDate} people={data.people} cashAccounts={data.cashAccounts} properties={data.properties} incomes={data.incomes} profiles={data.profiles} investments={data.investments} subscriptionLots={data.subscriptionLots} bonds={data.bonds} dcPensions={data.dcPensions} overrides={data.overrides} scenario={scenario} events={data.events} caseStartTaxYear={c.startTaxYear} reload={state.reload} />
  );

  const liabilitiesPanel = c && (
    <LiabilitiesPanel caseId={c.id} clientId={client.id} caseStartTaxYear={c.startTaxYear} valuationDate={c.valuationDate} people={data.people} studentLoans={data.studentLoans} reload={state.reload} />
  );

  const main = (() => {
    if (view === 'people') return <SectionPage title="People" description={`Everyone in the ${client.name}. Clients are modelled in the cash flow.`}>{peoplePanel}</SectionPage>;
    if (!c) return <NoCase name={client.name} />;
    if (!scenario) return <NotFound what="Scenario" back={{ to: casePath(c.id), label: `Back to ${c.name}` }} />;
    if (view === 'income') return <SectionPage title="Income" description={`${c.name}: earnings and other income. The chart updates when you save.`}>{incomePanel}</SectionPage>;
    if (view === 'assets') return <SectionPage title="Assets" description={`${c.name}: property and cash accounts; pension pots are under Pensions. The chart updates when you save.`}>{assetsPanel}</SectionPage>;
    if (view === 'pensions') return <SectionPage title="Pensions" description={`${c.name}: State Pension, other guaranteed pension income and pension pots. The chart updates when you save.`}>{pensionsPanel}</SectionPage>;
    if (view === 'contributions') return <SectionPage title="Contributions" description={`${c.name}: pension contributions and Gift Aid donations. The chart updates when you save.`}>{contributionsPanel}</SectionPage>;
    if (view === 'liabilities') return <SectionPage title="Liabilities" description={`${c.name}: student loans so far; mortgages and other loans come in Phase 4. The chart updates when you save.`}>{liabilitiesPanel}</SectionPage>;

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
      const backToChart = (y: number) => `${scenarioPath(c.id, scenario.id)}?${new URLSearchParams({ ...(basis === 'real' ? { money: 'real' } : {}), year: String(y) })}`;
      return year ? (
        <YearDrillDown
          year={year} people={living} incomes={data.incomes} dbPensions={data.dbPensions} annuities={data.annuities} householdName={client.name} scenarioName={scenario.name}
          basis={basis} onBasisChange={setBasis} firstYear={c.startTaxYear} onBack={() => navigate(backToChart(year.year))}
          hasPrevious={years[0]?.year < year.year} hasNext={years[years.length - 1]?.year > year.year}
          onStep={(by) => navigate(yearPath(c.id, scenario.id, year.year + by) + keepMoney, { replace: true })}
        />
      ) : (
        <div className={`${cardClass} p-8 text-sm`}>
          <p className="mb-2 font-medium text-ink">{projected?.error ? 'The projection couldn’t be worked out' : 'This year isn’t in the projection'}</p>
          <p className="mb-4 text-ink-muted">{projected?.error ?? 'The projection may have changed (for example a new age at death), or the link is wrong.'}</p>
          <Link to={scenarioPath(c.id, scenario.id) + keepMoney} className="underline underline-offset-4">Back to {scenario.name}</Link>
        </div>
      );
    }

    const money = <SegmentedControl label="Money" value={basis} onChange={setBasis} options={[{ value: 'nominal', label: 'Money of each year' }, { value: 'real', label: 'Today’s money' }]} />;
    const header = (
      <ScenarioHeader
        caseRecord={c} scenario={scenario} scenarios={data.scenarios} cases={data.cases} expectancies={expectancies}
        actions={money}
      />
    );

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
    const events = lifeEvents(clientsLE.map((e) => ({ person: e.person, ageAtDeath: e.ageAtDeath })), firstYear, lastYear);
    return (
      <>
        {header}
        {projected?.error && <ErrorState className="mb-6" title="The projection couldn’t be worked out" message={projected.error} />}
        {years.length > 0 && <KeyFigures first={yearSummary(years[0], active, basis)} basis={basis} />}
        {p && <WarningsTray warnings={p.warnings} />}
        {projected?.rows && (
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

  const section = FACT_SECTIONS.find((s) => s.key === panel);
  const panelHref = panel === 'people' || panel === 'income' || panel === 'pensions' || panel === 'contributions' || panel === 'assets' || panel === 'liabilities' ? sectionHref(panel) : null;

  return (
    <div className="flex min-h-full flex-col bg-surface font-app text-ink lg:flex-row">
      {sidebar}
      <main className="min-w-0 flex-1 px-6 py-6 md:px-8">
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

      <SlideOver
        open={section !== undefined}
        onOpenChange={(o) => !o && openSection(null)}
        title={section?.label ?? ''}
        description={panelDescription(panel, client.name)}
        actions={panelHref && (
          <a href={panelHref} target="_blank" rel="noreferrer" aria-label="Open in a new tab" className="flex size-8 items-center justify-center rounded-lg border border-line text-ink-2 hover:bg-surface-muted">
            <NewTabIcon />
          </a>
        )}
      >
        {panel === 'people' && peoplePanel}
        {panel === 'income' && (incomePanel || <p className="text-sm text-ink-muted">Add a case first: income belongs to a case.</p>)}
        {panel === 'pensions' && (pensionsPanel || <p className="text-sm text-ink-muted">Add a case first: pensions belong to a case.</p>)}
        {panel === 'contributions' && (contributionsPanel || <p className="text-sm text-ink-muted">Add a case first: contributions belong to a case.</p>)}
        {panel === 'liabilities' && (liabilitiesPanel || <p className="text-sm text-ink-muted">Add a case first: liabilities belong to a case.</p>)}
        {panel === 'assets' && (assetsPanel || <p className="text-sm text-ink-muted">Add a case first: assets belong to a case.</p>)}
        {section?.later && (
          <div className="space-y-2 text-sm">
            <p className="font-medium text-ink">{section.later.when === 'Not scheduled yet' ? 'Not scheduled yet' : `Arrives in ${section.later.when}`}</p>
            <p className="text-ink-muted">{section.later.what}</p>
          </div>
        )}
      </SlideOver>
    </div>
  );
}

function panelDescription(panel: FactSection | null, household: string): string | undefined {
  if (panel === 'people') return `Everyone in the ${household}. Clients are modelled in the cash flow.`;
  if (panel === 'income') return 'The chart updates when you save.';
  if (panel === 'pensions') return 'State Pension, other guaranteed pension income and pension pots. The chart updates when you save.';
  if (panel === 'contributions') return 'Pension contributions and Gift Aid donations. The chart updates when you save.';
  if (panel === 'liabilities') return 'Student loans so far; mortgages and other loans come in Phase 4. The chart updates when you save.';
  if (panel === 'assets') return 'Cash accounts so far; pension pots are under Pensions. The chart updates when you save.';
  return undefined;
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

/** A fact section on a page of its own (opened in a new tab). */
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
  caseRecord: c, scenario, scenarios, cases, expectancies, title, actions,
}: { caseRecord: Case; scenario: Scenario; scenarios: Scenario[]; cases: Case[]; expectancies: ReturnType<typeof lifeExpectancies>; title?: string; actions?: ReactNode }) {
  const copiedFrom = scenario.clonedFromScenarioId ? scenarios.find((x) => x.id === scenario.clonedFromScenarioId) : undefined;
  const clients = expectancies.filter((e) => e.person.isClient && e.ageAtDeath != null);
  const source = c.clonedFromCaseId ? cases.find((x) => x.id === c.clonedFromCaseId) : undefined;
  const parts = [
    `${c.name} (${CASE_STATUS_LABELS[c.status]})`,
    `valued ${formatDate(c.valuationDate)}`,
    `from ${taxYearLabel(c.startTaxYear)}`,
    clients.length ? clients.map((e) => `${e.person.firstName} to ${e.ageAtDeath}`).join(', ') : null,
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
        {source && <> · cloned from <Link to={casePath(source.id)} className="text-ink underline underline-offset-4">{source.name}</Link></>}
      </p>
      {!title && scenario.description && <p className="mt-2 text-sm text-ink">{scenario.description}</p>}
      {!title && copiedFrom && <p className="mt-1 text-xs text-ink-muted">Copied from {copiedFrom.name}</p>}
    </div>
  );
}

