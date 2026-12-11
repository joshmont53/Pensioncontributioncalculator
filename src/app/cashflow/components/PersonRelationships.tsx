import { useState, type FormEvent } from 'react';
import {
  RELATIONSHIP_TYPES, RelationshipCreateSchema, relationshipIssues,
  type Person, type Relationship, type RelationshipType,
} from '@calc/core/cashflow';
import { Badge, Button, ConfirmDialog, Field, Input, NativeSelect, SubCard } from '../../kit';
import { fullName } from '../clients';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';
import { fieldErrors, invalid } from '../formHelpers';
import { formatPeriod } from '../../format';
import { RELATIONSHIP_LABELS, relationshipFromSide, relationshipSentence } from '../labels';

type Fields = { relationshipType: RelationshipType | ''; otherId: string; startDate: string; endDate: string; notes: string };
type Errors = Partial<Record<'relationshipType' | 'relatedPersonId' | 'personId' | 'startDate' | 'endDate', string>>;

interface Props {
  clientId: string;
  /** Whose panel this is. */
  person: Person;
  /** Everyone, archived included (for names). */
  people: Person[];
  /** Every relationship in the household (for the checks); this person's are listed. */
  relationships: Relationship[];
  reload: () => void;
}

/**
 * A person's relationships, on their panel (FAT-186, board FactPeople): each as seen from them ("Spouse of Bob Smith,
 * since 5 May 2001"), with Edit; "Add relationship" opens the form in place. Same rules as the database: one current
 * partner each, one parent/child link per pair, no duplicates.
 */
export function PersonRelationships({ clientId, person, people, relationships, reload }: Props) {
  const repo = useRepository();
  const [editing, setEditing] = useState<Relationship | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Relationship | null>(null);
  const [fields, setFields] = useState<Fields>({ relationshipType: '', otherId: '', startDate: '', endDate: '', notes: '' });
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const byId = new Map(people.map((p) => [p.id, p]));
  const label = (id: string) => {
    const p = byId.get(id);
    if (!p) return 'Unknown person';
    return p.archivedAt ? `${fullName(p)} (archived)` : fullName(p);
  };
  const mine = relationships.filter((r) => r.personId === person.id || r.relatedPersonId === person.id);
  const canAdd = people.filter((p) => !p.archivedAt).length >= 2;
  const sentence = (r: Relationship) => relationshipSentence(label(r.personId), r.relationshipType, label(r.relatedPersonId));
  const text = (k: keyof Fields) => (ev: { target: { value: string } }) => setFields((f) => ({ ...f, [k]: ev.target.value }));

  function open(r: Relationship | 'new') {
    setEditing(r);
    setErrors({});
    setError(null);
    setFields(r === 'new'
      ? { relationshipType: '', otherId: '', startDate: '', endDate: '', notes: '' }
      : { relationshipType: r.relationshipType, otherId: r.personId === person.id ? r.relatedPersonId : r.personId, startDate: r.startDate ?? '', endDate: r.endDate ?? '', notes: r.notes ?? '' });
  }

  // read as a sentence from the side it's stored on: a new one is this person's
  const existing = editing && editing !== 'new' ? editing : null;
  const subjectId = existing ? existing.personId : person.id;
  const objectId = existing ? existing.relatedPersonId : fields.otherId;
  const subjectName = existing && existing.personId !== person.id ? (byId.get(existing.personId)?.firstName ?? 'They') : person.firstName;
  const choices = people.filter((p) => p.id !== person.id && (!p.archivedAt || p.id === fields.otherId));

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (saving) return;
    const values = {
      clientId, personId: subjectId, relatedPersonId: objectId, relationshipType: fields.relationshipType,
      startDate: fields.startDate || null, endDate: fields.endDate || null, notes: fields.notes,
    };
    const parsed = RelationshipCreateSchema.safeParse(values);
    if (!parsed.success) {
      const errs = fieldErrors<keyof Errors>(parsed.error.issues);
      if (!objectId) errs.relatedPersonId = 'Choose a person';
      delete errs.personId;
      setErrors(errs);
      return;
    }
    const issues = relationshipIssues({ ...parsed.data, id: existing?.id }, relationships, (id) => byId.get(id) ? fullName(byId.get(id)!) : 'This person');
    if (issues.length > 0) {
      setErrors(fieldErrors<keyof Errors>(issues.map((i) => ({ path: [i.path === 'personId' ? 'relatedPersonId' : i.path], message: i.message }))));
      return;
    }
    setErrors({});
    setError(null);
    setSaving(true);
    try {
      if (!existing) await repo.relationships.create(parsed.data);
      else {
        const { relationshipType, startDate, endDate, notes } = parsed.data;
        await repo.relationships.update(existing.id, { relationshipType, startDate, endDate, notes });
      }
      setEditing(null);
      reload();
    } catch (err) {
      setError(toRepositoryError(err).message);
    } finally {
      setSaving(false);
    }
  }

  async function remove(r: Relationship) {
    setError(null);
    try {
      await repo.relationships.delete(r.id);
      setEditing(null);
      reload();
    } catch (err) {
      setError(toRepositoryError(err).message);
    }
  }

  return (
    <SubCard
      title="Relationships" addLabel="Add relationship" adding={editing === 'new'} addDisabled={!canAdd}
      onAdd={() => (editing === 'new' ? setEditing(null) : open('new'))}
      items={mine.map((r) => {
        const period = r.startDate || r.endDate ? formatPeriod(r.startDate, r.endDate) : null;
        return {
          key: r.id,
          editLabel: `Edit: ${sentence(r)}`,
          onEdit: () => open(r),
          text: (
            <>
              {relationshipFromSide(r, person.id, label)}
              {period && `, ${period}`}
              {r.notes && <span className="text-ink-muted"> · {r.notes}</span>}
              {r.endDate && <Badge tone="outline" className="ml-2">Ended</Badge>}
            </>
          ),
        };
      })}
      empty={canAdd ? 'None yet.' : 'Add at least two people to record how they are related.'}
      form={editing ? (
        <form aria-label={existing ? 'Edit relationship' : 'Add relationship'} noValidate onSubmit={submit}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="rel-type" label={`${subjectName} is the`} error={errors.relationshipType}>
              <NativeSelect id="rel-type" value={fields.relationshipType} onChange={text('relationshipType')} {...invalid('rel-type', errors.relationshipType)}>
                <option value="">Choose…</option>
                {RELATIONSHIP_TYPES.map((t) => <option key={t} value={t}>{RELATIONSHIP_LABELS[t]}</option>)}
              </NativeSelect>
            </Field>
            <Field id="rel-of" label="of" error={errors.relatedPersonId}>
              {existing ? (
                <Input id="rel-of" value={label(existing.relatedPersonId)} disabled readOnly />
              ) : (
                <NativeSelect id="rel-of" value={fields.otherId} onChange={text('otherId')} {...invalid('rel-of', errors.relatedPersonId)}>
                  <option value="">Choose…</option>
                  {choices.map((p) => <option key={p.id} value={p.id}>{fullName(p)}</option>)}
                </NativeSelect>
              )}
            </Field>
            <Field id="rel-start" label="Start date" optional error={errors.startDate}>
              <Input id="rel-start" type="date" value={fields.startDate} onChange={text('startDate')} />
            </Field>
            <Field id="rel-end" label="End date" optional error={errors.endDate}>
              <Input id="rel-end" type="date" value={fields.endDate} onChange={text('endDate')} {...invalid('rel-end', errors.endDate)} />
            </Field>
            <div className="sm:col-span-2">
              <Field id="rel-notes" label="Notes" optional>
                <Input id="rel-notes" value={fields.notes} onChange={text('notes')} />
              </Field>
            </div>
          </div>
          {existing && <p className="mt-2 text-xs text-ink-muted">To change who is involved, delete this relationship and add a new one.</p>}
          {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
            <Button type="button" size="sm" variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
            {existing && (
              <Button type="button" size="sm" variant="secondary" className="ml-auto border-danger-line text-danger" onClick={() => setDeleting(existing)} aria-label={`Delete: ${sentence(existing)}`}>
                Delete
              </Button>
            )}
          </div>
        </form>
      ) : undefined}
    >
      {error && !editing && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this relationship?"
        description={deleting ? `${sentence(deleting)}. This can't be undone, but you can add it again.` : ''}
        confirmLabel="Delete relationship"
        onConfirm={() => deleting && remove(deleting)}
      />
    </SubCard>
  );
}
