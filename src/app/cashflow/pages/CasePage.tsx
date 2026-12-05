import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { CaseSchema, taxYearLabel, type Case, type Client, type IncomeWithDetails, type Person, type Scenario } from '@calc/core/cashflow';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { casePath } from '../cases';
import { clientPath } from '../clients';
import { CaseFormDialog, type CaseFormMode } from '../components/CaseFormDialog';
import { CashFlowLayout, LoadStatus } from '../components/CashFlowLayout';
import { ConfirmDialog } from '../components/form';
import { IncomesSection } from '../components/IncomesSection';
import { ScenariosSection } from '../components/ScenariosSection';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { formatDate } from '../format';
import { useLoad } from '../hooks/useLoad';
import { CASE_STATUS_LABELS } from '../labels';
import { card } from '../styles';

interface CasePageData {
  caseRecord: Case | null;
  client: Client | null;
  scenarios: Scenario[];
  source: Case | null;
  /** The household, archived included. */
  people: Person[];
  incomes: IncomeWithDetails[];
}

const EMPTY: CasePageData = { caseRecord: null, client: null, scenarios: [], source: null, people: [], incomes: [] };

/** /cash-flow/cases/:caseId: one case with its scenarios and facts (income). Each scenario opens its timeline (ScenarioPage). */
export default function CasePage() {
  const { caseId = '' } = useParams();
  const repo = useRepository();
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<CaseFormMode | null>(null);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const state = useLoad<CasePageData>(async () => {
    if (!CaseSchema.shape.id.safeParse(caseId).success) return EMPTY;
    const caseRecord = await repo.cases.get(caseId);
    if (!caseRecord) return EMPTY;
    const [client, scenarios, source, people, incomes] = await Promise.all([
      repo.clients.get(caseRecord.clientId),
      repo.scenarios.listByCase(caseId, { includeArchived: true }),
      caseRecord.clonedFromCaseId ? repo.cases.get(caseRecord.clonedFromCaseId) : Promise.resolve(null),
      repo.people.listByClient(caseRecord.clientId, { includeArchived: true }),
      repo.incomes.listByCase(caseId),
    ]);
    return { caseRecord, client, scenarios, source, people, incomes };
  }, [repo, caseId]);

  const data = state.status === 'ready' ? state.data : EMPTY;
  const c = data.caseRecord;
  const crumbs = [
    { label: 'Clients', to: '/cash-flow' },
    ...(data.client ? [{ label: data.client.name, to: clientPath(data.client.id) }] : []),
    { label: c?.name ?? 'Case' },
  ];

  async function act(fn: () => Promise<unknown>, after: () => void = state.reload) {
    setActionError(null);
    try {
      await fn();
      after();
    } catch (e) {
      setActionError(toRepositoryError(e).message);
    }
  }

  if (state.status !== 'ready') {
    return (
      <CashFlowLayout crumbs={crumbs}>
        <LoadStatus state={state} />
      </CashFlowLayout>
    );
  }

  if (!c) {
    return (
      <CashFlowLayout crumbs={crumbs}>
        <div className={`${card} p-8 text-sm`}>
          <p className="text-[#1a1a18] font-medium mb-2">Case not found</p>
          <p className="text-[#8a8a84] mb-4">It may have been removed, or the link is wrong.</p>
          <Link to="/cash-flow" className="underline underline-offset-4">
            Back to clients
          </Link>
        </div>
      </CashFlowLayout>
    );
  }

  return (
    <CashFlowLayout crumbs={crumbs}>
      {c.archivedAt && (
        <div role="status" className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          This case was archived on {formatDate(c.archivedAt)}. Restore it to show it on the client page again.
        </div>
      )}

      <div className={`${card} p-6 mb-6`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold text-[#1a1a18]">{c.name}</h1>
              <Badge variant="outline">{CASE_STATUS_LABELS[c.status]}</Badge>
            </div>
            <p className="text-sm text-[#8a8a84]">
              Valued {formatDate(c.valuationDate)} · first projected tax year {taxYearLabel(c.startTaxYear)}
            </p>
            {data.source && (
              <p className="text-sm text-[#8a8a84]">
                Cloned from{' '}
                <Link to={casePath(data.source.id)} className="underline underline-offset-4 text-[#1a1a18]">
                  {data.source.name}
                </Link>
              </p>
            )}
            {c.notes && <p className="text-sm text-[#1a1a18] pt-2 whitespace-pre-line">{c.notes}</p>}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setDialog('edit')}>
              Edit
            </Button>
            <Button variant="outline" size="sm" onClick={() => setDialog('clone')}>
              Clone
            </Button>
            {c.archivedAt ? (
              <Button variant="outline" size="sm" onClick={() => act(() => repo.cases.restore(c.id))}>
                Restore
              </Button>
            ) : (
              <Button variant="outline" size="sm" onClick={() => setConfirmArchive(true)}>
                Archive
              </Button>
            )}
          </div>
        </div>
        {actionError && (
          <p role="alert" className="text-sm text-red-700 mt-4">
            {actionError}
          </p>
        )}
      </div>

      <ScenariosSection caseId={c.id} scenarios={data.scenarios} reload={state.reload} />

      <p className="text-sm text-[#8a8a84] mb-6">Open a scenario to see its timeline and life expectancy.</p>

      <IncomesSection
        caseId={c.id}
        clientId={c.clientId}
        caseStartTaxYear={c.startTaxYear}
        people={data.people}
        incomes={data.incomes}
        reload={state.reload}
      />

      <CaseFormDialog
        open={dialog !== null}
        onOpenChange={(o) => !o && setDialog(null)}
        mode={dialog ?? 'edit'}
        caseRecord={c}
        onSave={async (v) => {
          if (dialog === 'clone') {
            const copy = await repo.cases.clone(c.id, { name: v.name, valuationDate: v.valuationDate, startTaxYear: v.startTaxYear });
            navigate(casePath(copy.id));
          } else {
            await repo.cases.update(c.id, v);
            state.reload();
          }
        }}
      />

      <ConfirmDialog
        open={confirmArchive}
        onOpenChange={setConfirmArchive}
        title={`Archive ${c.name}?`}
        description="The case is hidden from the client page. Nothing is deleted, and you can restore it with “Show archived”."
        confirmLabel="Archive case"
        onConfirm={() => act(() => repo.cases.archive(c.id), () => navigate(clientPath(c.clientId)))}
      />
    </CashFlowLayout>
  );
}
