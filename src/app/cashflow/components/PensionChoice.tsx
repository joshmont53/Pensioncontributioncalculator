import { useState, type FormEvent } from 'react';
import {
  DeferStatePensionParamsSchema, TAX_FREE_CASH_CHOICES, TakeDbPensionParamsSchema, eventParams,
  type DbPension, type ScenarioEvent, type ScenarioEventSave, type StatePension, type TaxFreeCashChoice,
} from '@calc/core/cashflow';
import { Button, Field, InlineForm, Input, NativeSelect } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { fieldErrors, invalid } from '../formHelpers';
import { parseMoney } from '../incomes';
import { dbChoiceSummary, stateChoiceSummary } from '../scenarioChoices';

const TAX_FREE_CASH_LABELS: Record<TaxFreeCashChoice, string> = { none: 'None', maximum: 'The most allowed', amount: 'An amount' };
const whole = (t: string) => (t.trim() === '' ? null : /^\d+$/.test(t.trim()) ? Number(t) : Number.NaN);

type Target = { kind: 'state'; record: StatePension } | { kind: 'db'; record: DbPension };

interface Props {
  scenario: { id: string; name: string; caseId: string };
  target: Target;
  /** This scenario's choice about the record, if it has one. */
  event: ScenarioEvent | null;
  /** Saves (id null: new) or removes the choice. */
  onSave: (id: string | null, values: ScenarioEventSave) => Promise<void>;
  onClear: (id: string) => Promise<void>;
}

/**
 * A scenario's choice about one pension (FAT-159), under its record in the
 * Pensions section: what this scenario does, against the record's default,
 * with Change and Use default. Not shown for the base scenario.
 */
export function PensionChoice({ scenario, target, event, onSave, onClear }: Props) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const summary = target.kind === 'state' ? stateChoiceSummary(scenario.name, target.record, event) : dbChoiceSummary(scenario.name, target.record, event);
  const what = target.kind === 'state' ? 'State Pension' : target.record.schemeName;

  async function clear() {
    setError(null);
    try {
      await onClear(event!.id);
    } catch (e) {
      setError(toRepositoryError(e).message);
    }
  }

  return (
    <div className="border-t border-line px-4 py-3 text-sm" aria-label={`${scenario.name} choice for ${what}`}>
      {!editing && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className={event ? 'font-medium text-ink' : 'text-ink-muted'}>{summary}</span>
          <span className="flex gap-2">
            <Button type="button" size="sm" variant="secondary" onClick={() => setEditing(true)}>Change for {scenario.name}</Button>
            {event && <Button type="button" size="sm" variant="secondary" onClick={clear}>Use default</Button>}
          </span>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
      {editing && (target.kind === 'state'
        ? <StateChoiceForm scenario={scenario} record={target.record} event={event} onSave={onSave} onDone={() => setEditing(false)} />
        : <DbChoiceForm scenario={scenario} record={target.record} event={event} onSave={onSave} onDone={() => setEditing(false)} />)}
    </div>
  );
}

interface FormProps<R> {
  scenario: { id: string; name: string; caseId: string };
  record: R;
  event: ScenarioEvent | null;
  onSave: (id: string | null, values: ScenarioEventSave) => Promise<void>;
  onDone: () => void;
}

function useSubmit(onSave: () => Promise<void>, onDone: () => void) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run() {
    setError(null);
    setSaving(true);
    try {
      await onSave();
      onDone();
    } catch (e) {
      setError(toRepositoryError(e).message);
    } finally {
      setSaving(false);
    }
  }
  return { saving, error, run };
}

function StateChoiceForm({ scenario, record, event, onSave, onDone }: FormProps<StatePension>) {
  const current = event ? eventParams(event) : null;
  const [deferral, setDeferral] = useState(String(current?.ok && current.eventType === 'defer_state_pension' ? current.params.deferralYears : record.deferralYears));
  const [errors, setErrors] = useState<{ deferralYears?: string }>({});
  const params = { deferralYears: whole(deferral) as number };
  const { saving, error, run } = useSubmit(
    () => onSave(event?.id ?? null, { caseId: scenario.caseId, scenarioId: scenario.id, eventType: 'defer_state_pension', personId: record.personId, statePensionId: record.id, params }),
    onDone,
  );
  function submit(e: FormEvent) {
    e.preventDefault();
    const r = DeferStatePensionParamsSchema.safeParse(params);
    setErrors(r.success ? {} : fieldErrors<'deferralYears'>(r.error.issues));
    if (r.success) void run();
  }
  return (
    <InlineForm label={`${scenario.name}: State Pension`} onSubmit={submit} onCancel={onDone} saving={saving} submitLabel="Save choice">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="choice-deferral" label={`Years to defer in ${scenario.name}`} error={errors.deferralYears} hint={`The record’s default: ${record.deferralYears}.`}>
          <Input id="choice-deferral" inputMode="numeric" value={deferral} onChange={(e) => setDeferral(e.target.value)} {...invalid('choice-deferral', errors.deferralYears)} />
        </Field>
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </InlineForm>
  );
}

function DbChoiceForm({ scenario, record, event, onSave, onDone }: FormProps<DbPension>) {
  const current = event ? eventParams(event) : null;
  const start = current?.ok && current.eventType === 'take_db_pension' ? current.params : record;
  const [ageYears, setAgeYears] = useState(start.startAgeYears == null ? '' : String(start.startAgeYears));
  const [ageMonths, setAgeMonths] = useState(String(start.startAgeMonths));
  const [cash, setCash] = useState<TaxFreeCashChoice>(record.commutationFactor == null ? 'none' : start.taxFreeCash);
  const [cashAmount, setCashAmount] = useState(start.taxFreeCashAmount == null ? '' : String(start.taxFreeCashAmount));
  type Key = 'startAgeYears' | 'startAgeMonths' | 'taxFreeCash' | 'taxFreeCashAmount';
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const params = {
    startAgeYears: whole(ageYears),
    startAgeMonths: ageYears.trim() === '' ? 0 : Number(ageMonths),
    taxFreeCash: cash,
    taxFreeCashAmount: cash === 'amount' ? parseMoney(cashAmount) ?? null : null,
  };
  const { saving, error, run } = useSubmit(
    () => onSave(event?.id ?? null, { caseId: scenario.caseId, scenarioId: scenario.id, eventType: 'take_db_pension', personId: record.personId, dbPensionId: record.id, params }),
    onDone,
  );
  function submit(e: FormEvent) {
    e.preventDefault();
    const r = TakeDbPensionParamsSchema.safeParse(params);
    setErrors(r.success ? {} : fieldErrors<Key>(r.error.issues));
    if (r.success) void run();
  }
  const noFactor = record.commutationFactor == null;
  return (
    <InlineForm label={`${scenario.name}: ${record.schemeName}`} onSubmit={submit} onCancel={onDone} saving={saving} submitLabel="Save choice">
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="choice-start" label={`Taken at (age) in ${scenario.name}`} error={errors.startAgeYears} hint={`Blank: the normal retirement age (${record.normalRetirementAge}).`}>
          <Input id="choice-start" inputMode="numeric" value={ageYears} onChange={(e) => setAgeYears(e.target.value)} {...invalid('choice-start', errors.startAgeYears)} />
        </Field>
        <Field id="choice-start-months" label="and months">
          <NativeSelect id="choice-start-months" value={ageMonths} onChange={(e) => setAgeMonths(e.target.value)} disabled={ageYears.trim() === ''}>
            {Array.from({ length: 12 }, (_, m) => <option key={m} value={m}>{m}</option>)}
          </NativeSelect>
        </Field>
        <Field id="choice-tfc" label="Tax-free cash" error={errors.taxFreeCash} hint={noFactor ? 'Add the commutation factor to the scheme to take cash.' : undefined}>
          <NativeSelect id="choice-tfc" value={cash} onChange={(e) => setCash(e.target.value as TaxFreeCashChoice)} disabled={noFactor}>
            {TAX_FREE_CASH_CHOICES.map((c) => <option key={c} value={c}>{TAX_FREE_CASH_LABELS[c]}</option>)}
          </NativeSelect>
        </Field>
        {cash === 'amount' && (
          <Field id="choice-tfc-amount" label="Amount (£)" error={errors.taxFreeCashAmount}>
            <Input id="choice-tfc-amount" inputMode="decimal" value={cashAmount} onChange={(e) => setCashAmount(e.target.value)} {...invalid('choice-tfc-amount', errors.taxFreeCashAmount)} />
          </Field>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </InlineForm>
  );
}
