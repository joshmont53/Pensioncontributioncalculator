import { useState, type FormEvent } from 'react';
import { AnnuitySaveSchema, DB_INDEXATION_TYPES, type Annuity, type AnnuitySave, type DbIndexation, type Person } from '@calc/core/cashflow';
import { ChoiceField, PanelSection } from '../../kit';
import { PanelInput, type BoxKind } from './panelFields';
import { toRepositoryError } from '../data/errors';
import { fieldErrors } from '../formHelpers';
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

/** The board's short names (FactPensions). */
const INCREASE_SHORT: Record<DbIndexation, string> = { cpi: 'CPI', rpi: 'RPI', fixed: 'Fixed', none: 'None' };
/** The joint-life pill for "no one": a single-life annuity. */
const SINGLE = '';

interface Props {
  /** The record panel's Save submits this form. */
  formId: string;
  caseId: string;
  clientId: string;
  valuationDate: string;
  /** Clients who can be chosen as the annuitant. */
  people: Person[];
  /** Who it can be paid on to: the living household, plus whoever the record names. */
  household: Person[];
  record?: Annuity;
  onSave: (values: AnnuitySave) => Promise<void>;
  onDone: () => void;
  /** Names the form. */
  label: string;
}

/**
 * Add or edit an annuity already being paid, in the Pensions record panel (FAT-65; as the FactPensions board from
 * FAT-187). Same rules as the annuities table.
 */
export function AnnuityForm({ formId, caseId, clientId, valuationDate, people, household, record, onSave, onDone, label }: Props) {
  const [fields, setFields] = useState<Fields>(() => fromRecord(record, record?.personId ?? (people.length === 1 ? people[0].id : ''), valuationDate));
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof Fields>(k: K, v: Fields[K]) => setFields((f) => ({ ...f, [k]: v }));
  const input = (id: string, k: keyof Fields & ErrorKey, lab: string, kind: BoxKind, opts: { optional?: boolean; hint?: string } = {}) => (
    <PanelInput id={id} label={lab} kind={kind} value={fields[k] as string} onChange={(v) => set(k, v as never)} error={errors[k]} {...opts} />
  );

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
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

  const whose = record ? people.filter((p) => p.id === record.personId) : people;
  const others = household.filter((p) => p.id !== fields.personId);
  const type = fields.increaseType;
  return (
    <form id={formId} aria-label={label} noValidate onSubmit={submit}>
      <PanelSection title="The annuity">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <ChoiceField id="an-person" label="Who receives it" options={whose.map((p) => ({ value: p.id, label: p.firstName }))} value={fields.personId || null} onChange={(v) => set('personId', v)} error={errors.personId} />
          </div>
          {input('an-provider', 'provider', 'Provider', 'text')}
          {input('an-amount', 'annualAmount', 'Amount a year', 'money', { hint: 'Before tax.' })}
          {input('an-as-at', 'amountAsAt', 'As at', 'date')}
        </div>
      </PanelSection>

      <PanelSection title="Increases and term">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <ChoiceField id="an-increase" label="Increases" options={DB_INDEXATION_TYPES.map((t) => ({ value: t, label: INCREASE_SHORT[t] }))} value={type} onChange={(v) => set('increaseType', v)} />
          </div>
          {type === 'fixed' && input('an-rate', 'increaseRate', 'Rate', 'pct')}
          {(type === 'cpi' || type === 'rpi') && input('an-cap', 'increaseCap', 'Capped at', 'pct', { optional: true })}
          {input('an-end', 'endDate', 'Ends on', 'date', { optional: true, hint: 'Blank: for life' })}
          {input('an-guarantee', 'guaranteeYears', 'Guarantee period (years)', 'num', { optional: true, hint: 'Used from Phase 8.' })}
        </div>
      </PanelSection>

      <PanelSection title="Joint life">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <ChoiceField
              id="an-joint" label="Joint life: paid on to" error={errors.jointLifePersonId} hint="Used from Phase 8."
              options={[{ value: SINGLE, label: 'No one' }, ...others.map((p) => ({ value: p.id, label: p.firstName }))]}
              value={fields.jointLifePersonId} onChange={(v) => set('jointLifePersonId', v)}
            />
          </div>
          {fields.jointLifePersonId && input('an-joint-rate', 'jointLifeRate', 'At', 'pct')}
        </div>
      </PanelSection>

      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
    </form>
  );
}
