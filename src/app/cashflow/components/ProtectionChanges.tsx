import { useState, type FormEvent } from 'react';
import {
  PROTECTION_CHANGES, PROTECTION_CHANGE_LABELS, ScenarioEventSaveSchema, taxYearLabel,
  type ProtectionChange, type ProtectionChangeParams, type ScenarioEvent, type ScenarioEventSave,
} from '@calc/core/cashflow';
import { ChoiceField, ConfirmDialog, Field, NativeSelect, SubCard, SubForm } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { protectionChangeLine, protectionChanges } from '../protection';

type ScenarioRef = { id: string; name: string };

interface Props {
  scenarios: ScenarioRef[];
  /** The scenario shown first: the open one. */
  scenarioId: string;
  caseId: string;
  policyId: string;
  years: number[];
  events: readonly ScenarioEvent[];
  onSave: (id: string | null, values: ScenarioEventSave) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

/**
 * Life cover's "Changes in each scenario" (FAT-104; board FactProtection): stop paying from a tax year, or take the
 * policy out from one. Both take effect on 6 April (ruling 4). Pills choose the scenario, Base included.
 */
export function ProtectionChanges({ scenarios, scenarioId, caseId, policyId, years, events, onSave, onDelete }: Props) {
  const [sel, setSel] = useState(scenarios.some((s) => s.id === scenarioId) ? scenarioId : scenarios[0]?.id ?? '');
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const scenario = scenarios.find((s) => s.id === sel);
  if (!scenario) return null;
  const facts = protectionChanges(events, scenario.id, policyId);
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
        key: f.eventId, text: protectionChangeLine(f), editLabel: `Edit ${protectionChangeLine(f)}`,
        onEdit: () => { setError(null); setEditing(f.eventId); },
      }))}
      empty={`None in ${scenario.name}.`}
      form={editing !== null ? (
        <ChangeForm
          key={`${scenario.id}:${editing}`} caseId={caseId} scenario={scenario} policyId={policyId} years={years} event={current}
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
        description={`${scenario.name} goes back to the policy as entered.`}
        confirmLabel="Delete change"
        onConfirm={() => deleting && remove(deleting)}
      />
    </SubCard>
  );
}

function ChangeForm({ caseId, scenario, policyId, years, event, onSave, onCancel, onDelete }: {
  caseId: string;
  scenario: ScenarioRef;
  policyId: string;
  years: number[];
  event: ScenarioEvent | null;
  onSave: (values: ScenarioEventSave) => Promise<void>;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const params = (event?.params ?? {}) as Partial<ProtectionChangeParams>;
  const [change, setChange] = useState<ProtectionChange>(params.change ?? 'stop_paying');
  const [year, setYear] = useState(event?.triggerValue != null ? String(event.triggerValue) : '');
  const [yearError, setYearError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const values: ScenarioEventSave = {
      caseId, scenarioId: scenario.id, eventType: 'protection_change', policyId, triggerKind: 'tax_year',
      triggerValue: (year ? Number(year) : undefined) as number, params: { change },
    };
    let err: string | undefined = year ? undefined : 'Choose the tax year';
    const r = ScenarioEventSaveSchema.safeParse(values);
    if (!r.success) err ??= r.error.issues[0]?.message;
    setYearError(err);
    if (err) return;
    setSaving(true);
    setError(null);
    try {
      await onSave(values);
    } catch (x) {
      setError(toRepositoryError(x).message);
      setSaving(false);
    }
  }

  return (
    <SubForm label={`Change in ${scenario.name}`} onSubmit={submit} onCancel={onCancel} saving={saving} onDelete={onDelete}>
      <ChoiceField
        id="protection-change" label="Change"
        options={PROTECTION_CHANGES.map((c) => ({ value: c, label: PROTECTION_CHANGE_LABELS[c] }))}
        value={change} onChange={setChange}
      />
      <Field id="protection-change-year" label="Tax year" error={yearError} hint={change === 'stop_paying' ? 'The cover stops with the premiums, from 6 April.' : 'The cover and premiums start on 6 April.'}>
        <NativeSelect id="protection-change-year" value={year} onChange={(e) => setYear(e.target.value)} {...invalid('protection-change-year', yearError)}>
          <option value="">Choose a tax year</option>
          {years.map((y) => <option key={y} value={String(y)}>{taxYearLabel(y)}</option>)}
        </NativeSelect>
      </Field>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </SubForm>
  );
}
