import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { Client, Person } from '@calc/core/cashflow';
import { ConfirmDialog, InlineError, Menu, MenuItem, MenuNote } from '../../kit';
import { peopleText } from '../clientsTable';
import { ClientFormDialog } from '../components/ClientFormDialog';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { todayIso } from '../../format';
import { MoreIcon } from './icons';

/** The household at the top of the sidebar: name, clients' ages, reference, and its actions. */
export function HouseholdHeader({ client, people, reload }: { client: Client; people: Person[]; reload: () => void }) {
  const repo = useRepository();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ages = peopleText(people, todayIso());

  async function act(fn: () => Promise<unknown>, after: () => void = reload) {
    setError(null);
    try {
      await fn();
      after();
    } catch (e) {
      setError(toRepositoryError(e).message);
    }
  }

  return (
    <div>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-base font-semibold text-ink">{client.name}</p>
          {ages && <p className="mt-0.5 text-sm text-ink-muted tabular-nums">{ages.replace(/, /g, ' · ')}</p>}
          {client.adviserReference && <p className="mt-0.5 text-xs text-ink-muted">Ref: {client.adviserReference}</p>}
        </div>
        <Menu label="Household actions" align="start" width={260} trigger={<MoreIcon />}
          triggerClassName="flex size-8 flex-none items-center justify-center rounded-lg text-ink-2 hover:bg-surface-muted">
          {client.notes && <MenuNote><span className="whitespace-pre-line text-ink-2">{client.notes}</span></MenuNote>}
          <MenuItem onSelect={() => setEditing(true)}>Edit household</MenuItem>
          {client.archivedAt
            ? <MenuItem onSelect={() => act(() => repo.clients.restore(client.id))}>Restore household</MenuItem>
            : <MenuItem onSelect={() => setArchiving(true)}>Archive household</MenuItem>}
        </Menu>
      </div>
      {error && <InlineError className="mt-2">{error}</InlineError>}

      <ClientFormDialog
        open={editing}
        onOpenChange={setEditing}
        client={client}
        onSave={async (values) => {
          await repo.clients.update(client.id, values);
          reload();
        }}
      />
      <ConfirmDialog
        open={archiving}
        onOpenChange={setArchiving}
        title={`Archive ${client.name}?`}
        description="The client is hidden from the client list. Nothing is deleted, and you can restore it at any time with “Show archived”."
        confirmLabel="Archive client"
        onConfirm={() => act(() => repo.clients.archive(client.id), () => navigate('/cash-flow'))}
      />
    </div>
  );
}
