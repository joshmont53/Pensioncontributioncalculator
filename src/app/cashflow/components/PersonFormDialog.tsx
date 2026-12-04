import { useEffect, useState, type FormEvent } from 'react';
import {
  clientLimitIssue, PersonCreateSchema, SEXES, TAX_RESIDENCIES,
  type Person, type PersonCreate, type Sex, type TaxResidency,
} from '@calc/core/cashflow';
import { Button } from '../../components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Switch } from '../../components/ui/switch';
import { Textarea } from '../../components/ui/textarea';
import { toRepositoryError } from '../data/errors';
import { fieldErrors, invalid } from '../formHelpers';
import { SEX_LABELS, TAX_RESIDENCY_LABELS, TAX_RESIDENCY_NOTES } from '../labels';
import { Field, NativeSelect } from './form';

type Fields = {
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  sex: Sex | '';
  taxResidency: TaxResidency;
  isClient: boolean;
  dateOfDeath: string;
  notes: string;
};
type Errors = Partial<Record<keyof Fields, string>>;

const fromPerson = (p?: Person): Fields => ({
  firstName: p?.firstName ?? '',
  lastName: p?.lastName ?? '',
  dateOfBirth: p?.dateOfBirth ?? '',
  sex: p?.sex ?? '',
  taxResidency: p?.taxResidency ?? 'ruk',
  isClient: p?.isClient ?? false,
  dateOfDeath: p?.dateOfDeath ?? '',
  notes: p?.notes ?? '',
});

/** Form values → the shape the schemas expect (blank → null). */
const toValues = (f: Fields) => ({
  firstName: f.firstName,
  lastName: f.lastName,
  dateOfBirth: f.dateOfBirth || null,
  sex: f.sex || null,
  taxResidency: f.taxResidency,
  isClient: f.isClient,
  dateOfDeath: f.dateOfDeath || null,
  notes: f.notes,
});

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  clientId: string;
  /** Everyone in the household (for the two-client limit). */
  people: Person[];
  /** Present when editing. */
  person?: Person;
  /** Saves; throw to show the error and keep the dialog open. */
  onSave: (values: PersonCreate) => Promise<void>;
}

/** Add or edit a person. Same rules as the database: a client needs DOB and sex; at most two clients. */
export function PersonFormDialog({ open, onOpenChange, clientId, people, person, onSave }: Props) {
  const [fields, setFields] = useState<Fields>(fromPerson(person));
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setFields(fromPerson(person));
      setErrors({});
      setError(null);
    }
  }, [open, person]);

  const set = <K extends keyof Fields>(k: K, v: Fields[K]) => setFields((f) => ({ ...f, [k]: v }));
  const text = (k: keyof Fields) => (e: { target: { value: string } }) => set(k, e.target.value as never);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const values = { clientId, ...toValues(fields) };
    const parsed = PersonCreateSchema.safeParse(values);
    const errs: Errors = parsed.success ? {} : fieldErrors<keyof Fields>(parsed.error.issues);
    const limit = clientLimitIssue({ id: person?.id, isClient: fields.isClient, archivedAt: person?.archivedAt ?? null }, people);
    if (limit) errs.isClient ??= limit;
    setErrors(errs);
    if (!parsed.success || Object.keys(errs).length > 0) return;

    setError(null);
    setSaving(true);
    try {
      await onSave(values);
      onOpenChange(false);
    } catch (err) {
      setError(toRepositoryError(err).message);
    } finally {
      setSaving(false);
    }
  }

  const required = fields.isClient ? '' : ' (optional)';
  const residencyNote = TAX_RESIDENCY_NOTES[fields.taxResidency];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
        <form onSubmit={submit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{person ? `Edit ${person.firstName}` : 'Add person'}</DialogTitle>
            <DialogDescription>Clients, children, beneficiaries and other contacts in this household.</DialogDescription>
          </DialogHeader>

          <div className="flex items-start gap-3 rounded-lg border border-black/8 p-3">
            <Switch id="person-is-client" checked={fields.isClient} onCheckedChange={(v) => set('isClient', v)} {...invalid('person-is-client', errors.isClient)} />
            <div className="space-y-1">
              <Label htmlFor="person-is-client">Client (modelled in the cash flow)</Label>
              <p className="text-xs text-[#8a8a84]">Up to two per household. Clients need a date of birth and sex.</p>
              {errors.isClient && (
                <p id="person-is-client-error" className="text-sm text-red-700">
                  {errors.isClient}
                </p>
              )}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="person-first-name" label="First name" error={errors.firstName}>
              <Input id="person-first-name" value={fields.firstName} onChange={text('firstName')} autoFocus {...invalid('person-first-name', errors.firstName)} />
            </Field>
            <Field id="person-last-name" label="Last name (optional)">
              <Input id="person-last-name" value={fields.lastName} onChange={text('lastName')} />
            </Field>
            <Field id="person-dob" label={`Date of birth${required}`} error={errors.dateOfBirth}>
              <Input id="person-dob" type="date" value={fields.dateOfBirth} onChange={text('dateOfBirth')} {...invalid('person-dob', errors.dateOfBirth)} />
            </Field>
            <Field id="person-sex" label={`Sex${required}`} error={errors.sex} hint="Used for life expectancy and State Pension age.">
              <NativeSelect id="person-sex" value={fields.sex} onChange={text('sex')} {...invalid('person-sex', errors.sex)}>
                <option value="">Not recorded</option>
                {SEXES.map((s) => (
                  <option key={s} value={s}>
                    {SEX_LABELS[s]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>

          <Field id="person-tax-residency" label="Income tax residency" error={errors.taxResidency} hint={residencyNote}>
            <NativeSelect id="person-tax-residency" value={fields.taxResidency} onChange={text('taxResidency')}>
              {TAX_RESIDENCIES.map((r) => (
                <option key={r} value={r}>
                  {TAX_RESIDENCY_LABELS[r]}
                </option>
              ))}
            </NativeSelect>
          </Field>

          <Field id="person-dod" label="Date of death (if deceased)" error={errors.dateOfDeath} hint="Record a late spouse here; their unused nil-rate band can pass to the survivor.">
            <Input id="person-dod" type="date" value={fields.dateOfDeath} onChange={text('dateOfDeath')} {...invalid('person-dod', errors.dateOfDeath)} />
          </Field>

          <Field id="person-notes" label="Notes (optional)">
            <Textarea id="person-notes" value={fields.notes} onChange={text('notes')} rows={2} />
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
              {saving ? 'Saving…' : person ? 'Save changes' : 'Add person'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
