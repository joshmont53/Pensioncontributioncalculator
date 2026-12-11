import { useState } from 'react';
import type { Person, Relationship } from '@calc/core/cashflow';
import { Badge, Button, ConfirmDialog } from '../../kit';
import { fullName } from '../clients';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { formatPeriod } from '../../format';
import { relationshipSentence } from '../labels';
import { RelationshipFormDialog } from './RelationshipFormDialog';
import { Section } from './Section';

interface Props {
  clientId: string;
  /** Everyone, archived included (for names). */
  people: Person[];
  relationships: Relationship[];
  reload: () => void;
  /** On a person's panel (FAT-186): only the relationships they're in. */
  personId?: string;
}

export function RelationshipsSection({ clientId, people, relationships: all, reload, personId }: Props) {
  const relationships = personId ? all.filter((r) => r.personId === personId || r.relatedPersonId === personId) : all;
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
  const [editing, setEditing] = useState<Relationship | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Relationship | null>(null);

  const byId = new Map(people.map((p) => [p.id, p]));
  const label = (id: string) => {
    const p = byId.get(id);
    if (!p) return 'Unknown person';
    return p.archivedAt ? `${fullName(p)} (archived)` : fullName(p);
  };
  const sentence = (r: Relationship) => relationshipSentence(label(r.personId), r.relationshipType, label(r.relatedPersonId));
  const canAdd = people.filter((p) => !p.archivedAt).length >= 2;

  return (
    <>
      <Section
        title="Relationships"
        error={actionError}
        isEmpty={relationships.length === 0}
        empty={canAdd ? 'No relationships recorded yet.' : 'Add at least two people to record how they are related.'}
        actions={
          <Button size="sm" onClick={() => setEditing('new')} disabled={!canAdd}>
            Add relationship
          </Button>
        }
      >
        <ul className="divide-y divide-line-soft">
          {relationships.map((r) => {
            const s = sentence(r);
            return (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-6 py-3 text-sm">
                <div>
                  <p className="text-ink">
                    {s}
                    {r.endDate && (
                      <Badge tone="outline" className="ml-2">
                        Ended
                      </Badge>
                    )}
                  </p>
                  <p className="text-ink-muted">
                    {formatPeriod(r.startDate, r.endDate)}
                    {r.notes ? ` · ${r.notes}` : ''}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" onClick={() => setEditing(r)} aria-label={`Edit: ${s}`}>
                    Edit
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => setDeleting(r)} aria-label={`Delete: ${s}`}>
                    Delete
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      </Section>

      <RelationshipFormDialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        clientId={clientId}
        people={people}
        relationships={all}
        relationship={editing === 'new' || editing === null ? undefined : editing}
        onSave={async (values) => {
          if (editing === 'new' || editing === null) await repo.relationships.create(values);
          else {
            const { relationshipType, startDate, endDate, notes } = values;
            await repo.relationships.update(editing.id, { relationshipType, startDate, endDate, notes });
          }
          reload();
        }}
      />

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this relationship?"
        description={deleting ? `${sentence(deleting)}. This can't be undone, but you can add it again.` : ''}
        confirmLabel="Delete relationship"
        onConfirm={() => deleting && act(() => repo.relationships.delete(deleting.id))}
      />
    </>
  );
}
