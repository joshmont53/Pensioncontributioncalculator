import { useState, type FormEvent, type ReactNode } from 'react';
import { MAX_DEFERRAL_YEARS, StatePensionSaveSchema, type Person, type StatePension, type StatePensionSave } from '@calc/core/cashflow';
import { Field, InlineForm, Input, Label, NativeSelect, SegmentedControl, Switch } from '../../kit';
import { fullName } from '../clients';
import { toRepositoryError } from '../data/errors';
import { fieldErrors, invalid } from '../formHelpers';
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
  caseId: string;
  clientId: string;
  /** The case's valuation date: the default "as at" date. */
  valuationDate: string;
  /** Clients who can be chosen (those without a State Pension yet, or the record's own person). */
  people: Person[];
  record?: StatePension;
  onSave: (values: StatePensionSave) => Promise<void>;
  onDone: () => void;
  label: string;
  extra?: ReactNode;
}

/** Add or edit a person's State Pension, in place in the Pensions section (FAT-63). Same rules as the state_pensions table. */
export function StatePensionForm({ caseId, clientId, valuationDate, people, record, onSave, onDone, label, extra }: Props) {
  const [fields, setFields] = useState<Fields>(() => fromRecord(record, record?.personId ?? (people.length === 1 ? people[0].id : ''), valuationDate));
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof Fields>(k: K, v: Fields[K]) => setFields((f) => ({ ...f, [k]: v }));
  const text = (k: keyof Fields) => (e: { target: { value: string } }) => set(k, e.target.value as never);

  const person = people.find((p) => p.id === fields.personId);
  const timing = person ? statePensionTiming(person) : null;
  const pre2016 = timing?.scheme === 'pre2016';

  async function submit(e: FormEvent) {
    e.preventDefault();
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

  return (
    <InlineForm label={label} onSubmit={submit} onCancel={onDone} saving={saving} submitLabel={record ? 'Save changes' : 'Add State Pension'} extra={extra}>
      <Field id="sp-person" label="Whose State Pension" error={errors.personId}>
        <NativeSelect id="sp-person" value={fields.personId} onChange={text('personId')} disabled={Boolean(record)} {...invalid('sp-person', errors.personId)}>
          <option value="">Choose…</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {fullName(p)}
            </option>
          ))}
        </NativeSelect>
      </Field>

      {timing?.problem && <p className="text-sm text-warn">{timing.problem}</p>}
      {timing?.scheme === 'new' && (
        <p className="text-sm text-ink-muted">
          New State Pension. State Pension age: <span className="text-ink">{timing.spaText}</span>.
        </p>
      )}
      {pre2016 && (
        <p className="text-sm text-ink-muted">
          Reached State Pension age before 6 April 2016: the basic State Pension, plus any additional State Pension (SERPS or S2P), is being paid.
        </p>
      )}

      {timing?.scheme === 'new' && (
        <>
          <SegmentedControl
            label="Work it out from"
            value={fields.basis}
            onChange={(b) => set('basis', b)}
            options={[{ value: 'forecast', label: 'DWP forecast' }, { value: 'years', label: 'Qualifying years' }]}
          />
          {fields.basis === 'forecast' ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="sp-forecast" label="Forecast (£ a week)" error={errors.forecastWeekly} hint="From the client’s State Pension forecast, or the amount being paid. Rises with the full rate.">
                <Input id="sp-forecast" inputMode="decimal" value={fields.forecastWeekly} onChange={text('forecastWeekly')} {...invalid('sp-forecast', errors.forecastWeekly)} />
              </Field>
              <Field id="sp-weekly-date" label="Forecast date" error={errors.weeklyAsAt}>
                <Input id="sp-weekly-date" type="date" value={fields.weeklyAsAt} onChange={text('weeklyAsAt')} {...invalid('sp-weekly-date', errors.weeklyAsAt)} />
              </Field>
            </div>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="sp-years" label="Qualifying years" error={errors.qualifyingYears} hint="35 for the full rate; none is paid under 10.">
                  <Input id="sp-years" inputMode="numeric" value={fields.qualifyingYears} onChange={text('qualifyingYears')} {...invalid('sp-years', errors.qualifyingYears)} />
                </Field>
                <Field id="sp-years-date" label="Counted to" error={errors.qualifyingYearsAsAt} hint="Years from this tax year on are added as the projection runs.">
                  <Input id="sp-years-date" type="date" value={fields.qualifyingYearsAsAt} onChange={text('qualifyingYearsAsAt')} {...invalid('sp-years-date', errors.qualifyingYearsAsAt)} />
                </Field>
              </div>
              <div className="flex items-start gap-3 rounded-lg border border-line p-3">
                <Switch id="sp-credits" checked={fields.continueAccruing} onCheckedChange={(v) => set('continueAccruing', v)} />
                <div className="space-y-1">
                  <Label htmlFor="sp-credits">Gets National Insurance credits or pays voluntary contributions</Label>
                  <p className="text-xs text-ink-muted">
                    On: a year is added every tax year until State Pension age. Off: a year is added only when modelled earnings reach the lower earnings limit, or self-employed profits the small profits threshold.
                  </p>
                </div>
              </div>
            </>
          )}
          <Field id="sp-deferral" label="Years to defer" error={errors.deferralYears} hint="Claimed this many years after State Pension age; it then increases by 1% for every 9 weeks put off.">
            <NativeSelect id="sp-deferral" value={fields.deferralYears} onChange={text('deferralYears')}>
              {Array.from({ length: MAX_DEFERRAL_YEARS + 1 }, (_, n) => (
                <option key={n} value={n}>
                  {n === 0 ? 'Not deferred' : `${n} year${n === 1 ? '' : 's'}`}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </>
      )}

      {pre2016 && (
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="sp-basic" label="Basic (£ a week)" error={errors.basicWeekly} hint="Rises with the triple lock.">
            <Input id="sp-basic" inputMode="decimal" value={fields.basicWeekly} onChange={text('basicWeekly')} {...invalid('sp-basic', errors.basicWeekly)} />
          </Field>
          <Field id="sp-additional" label="Additional (£ a week)" error={errors.additionalWeekly} hint="Rises with CPI.">
            <Input id="sp-additional" inputMode="decimal" value={fields.additionalWeekly} onChange={text('additionalWeekly')} {...invalid('sp-additional', errors.additionalWeekly)} />
          </Field>
          <Field id="sp-paid-date" label="Amounts as at" error={errors.weeklyAsAt}>
            <Input id="sp-paid-date" type="date" value={fields.weeklyAsAt} onChange={text('weeklyAsAt')} {...invalid('sp-paid-date', errors.weeklyAsAt)} />
          </Field>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </InlineForm>
  );
}
