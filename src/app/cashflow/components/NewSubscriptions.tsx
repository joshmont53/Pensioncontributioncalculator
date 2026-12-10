import { useState, type FormEvent } from 'react';
import {
  PLAN_INCREASE_TYPES, ScenarioEventSaveSchema, eventParams, type Investment, type Person, type PlanIncreaseType, type ScenarioEvent, type ScenarioEventSave, type VentureScheme,
  type VentureSettings,
} from '@calc/core/cashflow';
import { Button, ConfirmDialog, Field, InlineForm, Input, Label, NativeSelect, Switch } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { incomeYearChoices, parseMoney, parsePercent, percentInput } from '../incomes';
import { PLAN_INCREASE_LABELS, subscriptionSummary, ventureTermsText } from '../investments';
import { saleYearLabel } from './InvestmentSales';

interface Props {
  scenario: { id: string; name: string; caseId: string };
  investment: Investment;
  scheme: VentureScheme;
  caseStartTaxYear: number;
  /** The household, for the owner's age beside each tax year. */
  people: Pick<Person, 'id' | 'firstName' | 'dateOfBirth'>[];
  /** This scenario's new subscriptions to the holding. */
  subscriptions: ScenarioEvent[];
  terms: VentureSettings;
  onSave: (id: string | null, values: ScenarioEventSave) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

/**
 * New VCT, EIS or SEIS subscriptions in the open scenario (FAT-98), under the holding's row in the Assets section: each
 * year's subscription is its own lot, paid from the owner's income on 6 April.
 */
export function NewSubscriptions({ scenario, investment, scheme, caseStartTaxYear, people, subscriptions, terms, onSave, onDelete }: Props) {
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [deleting, setDeleting] = useState<ScenarioEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const form = (e: ScenarioEvent | null) => (
    <SubscriptionForm scenario={scenario} investment={investment} scheme={scheme} caseStartTaxYear={caseStartTaxYear} people={people} event={e} terms={terms} onSave={onSave} onDone={() => setEditing(null)} />
  );

  async function remove(e: ScenarioEvent) {
    setError(null);
    try {
      await onDelete(e.id);
    } catch (err) {
      setError(toRepositoryError(err).message);
    }
  }

  return (
    <div className="border-t border-line px-4 py-3 text-sm" role="group" aria-label={`New subscriptions to ${investment.name} in ${scenario.name}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-ink">New subscriptions in {scenario.name}</span>
        {editing !== 'new' && <Button type="button" size="sm" variant="secondary" onClick={() => setEditing('new')}>Add new subscription</Button>}
      </div>
      {subscriptions.length === 0 && editing !== 'new' && <p className="mt-1 text-ink-muted">None.</p>}
      <ul className="mt-1 space-y-1">
        {subscriptions.map((e) => (
          <li key={e.id} aria-label={subscriptionSummary(e)}>
            {editing === e.id ? form(e) : (
              <div className="flex flex-wrap items-center justify-between gap-2 py-1">
                <span className="text-ink">{subscriptionSummary(e)}</span>
                <span className="flex gap-2">
                  <Button type="button" size="sm" variant="secondary" onClick={() => setEditing(e.id)} aria-label={`Edit ${subscriptionSummary(e)}`}>Edit</Button>
                  <Button type="button" size="sm" variant="secondary" className="text-danger" onClick={() => setDeleting(e)} aria-label={`Delete ${subscriptionSummary(e)}`}>Delete</Button>
                </span>
              </div>
            )}
          </li>
        ))}
      </ul>
      {editing === 'new' && form(null)}
      {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this subscription?"
        description={deleting ? `${subscriptionSummary(deleting)}. It’s removed from ${scenario.name} only.` : ''}
        confirmLabel="Delete subscription"
        onConfirm={() => deleting && remove(deleting)}
      />
    </div>
  );
}

type Key = 'triggerValue' | 'amount' | 'endTaxYear' | 'increase' | 'increaseRate' | 'carryBack';

const yearOf = (v: string) => (v === '' ? null : Number(v));
const yearValue = (y: number | null | undefined) => (y == null ? '' : String(y));

function SubscriptionForm({ scenario, investment, scheme, caseStartTaxYear, people, event, terms, onSave, onDone }: {
  scenario: Props['scenario']; investment: Investment; scheme: VentureScheme; caseStartTaxYear: number; people: Props['people']; event: ScenarioEvent | null;
  terms: VentureSettings; onSave: Props['onSave']; onDone: () => void;
}) {
  const current = event ? eventParams(event) : null;
  const p = (current?.ok && current.eventType === 'investment_subscription' ? current.params : {}) as Record<string, unknown>;
  const [firstYear, setFirstYear] = useState(yearValue(event?.triggerValue ?? caseStartTaxYear));
  const [amount, setAmount] = useState(p.amount == null ? '' : String(p.amount));
  const [endYear, setEndYear] = useState(yearValue(p.endTaxYear as number | null));
  const [increase, setIncrease] = useState<PlanIncreaseType>((p.increase as PlanIncreaseType) ?? 'none');
  const [increaseRate, setIncreaseRate] = useState(percentInput((p.increaseRate as number | null) ?? null));
  const [carryBack, setCarryBack] = useState(Boolean(p.carryBack));
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // a VCT subscription can't be carried back (EIS and SEIS can: ITA 2007 ss158(3), 257AB(5))
  const canCarryBack = scheme !== 'vct';
  const values = {
    caseId: scenario.caseId, scenarioId: scenario.id, personId: null, eventType: 'investment_subscription', investmentId: investment.id,
    triggerKind: 'tax_year', triggerValue: yearOf(firstYear) as number,
    params: {
      amount: parseMoney(amount) ?? null, endTaxYear: yearOf(endYear), increase, increaseRate: increase === 'fixed' ? parsePercent(increaseRate) ?? null : null,
      carryBack: canCarryBack && carryBack,
    },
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

  const owners = investment.owners.map((o) => people.find((x) => x.id === o.personId)).filter((x) => x != null);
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
    <InlineForm label={`${scenario.name}: new subscription to ${investment.name}`} onSubmit={submit} onCancel={onDone} saving={saving} submitLabel={event ? 'Save subscription' : 'Add new subscription'}>
      <div className="grid gap-4 sm:grid-cols-3">
        {box('subscription-amount', 'amount', 'Amount (£)', amount, setAmount, 'The first year’s amount.')}
        {yearSelect('subscription-first', 'triggerValue', 'First tax year', firstYear, setFirstYear, null, 'Subscribed on 6 April. Ages are on 6 April.')}
        {yearSelect('subscription-last', 'endTaxYear', 'Last tax year', endYear, setEndYear, 'Once only', 'Subscribed each year up to and including this one.')}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="subscription-increase" label="Increases" error={errors.increase}>
          <NativeSelect id="subscription-increase" value={increase} onChange={(e) => setIncrease(e.target.value as PlanIncreaseType)}>
            {PLAN_INCREASE_TYPES.map((t) => <option key={t} value={t}>{PLAN_INCREASE_LABELS[t]}</option>)}
          </NativeSelect>
        </Field>
        {increase === 'fixed' && box('subscription-increase-rate', 'increaseRate', 'Increase (% a year)', increaseRate, setIncreaseRate)}
        {canCarryBack && (
          <div className="flex items-start gap-3 pt-7">
            <Switch id="subscription-carry-back" checked={carryBack} onCheckedChange={setCarryBack} />
            <Label htmlFor="subscription-carry-back">Carry back to the previous year</Label>
          </div>
        )}
      </div>
      <p className="text-sm text-ink-muted">
        {ventureTermsText(scheme, terms)} Paid from the owner’s income on 6 April, and each year’s subscription has its own holding clock.
        {canCarryBack ? ' Carried back, the relief comes off the previous year’s tax, when that year is projected.' : ''}
      </p>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </InlineForm>
  );
}
