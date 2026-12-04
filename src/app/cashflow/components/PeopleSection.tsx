import { useState } from 'react';
import { ageOn, householdRoles, type Person, type Relationship } from '@calc/core/cashflow';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Label } from '../../components/ui/label';
import { Switch } from '../../components/ui/switch';
import { fullName } from '../clients';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { formatDate, todayIso } from '../format';
import { ROLE_LABELS, SEX_LABELS, TAX_RESIDENCY_LABELS } from '../labels';
import { ConfirmDialog } from './form';
import { PersonFormDialog } from './PersonFormDialog';
import { Section } from './Section';

interface Props {
  clientId: string;
  /** Everyone, archived included. */
  people: Person[];
  relationships: Relationship[];
  reload: () => void;
}

export function PeopleSection({ clientId, people, relationships, reload }: Props) {
  const repo = useRepository();
  const [actionError, setActionError] = useState<string | null>(null);
  /** Runs an action; on success reloads the page data, on failure shows why. */
  const act = async (fn: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await fn();
      reload();
    } catch (e) {
      setActionError(toRepositoryError(e).message);
    }
  };
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<Person | 'new' | null>(null);
  const [archiving, setArchiving] = useState<Person | null>(null);
  const today = todayIso();

  const active = people.filter((p) => !p.archivedAt);
  const archivedCount = people.length - active.length;
  const shown = showArchived ? people : active;

  return (
    <>
      <Section
        title="People"
        error={actionError}
        isEmpty={shown.length === 0}
        empty="No people added yet. Add the clients first, then children and anyone else involved."
        actions={
          <>
            {archivedCount > 0 && (
              <div className="flex items-center gap-2">
                <Switch id="show-archived-people" checked={showArchived} onCheckedChange={setShowArchived} />
                <Label htmlFor="show-archived-people" className="text-sm text-[#8a8a84]">
                  Show archived ({archivedCount})
                </Label>
              </div>
            )}
            <Button size="sm" onClick={() => setEditing('new')}>
              Add person
            </Button>
          </>
        }
      >
        <ul className="grid gap-3 px-6 pb-4 sm:grid-cols-2">
          {shown.map((p) => {
            const name = fullName(p);
            const roles = householdRoles(p, people, relationships, today);
            const alive = !p.dateOfDeath || p.dateOfDeath > today;
            return (
              <li key={p.id} aria-label={name} className={`rounded-xl border border-black/8 p-4 text-sm ${p.archivedAt ? 'opacity-60' : ''}`}>
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  <span className="font-medium text-[#1a1a18]">{name}</span>
                  {roles.map((r) => (
                    <Badge key={r} variant={r === 'client' ? 'default' : 'secondary'}>
                      {ROLE_LABELS[r]}
                    </Badge>
                  ))}
                  {p.archivedAt && <Badge variant="outline">Archived</Badge>}
                </div>
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[#8a8a84]">
                  <dt>Born</dt>
                  <dd className="text-[#1a1a18]">
                    {p.dateOfBirth ? `${formatDate(p.dateOfBirth)}${alive ? ` (age ${ageOn(p.dateOfBirth, today)})` : ''}` : 'Not recorded'}
                  </dd>
                  {p.dateOfDeath && (
                    <>
                      <dt>Died</dt>
                      <dd className="text-[#1a1a18]">{formatDate(p.dateOfDeath)}</dd>
                    </>
                  )}
                  <dt>Sex</dt>
                  <dd className="text-[#1a1a18]">{p.sex ? SEX_LABELS[p.sex] : 'Not recorded'}</dd>
                  <dt>Tax</dt>
                  <dd className="text-[#1a1a18]">{TAX_RESIDENCY_LABELS[p.taxResidency]}</dd>
                </dl>
                {p.notes && <p className="mt-2 text-[#1a1a18] whitespace-pre-line">{p.notes}</p>}
                <div className="mt-3 flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => setEditing(p)} aria-label={`Edit ${name}`}>
                    Edit
                  </Button>
                  {p.archivedAt ? (
                    <Button variant="outline" size="sm" onClick={() => act(() => repo.people.restore(p.id))} aria-label={`Restore ${name}`}>
                      Restore
                    </Button>
                  ) : (
                    <Button variant="outline" size="sm" onClick={() => setArchiving(p)} aria-label={`Archive ${name}`}>
                      Archive
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </Section>

      <PersonFormDialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        clientId={clientId}
        people={people}
        person={editing === 'new' || editing === null ? undefined : editing}
        onSave={async (values) => {
          if (editing === 'new' || editing === null) await repo.people.create(values);
          else {
            const { clientId: _clientId, ...patch } = values;
            await repo.people.update(editing.id, patch);
          }
          reload();
        }}
      />

      <ConfirmDialog
        open={archiving !== null}
        onOpenChange={(o) => !o && setArchiving(null)}
        title={`Archive ${archiving ? fullName(archiving) : ''}?`}
        description="They are hidden from the household, and their relationships are kept. Nothing is deleted; use “Show archived” to restore them."
        confirmLabel="Archive person"
        onConfirm={() => archiving && act(() => repo.people.archive(archiving.id))}
      />
    </>
  );
}
