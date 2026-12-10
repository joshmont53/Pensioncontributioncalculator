import { useState, type FormEvent } from 'react';
import {
  LISA_WITHDRAWAL_REASON_LABELS, LISA_WITHDRAWAL_REASONS, PLAN_INCREASE_TYPES, ScenarioEventSaveSchema, ageOn6April, eventParams, isTaxFreeWrapper, isVentureWrapper, taxYearLabel,
  type Investment, type LisaSettings, type LisaWithdrawalReason, type Person, type PlanIncreaseType, type SaleChoice, type ScenarioEvent, type ScenarioEventSave,
} from '@calc/core/cashflow';
import { Button, ConfirmDialog, Field, InlineForm, Input, NativeSelect } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { incomeYearChoices, parseMoney, parsePercent, percentInput } from '../incomes';
import { PLAN_INCREASE_LABELS, saleSummary } from '../investments';
import { formatMoney, formatRate } from '../../format';

interface Props {
  scenario: { id: string; name: string; caseId: string };
  investment: Investment;
  /** The case's first tax year, the default first year of a sale. */
  caseStartTaxYear: number;
  /** The household, for the owners' ages beside each tax year. */
  people: Pick<Person, 'id' | 'firstName' | 'dateOfBirth'>[];
  /** This scenario's sales from the investment. */
  sales: ScenarioEvent[];
  onSave: (id: string | null, values: ScenarioEventSave) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  /** A Lifetime ISA's terms (FAT-97): its sales then have a reason, and the note says when they're charged. */
  lisa?: LisaSettings;
}

/**
 * An investment's sales in the open scenario (FAT-89), under its row in the Assets section. The base scenario has
 * them too: an investment has no default sale.
 */
export function InvestmentSales({ scenario, investment, caseStartTaxYear, people, sales, onSave, onDelete, lisa }: Props) {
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
    <div className="border-t border-line px-4 py-3 text-sm" role="group" aria-label={`Sales from ${investment.name} in ${scenario.name}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-ink">Sales in {scenario.name}</span>
        {editing !== 'new' && <Button type="button" size="sm" variant="secondary" onClick={() => setEditing('new')}>Add sale</Button>}
      </div>
      {sales.length === 0 && editing !== 'new' && <p className="mt-1 text-ink-muted">None: the investment just grows.</p>}
      <ul className="mt-1 space-y-1">
        {sales.map((e) => (
          <li key={e.id} aria-label={saleSummary(e)}>
            {editing === e.id ? (
              <SaleForm scenario={scenario} investment={investment} caseStartTaxYear={caseStartTaxYear} people={people} event={e} onSave={onSave} onDone={() => setEditing(null)} lisa={lisa} />
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 py-1">
                <span className="text-ink">{saleSummary(e)}</span>
                <span className="flex gap-2">
                  <Button type="button" size="sm" variant="secondary" onClick={() => setEditing(e.id)} aria-label={`Edit ${saleSummary(e)}`}>Edit</Button>
                  <Button type="button" size="sm" variant="secondary" className="text-danger" onClick={() => setDeleting(e)} aria-label={`Delete ${saleSummary(e)}`}>Delete</Button>
                </span>
              </div>
            )}
          </li>
        ))}
      </ul>
      {editing === 'new' && <SaleForm scenario={scenario} investment={investment} caseStartTaxYear={caseStartTaxYear} people={people} event={null} onSave={onSave} onDone={() => setEditing(null)} lisa={lisa} />}
      {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this sale?"
        description={deleting ? `${saleSummary(deleting)}. It’s removed from ${scenario.name} only.` : ''}
        confirmLabel="Delete sale"
        onConfirm={() => deleting && remove(deleting)}
      />
    </div>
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

function SaleForm({ scenario, investment, caseStartTaxYear, people, event, onSave, onDone, lisa }: {
  scenario: Props['scenario']; investment: Investment; caseStartTaxYear: number; people: Props['people']; event: ScenarioEvent | null; onSave: Props['onSave']; onDone: () => void;
  lisa?: LisaSettings;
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
    <InlineForm label={`${scenario.name}: sale from ${investment.name}`} onSubmit={submit} onCancel={onDone} saving={saving} submitLabel={event ? 'Save sale' : 'Add sale'}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="sale-sell" label="Sell" error={errors.sell}>
          <NativeSelect id="sale-sell" value={sell} onChange={(e) => setSell(e.target.value as SaleChoice)}>
            <option value="amount">An amount</option>
            <option value="all">Everything</option>
          </NativeSelect>
        </Field>
        {yearSelect('sale-first', 'triggerValue', all ? 'Tax year' : 'First tax year', firstYear, setFirstYear, null, 'Sold at the start of the tax year. Ages are on 6 April.')}
        {!all && yearSelect('sale-last', 'endTaxYear', 'Last tax year', endYear, setEndYear, 'Once only', 'Sold each year up to and including this one.')}
      </div>
      {!all && (
        <div className="grid gap-4 sm:grid-cols-3">
          {box('sale-amount', 'amount', 'Amount (£)', amount, setAmount, 'The first year’s amount. If there’s less left, what’s left is sold.')}
          <Field id="sale-increase" label="Increases" error={errors.increase}>
            <NativeSelect id="sale-increase" value={increase} onChange={(e) => setIncrease(e.target.value as PlanIncreaseType)}>
              {PLAN_INCREASE_TYPES.map((t) => <option key={t} value={t}>{PLAN_INCREASE_LABELS[t]}</option>)}
            </NativeSelect>
          </Field>
          {increase === 'fixed' && box('sale-increase-rate', 'increaseRate', 'Increase (% a year)', increaseRate, setIncreaseRate)}
        </div>
      )}
      {lisa && (
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="sale-reason" label="Reason">
            <NativeSelect id="sale-reason" value={reason} onChange={(e) => setReason(e.target.value as LisaWithdrawalReason)}>
              {LISA_WITHDRAWAL_REASONS.map((r) => <option key={r} value={r}>{LISA_WITHDRAWAL_REASON_LABELS[r]}</option>)}
            </NativeSelect>
          </Field>
        </div>
      )}
      <p className="text-sm text-ink-muted">
        {lisa
          ? `The proceeds go to the owner’s cash reserve, tax-free. No charge from ${lisa.chargeFreeAge}, for a first home (costing up to £450,000, with the account open at least 12 months) or for terminal illness. Otherwise ${formatRate(lisa.chargeRate)} of the amount is taken off, paid from the cash reserve.`
          : isTaxFreeWrapper(investment.wrapper)
            ? 'The proceeds go to the owner’s cash reserve, tax-free: no capital gain.'
            : isVentureWrapper(investment.wrapper)
              ? `The proceeds go to the owner’s cash reserve. Sold from the oldest subscriptions first: inside a subscription’s holding period its relief is withdrawn (up to the relief rate × what it’s sold for).${investment.wrapper === 'vct' ? ' A VCT’s gains are exempt.' : ' The gain is exempt if held for the period with the relief kept; otherwise it’s chargeable.'}`
            : 'The proceeds go to the owners’ cash reserves by their shares. Each sale takes its share of the base cost (the cost × the amount sold ÷ the value then), and the rest is a gain or a loss for capital gains tax.'}
      </p>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </InlineForm>
  );
}
