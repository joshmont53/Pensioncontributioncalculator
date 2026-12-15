import { useState, type FormEvent } from 'react';
import {
  LIABILITY_CHANGES, LIABILITY_CHANGE_LABELS, LIABILITY_PAID_FROM, LIABILITY_PAID_FROM_LABELS, ScenarioEventSaveSchema, taxYearLabel,
  type Liability, type LiabilityChange, type LiabilityChangeParams, type LiabilityPaidFrom, type ScenarioEvent, type ScenarioEventSave,
} from '@calc/core/cashflow';
import { ChoiceField, ConfirmDialog, Field, NativeSelect, SubCard, SubForm } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { parseMoney, parsePercent, percentInput } from '../incomes';
import { liabilityChangeLine, liabilityChanges } from '../liabilities';
import { PanelInput } from './panelFields';

type ScenarioRef = { id: string; name: string };

interface Props {
  scenarios: ScenarioRef[];
  /** The scenario shown first: the open one. */
  scenarioId: string;
  caseId: string;
  liability: Liability;
  years: number[];
  events: readonly ScenarioEvent[];
  onSave: (id: string | null, values: ScenarioEventSave) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

/**
 * "Changes in each scenario" (FAT-101; board FactLiabilities): pay off, overpay, remortgage or move with the home,
 * from a tax year. Pills choose the scenario, Base included. A remortgage's new rate isn't on the board (ruling).
 */
export function LiabilityChanges({ scenarios, scenarioId, caseId, liability, years, events, onSave, onDelete }: Props) {
  const [sel, setSel] = useState(scenarios.some((s) => s.id === scenarioId) ? scenarioId : scenarios[0]?.id ?? '');
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const scenario = scenarios.find((s) => s.id === sel);
  if (!scenario) return null;
  const facts = liabilityChanges(events, scenario.id, liability.id);
  const current = editing && editing !== 'new' ? events.find((e) => e.id === editing) ?? null : null;

  async function remove(id: string) {
    setError(null);
    try {
      await onDelete(id);
      setEditing(null);
    } catch (err) {
      setError(toRepositoryError(err).message);
    }
  }

  return (
    <SubCard
      title="Changes in each scenario"
      addLabel="Add change"
      onAdd={() => { setError(null); setEditing(editing ? null : 'new'); }}
      adding={editing !== null}
      scenarios={scenarios}
      scenarioId={scenario.id}
      onScenario={(id) => { setSel(id); setEditing(null); }}
      items={facts.map((f) => ({
        key: f.eventId, text: liabilityChangeLine(f), editLabel: `Edit ${liabilityChangeLine(f)}`,
        onEdit: () => { setError(null); setEditing(f.eventId); },
      }))}
      empty={`None in ${scenario.name} yet.`}
      form={editing !== null ? (
        <ChangeForm
          key={`${scenario.id}:${editing}`} caseId={caseId} scenario={scenario} liability={liability} years={years} event={current}
          onSave={async (v) => { await onSave(current?.id ?? null, v); setEditing(null); }}
          onCancel={() => setEditing(null)}
          onDelete={current ? () => setDeleting(current.id) : undefined}
        />
      ) : undefined}
    >
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this change?"
        description={`${scenario.name} goes back to the ${liability.category === 'mortgage' ? 'mortgage' : 'loan'} as entered.`}
        confirmLabel="Delete change"
        onConfirm={() => deleting && remove(deleting)}
      />
    </SubCard>
  );
}

function ChangeForm({ caseId, scenario, liability, years, event, onSave, onCancel, onDelete }: {
  caseId: string;
  scenario: ScenarioRef;
  liability: Liability;
  years: number[];
  event: ScenarioEvent | null;
  onSave: (values: ScenarioEventSave) => Promise<void>;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const params = (event?.params ?? {}) as Partial<LiabilityChangeParams>;
  const [change, setChange] = useState<LiabilityChange>(params.change ?? 'pay_off');
  const [year, setYear] = useState(event?.triggerValue != null ? String(event.triggerValue) : '');
  const [amount, setAmount] = useState(params.amount != null ? String(params.amount) : '');
  const [paidFrom, setPaidFrom] = useState<LiabilityPaidFrom>(params.paidFrom ?? 'cash');
  const [rate, setRate] = useState(percentInput(params.rate ?? null));
  const [errors, setErrors] = useState<{ year?: string; amount?: string; rate?: string }>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const paid = change === 'pay_off' || change === 'overpay';

  async function submit(e: FormEvent) {
    e.preventDefault();
    const values: ScenarioEventSave = {
      caseId, scenarioId: scenario.id, eventType: 'liability_change', liabilityId: liability.id, triggerKind: 'tax_year',
      triggerValue: (year ? Number(year) : undefined) as number,
      params: {
        change,
        amount: change === 'overpay' ? (parseMoney(amount) as number) : null,
        paidFrom: paid ? paidFrom : null,
        rate: change === 'remortgage' ? (parsePercent(rate) as number) : null,
      },
    };
    const errs: { year?: string; amount?: string; rate?: string } = {};
    if (!year) errs.year = 'Choose the tax year';
    const r = ScenarioEventSaveSchema.safeParse(values);
    if (!r.success) {
      for (const i of r.error.issues) {
        if (i.path.includes('amount')) errs.amount ??= i.message;
        else if (i.path.includes('rate')) errs.rate ??= i.message;
        else if (i.path.includes('triggerValue')) errs.year ??= i.message;
      }
    }
    if (change === 'overpay' && amount.trim() === '') errs.amount = 'Enter the amount';
    if (change === 'remortgage' && rate.trim() === '') errs.rate = 'Enter the new rate';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    setError(null);
    try {
      await onSave(values);
    } catch (err) {
      setError(toRepositoryError(err).message);
      setSaving(false);
    }
  }

  return (
    <SubForm label={`Change in ${scenario.name}`} onSubmit={submit} onCancel={onCancel} saving={saving} onDelete={onDelete}>
      <ChoiceField
        id="liability-change" label="Change"
        options={LIABILITY_CHANGES.map((c) => ({ value: c, label: LIABILITY_CHANGE_LABELS[c] }))}
        value={change} onChange={setChange}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="liability-change-year" label="Tax year" error={errors.year} hint={change === 'move_with_home' ? 'A sale of the property from then on doesn’t repay it.' : 'At the start of the year.'}>
          <NativeSelect id="liability-change-year" value={year} onChange={(e) => setYear(e.target.value)} {...invalid('liability-change-year', errors.year)}>
            <option value="">Choose a tax year</option>
            {years.map((y) => <option key={y} value={String(y)}>{taxYearLabel(y)}</option>)}
          </NativeSelect>
        </Field>
        {change === 'overpay' && <PanelInput id="liability-change-amount" label="Amount" kind="money" value={amount} onChange={setAmount} error={errors.amount} />}
        {change === 'remortgage' && <PanelInput id="liability-change-rate" label="New rate" kind="pct" value={rate} onChange={setRate} error={errors.rate} />}
      </div>
      {paid && (
        <ChoiceField
          id="liability-change-paid-from" label="Paid from"
          hint={paidFrom === 'investments' ? 'Drawn from the plans by the scenario’s draw order, even with cash there.' : undefined}
          options={LIABILITY_PAID_FROM.map((p) => ({ value: p, label: LIABILITY_PAID_FROM_LABELS[p] }))}
          value={paidFrom} onChange={setPaidFrom}
        />
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </SubForm>
  );
}
