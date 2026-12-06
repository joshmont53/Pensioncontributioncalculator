import { useState, type FormEvent, type ReactNode } from 'react';
import { AnnuitySaveSchema, DB_INDEXATION_TYPES, type Annuity, type AnnuitySave, type DbIndexation, type Person } from '@calc/core/cashflow';
import { Field, InlineForm, Input, NativeSelect } from '../../kit';
import { fullName } from '../clients';
import { toRepositoryError } from '../data/errors';
import { INDEXATION_LABELS } from '../dbPensions';
import { fieldErrors, invalid } from '../formHelpers';
import { parseMoney, parsePercent, percentInput } from '../incomes';

type Fields = {
  personId: string;
  provider: string;
  annualAmount: string;
  amountAsAt: string;
  increaseType: DbIndexation;
  increaseRate: string;
  increaseCap: string;
  endDate: string;
  guaranteeYears: string;
  jointLifePersonId: string;
  jointLifeRate: string;
};
type ErrorKey = keyof AnnuitySave;
type Errors = Partial<Record<ErrorKey, string>>;

/** Level is the most common annuity, so it's the default here. */
const INCREASE_LABELS: Record<DbIndexation, string> = { ...INDEXATION_LABELS, none: 'None (level)' };

const num = (n: number | null | undefined) => (n == null ? '' : String(n));
const whole = (t: string) => (t.trim() === '' ? null : /^\d+$/.test(t.trim()) ? Number(t) : Number.NaN);

function fromRecord(a: Annuity | undefined, personId: string, valuationDate: string): Fields {
  return {
    personId,
    provider: a?.provider ?? '',
    annualAmount: num(a?.annualAmount),
    amountAsAt: a?.amountAsAt ?? valuationDate,
    increaseType: a?.increaseType ?? 'none',
    increaseRate: percentInput(a?.increaseRate ?? null),
    increaseCap: percentInput(a?.increaseCap ?? null),
    endDate: a?.endDate ?? '',
    guaranteeYears: num(a?.guaranteeYears),
    jointLifePersonId: a?.jointLifePersonId ?? '',
    jointLifeRate: percentInput(a?.jointLifeRate ?? null),
  };
}

/** Form values → what is saved. A rate or cap that doesn't go with the increase type is cleared, as is a joint-life % with no one named. */
function toSave(f: Fields, caseId: string, clientId: string): AnnuitySave {
  const joint = f.jointLifePersonId || null;
  return {
    caseId, clientId, personId: f.personId,
    provider: f.provider,
    annualAmount: parseMoney(f.annualAmount) as number,
    amountAsAt: f.amountAsAt,
    increaseType: f.increaseType,
    increaseRate: f.increaseType === 'fixed' ? parsePercent(f.increaseRate) ?? null : null,
    increaseCap: f.increaseType === 'cpi' || f.increaseType === 'rpi' ? parsePercent(f.increaseCap) ?? null : null,
    endDate: f.endDate || null,
    guaranteeYears: whole(f.guaranteeYears),
    jointLifePersonId: joint,
    jointLifeRate: joint ? parsePercent(f.jointLifeRate) ?? null : null,
  };
}

interface Props {
  caseId: string;
  clientId: string;
  valuationDate: string;
  /** Clients who can be chosen as the annuitant. */
  people: Person[];
  /** Everyone in the household who could get a joint-life pension (living, not archived). */
  household: Person[];
  record?: Annuity;
  onSave: (values: AnnuitySave) => Promise<void>;
  onDone: () => void;
  label: string;
  extra?: ReactNode;
}

/** Add or edit an annuity already being paid, in place in the Pensions section (FAT-65). Same rules as the annuities table. */
export function AnnuityForm({ caseId, clientId, valuationDate, people, household, record, onSave, onDone, label, extra }: Props) {
  const [fields, setFields] = useState<Fields>(() => fromRecord(record, record?.personId ?? (people.length === 1 ? people[0].id : ''), valuationDate));
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof Fields>(k: K, v: Fields[K]) => setFields((f) => ({ ...f, [k]: v }));
  const text = (k: keyof Fields) => (e: { target: { value: string } }) => set(k, e.target.value as never);
  const box = (id: string, k: keyof Fields & ErrorKey, lab: string, hint?: string, type?: string, inputMode: 'decimal' | 'numeric' = 'decimal') => (
    <Field id={id} label={lab} error={errors[k]} hint={hint}>
      <Input id={id} type={type} inputMode={type ? undefined : inputMode} value={fields[k] as string} onChange={text(k)} {...invalid(id, errors[k])} />
    </Field>
  );

  async function submit(e: FormEvent) {
    e.preventDefault();
    const values = toSave(fields, caseId, clientId);
    const parsed = AnnuitySaveSchema.safeParse(values);
    const errs = parsed.success ? {} : fieldErrors<ErrorKey>(parsed.error.issues);
    if (!fields.personId) errs.personId = 'Choose who receives it';
    setErrors(errs);
    if (!parsed.success || !fields.personId) return;
    setError(null);
    setSaving(true);
    try {
      await onSave(values);
      onDone();
    } catch (err) {
      setError(toRepositoryError(err).message);
    } finally {
      setSaving(false);
    }
  }

  const others = household.filter((p) => p.id !== fields.personId);
  const type = fields.increaseType;
  return (
    <InlineForm label={label} onSubmit={submit} onCancel={onDone} saving={saving} submitLabel={record ? 'Save changes' : 'Add annuity'} extra={extra}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="an-person" label="Who receives it" error={errors.personId}>
          <NativeSelect id="an-person" value={fields.personId} onChange={text('personId')} disabled={Boolean(record)} {...invalid('an-person', errors.personId)}>
            <option value="">Choose…</option>
            {people.map((p) => <option key={p.id} value={p.id}>{fullName(p)}</option>)}
          </NativeSelect>
        </Field>
        {box('an-provider', 'provider', 'Provider', undefined, 'text')}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {box('an-amount', 'annualAmount', 'Amount being paid (£ a year)', 'Before tax.')}
        {box('an-as-at', 'amountAsAt', 'As at', undefined, 'date')}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="an-increase" label="Increases" hint="Each tax year after the amount’s date.">
          <NativeSelect id="an-increase" value={type} onChange={(e) => set('increaseType', e.target.value as DbIndexation)}>
            {DB_INDEXATION_TYPES.map((t) => <option key={t} value={t}>{INCREASE_LABELS[t]}</option>)}
          </NativeSelect>
        </Field>
        {type === 'fixed' && box('an-rate', 'increaseRate', 'Rate a year (%)')}
        {(type === 'cpi' || type === 'rpi') && box('an-cap', 'increaseCap', 'Capped at (% a year, optional)', 'For example RPI capped at 5%.')}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {box('an-end', 'endDate', 'End date (fixed-term only)', 'Leave blank for a lifetime annuity.', 'date')}
        {box('an-guarantee', 'guaranteeYears', 'Guarantee period (years, optional)', 'Used from Phase 8.', undefined, 'numeric')}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="an-joint" label="Joint life: paid on to" error={errors.jointLifePersonId} hint="Used from Phase 8.">
          <NativeSelect id="an-joint" value={fields.jointLifePersonId} onChange={text('jointLifePersonId')} {...invalid('an-joint', errors.jointLifePersonId)}>
            <option value="">No one (single life)</option>
            {others.map((p) => <option key={p.id} value={p.id}>{fullName(p)}</option>)}
          </NativeSelect>
        </Field>
        {fields.jointLifePersonId && box('an-joint-rate', 'jointLifeRate', 'Share paid on (%)')}
      </div>

      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </InlineForm>
  );
}
