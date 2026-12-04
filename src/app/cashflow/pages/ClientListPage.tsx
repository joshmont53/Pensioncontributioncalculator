import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { Client } from '@calc/core/cashflow';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Switch } from '../../components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { CashFlowLayout, LoadStatus } from '../components/CashFlowLayout';
import { ClientFormDialog } from '../components/ClientFormDialog';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { clientPath, matchesSearch } from '../clients';
import { formatDate } from '../format';
import { useLoad } from '../hooks/useLoad';
import { card } from '../styles';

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
            <Label htmlFor="show-archived" className="text-sm text-[#8a8a84]">
              Show archived
            </Label>
          </div>
          <Button onClick={() => setCreating(true)}>New client</Button>
        </div>
      </div>

      {actionError && (
        <p role="alert" className="text-sm text-red-700 mb-4">
          {actionError}
        </p>
      )}

      <LoadStatus state={state} />

      {state.status === 'ready' && clients.length === 0 && (
        <div className={`${card} p-10 text-center`}>
          <p className="text-[#1a1a18] font-medium mb-1">No clients yet</p>
          <p className="text-sm text-[#8a8a84] mb-4">Create a client (household) to start a cash flow.</p>
          <Button onClick={() => setCreating(true)}>Create your first client</Button>
        </div>
      )}

      {state.status === 'ready' && clients.length > 0 && shown.length === 0 && (
        <p className={`${card} p-6 text-sm text-[#8a8a84]`}>No clients match “{search.trim()}”.</p>
      )}

      {shown.length > 0 && (
        <div className={`${card} overflow-hidden`}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6">Name</TableHead>
                <TableHead>Reference</TableHead>
                <TableHead>Last updated</TableHead>
                <TableHead className="pr-6 text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((c) => (
                <TableRow key={c.id} className={c.archivedAt ? 'text-[#8a8a84]' : undefined}>
                  <TableCell className="pl-6 font-medium">
                    <Link to={clientPath(c.id)} className="hover:underline underline-offset-4">
                      {c.name}
                    </Link>
                    {c.archivedAt && (
                      <Badge variant="outline" className="ml-2">
                        Archived
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell>{c.adviserReference ?? '—'}</TableCell>
                  <TableCell>{formatDate(c.updatedAt)}</TableCell>
                  <TableCell className="pr-6 text-right">
                    {c.archivedAt && (
                      <Button variant="outline" size="sm" onClick={() => restore(c)} aria-label={`Restore ${c.name}`}>
                        Restore
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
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
