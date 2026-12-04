import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ClientSchema, taxYearLabel, type Case, type Client, type Person, type Relationship } from '@calc/core/cashflow';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '../../components/ui/alert-dialog';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { CashFlowLayout, LoadStatus } from '../components/CashFlowLayout';
import { ClientFormDialog } from '../components/ClientFormDialog';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { fullName } from '../clients';
import { formatDate, humanise } from '../format';
import { useLoad } from '../hooks/useLoad';
import { card } from '../styles';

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
      repo.people.listByClient(clientId),
      repo.relationships.listByClient(clientId),
      repo.cases.listByClient(clientId),
    ]);
    return { client, people, relationships, cases };
  }, [repo, clientId]);

  const client = state.status === 'ready' ? state.data.client : null;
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
        <div className={`${card} p-8 text-sm`}>
          <p className="text-[#1a1a18] font-medium mb-2">Client not found</p>
          <p className="text-[#8a8a84] mb-4">It may have been removed, or the link is wrong.</p>
          <Link to="/cash-flow" className="underline underline-offset-4">
            Back to clients
          </Link>
        </div>
      </CashFlowLayout>
    );
  }

  const { people, relationships, cases } = state.data;
  const names = new Map(people.map((p) => [p.id, fullName(p)]));

  return (
    <CashFlowLayout crumbs={crumbs}>
      {client.archivedAt && (
        <div role="status" className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          This client was archived on {formatDate(client.archivedAt)}. Restore it to show it in the client list again.
        </div>
      )}

      <div className={`${card} p-6 mb-6`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold text-[#1a1a18]">{client.name}</h1>
            {client.adviserReference && <p className="text-sm text-[#8a8a84] mt-1">Ref: {client.adviserReference}</p>}
            {client.notes && <p className="text-sm text-[#1a1a18] mt-3 whitespace-pre-line">{client.notes}</p>}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
              Edit
            </Button>
            {client.archivedAt ? (
              <Button variant="outline" size="sm" onClick={() => act(() => repo.clients.restore(client.id))}>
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

      <Section title="People" empty="No people added yet." count={people.length}>
        <ul className="divide-y divide-black/5">
          {people.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-6 py-3 text-sm">
              <span className="font-medium text-[#1a1a18]">{fullName(p)}</span>
              {p.isClient && <Badge variant="secondary">Client</Badge>}
              <span className="text-[#8a8a84]">Born {formatDate(p.dateOfBirth)}</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Relationships" empty="No relationships recorded yet." count={relationships.length}>
        <ul className="divide-y divide-black/5">
          {relationships.map((r) => (
            <li key={r.id} className="px-6 py-3 text-sm text-[#1a1a18]">
              {names.get(r.personId) ?? 'Unknown'} is the {humanise(r.relationshipType)} of{' '}
              {names.get(r.relatedPersonId) ?? 'Unknown'}
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Cases" empty="No cases yet." count={cases.length}>
        <ul className="divide-y divide-black/5">
          {cases.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-6 py-3 text-sm">
              <span className="font-medium text-[#1a1a18]">{c.name}</span>
              <span className="text-[#8a8a84]">
                Valued {formatDate(c.valuationDate)} · from {taxYearLabel(c.startTaxYear)}
              </span>
              <Badge variant="outline">{humanise(c.status)}</Badge>
            </li>
          ))}
        </ul>
      </Section>

      <ClientFormDialog
        open={editing}
        onOpenChange={setEditing}
        client={client}
        onSave={async (values) => {
          await repo.clients.update(client.id, values);
          state.reload();
        }}
      />

      <AlertDialog open={confirmArchive} onOpenChange={setConfirmArchive}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archive {client.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              The client is hidden from the client list. Nothing is deleted, and you can restore it at any time with
              “Show archived”.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => act(() => repo.clients.archive(client.id), () => navigate('/cash-flow'))}>
              Archive client
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </CashFlowLayout>
  );
}

function Section({ title, empty, count, children }: { title: string; empty: string; count: number; children: ReactNode }) {
  return (
    <section aria-labelledby={`section-${title}`} className={`${card} mb-6 overflow-hidden`}>
      <h2 id={`section-${title}`} className="px-6 pt-5 pb-3 text-base font-semibold text-[#1a1a18]">
        {title}
      </h2>
      {count === 0 ? <p className="px-6 pb-5 text-sm text-[#8a8a84]">{empty}</p> : <div className="pb-2">{children}</div>}
    </section>
  );
}
