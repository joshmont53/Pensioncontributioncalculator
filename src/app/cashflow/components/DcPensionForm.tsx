import { useState, type FormEvent } from 'react';
import { DEFAULT_RISK_LEVEL, DC_PENSION_TYPES, DcPensionSaveSchema, type DcPension, type DcPensionSave, type DcPensionType, type Person } from '@calc/core/cashflow';
import { ChoiceField, Field, Label, NativeSelect, PanelSection, Switch } from '../../kit';
import { PanelInput, type BoxKind } from './panelFields';
import { DC_PENSION_TYPE_LABELS } from '../dcPensions';
import { toRepositoryError } from '../data/errors';
import { fieldErrors } from '../formHelpers';
import { parseMoney, parsePercent, percentInput } from '../incomes';
import { aboveAttitudeNote, RISK_PILLS, riskHint, riskPlaceholder, type RiskTerms } from '../riskLevels';
import { ScenarioPlanSwitch, type ScenarioPlanTarget } from './ScenarioPlanSwitch';

type Fields = {
  personId: string;
  provider: string;
  pensionType: DcPensionType;
  fundValue: string;
  valueAsAt: string;
  crystallisedValue: string;
  /** 1 to 7 (FAT-171). */
  riskLevel: string;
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
    riskLevel: String(p?.riskLevel ?? DEFAULT_RISK_LEVEL),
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
    riskLevel: Number(f.riskLevel),
    growthRate: parsePercent(f.growthRate) ?? null,
    annualCharge: parsePercent(f.annualCharge) ?? null,
    tfcRate: parsePercent(f.tfcRate) ?? null,
    protectedPensionAge: whole(f.protectedPensionAge),
    scenarioId,
    hasGuaranteedAnnuityRate: f.hasGuaranteedAnnuityRate,
  };
}

interface Props {
  /** The record panel's Save submits this form. */
  formId: string;
  caseId: string;
  clientId: string;
  valuationDate: string;
  /** Clients who can be chosen as the member. */
  people: Person[];
  record?: DcPension;
  onSave: (values: DcPensionSave) => Promise<void>;
  onDone: () => void;
  /** Names the form, e.g. "Edit Example pension, Ann Smith". */
  label: string;
  /** The open scenario: a plan added can be new in it. */
  scenario?: ScenarioPlanTarget | null;
  /** Each risk level's rate and each client's attitude to risk (FAT-171). */
  risk?: RiskTerms;
  /** Starting values when adding, e.g. new in the scenario (from the Transfers page). */
  preset?: Partial<Fields>;
}

/**
 * Add or edit a defined contribution pension, in the Pensions record panel (FAT-67; as the FactPensions board from
 * FAT-187). Same rules as the asset tables.
 */
export function DcPensionForm({ formId, caseId, clientId, valuationDate, people, record, onSave, onDone, label, scenario = null, risk, preset }: Props) {
  const [fields, setFields] = useState<Fields>(() => ({ ...fromRecord(record, record?.personId ?? (people.length === 1 ? people[0].id : ''), valuationDate), ...(record ? {} : preset) }));
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof Fields>(k: K, v: Fields[K]) => setFields((f) => ({ ...f, [k]: v }));
  const text = (k: keyof Fields) => (e: { target: { value: string } }) => set(k, e.target.value as never);
  const input = (id: string, k: keyof Fields & ErrorKey, lab: string, kind: BoxKind, opts: { optional?: boolean; hint?: string; placeholder?: string } = {}) => (
    <PanelInput id={id} label={lab} kind={kind} value={fields[k] as string} onChange={(v) => set(k, v as never)} error={errors[k]} {...opts} />
  );

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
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

  // editing: whose pension it is can't change, so only they are offered
  const whose = record ? people.filter((p) => p.id === record.personId) : people;
  const aboveNote = fields.personId ? aboveAttitudeNote(Number(fields.riskLevel), [fields.personId], risk, people) : null;
  const moreErrors = Boolean(errors.tfcRate || errors.protectedPensionAge);
  return (
    <form id={formId} aria-label={label} noValidate onSubmit={submit}>
      <PanelSection title="The plan">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <ChoiceField id="dc-person" label="Whose pension" options={whose.map((p) => ({ value: p.id, label: p.firstName }))} value={fields.personId || null} onChange={(v) => set('personId', v)} error={errors.personId} />
          </div>
          {input('dc-provider', 'provider', 'Provider', 'text')}
          <Field id="dc-type" label="Pension type" error={errors.pensionType}>
            <NativeSelect id="dc-type" value={fields.pensionType} onChange={text('pensionType')}>
              {DC_PENSION_TYPES.map((t) => <option key={t} value={t}>{DC_PENSION_TYPE_LABELS[t]}</option>)}
            </NativeSelect>
          </Field>
          {!fields.scenarioPlan && (
            <>
              {input('dc-value', 'fundValue', 'Fund value', 'money')}
              {input('dc-as-at', 'valueAsAt', 'Valued at', 'date')}
              {input('dc-crystallised', 'crystallisedValue', 'Of which crystallised (in drawdown)', 'money', { optional: true })}
            </>
          )}
        </div>
      </PanelSection>

      <PanelSection title="Growth, charges and risk">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <ChoiceField id="dc-risk" label="Risk level" options={RISK_PILLS} value={fields.riskLevel} onChange={(v) => set('riskLevel', v)} error={errors.riskLevel} hint={riskHint(Number(fields.riskLevel), risk, fields.growthRate.trim() !== '')} />
          </div>
          {input('dc-growth', 'growthRate', 'Growth a year', 'pct', { optional: true, placeholder: riskPlaceholder(Number(fields.riskLevel), risk, true) })}
          {input('dc-charge', 'annualCharge', 'Annual charge', 'pct')}
          {aboveNote && <p className="rounded-lg bg-surface-muted px-2.5 py-2 text-[12.5px] leading-snug text-ink-2 sm:col-span-2">{aboveNote}</p>}
        </div>
      </PanelSection>

      <PanelSection title="Tax-free cash, protected age and guarantees" more forceOpen={moreErrors || Boolean(!record && preset?.scenarioPlan)}>
        <div className="grid gap-3.5 sm:grid-cols-2">
          {input('dc-tfc', 'tfcRate', 'Tax-free cash rate', 'pct', { optional: true, hint: 'Higher if it has protected tax-free cash', placeholder: 'The standard rate' })}
          {input('dc-protected', 'protectedPensionAge', 'Protected pension age', 'num', { optional: true })}
          <div className="flex items-start gap-2.5 sm:col-span-2">
            <Switch id="dc-gar" checked={fields.hasGuaranteedAnnuityRate} onCheckedChange={(v) => set('hasGuaranteedAnnuityRate', v)} />
            <Label htmlFor="dc-gar" className="text-[13.5px] font-normal leading-snug text-ink">Guaranteed annuity rate (lost on transfer, so a transfer warns)</Label>
          </div>
          {scenario && (!record || fields.scenarioPlan) && (
            <div className="sm:col-span-2">
              <ScenarioPlanSwitch id="dc-scenario-plan" scenario={scenario} checked={fields.scenarioPlan} onChange={(v) => set('scenarioPlan', v)} readOnly={Boolean(record)} />
            </div>
          )}
        </div>
      </PanelSection>

      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
    </form>
  );
}
