import { useState, type FormEvent } from 'react';
import {
  LISA_WITHDRAWAL_REASON_LABELS, LISA_WITHDRAWAL_REASONS, PLAN_INCREASE_TYPES, ScenarioEventSaveSchema, ageOn6April, eventParams, isTaxFreeWrapper, isVentureWrapper, taxYearLabel,
  type Investment, type LisaSettings, type LisaWithdrawalReason, type Person, type PlanIncreaseType, type SaleChoice, type ScenarioEvent, type ScenarioEventSave,
} from '@calc/core/cashflow';
import { ChoiceField, ConfirmDialog, Field, NativeSelect, SubCard, SubForm } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { incomeYearChoices, parseMoney, parsePercent, percentInput } from '../incomes';
import { PLAN_INCREASE_LABELS, saleSummary, salesFor } from '../investments';
import { formatRate } from '../../format';
import { PanelInput } from './panelFields';

type ScenarioRef = { id: string; name: string; caseId: string };

interface Props {
  /** The scenarios the investment is in (one new in a scenario is only in that one). */
  scenarios: ScenarioRef[];
  /** The scenario shown first: the open one. */
  scenarioId: string;
  investment: Investment;
  /** The case's first tax year, the default first year of a sale. */
  caseStartTaxYear: number;
  /** The household, for the owners' ages beside each tax year. */
  people: Pick<Person, 'id' | 'firstName' | 'dateOfBirth'>[];
  /** The case's scenario events: each scenario's sales from the investment are picked out. */
  events: readonly ScenarioEvent[];
  onSave: (id: string | null, values: ScenarioEventSave) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  /** A Lifetime ISA's terms in a scenario (FAT-97): its sales then have a reason, and the note says when they're charged. */
  lisa?: (scenarioId: string) => LisaSettings;
}

/**
 * An investment's sales in each scenario (FAT-89; a sub-card as the FactAssets board from FAT-188): pills choose the
 * scenario, Base included (an investment has no default sale).
 */
export function InvestmentSales({ scenarios, scenarioId, investment, caseStartTaxYear, people, events, onSave, onDelete, lisa }: Props) {
  const [sel, setSel] = useState(scenarios.some((s) => s.id === scenarioId) ? scenarioId : scenarios[0]?.id ?? '');
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [deleting, setDeleting] = useState<ScenarioEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const scenario = scenarios.find((s) => s.id === sel);
  if (!scenario) return null;
  const sales = salesFor(events, scenario.id, investment.id);
  const current = editing && editing !== 'new' ? sales.find((e) => e.id === editing) ?? null : null;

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
      title="Sales in each scenario"
      addLabel="Add sale"
      adding={editing !== null}
      onAdd={() => setEditing(editing === null ? 'new' : null)}
      scenarios={scenarios}
      scenarioId={sel}
      onScenario={(id) => { setSel(id); setEditing(null); setError(null); }}
      items={sales.map((e) => ({ key: e.id, text: saleSummary(e), editLabel: `Edit ${saleSummary(e)}`, onEdit: () => setEditing(e.id) }))}
      empty={`None in ${scenario.name}: the investment just grows.`}
      form={editing !== null && (
        <SaleForm
          key={`${sel}:${editing}`} scenario={scenario} investment={investment} caseStartTaxYear={caseStartTaxYear} people={people} event={current}
          onSave={onSave} onDone={() => setEditing(null)} lisa={lisa?.(scenario.id)} onDelete={current ? () => setDeleting(current) : undefined}
        />
      )}
    >
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this sale?"
        description={deleting ? `${saleSummary(deleting)}. It’s removed from ${scenario.name} only.` : ''}
        confirmLabel="Delete sale"
        onConfirm={() => deleting && remove(deleting)}
      />
    </SubCard>
  );
}

type Key = 'triggerValue' | 'sell' | 'amount' | 'endTaxYear' | 'increase' | 'increaseRate';

const yearOf = (v: string) => (v === '' ? null : Number(v));
const yearValue = (y: number | null | undefined) => (y == null ? '' : String(y));

/** "2030/31 · Ann 60, Bob 62": the tax year with each owner's age on 6 April (owners without a date of birth left out). */
export function saleYearLabel(year: number, owners: Pick<Person, 'firstName' | 'dateOfBirth'>[]): string {
  const ages = owners.filter((o) => o.dateOfBirth).map((o) => `${o.firstName} ${ageOn6April(o.dateOfBirth as string, year)}`);
  return ages.length ? `${taxYearLabel(year)} · ${ages.join(', ')}` : taxYearLabel(year);
}

/** The Increases pills, as the boards. */
const INCREASE_PILLS: Partial<Record<PlanIncreaseType, string>> = { none: 'None', cpi: 'CPI', fixed: 'Fixed rate' };

function SaleForm({ scenario, investment, caseStartTaxYear, people, event, onSave, onDone, onDelete, lisa }: {
  scenario: ScenarioRef; investment: Investment; caseStartTaxYear: number; people: Props['people']; event: ScenarioEvent | null; onSave: Props['onSave']; onDone: () => void;
  onDelete?: () => void; lisa?: LisaSettings;
}) {
  const current = event ? eventParams(event) : null;
  const p = (current?.ok && current.eventType === 'investment_sale' ? current.params : {}) as Record<string, unknown>;
  const [sell, setSell] = useState<SaleChoice>((p.sell as SaleChoice) ?? 'amount');
  const [firstYear, setFirstYear] = useState(yearValue(event?.triggerValue ?? caseStartTaxYear));
  const [amount, setAmount] = useState(p.amount == null ? '' : String(p.amount));
  const [endYear, setEndYear] = useState(yearValue(p.endTaxYear as number | null));
  const [increase, setIncrease] = useState<PlanIncreaseType>((p.increase as PlanIncreaseType) ?? 'none');
  const [increaseRate, setIncreaseRate] = useState(percentInput((p.increaseRate as number | null) ?? null));
  const [reason, setReason] = useState<LisaWithdrawalReason>((p.reason as LisaWithdrawalReason) ?? 'other');
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const all = sell === 'all';
  const values = {
    caseId: scenario.caseId, scenarioId: scenario.id, personId: null, eventType: 'investment_sale', investmentId: investment.id,
    triggerKind: 'tax_year', triggerValue: yearOf(firstYear) as number,
    params: {
      ...(all
        ? { sell, amount: null, endTaxYear: null, increase: 'none', increaseRate: null }
        : { sell, amount: parseMoney(amount) ?? null, endTaxYear: yearOf(endYear), increase, increaseRate: increase === 'fixed' ? parsePercent(increaseRate) ?? null : null }),
      // a Lifetime ISA's reason (FAT-97); other accounts keep the default
      ...(lisa ? { reason } : {}),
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
    <SubForm label={`${scenario.name}: sale from ${investment.name}`} onSubmit={submit} onCancel={onDone} saving={saving} onDelete={onDelete}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <ChoiceField id="sale-sell" label="Sell" options={[{ value: 'amount', label: 'An amount' }, { value: 'all', label: 'All of it' }]} value={sell} onChange={setSell} error={errors.sell} />
        </div>
        {!all && <PanelInput id="sale-amount" label="Amount a year" kind="money" value={amount} onChange={setAmount} error={errors.amount} hint="The first year’s amount. If there’s less left, what’s left is sold." />}
        {yearSelect('sale-first', 'triggerValue', all ? 'Tax year' : 'First tax year', firstYear, setFirstYear, null, 'Sold at the start of the tax year. Ages are on 6 April.')}
        {!all && yearSelect('sale-last', 'endTaxYear', 'Last tax year', endYear, setEndYear, 'Once only', 'Sold each year up to and including this one.', true)}
        {!all && (
          <div className="sm:col-span-2">
            <ChoiceField id="sale-increase" label="Increases" options={PLAN_INCREASE_TYPES.map((t) => ({ value: t, label: INCREASE_PILLS[t] ?? PLAN_INCREASE_LABELS[t] }))} value={increase} onChange={setIncrease} error={errors.increase} />
          </div>
        )}
        {!all && increase === 'fixed' && <PanelInput id="sale-increase-rate" label="Increase a year" kind="pct" value={increaseRate} onChange={setIncreaseRate} error={errors.increaseRate} />}
        {lisa && (
          <div className="sm:col-span-2">
            <ChoiceField
              id="sale-reason" label="Reason (Lifetime ISA only)" options={LISA_WITHDRAWAL_REASONS.map((r) => ({ value: r, label: LISA_WITHDRAWAL_REASON_LABELS[r] }))}
              value={reason} onChange={setReason} hint={`Other reasons pay the ${formatRate(lisa.chargeRate)} withdrawal charge`}
            />
          </div>
        )}
      </div>
      <p className="text-[12.5px] leading-snug text-ink-muted">
        {lisa
          ? `The proceeds go to the owner’s cash reserve, tax-free. No charge from ${lisa.chargeFreeAge}, for a first home (costing up to £450,000, with the account open at least 12 months) or for terminal illness. Otherwise ${formatRate(lisa.chargeRate)} of the amount is taken off, paid from the cash reserve.`
          : isTaxFreeWrapper(investment.wrapper)
            ? 'The proceeds go to the owner’s cash reserve, tax-free: no capital gain.'
            : isVentureWrapper(investment.wrapper)
              ? `The proceeds go to the owner’s cash reserve. Sold from the oldest subscriptions first: inside a subscription’s holding period its relief is withdrawn (up to the relief rate × what it’s sold for).${investment.wrapper === 'vct' ? ' A VCT’s gains are exempt.' : ' The gain is exempt if held for the period with the relief kept; otherwise it’s chargeable.'}`
            : 'The proceeds go to the owners’ cash reserves by their shares. Each sale takes its share of the base cost (the cost × the amount sold ÷ the value then), and the rest is a gain or a loss for capital gains tax.'}
      </p>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </SubForm>
  );
}
