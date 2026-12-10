import { useState, type FormEvent } from 'react';
import {
  CapitalLossesBroughtForwardSetSchema, Section24BroughtForwardSetSchema,
  type CapitalLossesBroughtForwardSet, type CasePersonProfile, type Person, type Section24BroughtForwardSet,
} from '@calc/core/cashflow';
import { Field, InlineForm, Input } from '../../kit';
import { fullName } from '../clients';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { parseMoney } from '../incomes';

/** The figures carried forward from before the case, a figure per client on their profile. */
const KINDS = {
  // Section 24 finance costs not yet relieved (FAT-80)
  section24: {
    field: 'section24FinanceCostsBf', schema: Section24BroughtForwardSetSchema, idPrefix: 's24-bf', title: 'Finance costs brought forward',
    text: 'Residential mortgage interest not yet given Section 24 relief on earlier tax returns (the “brought forward” figure), per person. Leave blank for none.',
  },
  // allowable capital losses not yet used (FAT-91)
  capitalLosses: {
    field: 'capitalLossesBf', schema: CapitalLossesBroughtForwardSetSchema, idPrefix: 'cgt-bf', title: 'Capital losses brought forward',
    text: 'Allowable capital losses from earlier tax returns not yet set against gains, per person. They come off later gains, down to the annual exempt amount. Leave blank for none.',
  },
} as const;

type Kind = keyof typeof KINDS;
type Values<K extends Kind> = K extends 'section24' ? Section24BroughtForwardSet : CapitalLossesBroughtForwardSet;

/** Each client's figure brought forward from before the case: Section 24 finance costs, or capital losses. */
export function BroughtForwardForm<K extends Kind>({ kind, caseId, clientId, people, profiles, onSave, onDone }: {
  kind: K;
  caseId: string;
  clientId: string;
  people: Person[];
  profiles: CasePersonProfile[];
  /** Saves one person's figure; throw to show the error and keep the form open. */
  onSave: (values: Values<K>) => Promise<void>;
  onDone: () => void;
}) {
  const k = KINDS[kind];
  const current = (id: string) => profiles.find((p) => p.personId === id)?.[k.field] ?? 0;
  const [fields, setFields] = useState<Record<string, string>>(() => Object.fromEntries(people.map((p) => [p.id, current(p.id) > 0 ? String(current(p.id)) : ''])));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const values = people.map((p) => ({ caseId, clientId, personId: p.id, [k.field]: parseMoney(fields[p.id]) ?? 0 }) as Values<K> & { personId: string });
    const errs: Record<string, string> = {};
    for (const v of values) {
      const r = k.schema.safeParse(v);
      if (!r.success) errs[v.personId] = r.error.issues[0].message;
    }
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;
    setError(null);
    setSaving(true);
    try {
      // only what changed, so nothing else on a profile is touched
      for (const v of values) if ((v as Record<string, unknown>)[k.field] !== current(v.personId)) await onSave(v);
      onDone();
    } catch (err) {
      setError(toRepositoryError(err).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <InlineForm label={k.title} onSubmit={submit} onCancel={onDone} saving={saving} submitLabel="Save">
      <p className="text-xs text-ink-muted">{k.text}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {people.map((p) => {
          const id = `${k.idPrefix}-${p.id}`;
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
