import { useEffect, useState, type FormEvent } from 'react';
import {
  RELATIONSHIP_TYPES, RelationshipCreateSchema, relationshipIssues,
  type Person, type Relationship, type RelationshipCreate, type RelationshipType,
} from '@calc/core/cashflow';
import { Button } from '../../components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Textarea } from '../../components/ui/textarea';
import { fullName } from '../clients';
import { toRepositoryError } from '../data/errors';
import { fieldErrors, invalid } from '../formHelpers';
import { RELATIONSHIP_LABELS, relationshipSentence } from '../labels';
import { Field, NativeSelect } from './form';

type Fields = {
  personId: string;
  relationshipType: RelationshipType | '';
  relatedPersonId: string;
  startDate: string;
  endDate: string;
  notes: string;
};
type Errors = Partial<Record<keyof Fields, string>>;

const fromRelationship = (r?: Relationship): Fields => ({
  personId: r?.personId ?? '',
  relationshipType: r?.relationshipType ?? '',
  relatedPersonId: r?.relatedPersonId ?? '',
  startDate: r?.startDate ?? '',
  endDate: r?.endDate ?? '',
  notes: r?.notes ?? '',
});

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  clientId: string;
  /** Everyone in the household, archived included (for names). */
  people: Person[];
  relationships: Relationship[];
  /** Present when editing: the people can't change, only the type, dates and notes. */
  relationship?: Relationship;
  onSave: (values: RelationshipCreate) => Promise<void>;
}

/** "[Person] is the [type] of [person]", with the same rules as the database. */
export function RelationshipFormDialog({ open, onOpenChange, clientId, people, relationships, relationship, onSave }: Props) {
  const [fields, setFields] = useState<Fields>(fromRelationship(relationship));
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setFields(fromRelationship(relationship));
      setErrors({});
      setError(null);
    }
  }, [open, relationship]);

  const names = new Map(people.map((p) => [p.id, fullName(p)]));
  const nameOf = (id: string) => names.get(id) ?? 'This person';
  // New relationships are between current (not archived) people.
  const choices = people.filter((p) => !p.archivedAt || p.id === relationship?.personId || p.id === relationship?.relatedPersonId);
  const text = (k: keyof Fields) => (e: { target: { value: string } }) => setFields((f) => ({ ...f, [k]: e.target.value }));

  const preview =
    fields.personId && fields.relationshipType && fields.relatedPersonId
      ? relationshipSentence(nameOf(fields.personId), fields.relationshipType, nameOf(fields.relatedPersonId))
      : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const values = {
      clientId,
      personId: fields.personId,
      relatedPersonId: fields.relatedPersonId,
      relationshipType: fields.relationshipType,
      startDate: fields.startDate || null,
      endDate: fields.endDate || null,
      notes: fields.notes,
    };
    const parsed = RelationshipCreateSchema.safeParse(values);
    if (!parsed.success) {
      const errs = fieldErrors<keyof Fields>(parsed.error.issues);
      // The id format message isn't useful in a dropdown.
      if (!fields.personId) errs.personId = 'Choose a person';
      if (!fields.relatedPersonId) errs.relatedPersonId = 'Choose a person';
      setErrors(errs);
      return;
    }
    const issues = relationshipIssues({ ...parsed.data, id: relationship?.id }, relationships, nameOf);
    if (issues.length > 0) {
      setErrors(fieldErrors<keyof Fields>(issues.map((i) => ({ path: [i.path], message: i.message }))));
      return;
    }

    setErrors({});
    setError(null);
    setSaving(true);
    try {
      await onSave(parsed.data);
      onOpenChange(false);
    } catch (err) {
      setError(toRepositoryError(err).message);
    } finally {
      setSaving(false);
    }
  }

  const personSelect = (k: 'personId' | 'relatedPersonId', id: string, label: string) => (
    <Field id={id} label={label} error={errors[k]}>
      <NativeSelect id={id} value={fields[k]} onChange={text(k)} disabled={Boolean(relationship)} {...invalid(id, errors[k])}>
        <option value="">Choose…</option>
        {choices.map((p) => (
          <option key={p.id} value={p.id}>
            {fullName(p)}
          </option>
        ))}
      </NativeSelect>
    </Field>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
        <form onSubmit={submit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{relationship ? 'Edit relationship' : 'Add relationship'}</DialogTitle>
            <DialogDescription>
              {relationship
                ? 'To change who is involved, delete this relationship and add a new one.'
                : 'Read it as a sentence: [person] is the [relationship] of [person].'}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-3">
            {personSelect('personId', 'rel-person', 'Person')}
            <Field id="rel-type" label="is the" error={errors.relationshipType}>
              <NativeSelect id="rel-type" value={fields.relationshipType} onChange={text('relationshipType')} {...invalid('rel-type', errors.relationshipType)}>
                <option value="">Choose…</option>
                {RELATIONSHIP_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {RELATIONSHIP_LABELS[t]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            {personSelect('relatedPersonId', 'rel-related', 'of')}
          </div>

          <p aria-live="polite" className="rounded-lg bg-[#faf9f6] px-3 py-2 text-sm text-[#1a1a18] min-h-9">
            {preview ?? <span className="text-[#8a8a84]">Choose both people and the relationship.</span>}
          </p>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="rel-start" label="Start date (optional)" error={errors.startDate} hint="e.g. date of marriage">
              <Input id="rel-start" type="date" value={fields.startDate} onChange={text('startDate')} />
            </Field>
            <Field id="rel-end" label="End date (optional)" error={errors.endDate} hint="e.g. divorce or separation">
              <Input id="rel-end" type="date" value={fields.endDate} onChange={text('endDate')} {...invalid('rel-end', errors.endDate)} />
            </Field>
          </div>

          <Field id="rel-notes" label="Notes (optional)">
            <Textarea id="rel-notes" value={fields.notes} onChange={text('notes')} rows={2} />
          </Field>

          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving…' : relationship ? 'Save changes' : 'Add relationship'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
