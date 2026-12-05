import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  CaseSchema, taxYearLabel,
  type AssumptionOverride, type Case, type CasePersonProfile, type Client, type IncomeWithDetails, type Person, type Scenario,
} from '@calc/core/cashflow';
import { Badge } from '../../components/ui/badge';
import { casePath } from '../cases';
import { clientPath } from '../clients';
import { CashFlowChart } from '../components/CashFlowChart';
import { CashFlowLayout, LoadStatus } from '../components/CashFlowLayout';
import { LifeExpectancyPanel } from '../components/LifeExpectancyPanel';
import { SettingsPanel } from '../components/SettingsPanel';
import { Button } from '../../components/ui/button';
import { TimelineTable } from '../components/TimelineTable';
import { YearDrillDown } from '../components/YearDrillDown';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { formatDate } from '../format';
import { useLoad } from '../hooks/useLoad';
import { caseTimeline, lifeExpectancies, livingPeople } from '../lifeExpectancy';
import { chartRows, scenarioProjection, type Basis } from '../projection';
import { scenarioPath, sortScenarios, yearPath } from '../scenarios';
import { assumptionsPath, firstSettingsYear, LEVEL_LABELS } from '../settings';
import { card } from '../styles';

interface ScenarioPageData {
  caseRecord: Case | null;
  client: Client | null;
  people: Person[];
  scenarios: Scenario[];
  profiles: CasePersonProfile[];
  overrides: AssumptionOverride[];
  incomes: IncomeWithDetails[];
}

const EMPTY: ScenarioPageData = { caseRecord: null, client: null, people: [], scenarios: [], profiles: [], overrides: [], incomes: [] };

type View = 'timeline' | 'assumptions' | 'year';

/**
 * /cash-flow/cases/:caseId/scenarios/:scenarioId: one scenario.
 * Timeline view: the cash flow chart (FAT-59), life expectancy and the year axis (FAT-48).
 * Assumptions view (…/assumptions): settings at case or scenario level (FAT-51).
 * Year view (…/years/:year): one tax year's drill-down (FAT-60).
 * ?money=real shows today's money, in the chart and the drill-down alike.
 */
export default function ScenarioPage({ view = 'timeline' }: { view?: View }) {
  const { caseId = '', scenarioId = '', year: yearParam } = useParams();
  const repo = useRepository();
  const navigate = useNavigate();
  const [search, setSearch] = useSearchParams();
  const [level, setLevel] = useState<'case' | 'scenario'>('case');
  const basis: Basis = search.get('money') === 'real' ? 'real' : 'nominal';
  const setBasis = (b: Basis) => setSearch(b === 'real' ? { money: 'real' } : {}, { replace: true });
  const keepMoney = basis === 'real' ? '?money=real' : '';
  const asYear = (v: string | null | undefined) => (v != null && /^\d{4}$/.test(v) ? Number(v) : null);
  const selectedYear = asYear(yearParam);
  /** Back to the chart, with the year just viewed highlighted. */
  const backToChart = (cId: string, sId: string, y: number) => `${scenarioPath(cId, sId)}?${new URLSearchParams({ ...(basis === 'real' ? { money: 'real' } : {}), seen: String(y) })}`;

  const state = useLoad<ScenarioPageData>(async () => {
    if (!CaseSchema.shape.id.safeParse(caseId).success) return EMPTY;
    const caseRecord = await repo.cases.get(caseId);
    if (!caseRecord) return EMPTY;
    const [client, people, scenarios, profiles, overrides, incomes] = await Promise.all([
      repo.clients.get(caseRecord.clientId),
      repo.people.listByClient(caseRecord.clientId),
      repo.scenarios.listByCase(caseId, { includeArchived: true }),
      repo.profiles.listByCase(caseId),
      repo.overrides.listForCase(caseId),
      repo.incomes.listByCase(caseId),
    ]);
    return { caseRecord, client, people, scenarios, profiles, overrides, incomes };
  }, [repo, caseId]);

  const data = state.status === 'ready' ? state.data : EMPTY;
  const c = data.caseRecord;
  const scenario = data.scenarios.find((s) => s.id === scenarioId);
  const projected = useMemo(() => {
    if (!c || !scenario) return null;
    try {
      const p = scenarioProjection({ caseRecord: c, scenario, people: data.people, profiles: data.profiles, incomes: data.incomes, overrides: data.overrides });
      return { projection: p, rows: { nominal: chartRows(p, data.people, 'nominal'), real: chartRows(p, data.people, 'real') }, error: null };
    } catch (e) {
      return { projection: null, rows: null, error: e instanceof Error ? e.message : String(e) };
    }
  }, [c, scenario, data]);
  const crumbs = [
    { label: 'Clients', to: '/cash-flow' },
    ...(data.client ? [{ label: data.client.name, to: clientPath(data.client.id) }] : []),
    ...(c ? [{ label: c.name, to: casePath(c.id) }] : []),
    ...(view === 'year' && c && scenario
      ? [{ label: scenario.name, to: scenarioPath(c.id, scenario.id) + keepMoney }, { label: selectedYear != null ? taxYearLabel(selectedYear) : 'Year' }]
      : [{ label: scenario?.name ?? 'Scenario' }]),
  ];

  if (state.status !== 'ready') {
    return (
      <CashFlowLayout crumbs={crumbs}>
        <LoadStatus state={state} />
      </CashFlowLayout>
    );
  }

  if (!c || !scenario) {
    return (
      <CashFlowLayout crumbs={crumbs}>
        <div className={`${card} p-8 text-sm`}>
          <p className="text-[#1a1a18] font-medium mb-2">Scenario not found</p>
          <p className="text-[#8a8a84] mb-4">It may have been removed, or the link is wrong.</p>
          <Link to={c ? casePath(c.id) : '/cash-flow'} className="underline underline-offset-4">
            {c ? `Back to ${c.name}` : 'Back to clients'}
          </Link>
        </div>
      </CashFlowLayout>
    );
  }

  const living = livingPeople(data.people);

  if (view === 'year') {
    const year = projected?.projection?.years.find((y) => y.year === selectedYear);
    return (
      <CashFlowLayout crumbs={crumbs}>
        {year ? (
          <YearDrillDown
            year={year} people={living} incomes={data.incomes} householdName={data.client?.name ?? ''} scenarioName={scenario.name}
            basis={basis} onBasisChange={setBasis} firstYear={c.startTaxYear} onBack={() => navigate(backToChart(c.id, scenario.id, year.year))}
          />
        ) : (
          <div className={`${card} p-8 text-sm`}>
            <p className="text-[#1a1a18] font-medium mb-2">{projected?.error ? 'The projection couldn’t be worked out' : 'This year isn’t in the projection'}</p>
            <p className="text-[#8a8a84] mb-4">{projected?.error ?? 'The projection may have changed (for example a new age at death), or the link is wrong.'}</p>
            <Link to={scenarioPath(c.id, scenario.id) + keepMoney} className="underline underline-offset-4">Back to {scenario.name}</Link>
          </div>
        )}
      </CashFlowLayout>
    );
  }

  const expectancies = lifeExpectancies(living, data.profiles, c);
  const timeline = caseTimeline(c.startTaxYear, expectancies);
  const tabs = sortScenarios(data.scenarios.filter((s) => !s.archivedAt || s.id === scenario.id));

  async function saveAgeAtDeath(personId: string, ageAtDeath: number | null) {
    try {
      await repo.profiles.setAgeAtDeath({ caseId: c!.id, clientId: c!.clientId, personId, ageAtDeath });
    } catch (e) {
      throw toRepositoryError(e);
    }
    state.reload();
  }

  return (
    <CashFlowLayout crumbs={crumbs}>
      <div className={`${card} p-6 mb-6`}>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold text-[#1a1a18]">{c.name}</h1>
          {scenario.archivedAt && <Badge variant="outline">Archived scenario</Badge>}
        </div>
        <p className="text-sm text-[#8a8a84] mb-4">
          Valued {formatDate(c.valuationDate)} · first projected tax year {taxYearLabel(c.startTaxYear)}
        </p>
        <nav aria-label="Scenarios" className="flex flex-wrap gap-1 border-b border-black/8">
          {tabs.map((s) => {
            const current = s.id === scenario.id;
            return (
              <Link
                key={s.id}
                to={view === 'assumptions' ? assumptionsPath(c.id, s.id) : scenarioPath(c.id, s.id)}
                aria-current={current ? 'page' : undefined}
                className={`-mb-px border-b-2 px-3 py-2 text-sm ${current ? 'border-[#1a1a18] font-medium text-[#1a1a18]' : 'border-transparent text-[#8a8a84] hover:text-[#1a1a18]'}`}
              >
                {s.name}
              </Link>
            );
          })}
        </nav>
        {scenario.description && <p className="pt-3 text-sm text-[#1a1a18]">{scenario.description}</p>}
      </div>

      <nav aria-label="Views" className="mb-6 flex gap-2">
        {(['timeline', 'assumptions'] as const).map((v) => (
          <Link
            key={v}
            to={v === 'timeline' ? scenarioPath(c.id, scenario.id) : assumptionsPath(c.id, scenario.id)}
            aria-current={v === view ? 'page' : undefined}
            className={`rounded-full px-4 py-1.5 text-sm ${v === view ? 'bg-[#1a1a18] text-white' : 'bg-white border border-black/8 text-[#1a1a18] hover:bg-black/5'}`}
          >
            {v === 'timeline' ? 'Timeline' : 'Assumptions'}
          </Link>
        ))}
      </nav>

      {view === 'timeline' ? (
        <>
          {projected?.error && (
            <div role="alert" className={`${card} mb-6 p-6 text-sm`}>
              <p className="font-medium text-[#1a1a18]">The projection couldn’t be worked out</p>
              <p className="text-[#8a8a84]">{projected.error}</p>
            </div>
          )}
          {projected?.projection && projected.projection.warnings.length > 0 && (
            <section aria-label="Projection warnings" className={`${card} mb-6 p-6 text-sm`}>
              <h2 className="mb-2 font-medium text-[#1a1a18]">Left out or assumed</h2>
              <ul className="list-disc space-y-1 pl-5 text-[#4a4a46]">
                {projected.projection.warnings.map((w) => <li key={w}>{w}</li>)}
              </ul>
            </section>
          )}
          {projected?.rows && (
            <CashFlowChart
              rows={projected.rows} firstYear={c.startTaxYear} selectedYear={asYear(search.get('seen'))} basis={basis} onBasisChange={setBasis}
              onSelectYear={(y) => navigate(yearPath(c.id, scenario.id, y) + keepMoney)}
            />
          )}
          <LifeExpectancyPanel
            startTaxYear={c.startTaxYear}
            expectancies={expectancies.filter((e) => e.person.isClient)}
            onSave={saveAgeAtDeath}
          />
          <TimelineTable timeline={timeline} people={living.filter((p) => p.dateOfBirth)} />
        </>
      ) : (
        <>
          <div className={`${card} p-6 mb-6 space-y-3`}>
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Level">
              {(['case', 'scenario'] as const).map((l) => (
                <Button key={l} size="sm" variant={l === level ? 'default' : 'outline'} aria-pressed={l === level} onClick={() => setLevel(l)}>
                  {LEVEL_LABELS[l]}
                </Button>
              ))}
            </div>
            <p className="text-sm text-[#8a8a84]">
              {level === 'case'
                ? `Changes here apply to every scenario in ${c.name}, unless a scenario overrides them.`
                : `Changes here apply only in ${scenario.name}. Anything not overridden comes from the case, your adviser defaults or the shipped figures.`}
            </p>
          </div>
          <LifeExpectancyPanel
            startTaxYear={c.startTaxYear}
            expectancies={expectancies.filter((e) => e.person.isClient)}
            onSave={saveAgeAtDeath}
          />
          <SettingsPanel
            ctx={{ level, caseId: c.id, scenarioId: scenario.id }}
            overrides={data.overrides}
            firstYear={firstSettingsYear(c.startTaxYear)}
            levelText={level === 'case' ? `This case: applies to every scenario in ${c.name}.` : `This scenario: applies only in ${scenario.name}.`}
            reload={state.reload}
          />
        </>
      )}
    </CashFlowLayout>
  );
}
