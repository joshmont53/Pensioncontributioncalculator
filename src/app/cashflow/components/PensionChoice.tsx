import { useState, type FormEvent } from 'react';
import {
  DeferStatePensionParamsSchema, TAX_FREE_CASH_CHOICES, TakeDbPensionParamsSchema, eventParams,
  type DbPension, type ScenarioEvent, type ScenarioEventSave, type StatePension, type TaxFreeCashChoice,
} from '@calc/core/cashflow';
import { ChoiceField, Field, NativeSelect, SubCard, SubForm } from '../../kit';
import { formatMoney } from '../../format';
import { dbStartAge } from '../dbPensions';
import { PanelInput } from './panelFields';
import { toRepositoryError } from '../data/errors';
import { fieldErrors } from '../formHelpers';
import { parseMoney } from '../incomes';
import { choiceFor, deferralText } from '../scenarioChoices';

const TAX_FREE_CASH_OPTIONS: { value: TaxFreeCashChoice; label: string }[] = TAX_FREE_CASH_CHOICES.map((c) => ({ value: c, label: { none: 'None', maximum: 'Maximum', amount: 'An amount' }[c] }));
const whole = (t: string) => (t.trim() === '' ? null : /^\d+$/.test(t.trim()) ? Number(t) : Number.NaN);
const upperFirst = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

type Target = { kind: 'state'; record: StatePension } | { kind: 'db'; record: DbPension };
type ScenarioRef = { id: string; name: string; caseId: string; isBase: boolean };

interface Props {
  /** The case's scenarios, one pill each. */
  scenarios: ScenarioRef[];
  /** The scenario shown first: the open one. */
  scenarioId: string;
  target: Target;
  /** The case's scenario events: each scenario's choice about the record is picked out. */
  events: ScenarioEvent[];
  /** Saves (id null: new) or removes a choice. */
  onSave: (id: string | null, values: ScenarioEventSave) => Promise<void>;
  onClear: (id: string) => Promise<void>;
}

/** A choice as a sub-card item: "At 62 and 6 months, maximum tax-free cash", "Deferred 2 years". */
function choiceText(target: Target, event: ScenarioEvent): string {
  const p = eventParams(event);
  if (!p.ok) return `Can’t be read (${p.reason})`;
  if (p.eventType === 'defer_state_pension') return upperFirst(deferralText(p.params.deferralYears));
  if (p.eventType === 'take_db_pension' && target.kind === 'db') {
    const t = p.params;
    const cash = t.taxFreeCash === 'none' ? 'no tax-free cash' : t.taxFreeCash === 'maximum' ? 'maximum tax-free cash' : `${formatMoney(t.taxFreeCashAmount ?? 0)} tax-free cash`;
    return `At ${dbStartAge({ ...target.record, ...t })}, ${cash}`;
  }
  return 'Can’t be read';
}

/**
 * A pension's choice in each scenario (FAT-159; a sub-card from FAT-187): when a DB scheme is taken, or how long the
 * State Pension is deferred. Base uses the record's own figures, so it has no choice.
 */
export function PensionChoice({ scenarios, scenarioId, target, events, onSave, onClear }: Props) {
  const [sel, setSel] = useState(scenarios.some((s) => s.id === scenarioId) ? scenarioId : scenarios[0]?.id ?? '');
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scenario = scenarios.find((s) => s.id === sel);
  if (!scenario) return null;
  const event = choiceFor(events, scenario.id, target.record);

  async function clear() {
    setError(null);
    try {
      await onClear(event!.id);
      setEditing(false);
    } catch (e) {
      setError(toRepositoryError(e).message);
    }
  }

  const props = { scenario, event, onSave, onDone: () => setEditing(false), onDelete: event ? clear : undefined };
  return (
    <SubCard
      title={target.kind === 'state' ? 'Deferral in each scenario' : 'When it’s taken, in each scenario'}
      addLabel="Set for this scenario"
      adding={editing}
      addDisabled={scenario.isBase && !editing}
      onAdd={() => setEditing(!editing)}
      scenarios={scenarios}
      scenarioId={sel}
      onScenario={(id) => { setSel(id); setEditing(false); setError(null); }}
      items={event ? [{ key: event.id, text: choiceText(target, event), editLabel: `Edit ${scenario.name}`, onEdit: () => setEditing(true) }] : []}
      empty={scenario.isBase ? 'Base uses the pension’s own figures above.' : `None in ${scenario.name}.`}
      form={editing && (target.kind === 'state'
        ? <StateChoiceForm key={sel} record={target.record} {...props} />
        : <DbChoiceForm key={sel} record={target.record} {...props} />)}
    >
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
    </SubCard>
  );
}

interface FormProps<R> {
  scenario: ScenarioRef;
  record: R;
  event: ScenarioEvent | null;
  onSave: (id: string | null, values: ScenarioEventSave) => Promise<void>;
  onDone: () => void;
  /** Removes the choice: the scenario goes back to the record's own figures. */
  onDelete?: () => void;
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

function StateChoiceForm({ scenario, record, event, onSave, onDone, onDelete }: FormProps<StatePension>) {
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
    <SubForm label={`${scenario.name}: State Pension`} onSubmit={submit} onCancel={onDone} saving={saving} onDelete={onDelete} deleteLabel="Use the pension’s own figures">
      <div className="grid gap-3 sm:grid-cols-2">
        <PanelInput id="choice-deferral" label="Years to defer" kind="num" value={deferral} onChange={setDeferral} error={errors.deferralYears} hint={`The pension’s own: ${record.deferralYears}.`} />
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </SubForm>
  );
}

function DbChoiceForm({ scenario, record, event, onSave, onDone, onDelete }: FormProps<DbPension>) {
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
    <SubForm label={`${scenario.name}: ${record.schemeName}`} onSubmit={submit} onCancel={onDone} saving={saving} onDelete={onDelete} deleteLabel="Use the pension’s own figures">
      <div className="grid gap-3 sm:grid-cols-2">
        <PanelInput id="choice-start" label="Taken at (age)" kind="num" value={ageYears} onChange={setAgeYears} error={errors.startAgeYears} hint={`Blank: the normal retirement age (${record.normalRetirementAge}).`} />
        <Field id="choice-start-months" label="and months">
          <NativeSelect id="choice-start-months" value={ageMonths} onChange={(e) => setAgeMonths(e.target.value)} disabled={ageYears.trim() === ''}>
            {Array.from({ length: 12 }, (_, m) => <option key={m} value={m}>{m}</option>)}
          </NativeSelect>
        </Field>
        <div className="sm:col-span-2">
          <ChoiceField id="choice-tfc" label="Tax-free cash" options={noFactor ? TAX_FREE_CASH_OPTIONS.filter((o) => o.value === 'none') : TAX_FREE_CASH_OPTIONS} value={cash} onChange={setCash} error={errors.taxFreeCash}
            hint={noFactor ? 'Add the commutation factor to the scheme to take cash.' : undefined} />
        </div>
        {cash === 'amount' && <PanelInput id="choice-tfc-amount" label="Amount" kind="money" value={cashAmount} onChange={setCashAmount} error={errors.taxFreeCashAmount} />}
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </SubForm>
  );
}
