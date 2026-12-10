import { useState, type FormEvent, type ReactNode } from 'react';
import { DC_PENSION_TYPES, DcPensionSaveSchema, type DcPension, type DcPensionSave, type DcPensionType, type Person } from '@calc/core/cashflow';
import { Field, InlineForm, Input, Label, NativeSelect, Switch } from '../../kit';
import { fullName } from '../clients';
import { DC_PENSION_TYPE_LABELS } from '../dcPensions';
import { toRepositoryError } from '../data/errors';
import { fieldErrors, invalid } from '../formHelpers';
import { parseMoney, parsePercent, percentInput } from '../incomes';
import { ScenarioPlanSwitch, type ScenarioPlanTarget } from './ScenarioPlanSwitch';

type Fields = {
  personId: string;
  provider: string;
  pensionType: DcPensionType;
  fundValue: string;
  valueAsAt: string;
  crystallisedValue: string;
  growthRate: string;
  annualCharge: string;
  tfcRate: string;
  protectedPensionAge: string;
  /** A new plan in the open scenario (FAT-172): no value of its own, its money comes from transfers. */
  scenarioPlan: boolean;
  /** A guaranteed annuity rate (FAT-173): lost on a transfer, so the projection warns. */
  hasGuaranteedAnnuityRate: boolean;
};
type ErrorKey = keyof DcPensionSave;
type Errors = Partial<Record<ErrorKey, string>>;

const num = (n: number | null | undefined) => (n == null ? '' : String(n));
const whole = (t: string) => (t.trim() === '' ? null : /^\d+$/.test(t.trim()) ? Number(t) : Number.NaN);

function fromRecord(p: DcPension | undefined, personId: string, valuationDate: string): Fields {
  return {
    personId,
    provider: p?.provider ?? '',
    pensionType: p?.pensionType ?? 'personal',
    fundValue: num(p?.fundValue),
    valueAsAt: p?.valueAsAt ?? valuationDate,
    crystallisedValue: p && p.crystallisedValue > 0 ? String(p.crystallisedValue) : '',
    growthRate: percentInput(p?.growthRate ?? null),
    annualCharge: percentInput(p?.annualCharge ?? null),
    tfcRate: percentInput(p?.tfcRate ?? null),
    protectedPensionAge: num(p?.protectedPensionAge),
    scenarioPlan: p?.scenarioId != null,
    hasGuaranteedAnnuityRate: p?.hasGuaranteedAnnuityRate ?? false,
  };
}

/**
 * Form values → what is saved. A blank crystallised amount is none; blank growth, charge, protected tax-free cash or
 * protected age are left unset. A scenario's new plan is saved at nil, with that scenario.
 */
function toSave(f: Fields, caseId: string, clientId: string, scenarioId: string | null): DcPensionSave {
  const nil = scenarioId != null;
  return {
    caseId, clientId, personId: f.personId,
    provider: f.provider,
    pensionType: f.pensionType,
    fundValue: nil ? 0 : (parseMoney(f.fundValue) as number),
    valueAsAt: f.valueAsAt,
    crystallisedValue: nil ? 0 : (parseMoney(f.crystallisedValue) ?? 0),
    growthRate: parsePercent(f.growthRate) ?? null,
    annualCharge: parsePercent(f.annualCharge) ?? null,
    tfcRate: parsePercent(f.tfcRate) ?? null,
    protectedPensionAge: whole(f.protectedPensionAge),
    scenarioId,
    hasGuaranteedAnnuityRate: f.hasGuaranteedAnnuityRate,
  };
}

interface Props {
  caseId: string;
  clientId: string;
  valuationDate: string;
  /** Clients who can be chosen as the member. */
  people: Person[];
  record?: DcPension;
  onSave: (values: DcPensionSave) => Promise<void>;
  onDone: () => void;
  label: string;
  extra?: ReactNode;
  /** The open scenario: a plan added can be new in it. */
  scenario?: ScenarioPlanTarget | null;
}

/** Add or edit a defined contribution pension, in place in the Pensions section (FAT-67). Same rules as the asset tables. */
export function DcPensionForm({ caseId, clientId, valuationDate, people, record, onSave, onDone, label, extra, scenario = null }: Props) {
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
    const scenarioId = record ? record.scenarioId : fields.scenarioPlan && scenario ? scenario.id : null;
    const values = toSave(fields, caseId, clientId, scenarioId);
    const parsed = DcPensionSaveSchema.safeParse(values);
    const errs = parsed.success ? {} : fieldErrors<ErrorKey>(parsed.error.issues);
    if (!fields.personId) errs.personId = 'Choose whose pension it is';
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

  return (
    <InlineForm label={label} onSubmit={submit} onCancel={onDone} saving={saving} submitLabel={record ? 'Save changes' : 'Add pension'} extra={extra}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="dc-person" label="Whose pension" error={errors.personId}>
          <NativeSelect id="dc-person" value={fields.personId} onChange={text('personId')} disabled={Boolean(record)} {...invalid('dc-person', errors.personId)}>
            <option value="">Choose…</option>
            {people.map((p) => <option key={p.id} value={p.id}>{fullName(p)}</option>)}
          </NativeSelect>
        </Field>
        {box('dc-provider', 'provider', 'Provider or scheme', undefined, 'text')}
        <Field id="dc-type" label="Pension type" error={errors.pensionType}>
          <NativeSelect id="dc-type" value={fields.pensionType} onChange={text('pensionType')}>
            {DC_PENSION_TYPES.map((t) => <option key={t} value={t}>{DC_PENSION_TYPE_LABELS[t]}</option>)}
          </NativeSelect>
        </Field>
      </div>

      {scenario && (!record || fields.scenarioPlan) && (
        <ScenarioPlanSwitch id="dc-scenario-plan" scenario={scenario} checked={fields.scenarioPlan} onChange={(v) => set('scenarioPlan', v)} readOnly={Boolean(record)} />
      )}

      {!fields.scenarioPlan && <div className="grid gap-4 sm:grid-cols-3">
        {box('dc-value', 'fundValue', 'Fund value (£)', 'The whole fund. Used as the value at the start of the first tax year.')}
        {box('dc-as-at', 'valueAsAt', 'As at', undefined, 'date')}
        {box('dc-crystallised', 'crystallisedValue', 'Of which crystallised (£)', 'Already in drawdown. Blank: none.')}
      </div>}

      <div className="grid gap-4 sm:grid-cols-2">
        {box('dc-growth', 'growthRate', 'Growth (% a year, optional)', 'Before charges. Blank: the pension fund return setting.')}
        {box('dc-charge', 'annualCharge', 'Charges (% a year, optional)', 'Taken off the fund after growth.')}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {box('dc-tfc', 'tfcRate', 'Protected tax-free cash (%, optional)', 'Only if the scheme protects more than the standard. Blank: the standard amount.')}
        {box('dc-protected', 'protectedPensionAge', 'Protected pension age (optional)', 'Blank: the normal minimum pension age.', undefined, 'numeric')}
      </div>

      <div className="flex items-start gap-3">
        <Switch id="dc-gar" checked={fields.hasGuaranteedAnnuityRate} onCheckedChange={(v) => set('hasGuaranteedAnnuityRate', v)} />
        <Label htmlFor="dc-gar">Guaranteed annuity rate (it’s lost if the pot is transferred, so a transfer warns)</Label>
      </div>

      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </InlineForm>
  );
}
