import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { Client } from '@calc/core/cashflow';
import { Badge, Button, Card, DataTable, EmptyState, InlineError, Input, Label, Switch, Td, Th, Tr } from '../../kit';
import { CashFlowLayout, LoadStatus } from '../components/CashFlowLayout';
import { ClientFormDialog } from '../components/ClientFormDialog';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { clientPath, matchesSearch } from '../clients';
import { formatDate } from '../../format';
import { useLoad } from '../hooks/useLoad';

/** /cash-flow: the adviser's clients (households). */
export default function ClientListPage() {
  const repo = useRepository();
  const navigate = useNavigate();
  const [includeArchived, setIncludeArchived] = useState(false);
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const state = useLoad(() => repo.clients.list({ includeArchived }), [repo, includeArchived]);
  const clients = state.status === 'ready' ? state.data : [];
  const shown = useMemo(() => clients.filter((c) => matchesSearch(c, search)), [clients, search]);

  async function restore(c: Client) {
    setActionError(null);
    try {
      await repo.clients.restore(c.id);
      state.reload();
    } catch (e) {
      setActionError(toRepositoryError(e).message);
    }
  }

  return (
    <CashFlowLayout crumbs={[{ label: 'Clients' }]}>
      <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
        <Input
          type="search"
          aria-label="Search clients"
          placeholder="Search by name or reference"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-xs bg-white"
        />
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-2">
            <Switch id="show-archived" checked={includeArchived} onCheckedChange={setIncludeArchived} />
            <Label htmlFor="show-archived" className="text-sm text-ink-muted">
              Show archived
            </Label>
          </div>
          <Button onClick={() => setCreating(true)}>New client</Button>
        </div>
      </div>

      {actionError && (
        <InlineError className="mb-4">{actionError}</InlineError>
      )}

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
        <DataTable>
          <thead>
            <tr>
              <Th className="pl-6">Name</Th>
              <Th>Reference</Th>
              <Th>Last updated</Th>
              <Th className="pr-6 text-right">
                <span className="sr-only">Actions</span>
              </Th>
            </tr>
          </thead>
          <tbody>
            {shown.map((c) => (
              <Tr key={c.id} className={c.archivedAt ? '[&>td]:text-ink-muted' : 'hover:bg-surface-muted'}>
                <Td className="pl-6 font-medium text-ink">
                  <Link to={clientPath(c.id)} className="hover:underline underline-offset-4">
                    {c.name}
                  </Link>
                  {c.archivedAt && (
                    <Badge tone="outline" className="ml-2">
                      Archived
                    </Badge>
                  )}
                </Td>
                <Td>{c.adviserReference ?? '—'}</Td>
                <Td>{formatDate(c.updatedAt)}</Td>
                <Td className="py-2 pr-6 text-right">
                  {c.archivedAt && (
                    <Button variant="secondary" size="sm" onClick={() => restore(c)} aria-label={`Restore ${c.name}`}>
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
