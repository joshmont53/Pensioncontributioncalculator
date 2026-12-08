import { useState, type FormEvent } from 'react';
import { Section24BroughtForwardSetSchema, type CasePersonProfile, type Person, type Section24BroughtForwardSet } from '@calc/core/cashflow';
import { Field, InlineForm, Input } from '../../kit';
import { fullName } from '../clients';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { parseMoney } from '../incomes';

/** Each client's Section 24 finance costs brought forward from before the case (FAT-80): a figure each, on their profile. */
export function Section24BroughtForwardForm({ caseId, clientId, people, profiles, onSave, onDone }: {
  caseId: string;
  clientId: string;
  people: Person[];
  profiles: CasePersonProfile[];
  /** Saves one person's figure; throw to show the error and keep the form open. */
  onSave: (values: Section24BroughtForwardSet) => Promise<void>;
  onDone: () => void;
}) {
  const current = (id: string) => profiles.find((p) => p.personId === id)?.section24FinanceCostsBf ?? 0;
  const [fields, setFields] = useState<Record<string, string>>(() => Object.fromEntries(people.map((p) => [p.id, current(p.id) > 0 ? String(current(p.id)) : ''])));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const values = people.map((p) => ({ caseId, clientId, personId: p.id, section24FinanceCostsBf: parseMoney(fields[p.id]) ?? 0 }));
    const errs: Record<string, string> = {};
    for (const v of values) {
      const r = Section24BroughtForwardSetSchema.safeParse(v);
      if (!r.success) errs[v.personId] = r.error.issues[0].message;
    }
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;
    setError(null);
    setSaving(true);
    try {
      // only what changed, so nothing else on a profile is touched
      for (const v of values) if (v.section24FinanceCostsBf !== current(v.personId)) await onSave(v);
      onDone();
    } catch (err) {
      setError(toRepositoryError(err).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <InlineForm label="Finance costs brought forward" onSubmit={submit} onCancel={onDone} saving={saving} submitLabel="Save">
      <p className="text-xs text-ink-muted">
        Residential mortgage interest not yet given Section 24 relief on earlier tax returns (the “brought forward” figure), per person. Leave blank for none.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        {people.map((p) => {
          const id = `s24-bf-${p.id}`;
          return (
            <Field key={p.id} id={id} label={`${fullName(p)} (£)`} error={errors[p.id]}>
              <Input id={id} inputMode="decimal" value={fields[p.id]} onChange={(e) => setFields((f) => ({ ...f, [p.id]: e.target.value }))} {...invalid(id, errors[p.id])} />
            </Field>
          );
        })}
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </InlineForm>
  );
}
