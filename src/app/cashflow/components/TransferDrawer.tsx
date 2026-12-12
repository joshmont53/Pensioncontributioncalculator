import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ScenarioEventSaveSchema, type Person, type ScenarioEvent, type ScenarioEventSave, type TransferParams } from '@calc/core/cashflow';
import { ChoiceField, Field, InlineError, Label, NativeSelect, RecordPanel, Switch } from '../../kit';
import { cn } from '../../components/ui/utils';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { incomeYearChoices, parseMoney, parsePercent, percentInput } from '../incomes';
import {
  NOT_FROM_VENTURE, isVenturePlan, pairKind, planMeta, transferParams, whatHappens,
  type FormKind, type HappenTerms, type PairKind, type TransferPlan,
} from '../transferPage';
import { saleYearLabel } from './InvestmentSales';
import { PanelInput } from './panelFields';

const FORM_ID = 'transfer-form';

export interface TransferDrawerProps {
  open: boolean;
  onClose: () => void;
  caseId: string;
  scenario: { id: string; name: string };
  /** The plans the scenario sees (transferPlans). */
  plans: TransferPlan[];
  people: Person[];
  caseStartTaxYear: number;
  /** The transfer being edited; null to add one. */
  event: ScenarioEvent | null;
  /** Adding: the plans to start from, e.g. back from adding a new plan. */
  initial?: { from?: string | null; to?: string | null };
  terms: (year: number) => HappenTerms;
  /** Where "+ A new plan" goes, for the plan the money leaves. */
  newPlanHref: (from: TransferPlan) => string;
  onSave: (id: string | null, values: ScenarioEventSave) => Promise<void>;
  onDelete?: () => void;
}

type Basis = 'none' | 'rate' | 'amount';
type Key = 'targetAssetId' | 'triggerValue' | 'amount' | 'exitCharge' | 'adviserFee' | 'feeFrom' | 'monthsOutOfMarket' | 'method' | 'segments' | 'blockTransfer';

const whole = (t: string) => (t.trim() === '' ? 0 : /^\d+$/.test(t.trim()) ? Number(t) : Number.NaN);
const chargeText = (c: TransferParams['exitCharge']) => (c == null ? '' : c.basis === 'rate' ? percentInput(c.value) : String(c.value));
const chargeOf = (basis: Basis, text: string) =>
  basis === 'none' ? null : { basis, value: (basis === 'rate' ? parsePercent(text) : parseMoney(text)) ?? Number.NaN };
const BASIS: { value: Basis; label: string }[] = [{ value: 'none', label: 'None' }, { value: 'rate', label: 'A rate' }, { value: 'amount', label: 'An amount' }];

/** The board's sections for each kind of transfer: which of the engine's fields it shows. */
const SHOWS: Record<FormKind, { exit: boolean; fee: boolean; months: boolean }> = {
  pension: { exit: true, fee: true, months: true },
  bedisa: { exit: false, fee: true, months: true },
  bedsipp: { exit: false, fee: true, months: true },
  gia: { exit: false, fee: true, months: true },
  isa: { exit: false, fee: true, months: true },
  cash: { exit: false, fee: false, months: false },
  cashisa: { exit: false, fee: false, months: false },
  bond: { exit: false, fee: true, months: false },
};

/**
 * Add or edit one of a scenario's transfers (FAT-189, board Transfers): pick where the money comes from, then where
 * it goes (plans it can't go to are greyed, with the reason), then the details the kind of transfer has, with what
 * happens. Only that scenario changes. Fields the board leaves out of a kind keep whatever was saved before.
 */
export function TransferDrawer(props: TransferDrawerProps) {
  const { open, onClose, scenario, event } = props;
  return (
    <RecordPanel
      open={open}
      onOpenChange={(o) => !o && onClose()}
      kicker="Transfers"
      title={event ? `Edit a transfer in ${scenario.name}` : `Add a transfer to ${scenario.name}`}
      description={event ? `Only ${scenario.name} changes.` : `Only ${scenario.name} changes. Copy it to other scenarios once saved.`}
      saveLabel={event ? 'Save changes' : 'Add transfer'}
      formId={FORM_ID}
      onDelete={props.onDelete}
    >
      {open && <DrawerBody key={event?.id ?? `new:${props.initial?.from ?? ''}:${props.initial?.to ?? ''}`} {...props} />}
    </RecordPanel>
  );
}

function DrawerBody({ caseId, scenario, plans, people, caseStartTaxYear, event, initial, terms, newPlanHref, onSave, onClose }: TransferDrawerProps) {
  const p = event ? transferParams(event) : null;
  const sources = plans;
  const [fromId, setFromId] = useState(event?.assetId ?? initial?.from ?? sources.find((x) => !isVenturePlan(x))?.id ?? '');
  const [toId, setToId] = useState<string | null>(event?.targetAssetId ?? initial?.to ?? null);
  const [year, setYear] = useState(String(event?.triggerValue ?? caseStartTaxYear));
  const [all, setAll] = useState(p ? p.amount === 'all' : false);
  const [amount, setAmount] = useState(p && p.amount !== 'all' ? String(p.amount) : '');
  const [exitBasis, setExitBasis] = useState<Basis>(p?.exitCharge?.basis ?? 'none');
  const [exitValue, setExitValue] = useState(chargeText(p?.exitCharge ?? null));
  const [feeBasis, setFeeBasis] = useState<Basis>(p?.adviserFee?.basis ?? 'none');
  const [feeValue, setFeeValue] = useState(chargeText(p?.adviserFee ?? null));
  const [feeFrom, setFeeFrom] = useState<'transfer' | 'cash'>(p?.feeFrom ?? 'transfer');
  const [months, setMonths] = useState(String(p?.monthsOutOfMarket ?? 0));
  const [follow, setFollow] = useState(p?.redirectContributions ?? true);
  const [block, setBlock] = useState(p?.blockTransfer ?? false);
  const [method, setMethod] = useState<'in_specie' | 'cash'>(p?.method === 'cash' ? 'cash' : 'in_specie');
  const [segments, setSegments] = useState(p?.segments == null ? '' : String(p.segments));
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const src = plans.find((x) => x.id === fromId) ?? null;
  const tgt = toId ? plans.find((x) => x.id === toId) ?? null : null;
  const pair = src && tgt ? pairKind(src, tgt, plans, people, scenario.name) : null;
  const kind = pair && !('no' in pair) ? pair : null;
  const shows = kind ? SHOWS[kind.form] : null;
  const bondMove = kind?.method ?? null;
  const assign = bondMove === 'assign_to_spouse';
  const moveAll = bondMove != null || all;

  // a field the board leaves out of this kind keeps what was saved (nothing, when adding)
  const exitCharge = shows?.exit ? chargeOf(exitBasis, exitValue) : p?.exitCharge ?? null;
  const months0 = shows?.months && !assign ? whole(months) : assign ? 0 : p?.monthsOutOfMarket ?? 0;
  const values = src && tgt ? ({
    caseId, scenarioId: scenario.id, personId: src.owners.length === 1 ? src.owners[0].personId : null, eventType: 'transfer', assetId: src.id, targetAssetId: tgt.id,
    triggerKind: 'tax_year', triggerValue: Number(year),
    params: {
      amount: moveAll ? 'all' : parseMoney(amount) ?? Number.NaN,
      exitCharge: assign ? null : exitCharge,
      adviserFee: shows?.fee ? chargeOf(feeBasis, feeValue) : p?.adviserFee ?? null,
      feeFrom: assign ? 'cash' : shows?.fee ? feeFrom : p?.feeFrom ?? 'transfer',
      monthsOutOfMarket: months0,
      redirectContributions: kind?.form === 'pension' && all ? follow : false,
      blockTransfer: kind?.form === 'pension' ? block : false,
      method: bondMove ?? (kind?.form === 'gia' ? method : null),
      segments: bondMove === 'surrender' && segments.trim() !== '' ? whole(segments) : null,
    },
  } as ScenarioEventSave) : null;

  function pickFrom(id: string) {
    setFromId(id);
    setToId(null);
    setErrors({});
  }
  function pickTo(id: string) {
    setToId(id);
    setErrors({});
    // the board's starting choice: Bed and SIPP pays in the most that gets tax relief, the rest an amount
    const t = plans.find((x) => x.id === id);
    const k = src && t ? pairKind(src, t, plans, people, scenario.name) : null;
    if (!event && k && !('no' in k)) setAll(k.form === 'bedsipp');
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (!values || !kind) {
      setErrors({ targetAssetId: src && isVenturePlan(src) ? NOT_FROM_VENTURE : 'Choose where the money goes' });
      return;
    }
    const r = ScenarioEventSaveSchema.safeParse(values);
    const errs: Partial<Record<Key, string>> = {};
    if (!r.success) {
      for (const i of r.error.issues) {
        const k = String(i.path[0] === 'params' ? i.path[1] : i.path[0]) as Key;
        errs[k] ??= i.message;
      }
    }
    if (kind.form === 'pension' && block && !(all && tgt?.scenarioId)) errs.blockTransfer ??= `Only for everything, into a plan new in ${scenario.name} with nothing else transferred in`;
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setError(null);
    setSaving(true);
    try {
      await onSave(event?.id ?? null, values);
      onClose();
    } catch (err) {
      setError(toRepositoryError(err).message);
    } finally {
      setSaving(false);
    }
  }

  const targets = src && !isVenturePlan(src)
    ? plans.filter((x) => x.id !== src.id && !isVenturePlan(x))
      .map((x) => ({ plan: x, k: pairKind(src, x, plans, people, scenario.name) }))
      .sort((a, b) => Number('no' in a.k) - Number('no' in b.k))
    : [];

  const holders = src ? people.filter((h) => src.owners.some((o) => o.personId === h.id)) : [];
  const years = incomeYearChoices(caseStartTaxYear, [event?.triggerValue ?? null]);
  const yearField = (
    <Field id="transfer-year" label="Tax year" error={errors.triggerValue}>
      <NativeSelect id="transfer-year" value={year} onChange={(e) => setYear(e.target.value)} {...invalid('transfer-year', errors.triggerValue)}>
        {years.map((y) => <option key={y} value={String(y)}>{saleYearLabel(y, holders)}</option>)}
      </NativeSelect>
    </Field>
  );
  const allLabel = kind?.kind === 'bed_and_isa' || kind?.kind === 'cash_to_isa' ? 'The rest of the ISA allowance' : 'All of it';
  const amountField = (label: string, hint?: string) => <PanelInput id="transfer-amount" label={label} kind="money" value={amount} onChange={setAmount} error={errors.amount} hint={hint} />;
  const transferChoice = (
    <Wide>
      <ChoiceField id="transfer-amount-choice" label="Transfer" value={all ? 'all' : 'amount'} onChange={(v) => setAll(v === 'all')}
        options={[{ value: 'all', label: allLabel }, { value: 'amount', label: 'An amount' }]} />
    </Wide>
  );
  const amountAndYear = (label = 'Amount', hint?: string) => (
    <>
      {transferChoice}
      {!all && amountField(label, hint)}
      {yearField}
    </>
  );
  const charge = (id: string, k: 'exitCharge' | 'adviserFee', label: string, valueLabel: string, basis: Basis, setBasis: (b: Basis) => void, value: string, setValue: (v: string) => void, hint?: string) => (
    <>
      <Wide><ChoiceField id={id} label={label} value={basis} onChange={setBasis} options={BASIS} hint={basis === 'none' ? undefined : hint} /></Wide>
      {basis !== 'none' && <PanelInput id={`${id}-value`} label={valueLabel} kind={basis === 'rate' ? 'pct' : 'money'} value={value} onChange={setValue} error={errors[k]} />}
    </>
  );
  const fee = (opts: { from?: boolean } = {}) => (
    <>
      {charge('transfer-fee', 'adviserFee', 'Adviser fee', 'Fee', feeBasis, setFeeBasis, feeValue, setFeeValue, assign ? 'Paid from cash: taking it from the bond would be a withdrawal.' : undefined)}
      {opts.from !== false && feeBasis !== 'none' && (
        <Wide>
          <ChoiceField id="transfer-fee-from" label="Fee paid from" value={feeFrom} onChange={setFeeFrom} error={errors.feeFrom}
            options={[{ value: 'transfer', label: 'The transfer' }, { value: 'cash', label: 'Cash' }]} />
        </Wide>
      )}
    </>
  );
  const monthsField = (
    <PanelInput id="transfer-months" label="Months out of the market" kind="num" value={months} onChange={setMonths} error={errors.monthsOutOfMarket} hint="0 to 12: no growth on the money moved for those months" />
  );
  const costs = (title = 'Costs') => <Section title={title}>{fee()}{monthsField}</Section>;
  const toggle = (id: string, checked: boolean, set: (v: boolean) => void, text: string, hint?: string, err?: string) => (
    <Wide>
      <div className="flex items-start gap-2.5">
        <Switch id={id} checked={checked} onCheckedChange={set} aria-invalid={err ? true : undefined} />
        <Label htmlFor={id} className="text-[13.5px] font-normal leading-snug text-ink">{text}</Label>
      </div>
      {hint && !err && <p className="mt-1 text-xs text-ink-muted">{hint}</p>}
      {err && <p className="mt-1 text-sm text-danger">{err}</p>}
    </Wide>
  );

  const details = (k: PairKind): ReactNode => {
    switch (k.form) {
      case 'pension':
        return (
          <>
            <Section title="Amount and timing">{amountAndYear()}</Section>
            <Section title="Charges and fees">
              {charge('transfer-exit', 'exitCharge', 'Exit charge', 'Charge', exitBasis, setExitBasis, exitValue, setExitValue)}
              {fee()}
              {monthsField}
            </Section>
            <Section title="After the transfer">
              {all && toggle('transfer-follow', follow, setFollow, 'Contributions follow the money after a full transfer')}
              {toggle('transfer-block', block, setBlock, 'Block transfer: keeps protected tax-free cash and pension age', 'Only into a new plan that nothing else is transferred into', errors.blockTransfer)}
            </Section>
          </>
        );
      case 'bedisa':
        return <><Section title="Amount and timing">{amountAndYear('Amount into the ISA', 'Net: enough is sold to cover costs and CGT too')}</Section>{costs()}</>;
      case 'bedsipp':
        return (
          <>
            <Section title="Amount and timing">
              <Wide>
                <ChoiceField id="transfer-amount-choice" label="Pay in" value={all ? 'all' : 'amount'} onChange={(v) => setAll(v === 'all')}
                  options={[{ value: 'amount', label: 'An amount (net)' }, { value: 'all', label: 'The most that gets tax relief' }]} />
              </Wide>
              {!all && amountField('Net amount into the pension', 'The provider adds basic rate tax. Enough is sold to cover costs and CGT too.')}
              {yearField}
            </Section>
            {costs()}
          </>
        );
      case 'gia':
        return (
          <>
            <Section title="How">
              <Wide>
                <ChoiceField id="transfer-method" label="Method" value={method} onChange={setMethod} error={errors.method}
                  hint="In specie is not a sale: the base cost moves with it. In cash is a sale with CGT."
                  options={[{ value: 'in_specie', label: 'In specie' }, { value: 'cash', label: 'In cash' }]} />
              </Wide>
              {amountAndYear()}
            </Section>
            {costs()}
          </>
        );
      case 'isa':
        return <><Section title="Amount and timing">{amountAndYear()}</Section>{costs()}</>;
      case 'cash':
        return <Section title="Amount and timing">{amountAndYear()}</Section>;
      case 'cashisa':
        return <Section title="Amount and timing">{amountAndYear('Amount into the ISA')}</Section>;
      case 'bond': {
        const no = 'The bond it goes to decides: ';
        return (
          <>
            <Section title="How">
              <Wide>
                <ChoiceField id="transfer-bond-method" label="Method" value={bondMove ?? 'surrender'} onChange={() => undefined}
                  options={[
                    { value: 'surrender', label: 'Surrender into another bond', disabled: bondMove !== 'surrender', title: bondMove !== 'surrender' ? `${no}it belongs to the other client` : undefined },
                    { value: 'assign_to_spouse', label: 'Assign to the other client', disabled: bondMove !== 'assign_to_spouse', title: bondMove !== 'assign_to_spouse' ? `${no}it has the same owners` : undefined },
                  ]} />
              </Wide>
              {bondMove === 'surrender' && (
                <PanelInput id="transfer-segments" label="Segments in the new premium" kind="num" value={segments} onChange={setSegments} error={errors.segments} optional
                  hint="Leave blank for as many as the surrendered bond had." />
              )}
              {yearField}
            </Section>
            <Section title="Costs">{fee({ from: !assign })}</Section>
          </>
        );
      }
    }
  };

  const happen = kind && src && tgt && values ? (() => {
    const r = ScenarioEventSaveSchema.safeParse(values);
    const x = r.success ? (r.data.params as TransferParams) : null;
    return x ? whatHappens(src, tgt, kind, x, Number(year), terms(Number(year)), people) : null;
  })() : null;

  const tile = (on: boolean, greyed: boolean) => cn(
    'w-full rounded-[10px] border px-2.5 py-2 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-brand/30',
    on ? 'border-brand bg-brand-soft' : 'border-line bg-surface hover:border-ink-muted',
    greyed ? 'text-ink-muted' : 'text-ink',
  );

  return (
    <form id={FORM_ID} onSubmit={submit} noValidate aria-label={event ? 'Edit transfer' : 'Add transfer'}>
      <h3 className="text-sm font-semibold text-ink">1. From</h3>
      <div role="group" aria-label="From" className="mt-2 grid grid-cols-2 gap-2">
        {sources.map((x) => (
          <button key={x.id} type="button" aria-pressed={x.id === fromId} onClick={() => pickFrom(x.id)} className={tile(x.id === fromId, isVenturePlan(x))}>
            <span className="block text-[13.5px] font-medium">{x.name}</span>
            <span className="block text-xs text-ink-muted tabular-nums">{planMeta(x, people)}</span>
          </button>
        ))}
      </div>
      {sources.length === 0 && <p className="mt-2 text-sm text-ink-muted">No plans in {scenario.name} yet. Add pensions and assets first.</p>}
      {src && isVenturePlan(src) && (
        <p role="note" className="mt-2.5 rounded-lg bg-warn-soft px-2.5 py-2 text-[13px] text-warn">Nothing can be transferred out of a VCT, EIS or SEIS. To take money out, add a sale on the holding.</p>
      )}

      <h3 className="mt-[18px] text-sm font-semibold text-ink">2. To</h3>
      <p className="mt-0.5 text-[12.5px] text-ink-muted">Any plan, existing or new in {scenario.name}. Plans it can’t go to are greyed, with the reason.</p>
      <div role="group" aria-label="To" className="mt-2 grid gap-1.5">
        {targets.map(({ plan: x, k }) => {
          const no = 'no' in k;
          return (
            <button
              key={x.id} type="button" aria-pressed={x.id === toId} aria-disabled={no || undefined} onClick={() => !no && pickTo(x.id)}
              className={cn(tile(x.id === toId, no), 'flex justify-between gap-3', no && 'cursor-not-allowed')}
            >
              <span>
                <span className="block text-[13.5px] font-medium">{x.name}</span>
                <span className="block text-xs text-ink-muted tabular-nums">{planMeta(x, people, `new in ${scenario.name}`)}</span>
              </span>
              <span className="max-w-[230px] text-right text-xs">{no ? k.no : k.label}</span>
            </button>
          );
        })}
        {src && !isVenturePlan(src) && (
          <Link to={newPlanHref(src)} className="rounded-[10px] border border-dashed border-line-strong px-2.5 py-2 text-[13.5px] font-medium text-brand">
            + A new plan in {scenario.name}
            <span className="block text-xs font-normal text-ink-muted">
              Opens {src.kind === 'dc' ? 'Pensions' : 'Add asset'} with “new in this scenario” ticked; it starts at nil and comes back here
            </span>
          </Link>
        )}
      </div>
      {errors.targetAssetId && <p role="alert" className="mt-2 text-sm text-danger">{errors.targetAssetId}</p>}

      {kind ? (
        <>
          <div className="mt-[18px] rounded-[10px] bg-brand-soft px-3 py-2.5">
            <p className="text-sm font-semibold text-brand">This is a {kind.label}</p>
            <p className="mt-0.5 text-[12.5px] text-ink-2">{kind.why}</p>
          </div>
          <h3 className="mt-[18px] text-sm font-semibold text-ink">3. Details</h3>
          {details(kind)}
          <section aria-label="What happens" className="mt-3.5 rounded-xl border border-brand-line px-3.5 py-3">
            <h4 className="text-[13.5px] font-semibold text-ink">What happens</h4>
            {happen ? (
              <>
                <ul className="mt-1.5 list-disc pl-[18px] text-[13px] leading-normal text-ink-2 tabular-nums">
                  {happen.lines.map((h) => <li key={h}>{h}</li>)}
                </ul>
                {happen.warnings.map((w) => <p key={w} className="mt-2 rounded-lg bg-warn-soft px-2.5 py-1.5 text-[13px] text-warn">⚠ {w}</p>)}
              </>
            ) : <p className="mt-1.5 text-[13px] text-ink-muted">Fill in the details to see what happens.</p>}
            <p className="mt-2 text-xs text-ink-muted">Illustrative, at today’s values; tax rates and allowances from Settings. The projection works out the real figures for the year.</p>
          </section>
        </>
      ) : !tgt && <p className="mt-4 text-[13px] text-ink-muted">Pick where the money goes to see the details.</p>}
      {error && <InlineError className="mt-4">{error}</InlineError>}
    </form>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-2.5 rounded-xl border border-line px-3.5 py-3">
      <h4 className="text-[13.5px] font-semibold text-ink">{title}</h4>
      <div className="mt-2.5 grid gap-x-3.5 gap-y-3 sm:grid-cols-2">{children}</div>
    </section>
  );
}

const Wide = ({ children }: { children: ReactNode }) => <div className="sm:col-span-2">{children}</div>;
