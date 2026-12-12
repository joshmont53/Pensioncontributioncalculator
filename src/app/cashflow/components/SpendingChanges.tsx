import { useState, type FormEvent } from 'react';
import {
  SPENDING_CHANGES, SPENDING_CHANGE_LABELS, ScenarioEventSaveSchema, taxYearLabel,
  type Outgoing, type ScenarioEvent, type ScenarioEventSave, type SpendingChange,
} from '@calc/core/cashflow';
import { ChoiceField, ConfirmDialog, Field, NativeSelect, SubCard, SubForm } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { parseMoney } from '../incomes';
import { changeLine, spendingChanges } from '../spending';
import { PanelInput } from './panelFields';

type ScenarioRef = { id: string; name: string };

interface Props {
  /** The case's current scenarios. */
  scenarios: ScenarioRef[];
  /** The scenario shown first: the open one. */
  scenarioId: string;
  caseId: string;
  outgoing: Outgoing;
  /** The tax years to choose from. */
  years: number[];
  /** The case's scenario events: each scenario's changes to this item are picked out. */
  events: readonly ScenarioEvent[];
  onSave: (id: string | null, values: ScenarioEventSave) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const NOTE = 'The fact is the same everywhere; a scenario can change it, so “spend more early in retirement” can be tested.';

/**
 * "Different in a scenario" (FAT-100; boards FactSpending and AddSpending): in a scenario an item can cost a different
 * amount from a tax year, start later, stop earlier, or be left out. Pills choose the scenario, Base included.
 */
export function SpendingChanges({ scenarios, scenarioId, caseId, outgoing, years, events, onSave, onDelete }: Props) {
  const [sel, setSel] = useState(scenarios.some((s) => s.id === scenarioId) ? scenarioId : scenarios[0]?.id ?? '');
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [deleting, setDeleting] = useState<ScenarioEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const scenario = scenarios.find((s) => s.id === sel);
  if (!scenario) return null;
  const mine = events.filter((e) => e.scenarioId === scenario.id && e.eventType === 'spending_change' && e.outgoingId === outgoing.id);
  const facts = spendingChanges(mine as ScenarioEvent[], scenario.id);
  const current = editing && editing !== 'new' ? mine.find((e) => e.id === editing) ?? null : null;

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
      title="Different in a scenario"
      note={NOTE}
      addLabel="Add a difference"
      onAdd={() => { setError(null); setEditing(editing ? null : 'new'); }}
      adding={editing !== null}
      scenarios={scenarios}
      scenarioId={scenario.id}
      onScenario={(id) => { setSel(id); setEditing(null); }}
      items={facts.map((f) => ({
        key: f.eventId, text: changeLine(outgoing, f), editLabel: `Edit ${changeLine(outgoing, f)}`,
        onEdit: () => { setError(null); setEditing(f.eventId); },
      }))}
      empty={`None in ${scenario.name} yet.`}
      form={editing !== null ? (
        <ChangeForm
          key={`${scenario.id}:${editing}`} caseId={caseId} scenario={scenario} outgoing={outgoing} years={years} event={current}
          onSave={async (v) => { await onSave(current?.id ?? null, v); setEditing(null); }}
          onCancel={() => setEditing(null)}
          onDelete={current ? () => setDeleting(current) : undefined}
        />
      ) : undefined}
    >
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this difference?"
        description={`${scenario.name} goes back to the fact as entered.`}
        confirmLabel="Delete difference"
        onConfirm={() => deleting && remove(deleting)}
      />
    </SubCard>
  );
}

function ChangeForm({ caseId, scenario, outgoing, years, event, onSave, onCancel, onDelete }: {
  caseId: string;
  scenario: ScenarioRef;
  outgoing: Outgoing;
  years: number[];
  event: ScenarioEvent | null;
  onSave: (values: ScenarioEventSave) => Promise<void>;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const params = (event?.params ?? {}) as { change?: SpendingChange; amount?: number | null };
  const [change, setChange] = useState<SpendingChange>(params.change ?? 'amount');
  const [amount, setAmount] = useState(params.amount != null ? String(params.amount) : '');
  const [year, setYear] = useState(event?.triggerValue != null ? String(event.triggerValue) : '');
  const [errors, setErrors] = useState<{ amount?: string; year?: string }>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const per = outgoing.frequency === 'monthly' ? 'a month' : outgoing.kind === 'repeating' ? 'each time' : outgoing.frequency === 'once' ? undefined : 'a year';

  async function submit(e: FormEvent) {
    e.preventDefault();
    const values: ScenarioEventSave = {
      caseId, scenarioId: scenario.id, eventType: 'spending_change', outgoingId: outgoing.id,
      triggerKind: change === 'left_out' ? null : 'tax_year',
      triggerValue: change === 'left_out' ? null : (year ? Number(year) : (undefined as unknown as number)),
      params: { change, amount: change === 'amount' ? (parseMoney(amount) as number) : null },
    };
    const errs: { amount?: string; year?: string } = {};
    if (change !== 'left_out' && !year) errs.year = 'Choose the tax year';
    const r = ScenarioEventSaveSchema.safeParse(values);
    if (!r.success) {
      for (const i of r.error.issues) {
        if (i.path.includes('amount')) errs.amount ??= i.message;
        else if (i.path.includes('triggerValue')) errs.year ??= i.message;
      }
    }
    if (change === 'amount' && parseMoney(amount) === undefined) errs.amount = 'Enter the amount';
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
    <SubForm label={`Difference in ${scenario.name}`} onSubmit={submit} onCancel={onCancel} saving={saving} onDelete={onDelete}>
      <ChoiceField
        id="spending-change" label="In this scenario"
        options={SPENDING_CHANGES.map((c) => ({ value: c, label: SPENDING_CHANGE_LABELS[c] }))}
        value={change} onChange={setChange}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        {change === 'amount' && (
          <PanelInput id="spending-change-amount" label="Amount" kind="money" value={amount} onChange={setAmount} error={errors.amount} hint={per ? `${per}, in today’s money` : 'In today’s money'} />
        )}
        {change !== 'left_out' && (
          <Field id="spending-change-year" label="From tax year" error={errors.year} hint={change === 'earlier_stop' ? 'The last year paid is the one before.' : undefined}>
            <NativeSelect id="spending-change-year" value={year} onChange={(e) => setYear(e.target.value)} {...invalid('spending-change-year', errors.year)}>
              <option value="">Choose a tax year</option>
              {years.map((y) => <option key={y} value={String(y)}>{taxYearLabel(y)}</option>)}
            </NativeSelect>
          </Field>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </SubForm>
  );
}
