import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ClientSchema, type Case, type Client, type Person, type Relationship } from '@calc/core/cashflow';
import { Button, cardClass, ConfirmDialog, Notice } from '../../kit';
import { CashFlowLayout, LoadStatus } from '../components/CashFlowLayout';
import { ClientFormDialog } from '../components/ClientFormDialog';
import { PeopleSection } from '../components/PeopleSection';
import { RelationshipsSection } from '../components/RelationshipsSection';
import { CasesSection } from '../components/CasesSection';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { formatDate } from '../../format';
import { useLoad } from '../hooks/useLoad';
import { useMarkClientOpened } from '../hooks/useMarkClientOpened';

interface ClientPageData {
  client: Client | null;
  people: Person[];
  relationships: Relationship[];
  cases: Case[];
}

const EMPTY: ClientPageData = { client: null, people: [], relationships: [], cases: [] };

/** /cash-flow/clients/:clientId: one household with its people, relationships and cases. */
export default function ClientPage() {
  const { clientId = '' } = useParams();
  const repo = useRepository();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const state = useLoad<ClientPageData>(async () => {
    // A malformed id can't match a client; don't send it to the database.
    if (!ClientSchema.shape.id.safeParse(clientId).success) return EMPTY;
    const client = await repo.clients.get(clientId);
    if (!client) return EMPTY;
    const [people, relationships, cases] = await Promise.all([
      repo.people.listByClient(clientId, { includeArchived: true }),
      repo.relationships.listByClient(clientId),
      repo.cases.listByClient(clientId, { includeArchived: true }),
    ]);
    return { client, people, relationships, cases };
  }, [repo, clientId]);

  const client = state.status === 'ready' ? state.data.client : null;
  useMarkClientOpened(client?.id);
  const crumbs = [{ label: 'Clients', to: '/cash-flow' }, { label: client?.name ?? 'Client' }];

  async function act(fn: () => Promise<unknown>, after?: () => void) {
    setActionError(null);
    try {
      await fn();
      after ? after() : state.reload();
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

  if (!client) {
    return (
      <CashFlowLayout crumbs={crumbs}>
        <div className={`${cardClass} p-8 text-sm`}>
          <p className="text-ink font-medium mb-2">Client not found</p>
          <p className="text-ink-muted mb-4">It may have been removed, or the link is wrong.</p>
          <Link to="/cash-flow" className="underline underline-offset-4">
            Back to clients
          </Link>
        </div>
      </CashFlowLayout>
    );
  }

  const { people, relationships, cases } = state.data;

  return (
    <CashFlowLayout crumbs={crumbs}>
      {client.archivedAt && (
        <Notice role="status" className="mb-4">
          This client was archived on {formatDate(client.archivedAt)}. Restore it to show it in the client list again.
        </Notice>
      )}

      <div className={`${cardClass} p-6 mb-6`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold text-ink">{client.name}</h1>
            {client.adviserReference && <p className="text-sm text-ink-muted mt-1">Ref: {client.adviserReference}</p>}
            {client.notes && <p className="text-sm text-ink mt-3 whitespace-pre-line">{client.notes}</p>}
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
              Edit
            </Button>
            {client.archivedAt ? (
              <Button variant="secondary" size="sm" onClick={() => act(() => repo.clients.restore(client.id))}>
                Restore
              </Button>
            ) : (
              <Button variant="secondary" size="sm" onClick={() => setConfirmArchive(true)}>
                Archive
              </Button>
            )}
          </div>
        </div>
        {actionError && (
          <p role="alert" className="text-sm text-danger mt-4">
            {actionError}
          </p>
        )}
      </div>

      <PeopleSection clientId={client.id} people={people} relationships={relationships} reload={state.reload} />

      <RelationshipsSection clientId={client.id} people={people} relationships={relationships} reload={state.reload} />

      <CasesSection clientId={client.id} cases={cases} reload={state.reload} />

      <ClientFormDialog
        open={editing}
        onOpenChange={setEditing}
        client={client}
        onSave={async (values) => {
          await repo.clients.update(client.id, values);
          state.reload();
        }}
      />

      <ConfirmDialog
        open={confirmArchive}
        onOpenChange={setConfirmArchive}
        title={`Archive ${client.name}?`}
        description="The client is hidden from the client list. Nothing is deleted, and you can restore it at any time with “Show archived”."
        confirmLabel="Archive client"
        onConfirm={() => act(() => repo.clients.archive(client.id), () => navigate('/cash-flow'))}
      />
    </CashFlowLayout>
  );
}
