import { Link, useParams } from 'react-router';
import { CaseSchema, taxYearLabel, type Case, type CasePersonProfile, type Client, type Person, type Scenario } from '@calc/core/cashflow';
import { Badge } from '../../components/ui/badge';
import { casePath } from '../cases';
import { clientPath } from '../clients';
import { CashFlowLayout, LoadStatus } from '../components/CashFlowLayout';
import { LifeExpectancyPanel } from '../components/LifeExpectancyPanel';
import { TimelineTable } from '../components/TimelineTable';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { formatDate } from '../format';
import { useLoad } from '../hooks/useLoad';
import { caseTimeline, lifeExpectancies, livingPeople } from '../lifeExpectancy';
import { scenarioPath, sortScenarios } from '../scenarios';
import { card } from '../styles';

interface ScenarioPageData {
  caseRecord: Case | null;
  client: Client | null;
  people: Person[];
  scenarios: Scenario[];
  profiles: CasePersonProfile[];
}

const EMPTY: ScenarioPageData = { caseRecord: null, client: null, people: [], scenarios: [], profiles: [] };

/** /cash-flow/cases/:caseId/scenarios/:scenarioId: the cash flow for one scenario (FAT-48: the year axis). */
export default function ScenarioPage() {
  const { caseId = '', scenarioId = '' } = useParams();
  const repo = useRepository();

  const state = useLoad<ScenarioPageData>(async () => {
    if (!CaseSchema.shape.id.safeParse(caseId).success) return EMPTY;
    const caseRecord = await repo.cases.get(caseId);
    if (!caseRecord) return EMPTY;
    const [client, people, scenarios, profiles] = await Promise.all([
      repo.clients.get(caseRecord.clientId),
      repo.people.listByClient(caseRecord.clientId),
      repo.scenarios.listByCase(caseId, { includeArchived: true }),
      repo.profiles.listByCase(caseId),
    ]);
    return { caseRecord, client, people, scenarios, profiles };
  }, [repo, caseId]);

  const data = state.status === 'ready' ? state.data : EMPTY;
  const c = data.caseRecord;
  const scenario = data.scenarios.find((s) => s.id === scenarioId);
  const crumbs = [
    { label: 'Clients', to: '/cash-flow' },
    ...(data.client ? [{ label: data.client.name, to: clientPath(data.client.id) }] : []),
    ...(c ? [{ label: c.name, to: casePath(c.id) }] : []),
    { label: scenario?.name ?? 'Scenario' },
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
                to={scenarioPath(c.id, s.id)}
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

      <LifeExpectancyPanel
        startTaxYear={c.startTaxYear}
        expectancies={expectancies.filter((e) => e.person.isClient)}
        onSave={saveAgeAtDeath}
      />

      <TimelineTable timeline={timeline} people={living.filter((p) => p.dateOfBirth)} />
    </CashFlowLayout>
  );
}
