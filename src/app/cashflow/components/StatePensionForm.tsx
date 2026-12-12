import { useState, type FormEvent } from 'react';
import { MAX_DEFERRAL_YEARS, StatePensionSaveSchema, type Person, type StatePension, type StatePensionSave } from '@calc/core/cashflow';
import { ChoiceField, Field, Label, NativeSelect, PanelSection, Switch } from '../../kit';
import { PanelInput } from './panelFields';
import { toRepositoryError } from '../data/errors';
import { fieldErrors } from '../formHelpers';
import { parseMoney } from '../incomes';
import { statePensionTiming } from '../statePensions';

type Basis = 'forecast' | 'years';
type Fields = {
  personId: string;
  basis: Basis;
  forecastWeekly: string;
  basicWeekly: string;
  additionalWeekly: string;
  weeklyAsAt: string;
  qualifyingYears: string;
  qualifyingYearsAsAt: string;
  continueAccruing: boolean;
  deferralYears: string;
};
type ErrorKey = keyof StatePensionSave;
type Errors = Partial<Record<ErrorKey, string>>;

const num = (n: number | null | undefined) => (n == null ? '' : String(n));
const whole = (text: string) => (text.trim() === '' ? null : /^\d+$/.test(text.trim()) ? Number(text) : Number.NaN);
const money = (text: string) => parseMoney(text) ?? null;

function fromRecord(sp: StatePension | undefined, personId: string, valuationDate: string): Fields {
  return {
    personId,
    basis: sp && sp.forecastWeekly == null && sp.qualifyingYears != null ? 'years' : 'forecast',
    forecastWeekly: num(sp?.forecastWeekly),
    basicWeekly: num(sp?.basicWeekly),
    additionalWeekly: num(sp?.additionalWeekly),
    weeklyAsAt: sp?.weeklyAsAt ?? valuationDate,
    qualifyingYears: num(sp?.qualifyingYears),
    qualifyingYearsAsAt: sp?.qualifyingYearsAsAt ?? valuationDate,
    continueAccruing: sp?.continueAccruing ?? false,
    deferralYears: String(sp?.deferralYears ?? 0),
  };
}

/** Form values → what is saved. Only the fields for the person's scheme and the chosen basis are kept. */
function toSave(f: Fields, pre2016: boolean, caseId: string, clientId: string): StatePensionSave {
  const base = { caseId, clientId, personId: f.personId };
  if (pre2016) {
    const basic = money(f.basicWeekly);
    const additional = money(f.additionalWeekly);
    return { ...base, basicWeekly: basic, additionalWeekly: additional, weeklyAsAt: basic != null || additional != null ? f.weeklyAsAt || null : null };
  }
  const deferralYears = whole(f.deferralYears) ?? 0;
  if (f.basis === 'forecast') {
    const forecast = money(f.forecastWeekly);
    return { ...base, forecastWeekly: forecast, weeklyAsAt: forecast != null ? f.weeklyAsAt || null : null, deferralYears };
  }
  const years = whole(f.qualifyingYears);
  return { ...base, qualifyingYears: years, qualifyingYearsAsAt: years != null ? f.qualifyingYearsAsAt || null : null, continueAccruing: f.continueAccruing, deferralYears };
}

interface Props {
  /** The record panel's Save submits this form. */
  formId: string;
  caseId: string;
  clientId: string;
  /** The case's valuation date: the default "as at" date. */
  valuationDate: string;
  /** Clients who can be chosen (those without a State Pension yet, or the record's own person). */
  people: Person[];
  record?: StatePension;
  onSave: (values: StatePensionSave) => Promise<void>;
  onDone: () => void;
  /** Names the form. */
  label: string;
}

/**
 * Add or edit a person's State Pension, in the Pensions record panel (FAT-63; as the FactPensions board from FAT-187).
 * Same rules as the state_pensions table. Someone who reached State Pension age before April 2016 gets the basic and
 * additional amounts being paid instead of a forecast.
 */
export function StatePensionForm({ formId, caseId, clientId, valuationDate, people, record, onSave, onDone, label }: Props) {
  const [fields, setFields] = useState<Fields>(() => fromRecord(record, record?.personId ?? (people.length === 1 ? people[0].id : ''), valuationDate));
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof Fields>(k: K, v: Fields[K]) => setFields((f) => ({ ...f, [k]: v }));
  const text = (k: keyof Fields) => (e: { target: { value: string } }) => set(k, e.target.value as never);
  const input = (id: string, k: keyof Fields & ErrorKey, lab: string, kind: 'money' | 'date' | 'num', hint?: string) => (
    <PanelInput id={id} label={lab} kind={kind} value={fields[k] as string} onChange={(v) => set(k, v as never)} error={errors[k]} hint={hint} />
  );

  const person = people.find((p) => p.id === fields.personId);
  const timing = person ? statePensionTiming(person) : null;
  const pre2016 = timing?.scheme === 'pre2016';

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (!person) return setErrors({ personId: 'Choose whose State Pension this is' });
    if (!timing?.scheme) return setErrors({ personId: timing?.problem ?? 'Choose whose State Pension this is' });
    const values = toSave(fields, pre2016, caseId, clientId);
    const parsed = StatePensionSaveSchema.safeParse(values);
    const errs = parsed.success ? {} : fieldErrors<ErrorKey>(parsed.error.issues);
    // "nothing entered" is reported against the first box shown
    if (errs.forecastWeekly && pre2016) errs.basicWeekly ??= errs.forecastWeekly;
    if (errs.forecastWeekly && !pre2016 && fields.basis === 'years') errs.qualifyingYears ??= 'Enter the qualifying years';
    setErrors(errs);
    if (!parsed.success) return;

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
  return (
    <form id={formId} aria-label={label} noValidate onSubmit={submit}>
      <PanelSection title="Whose">
        <div className="space-y-3.5">
          <ChoiceField id="sp-person" label="Whose State Pension" options={whose.map((p) => ({ value: p.id, label: p.firstName }))} value={fields.personId || null} onChange={(v) => set('personId', v)} error={errors.personId} />
          {timing?.problem && !errors.personId && <p className="text-sm text-warn">{timing.problem}</p>}
          {timing?.scheme === 'new' && (
            <p className="text-xs text-ink-muted">New State Pension. State Pension age: <span className="text-ink">{timing.spaText}</span>.</p>
          )}
          {pre2016 && (
            <p className="text-xs text-ink-muted">
              Reached State Pension age before 6 April 2016: the basic State Pension, plus any additional State Pension (SERPS or S2P), is being paid.
            </p>
          )}
          {timing?.scheme === 'new' && (
            <ChoiceField id="sp-basis" label="Work it out from" options={[{ value: 'forecast', label: 'DWP forecast' }, { value: 'years', label: 'Qualifying years' }]} value={fields.basis} onChange={(b) => set('basis', b)} />
          )}
        </div>
      </PanelSection>

      {timing?.scheme === 'new' && (
        <PanelSection title="The figures">
          <div className="grid gap-3.5 sm:grid-cols-2">
            {fields.basis === 'forecast' ? (
              <>
                {input('sp-forecast', 'forecastWeekly', 'Forecast (£ a week)', 'money', 'From the client’s State Pension forecast, or the amount being paid. Rises with the full rate.')}
                {input('sp-weekly-date', 'weeklyAsAt', 'Forecast date', 'date')}
              </>
            ) : (
              <>
                {input('sp-years', 'qualifyingYears', 'Qualifying years', 'num', '35 for the full rate; none is paid under 10.')}
                {input('sp-years-date', 'qualifyingYearsAsAt', 'Counted to', 'date', 'Years from this tax year on are added as the projection runs.')}
                <div className="sm:col-span-2">
                  <div className="flex items-start gap-2.5">
                    <Switch id="sp-credits" checked={fields.continueAccruing} onCheckedChange={(v) => set('continueAccruing', v)} />
                    <Label htmlFor="sp-credits" className="text-[13.5px] font-normal leading-snug text-ink">Gets National Insurance credits or pays voluntary contributions</Label>
                  </div>
                  <p className="mt-1 text-xs text-ink-muted">
                    On: a year is added every tax year until State Pension age. Off: a year is added only when modelled earnings reach the lower earnings limit, or self-employed profits the small profits threshold.
                  </p>
                </div>
              </>
            )}
            <Field id="sp-deferral" label="Years to defer" error={errors.deferralYears} hint="Claimed this many years after State Pension age; it then increases by 1% for every 9 weeks put off.">
              <NativeSelect id="sp-deferral" value={fields.deferralYears} onChange={text('deferralYears')}>
                {Array.from({ length: MAX_DEFERRAL_YEARS + 1 }, (_, n) => (
                  <option key={n} value={n}>{n === 0 ? 'Not deferred' : `${n} year${n === 1 ? '' : 's'}`}</option>
                ))}
              </NativeSelect>
            </Field>
          </div>
        </PanelSection>
      )}

      {pre2016 && (
        <PanelSection title="Before April 2016 (basic and additional)">
          <div className="grid gap-3.5 sm:grid-cols-2">
            {input('sp-basic', 'basicWeekly', 'Basic (£ a week)', 'money', 'Rises with the triple lock.')}
            {input('sp-additional', 'additionalWeekly', 'Additional (£ a week)', 'money', 'Rises with CPI.')}
            {input('sp-paid-date', 'weeklyAsAt', 'Amounts as at', 'date')}
          </div>
        </PanelSection>
      )}

      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
    </form>
  );
}
