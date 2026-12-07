import { useState, type FormEvent } from 'react';
import {
  DC_WITHDRAWAL_TYPES, PLAN_INCREASE_TYPES, ScenarioEventSaveSchema, eventParams, isOccupationalPot,
  type DcPension, type DcWithdrawalType, type PlanIncreaseType, type ScenarioEvent, type ScenarioEventSave,
} from '@calc/core/cashflow';
import { Button, ConfirmDialog, Field, InlineForm, Input, NativeSelect } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { DC_WITHDRAWAL_LABELS, PLAN_INCREASE_LABELS, planSummary } from '../dcWithdrawals';
import { parseMoney, parsePercent, percentInput } from '../incomes';

interface Props {
  scenario: { id: string; name: string; caseId: string };
  pot: DcPension;
  /** This scenario's withdrawal plans for the pot. */
  plans: ScenarioEvent[];
  onSave: (id: string | null, values: ScenarioEventSave) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

/**
 * A pot's withdrawal plans in the open scenario (FAT-68), under its row in the
 * Pensions section. The base scenario has them too: a pot has no default plan.
 */
export function DcWithdrawalPlans({ scenario, pot, plans, onSave, onDelete }: Props) {
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [deleting, setDeleting] = useState<ScenarioEvent | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function remove(e: ScenarioEvent) {
    setError(null);
    try {
      await onDelete(e.id);
    } catch (err) {
      setError(toRepositoryError(err).message);
    }
  }

  return (
    <div className="border-t border-line px-4 py-3 text-sm" role="group" aria-label={`Withdrawals from ${pot.provider} in ${scenario.name}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-ink">Withdrawals in {scenario.name}</span>
        {editing !== 'new' && <Button type="button" size="sm" variant="secondary" onClick={() => setEditing('new')}>Add withdrawal</Button>}
      </div>
      {plans.length === 0 && editing !== 'new' && <p className="mt-1 text-ink-muted">None: the pot just grows.</p>}
      <ul className="mt-1 space-y-1">
        {plans.map((e) => (
          <li key={e.id} aria-label={planSummary(e)}>
            {editing === e.id ? (
              <PlanForm scenario={scenario} pot={pot} event={e} onSave={onSave} onDone={() => setEditing(null)} />
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 py-1">
                <span className="text-ink">{planSummary(e)}</span>
                <span className="flex gap-2">
                  <Button type="button" size="sm" variant="secondary" onClick={() => setEditing(e.id)} aria-label={`Edit ${planSummary(e)}`}>Edit</Button>
                  <Button type="button" size="sm" variant="secondary" className="text-danger" onClick={() => setDeleting(e)} aria-label={`Delete ${planSummary(e)}`}>Delete</Button>
                </span>
              </div>
            )}
          </li>
        ))}
      </ul>
      {editing === 'new' && <PlanForm scenario={scenario} pot={pot} event={null} onSave={onSave} onDone={() => setEditing(null)} />}
      {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this withdrawal?"
        description={deleting ? `${planSummary(deleting)}. It’s removed from ${scenario.name} only.` : ''}
        confirmLabel="Delete withdrawal"
        onConfirm={() => deleting && remove(deleting)}
      />
    </div>
  );
}

type Crystallise = 'all' | 'amount' | 'none';
type Key = 'triggerValue' | 'crystallise' | 'crystalliseAmount' | 'annualIncome' | 'annualAmount' | 'endAge' | 'increase' | 'increaseRate';

const whole = (t: string) => (t.trim() === '' ? null : /^\d+$/.test(t.trim()) ? Number(t) : Number.NaN);
const str = (n: unknown) => (n == null ? '' : String(n));

function PlanForm({ scenario, pot, event, onSave, onDone }: { scenario: Props['scenario']; pot: DcPension; event: ScenarioEvent | null; onSave: Props['onSave']; onDone: () => void }) {
  const current = event ? eventParams(event) : null;
  const p = (current?.ok ? current.params : {}) as Record<string, unknown>;
  const [type, setType] = useState<DcWithdrawalType>(current?.ok && current.eventType !== 'defer_state_pension' && current.eventType !== 'take_db_pension' ? current.eventType : 'dc_drawdown');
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
  const box = (id: string, k: Key, label: string, value: string, set: (v: string) => void, hint?: string, inputMode: 'decimal' | 'numeric' = 'decimal') => (
    <Field id={id} label={label} error={errors[k]} hint={hint}>
      <Input id={id} inputMode={inputMode} value={value} onChange={(e) => set(e.target.value)} {...invalid(id, errors[k])} />
    </Field>
  );

  return (
    <InlineForm label={`${scenario.name}: withdrawal from ${pot.provider}`} onSubmit={submit} onCancel={onDone} saving={saving} submitLabel={event ? 'Save withdrawal' : 'Add withdrawal'}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="plan-type" label="Type">
          <NativeSelect id="plan-type" value={type} onChange={(e) => setType(e.target.value as DcWithdrawalType)}>
            {DC_WITHDRAWAL_TYPES.map((t) => <option key={t} value={t}>{DC_WITHDRAWAL_LABELS[t]}</option>)}
          </NativeSelect>
        </Field>
        {type === 'dc_small_pot'
          ? box('plan-start', 'triggerValue', 'Age', startAge, setStartAge, 'Paid in the first tax year they’re this age on 6 April, if the pot is then no more than the small pot limit (a setting) and they can draw on it.', 'numeric')
          : box('plan-start', 'triggerValue', 'Start age', startAge, setStartAge, 'Ages are on 6 April: it starts in the first tax year they’re this age then, once the pot can be drawn on.', 'numeric')}
        {regular && box('plan-end', 'endAge', 'End age (optional)', endAge, setEndAge, 'The last tax year they’re this age on 6 April. Blank: for life.', 'numeric')}
      </div>

      {crystallises && (
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="plan-crystallise" label="Crystallise when it starts" error={errors.crystallise}
            hint={`${pot.tfcRate != null ? `${Number((pot.tfcRate * 100).toFixed(2))}% (the pot’s protected rate)` : 'A quarter'} is paid as tax-free cash; the rest goes into drawdown.`}>
            <NativeSelect id="plan-crystallise" value={cryst} onChange={(e) => setCrystallise(e.target.value as Crystallise)}>
              <option value="all">The whole pot</option>
              <option value="amount">An amount</option>
              {type === 'dc_drawdown' && <option value="none">Nothing more</option>}
            </NativeSelect>
          </Field>
          {cryst === 'amount' && box('plan-crystallise-amount', 'crystalliseAmount', 'Amount to crystallise (£)', crystalliseAmount, setCrystalliseAmount)}
        </div>
      )}

      {regular && (
        <div className="grid gap-4 sm:grid-cols-3">
          {box('plan-amount', amountKey, type === 'dc_ufpls' ? 'Amount a year (£)' : 'Income a year (£, optional)', amount, setAmount,
            type === 'dc_ufpls' ? 'Gross; a quarter is tax-free. The first year’s amount.' : 'Gross, taxed as pension income. The first year’s amount. Blank: none.')}
          <Field id="plan-increase" label="Increases" error={errors.increase}>
            <NativeSelect id="plan-increase" value={increase} onChange={(e) => setIncrease(e.target.value as PlanIncreaseType)}>
              {PLAN_INCREASE_TYPES.map((t) => <option key={t} value={t}>{PLAN_INCREASE_LABELS[t]}</option>)}
            </NativeSelect>
          </Field>
          {increase === 'fixed' && box('plan-increase-rate', 'increaseRate', 'Increase (% a year)', increaseRate, setIncreaseRate)}
        </div>
      )}
      {type === 'dc_small_pot' && (
        <p className="text-sm text-ink-muted">
          The whole pot is paid out: a quarter of the uncrystallised part is tax-free and the rest is taxed as pension income. It uses none of the Lump Sum Allowance and doesn’t trigger the money purchase annual allowance.
          {isOccupationalPot(pot.pensionType) ? '' : ' A personal pension counts towards the 3 small pots allowed in a lifetime.'}
        </p>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </InlineForm>
  );
}
