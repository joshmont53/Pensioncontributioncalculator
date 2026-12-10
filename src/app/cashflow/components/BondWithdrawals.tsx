import { useState, type FormEvent } from 'react';
import {
  PLAN_INCREASE_TYPES, ScenarioEventSaveSchema, eventParams,
  type Bond, type BondWithdrawalBasis, type BondWithdrawalMethod, type Person, type PlanIncreaseType, type ScenarioEvent, type ScenarioEventSave,
} from '@calc/core/cashflow';
import type { BondAllowanceTerms } from '../bonds';
import { Button, ConfirmDialog, Field, InlineForm, Input, NativeSelect } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { incomeYearChoices, parseMoney, parsePercent, percentInput } from '../incomes';
import { PLAN_INCREASE_LABELS } from '../investments';
import { withdrawalSummary } from '../bonds';
import { saleYearLabel } from './InvestmentSales';

interface Props {
  scenario: { id: string; name: string; caseId: string };
  bond: Bond;
  /** The case's first tax year, the default first year of a withdrawal. */
  caseStartTaxYear: number;
  /** The household, for the owners' ages beside each tax year. */
  people: Pick<Person, 'id' | 'firstName' | 'dateOfBirth'>[];
  /** This scenario's withdrawal plans from the bond. */
  withdrawals: ScenarioEvent[];
  onSave: (id: string | null, values: ScenarioEventSave) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  /** The withdrawal allowance's terms from the settings: the default rate and the wording. */
  allowance: BondAllowanceTerms;
}

/**
 * A bond's withdrawals in the open scenario (FAT-93), under its row in the Assets section. The base scenario has them
 * too: a bond has no default withdrawal.
 */
export function BondWithdrawals({ scenario, bond, caseStartTaxYear, people, withdrawals, onSave, onDelete, allowance }: Props) {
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
    <div className="border-t border-line px-4 py-3 text-sm" role="group" aria-label={`Withdrawals from ${bond.name} in ${scenario.name}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-ink">Withdrawals in {scenario.name}</span>
        {editing !== 'new' && <Button type="button" size="sm" variant="secondary" onClick={() => setEditing('new')}>Add withdrawal</Button>}
      </div>
      {withdrawals.length === 0 && editing !== 'new' && <p className="mt-1 text-ink-muted">None: the bond just grows.</p>}
      <ul className="mt-1 space-y-1">
        {withdrawals.map((e) => (
          <li key={e.id} aria-label={withdrawalSummary(e)}>
            {editing === e.id ? (
              <WithdrawalForm scenario={scenario} bond={bond} caseStartTaxYear={caseStartTaxYear} people={people} allowance={allowance} event={e} onSave={onSave} onDone={() => setEditing(null)} />
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 py-1">
                <span className="text-ink">{withdrawalSummary(e)}</span>
                <span className="flex gap-2">
                  <Button type="button" size="sm" variant="secondary" onClick={() => setEditing(e.id)} aria-label={`Edit ${withdrawalSummary(e)}`}>Edit</Button>
                  <Button type="button" size="sm" variant="secondary" className="text-danger" onClick={() => setDeleting(e)} aria-label={`Delete ${withdrawalSummary(e)}`}>Delete</Button>
                </span>
              </div>
            )}
          </li>
        ))}
      </ul>
      {editing === 'new' && <WithdrawalForm scenario={scenario} bond={bond} caseStartTaxYear={caseStartTaxYear} people={people} allowance={allowance} event={null} onSave={onSave} onDone={() => setEditing(null)} />}
      {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this withdrawal?"
        description={deleting ? `${withdrawalSummary(deleting)}. It’s removed from ${scenario.name} only.` : ''}
        confirmLabel="Delete withdrawal"
        onConfirm={() => deleting && remove(deleting)}
      />
    </div>
  );
}

type Key = 'triggerValue' | 'basis' | 'amount' | 'rate' | 'endTaxYear' | 'increase' | 'increaseRate' | 'method';

const yearOf = (v: string) => (v === '' ? null : Number(v));
const yearValue = (y: number | null | undefined) => (y == null ? '' : String(y));

function WithdrawalForm({ scenario, bond, caseStartTaxYear, people, allowance, event, onSave, onDone }: {
  scenario: Props['scenario']; bond: Bond; caseStartTaxYear: number; people: Props['people']; allowance: BondAllowanceTerms; event: ScenarioEvent | null; onSave: Props['onSave']; onDone: () => void;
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
  const yearSelect = (id: string, k: Key, label: string, value: string, set: (v: string) => void, blank: string | null, hint: string) => (
    <Field id={id} label={label} error={errors[k]} hint={hint}>
      <NativeSelect id={id} value={value} onChange={(e) => set(e.target.value)} {...invalid(id, errors[k])}>
        {blank != null && <option value="">{blank}</option>}
        {years.map((y) => <option key={y} value={String(y)}>{saleYearLabel(y, owners)}</option>)}
      </NativeSelect>
    </Field>
  );
  const box = (id: string, k: Key, label: string, value: string, set: (v: string) => void, hint?: string) => (
    <Field id={id} label={label} error={errors[k]} hint={hint}>
      <Input id={id} inputMode="decimal" value={value} onChange={(e) => set(e.target.value)} {...invalid(id, errors[k])} />
    </Field>
  );

  return (
    <InlineForm label={`${scenario.name}: withdrawal from ${bond.name}`} onSubmit={submit} onCancel={onDone} saving={saving} submitLabel={event ? 'Save withdrawal' : 'Add withdrawal'}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="withdrawal-basis" label="Withdraw" error={errors.basis}>
          <NativeSelect id="withdrawal-basis" value={basis} onChange={(e) => setBasis(e.target.value as BondWithdrawalBasis)}>
            <option value="premiums">A share of the premiums</option>
            <option value="amount">An amount</option>
            <option value="all">Everything (surrender the bond)</option>
          </NativeSelect>
        </Field>
        {yearSelect('withdrawal-first', 'triggerValue', all ? 'Tax year' : 'First tax year', firstYear, setFirstYear, null, 'Taken on 6 April. Ages are on 6 April.')}
        {!all && yearSelect('withdrawal-last', 'endTaxYear', 'Last tax year', endYear, setEndYear, 'Once only', 'Taken each year up to and including this one.')}
      </div>
      {!all && <div className="grid gap-4 sm:grid-cols-3">
        <Field id="withdrawal-method" label="How" error={errors.method}>
          <NativeSelect id="withdrawal-method" value={method} onChange={(e) => setMethod(e.target.value as BondWithdrawalMethod)}>
            <option value="across">Across all the segments</option>
            <option value="segments">By cashing in whole segments</option>
          </NativeSelect>
        </Field>
        {premiums
          ? box('withdrawal-rate', 'rate', 'Share of the premiums (% a year)', rate, setRate, `${allowance.rateText} a year is the allowance: no tax now, until it’s used up.`)
          : box('withdrawal-amount', 'amount', 'Amount (£)', amount, setAmount, 'The first year’s amount. If there’s less left, what’s left is taken.')}
        {!premiums && (
          <Field id="withdrawal-increase" label="Increases" error={errors.increase}>
            <NativeSelect id="withdrawal-increase" value={increase} onChange={(e) => setIncrease(e.target.value as PlanIncreaseType)}>
              {PLAN_INCREASE_TYPES.map((t) => <option key={t} value={t}>{PLAN_INCREASE_LABELS[t]}</option>)}
            </NativeSelect>
          </Field>
        )}
        {!premiums && increase === 'fixed' && box('withdrawal-increase-rate', 'increaseRate', 'Increase (% a year)', increaseRate, setIncreaseRate)}
      </div>}
      <p className="text-sm text-ink-muted">
        {all
          ? 'Every segment is cashed in on 6 April and the bond ends. The gain is what it pays out plus the withdrawals before, less the premiums and the gains already taxed; it’s shared by the owners.'
          : method === 'segments'
            ? 'Enough whole segments are cashed in to cover it (the extra goes to cash too). Each is an equal share of the bond, with its own gain: its share of the value and the withdrawals before, less its share of the premiums and the gains already taxed. The allowance isn’t used.'
            : <>Taken evenly across the segments. Each year’s withdrawals are set against the {allowance.rateText} allowance built up so far; anything over it is a chargeable gain at the end of the policy year, and the allowance starts again.</>}
        {' '}Paid to the owners’ cash reserves by their shares.
      </p>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </InlineForm>
  );
}
