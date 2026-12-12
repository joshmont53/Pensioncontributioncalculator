import { useState, type FormEvent } from 'react';
import {
  ScenarioEventSaveSchema, eventParams, isOccupationalPot,
  type DcPension, type DcWithdrawalType, type PlanIncreaseType, type ScenarioEvent, type ScenarioEventSave,
} from '@calc/core/cashflow';
import { ChoiceField, ConfirmDialog, SubCard, SubForm } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { planSummary, plansFor } from '../dcWithdrawals';
import { parseMoney, parsePercent, percentInput } from '../incomes';
import { PanelInput } from './panelFields';

type ScenarioRef = { id: string; name: string; caseId: string };

interface Props {
  /** The scenarios the pot is in (a pot new in a scenario is only in that one). */
  scenarios: ScenarioRef[];
  /** The scenario shown first: the open one. */
  scenarioId: string;
  pot: DcPension;
  /** The case's scenario events: each scenario's plans for the pot are picked out. */
  events: ScenarioEvent[];
  onSave: (id: string | null, values: ScenarioEventSave) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

/** The withdrawal types and increases as the FactPensions board names them. */
const TYPES: { value: DcWithdrawalType; label: string }[] = [
  { value: 'dc_drawdown', label: 'Drawdown' },
  { value: 'dc_ufpls', label: 'Lump sums (UFPLS)' },
  { value: 'dc_tfc_only', label: 'Tax-free cash only' },
  { value: 'dc_small_pot', label: 'Small pot' },
];
const INCREASES: { value: PlanIncreaseType; label: string }[] = [
  { value: 'none', label: 'None' }, { value: 'cpi', label: 'CPI' }, { value: 'fixed', label: 'Fixed rate' },
];

/**
 * A pot's withdrawal plans in each scenario (FAT-68; a sub-card from FAT-187): pills choose the scenario, Base
 * included (a pot has no default plan), and each plan is added and edited in the card's grey form.
 */
export function DcWithdrawalPlans({ scenarios, scenarioId, pot, events, onSave, onDelete }: Props) {
  const [sel, setSel] = useState(scenarios.some((s) => s.id === scenarioId) ? scenarioId : scenarios[0]?.id ?? '');
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [deleting, setDeleting] = useState<ScenarioEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const scenario = scenarios.find((s) => s.id === sel);
  if (!scenario) return null;
  const plans = plansFor(events, scenario.id, pot.id);
  const current = editing && editing !== 'new' ? plans.find((e) => e.id === editing) ?? null : null;

  async function remove(e: ScenarioEvent) {
    setError(null);
    try {
      await onDelete(e.id);
      setEditing(null);
    } catch (err) {
      setError(toRepositoryError(err).message);
    }
  }

  return (
    <SubCard
      title="Withdrawals in each scenario"
      addLabel="Add withdrawal"
      adding={editing !== null}
      onAdd={() => setEditing(editing === null ? 'new' : null)}
      scenarios={scenarios}
      scenarioId={sel}
      onScenario={(id) => { setSel(id); setEditing(null); setError(null); }}
      items={plans.map((e) => ({ key: e.id, text: planSummary(e), editLabel: `Edit ${planSummary(e)}`, onEdit: () => setEditing(e.id) }))}
      empty={`None in ${scenario.name}.`}
      form={editing !== null && (
        <PlanForm
          key={`${sel}:${editing}`} scenario={scenario} pot={pot} event={current} onSave={onSave} onDone={() => setEditing(null)}
          onDelete={current ? () => setDeleting(current) : undefined}
        />
      )}
    >
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this withdrawal?"
        description={deleting ? `${planSummary(deleting)}. It’s removed from ${scenario.name} only.` : ''}
        confirmLabel="Delete withdrawal"
        onConfirm={() => deleting && remove(deleting)}
      />
    </SubCard>
  );
}

type Crystallise = 'all' | 'amount' | 'none';
type Key = 'triggerValue' | 'crystallise' | 'crystalliseAmount' | 'annualIncome' | 'annualAmount' | 'endAge' | 'increase' | 'increaseRate';

const whole = (t: string) => (t.trim() === '' ? null : /^\d+$/.test(t.trim()) ? Number(t) : Number.NaN);
const str = (n: unknown) => (n == null ? '' : String(n));

function PlanForm({ scenario, pot, event, onSave, onDone, onDelete }: {
  scenario: ScenarioRef; pot: DcPension; event: ScenarioEvent | null; onSave: Props['onSave']; onDone: () => void; onDelete?: () => void;
}) {
  const current = event ? eventParams(event) : null;
  const p = (current?.ok ? current.params : {}) as Record<string, unknown>;
  const [type, setType] = useState<DcWithdrawalType>(current?.ok && current.eventType !== 'defer_state_pension' && current.eventType !== 'take_db_pension' && current.eventType !== 'transfer' ? current.eventType as DcWithdrawalType : 'dc_drawdown');
  const [startAge, setStartAge] = useState(str(event?.triggerValue));
  const [crystallise, setCrystallise] = useState<Crystallise>((p.crystallise as Crystallise) ?? 'all');
  const [crystalliseAmount, setCrystalliseAmount] = useState(str(p.crystalliseAmount));
  const [amount, setAmount] = useState(str(p.annualIncome ?? p.annualAmount));
  const [endAge, setEndAge] = useState(str(p.endAge));
  const [increase, setIncrease] = useState<PlanIncreaseType>((p.increase as PlanIncreaseType) ?? 'none');
  const [increaseRate, setIncreaseRate] = useState(percentInput((p.increaseRate as number | null) ?? null));
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const crystallises = type === 'dc_drawdown' || type === 'dc_tfc_only';
  const regular = type === 'dc_drawdown' || type === 'dc_ufpls';
  const cryst = type === 'dc_tfc_only' && crystallise === 'none' ? 'all' : crystallise;
  const money = (t: string) => parseMoney(t);
  const params =
    type === 'dc_small_pot'
      ? {}
      : type === 'dc_tfc_only'
      ? { crystallise: cryst, crystalliseAmount: cryst === 'amount' ? money(crystalliseAmount) ?? null : null }
      : {
          ...(type === 'dc_drawdown'
            ? { crystallise: cryst, crystalliseAmount: cryst === 'amount' ? money(crystalliseAmount) ?? null : null, annualIncome: money(amount) ?? 0 }
            : { annualAmount: money(amount) ?? 0 }),
          endAge: whole(endAge),
          increase,
          increaseRate: increase === 'fixed' ? parsePercent(increaseRate) ?? null : null,
        };
  const values = {
    caseId: scenario.caseId, scenarioId: scenario.id, personId: pot.personId, eventType: type, dcPensionId: pot.id,
    triggerKind: 'age', triggerValue: whole(startAge) as number, params,
  } as ScenarioEventSave;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = ScenarioEventSaveSchema.safeParse(values);
    const errs: Partial<Record<Key, string>> = {};
    if (!r.success) {
      for (const i of r.error.issues) {
        const k = String(i.path[0] === 'params' ? i.path[1] : i.path[0]) as Key;
        errs[k] ??= i.message;
      }
    }
    setErrors(errs);
    if (!r.success) return;
    setError(null);
    setSaving(true);
    try {
      await onSave(event?.id ?? null, values);
      onDone();
    } catch (err) {
      setError(toRepositoryError(err).message);
    } finally {
      setSaving(false);
    }
  }

  const amountKey: Key = type === 'dc_ufpls' ? 'annualAmount' : 'annualIncome';
  return (
    <SubForm label={`${scenario.name}: withdrawal from ${pot.provider}`} onSubmit={submit} onCancel={onDone} saving={saving} onDelete={onDelete}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <ChoiceField id="plan-type" label="Type" options={TYPES} value={type} onChange={setType} />
        </div>
        <PanelInput id="plan-start" label="Starts at age" kind="num" value={startAge} onChange={setStartAge} error={errors.triggerValue} />
        {regular && <PanelInput id="plan-end" label="Ends at age" kind="num" optional value={endAge} onChange={setEndAge} error={errors.endAge} />}
        {crystallises && (
          <div className="sm:col-span-2">
            <ChoiceField
              id="plan-crystallise" label="Crystallise when it starts" value={cryst} onChange={setCrystallise} error={errors.crystallise}
              options={[{ value: 'all', label: 'All of it' }, { value: 'amount', label: 'An amount' }, ...(type === 'dc_drawdown' ? [{ value: 'none' as const, label: 'None' }] : [])]}
            />
          </div>
        )}
        {crystallises && cryst === 'amount' && <PanelInput id="plan-crystallise-amount" label="Amount to crystallise" kind="money" value={crystalliseAmount} onChange={setCrystalliseAmount} error={errors.crystalliseAmount} />}
        {type === 'dc_drawdown' && <PanelInput id="plan-amount" label="Income a year" kind="money" optional value={amount} onChange={setAmount} error={errors[amountKey]} />}
        {type === 'dc_ufpls' && <PanelInput id="plan-amount" label="Amount a year" kind="money" value={amount} onChange={setAmount} error={errors[amountKey]} />}
        {type === 'dc_small_pot' && (
          <p className="rounded-lg bg-surface px-2.5 py-2 text-[12.5px] leading-snug text-ink-2 sm:col-span-2">
            {isOccupationalPot(pot.pensionType)
              ? 'Small pot: the whole pot as one lump sum, 25% tax-free. A workplace pot doesn’t count towards the three allowed in a lifetime.'
              : 'Small pot: the whole pot as one lump sum, 25% tax-free; up to three in a lifetime.'}
          </p>
        )}
        {regular && (
          <div className="sm:col-span-2">
            <ChoiceField id="plan-increase" label="Increases" options={INCREASES} value={increase} onChange={setIncrease} error={errors.increase} />
          </div>
        )}
        {regular && increase === 'fixed' && <PanelInput id="plan-increase-rate" label="Increase a year" kind="pct" value={increaseRate} onChange={setIncreaseRate} error={errors.increaseRate} />}
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </SubForm>
  );
}
