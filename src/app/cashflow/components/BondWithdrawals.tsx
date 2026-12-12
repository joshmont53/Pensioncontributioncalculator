import { useState, type FormEvent } from 'react';
import {
  ScenarioEventSaveSchema, eventParams,
  type Bond, type BondWithdrawalBasis, type BondWithdrawalMethod, type Person, type PlanIncreaseType, type ScenarioEvent, type ScenarioEventSave,
} from '@calc/core/cashflow';
import type { BondAllowanceTerms } from '../bonds';
import { ChoiceField, ConfirmDialog, Field, NativeSelect, SubCard, SubForm } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { incomeYearChoices, parseMoney, parsePercent, percentInput } from '../incomes';
import { withdrawalSummary, withdrawalsFor } from '../bonds';
import { saleYearLabel } from './InvestmentSales';
import { PanelInput } from './panelFields';

type ScenarioRef = { id: string; name: string; caseId: string };

interface Props {
  /** The scenarios the bond is in (one new in a scenario is only in that one). */
  scenarios: ScenarioRef[];
  /** The scenario shown first: the open one. */
  scenarioId: string;
  bond: Bond;
  /** The case's first tax year, the default first year of a withdrawal. */
  caseStartTaxYear: number;
  /** The household, for the owners' ages beside each tax year. */
  people: Pick<Person, 'id' | 'firstName' | 'dateOfBirth'>[];
  /** The case's scenario events: each scenario's withdrawals from the bond are picked out. */
  events: readonly ScenarioEvent[];
  onSave: (id: string | null, values: ScenarioEventSave) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  /** The withdrawal allowance's terms in a scenario (the settings): the default rate and the wording. */
  allowance: (scenarioId: string) => BondAllowanceTerms;
}

/** The Increases pills, as the boards. */
const INCREASES: { value: PlanIncreaseType; label: string }[] = [{ value: 'none', label: 'None' }, { value: 'cpi', label: 'CPI' }, { value: 'fixed', label: 'Fixed rate' }];

/**
 * A bond's withdrawals in each scenario (FAT-93; a sub-card as the FactAssets board from FAT-188): pills choose the
 * scenario, Base included (a bond has no default withdrawal).
 */
export function BondWithdrawals({ scenarios, scenarioId, bond, caseStartTaxYear, people, events, onSave, onDelete, allowance }: Props) {
  const [sel, setSel] = useState(scenarios.some((s) => s.id === scenarioId) ? scenarioId : scenarios[0]?.id ?? '');
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [deleting, setDeleting] = useState<ScenarioEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const scenario = scenarios.find((s) => s.id === sel);
  if (!scenario) return null;
  const withdrawals = withdrawalsFor(events, scenario.id, bond.id);
  const current = editing && editing !== 'new' ? withdrawals.find((e) => e.id === editing) ?? null : null;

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
      items={withdrawals.map((e) => ({ key: e.id, text: withdrawalSummary(e), editLabel: `Edit ${withdrawalSummary(e)}`, onEdit: () => setEditing(e.id) }))}
      empty={`None in ${scenario.name}: the bond just grows.`}
      form={editing !== null && (
        <WithdrawalForm
          key={`${sel}:${editing}`} scenario={scenario} bond={bond} caseStartTaxYear={caseStartTaxYear} people={people} allowance={allowance(scenario.id)} event={current}
          onSave={onSave} onDone={() => setEditing(null)} onDelete={current ? () => setDeleting(current) : undefined}
        />
      )}
    >
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this withdrawal?"
        description={deleting ? `${withdrawalSummary(deleting)}. It’s removed from ${scenario.name} only.` : ''}
        confirmLabel="Delete withdrawal"
        onConfirm={() => deleting && remove(deleting)}
      />
    </SubCard>
  );
}

type Key = 'triggerValue' | 'basis' | 'amount' | 'rate' | 'endTaxYear' | 'increase' | 'increaseRate' | 'method';

const yearOf = (v: string) => (v === '' ? null : Number(v));
const yearValue = (y: number | null | undefined) => (y == null ? '' : String(y));

function WithdrawalForm({ scenario, bond, caseStartTaxYear, people, allowance, event, onSave, onDone, onDelete }: {
  scenario: ScenarioRef; bond: Bond; caseStartTaxYear: number; people: Props['people']; allowance: BondAllowanceTerms; event: ScenarioEvent | null; onSave: Props['onSave']; onDone: () => void;
  onDelete?: () => void;
}) {
  const current = event ? eventParams(event) : null;
  const p = (current?.ok && current.eventType === 'bond_withdrawal' ? current.params : {}) as Record<string, unknown>;
  const [basis, setBasis] = useState<BondWithdrawalBasis>((p.basis as BondWithdrawalBasis) ?? 'premiums');
  const [firstYear, setFirstYear] = useState(yearValue(event?.triggerValue ?? caseStartTaxYear));
  const [amount, setAmount] = useState(p.amount == null ? '' : String(p.amount));
  const [rate, setRate] = useState(p.rate == null ? (event ? '' : percentInput(allowance.rate)) : percentInput(p.rate as number));
  const [endYear, setEndYear] = useState(yearValue(p.endTaxYear as number | null));
  const [increase, setIncrease] = useState<PlanIncreaseType>((p.increase as PlanIncreaseType) ?? 'none');
  const [increaseRate, setIncreaseRate] = useState(percentInput((p.increaseRate as number | null) ?? null));
  const [method, setMethod] = useState<BondWithdrawalMethod>((p.method as BondWithdrawalMethod | undefined) ?? 'across');
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const premiums = basis === 'premiums';
  const all = basis === 'all';
  const values = {
    caseId: scenario.caseId, scenarioId: scenario.id, personId: null, eventType: 'bond_withdrawal', bondId: bond.id,
    triggerKind: 'tax_year', triggerValue: yearOf(firstYear) as number,
    params: all
      ? { basis, amount: null, rate: null, endTaxYear: null, increase: 'none', increaseRate: null, method: 'across' }
      : premiums
        ? { basis, amount: null, rate: parsePercent(rate) ?? null, endTaxYear: yearOf(endYear), increase: 'none', increaseRate: null, method }
        : { basis, amount: parseMoney(amount) ?? null, rate: null, endTaxYear: yearOf(endYear), increase, increaseRate: increase === 'fixed' ? parsePercent(increaseRate) ?? null : null, method },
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

  const owners = bond.owners.map((o) => people.find((x) => x.id === o.personId)).filter((x) => x != null);
  // the case's years (and any saved year outside them, so editing never loses it)
  const years = incomeYearChoices(caseStartTaxYear, [event?.triggerValue ?? null, (p.endTaxYear as number | null) ?? null]);
  const yearSelect = (id: string, k: Key, label: string, value: string, set: (v: string) => void, blank: string | null, hint: string, optional = false) => (
    <Field id={id} label={label} optional={optional} error={errors[k]} hint={hint}>
      <NativeSelect id={id} value={value} onChange={(e) => set(e.target.value)} {...invalid(id, errors[k])}>
        {blank != null && <option value="">{blank}</option>}
        {years.map((y) => <option key={y} value={String(y)}>{saleYearLabel(y, owners)}</option>)}
      </NativeSelect>
    </Field>
  );

  return (
    <SubForm label={`${scenario.name}: withdrawal from ${bond.name}`} onSubmit={submit} onCancel={onDone} saving={saving} onDelete={onDelete}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <ChoiceField
            id="withdrawal-basis" label="Withdraw" error={errors.basis} value={basis} onChange={setBasis}
            options={[{ value: 'amount', label: 'An amount' }, { value: 'premiums', label: '% of premiums' }, { value: 'all', label: 'All of it' }]}
          />
        </div>
        {basis === 'amount' && <PanelInput id="withdrawal-amount" label="Amount a year" kind="money" value={amount} onChange={setAmount} error={errors.amount} hint="The first year’s amount. If there’s less left, what’s left is taken." />}
        {premiums && <PanelInput id="withdrawal-rate" label="Rate a year" kind="pct" value={rate} onChange={setRate} error={errors.rate} hint={`Of the premiums. ${allowance.rateText} a year is the allowance: no tax now, until it’s used up.`} />}
        {!all && (
          <div className="sm:col-span-2">
            <ChoiceField
              id="withdrawal-method" label="How" error={errors.method} value={method} onChange={setMethod}
              options={[{ value: 'across', label: 'Across all segments' }, { value: 'segments', label: 'By cashing in whole segments' }]}
            />
          </div>
        )}
        {yearSelect('withdrawal-first', 'triggerValue', all ? 'Tax year' : 'First tax year', firstYear, setFirstYear, null, 'Taken on 6 April. Ages are on 6 April.')}
        {!all && yearSelect('withdrawal-last', 'endTaxYear', 'Last tax year', endYear, setEndYear, 'Once only', 'Taken each year up to and including this one.', true)}
        {basis === 'amount' && (
          <div className="sm:col-span-2">
            <ChoiceField id="withdrawal-increase" label="Increases" options={INCREASES} value={increase} onChange={setIncrease} error={errors.increase} />
          </div>
        )}
        {basis === 'amount' && increase === 'fixed' && <PanelInput id="withdrawal-increase-rate" label="Increase a year" kind="pct" value={increaseRate} onChange={setIncreaseRate} error={errors.increaseRate} />}
      </div>
      <p className="text-[12.5px] leading-snug text-ink-muted">
        {all
          ? 'Every segment is cashed in on 6 April and the bond ends. The gain is what it pays out plus the withdrawals before, less the premiums and the gains already taxed; it’s shared by the owners.'
          : method === 'segments'
            ? 'Enough whole segments are cashed in to cover it (the extra goes to cash too). Each is an equal share of the bond, with its own gain: its share of the value and the withdrawals before, less its share of the premiums and the gains already taxed. The allowance isn’t used.'
            : <>Taken evenly across the segments. Each year’s withdrawals are set against the {allowance.rateText} allowance built up so far; anything over it is a chargeable gain at the end of the policy year, and the allowance starts again.</>}
        {' '}Paid to the owners’ cash reserves by their shares.
      </p>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </SubForm>
  );
}
