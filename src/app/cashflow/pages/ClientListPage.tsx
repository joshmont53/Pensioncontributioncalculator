import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { ArrowDown, ArrowUp } from 'lucide-react';
import type { Client } from '@calc/core/cashflow';
import { formatDay, todayIso } from '../../format';
import {
  Badge, Button, Card, DataTable, EmptyState, InlineError, Input, Label, Switch, Td, Th, Tr,
} from '../../kit';
import { clientPath, matchesSearch } from '../clients';
import { clientRows, sortRows, type SortDir, type SortKey } from '../clientsTable';
import { CashFlowLayout, LoadStatus } from '../components/CashFlowLayout';
import { ClientFormDialog } from '../components/ClientFormDialog';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { useLoad } from '../hooks/useLoad';
import { CASE_STATUS_LABELS } from '../labels';

/** A column heading that sorts the table; aria-sort says which way. */
function SortTh({ label, k, sort, onSort, children }: { label: string; k: SortKey; sort: { key: SortKey; dir: SortDir }; onSort: (k: SortKey) => void; children?: ReactNode }) {
  const on = sort.key === k;
  return (
    <Th aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => onSort(k)} className="inline-flex items-center gap-1 [font:inherit] [color:inherit] hover:text-ink">
        {label}
        {on && (sort.dir === 'asc' ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden />)}
        {children}
      </button>
    </Th>
  );
}

/** /cash-flow: the adviser's clients (households) as a table (FAT-152). */
export default function ClientListPage() {
  const repo = useRepository();
  const navigate = useNavigate();
  const [includeArchived, setIncludeArchived] = useState(false);
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: 'household', dir: 'asc' });

  // A few requests in all, however many clients (not one set per client).
  const state = useLoad(async () => {
    const [clients, people, cases, scenarios, opens] = await Promise.all([
      repo.clients.list({ includeArchived }),
      repo.people.listAll(),
      repo.cases.listAll(),
      repo.scenarios.listAll(),
      repo.clientOpens.list(),
    ]);
    return { clients, rows: clientRows({ clients, people, cases, scenarios, opens }, todayIso()) };
  }, [repo, includeArchived]);
  const clients = state.status === 'ready' ? state.data.clients : [];
  const shown = useMemo(
    () => (state.status === 'ready' ? sortRows(state.data.rows.filter((r) => matchesSearch(r.client, search)), sort.key, sort.dir) : []),
    [state, search, sort],
  );
  // A new column starts in its natural order: A–Z, or most recent first.
  const onSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'lastOpened' ? 'desc' : 'asc' }));

  async function restore(c: Client) {
    setActionError(null);
    try {
      await repo.clients.restore(c.id);
      state.reload();
    } catch (e) {
      setActionError(toRepositoryError(e).message);
    }
  }

  const active = clients.filter((c) => !c.archivedAt).length;
  return (
    <CashFlowLayout wide>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-semibold tracking-[-0.02em] text-ink">Clients</h1>
          {state.status === 'ready' && <p className="mt-1 text-sm text-ink-muted">{active === 1 ? '1 household' : `${active} households`}</p>}
        </div>
        <Button onClick={() => setCreating(true)}>New client</Button>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-6">
        <Input
          type="search"
          aria-label="Search clients"
          placeholder="Filter by name or reference"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-sm"
        />
        <div className="flex items-center gap-2">
          <Switch id="show-archived" checked={includeArchived} onCheckedChange={setIncludeArchived} />
          <Label htmlFor="show-archived" className="text-sm font-normal text-ink-muted">Show archived</Label>
        </div>
      </div>

      {actionError && <InlineError className="mb-4">{actionError}</InlineError>}

      <LoadStatus state={state} />

      {state.status === 'ready' && clients.length === 0 && (
        <EmptyState title="No clients yet" action={<Button onClick={() => setCreating(true)}>Create your first client</Button>}>
          Create a client (household) to start a cash flow.
        </EmptyState>
      )}

      {state.status === 'ready' && clients.length > 0 && shown.length === 0 && (
        <Card className="p-6 text-sm text-ink-muted">No clients match “{search.trim()}”.</Card>
      )}

      {shown.length > 0 && (
        <DataTable aria-label="Clients" className="min-w-[960px]">
          <thead>
            <tr>
              <SortTh label="Household" k="household" sort={sort} onSort={onSort} />
              <Th>Reference</Th>
              <Th>People</Th>
              <SortTh label="Current case" k="case" sort={sort} onSort={onSort} />
              <Th>Base scenario</Th>
              <SortTh label="Last opened" k="lastOpened" sort={sort} onSort={onSort} />
              <Th className="text-right"><span className="sr-only">Actions</span></Th>
            </tr>
          </thead>
          <tbody>
            {shown.map(({ client: c, people, currentCase, baseScenario, otherScenarios, lastOpenedAt }) => (
              // The row opens the client; the name is the link for keyboards and screen readers.
              <Tr
                key={c.id}
                onClick={() => navigate(clientPath(c.id))}
                className={c.archivedAt ? 'cursor-pointer [&>td]:text-ink-muted hover:bg-surface-muted' : 'cursor-pointer hover:bg-surface-muted'}
              >
                <Td className="font-medium text-ink">
                  <Link to={clientPath(c.id)} onClick={(e) => e.stopPropagation()} className="hover:underline underline-offset-4">
                    {c.name}
                  </Link>
                  {c.archivedAt && <Badge tone="outline" className="ml-2">Archived</Badge>}
                </Td>
                <Td>{c.adviserReference ?? '—'}</Td>
                <Td className="tabular-nums">{people || '—'}</Td>
                <Td>
                  {currentCase ? (
                    <span className="inline-flex items-center gap-2">
                      {currentCase.name}
                      <Badge tone={currentCase.status === 'active' ? 'brand' : 'outline'}>{CASE_STATUS_LABELS[currentCase.status]}</Badge>
                    </span>
                  ) : <span className="text-ink-muted">No case yet</span>}
                </Td>
                <Td>
                  {baseScenario ?? '—'}
                  {otherScenarios > 0 && <span className="text-ink-muted"> +{otherScenarios} more</span>}
                </Td>
                <Td className="text-ink-muted">{formatDay(lastOpenedAt)}</Td>
                <Td className="py-2 text-right">
                  {c.archivedAt && (
                    <Button
                      variant="secondary" size="sm" aria-label={`Restore ${c.name}`}
                      onClick={(e) => { e.stopPropagation(); void restore(c); }}
                    >
                      Restore
                    </Button>
                  )}
                </Td>
              </Tr>
            ))}
          </tbody>
        </DataTable>
      )}

      <ClientFormDialog
        open={creating}
        onOpenChange={setCreating}
        onSave={async (values) => {
          const created = await repo.clients.create(values);
          navigate(clientPath(created.id));
        }}
      />
    </CashFlowLayout>
  );
}
