import { useState, type FormEvent, type ReactNode } from 'react';
import {
  ScenarioEventSaveSchema, eventParams, type Person, type ScenarioEvent, type ScenarioEventSave, type TransferParams,
} from '@calc/core/cashflow';
import { ChoiceField, ConfirmDialog, Field, Label, NativeSelect, SubCard, SubForm, Switch } from '../../kit';
import { PanelInput } from './panelFields';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { incomeYearChoices, parseMoney, parsePercent, percentInput } from '../incomes';
import { transferSummary, type SummaryPlan, type TransferTarget } from '../transfers';
import { saleYearLabel } from './InvestmentSales';

type ScenarioRef = { id: string; name: string; caseId: string };

export interface PlanTransfersProps {
  /** The scenarios to show, each with a pill when there's more than one (Pensions); Assets passes just the open one. */
  scenarios: ScenarioRef[];
  /** The scenario shown first: the open one. */
  scenarioId: string;
  /** The card's title: "Transfers in each scenario". */
  title: string;
  /** Under the title, e.g. that a scenario's transfers are also on the Transfers page. */
  note?: ReactNode;
  /** The plan the money leaves: its holder (null for a jointly held plan). */
  source: { id: string; name: string; personId: string | null };
  /** Where the money can go in a scenario, existing plans and new ones. */
  targetsIn: (scenario: ScenarioRef) => TransferTarget[];
  /** For a pension: contributions can follow the money, and a protected pot can make a block transfer into a new plan. */
  pension?: { protectedPot: boolean };
  /** The case's first tax year, the default year of a transfer. */
  caseStartTaxYear: number;
  /** The holders, for their ages beside each tax year. */
  holders: Pick<Person, 'firstName' | 'dateOfBirth'>[];
  /** A scenario's transfers out of the plan. */
  transfersIn: (scenarioId: string) => ScenarioEvent[];
  /** The plans the summaries can name. */
  summaryPlans: readonly SummaryPlan[];
  /** What to say when there's nothing to transfer into. */
  noTargets: string;
  onSave: (id: string | null, values: ScenarioEventSave) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

/**
 * A plan's transfers out, in a sub-card (FAT-187): a pension (FAT-173) or an investment or cash ISA (FAT-174), into
 * the plans the move is allowed to, existing or new in the scenario. The base scenario has them too.
 */
export function PlanTransfers({ scenarios, scenarioId, title, note, source, targetsIn, pension, caseStartTaxYear, holders, transfersIn, summaryPlans, noTargets, onSave, onDelete }: PlanTransfersProps) {
  const [sel, setSel] = useState(scenarios.some((s) => s.id === scenarioId) ? scenarioId : scenarios[0]?.id ?? '');
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [deleting, setDeleting] = useState<ScenarioEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const scenario = scenarios.find((s) => s.id === sel);
  if (!scenario) return null;
  const summary = (e: ScenarioEvent) => transferSummary(e, summaryPlans);
  const transfers = transfersIn(scenario.id);
  const targets = targetsIn(scenario);
  const current = editing && editing !== 'new' ? transfers.find((e) => e.id === editing) ?? null : null;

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
      title={title}
      note={note}
      addLabel="Add transfer"
      adding={editing !== null}
      addDisabled={editing === null && targets.length === 0}
      onAdd={() => setEditing(editing === null ? 'new' : null)}
      scenarios={scenarios.length > 1 ? scenarios : undefined}
      scenarioId={sel}
      onScenario={(id) => { setSel(id); setEditing(null); setError(null); }}
      items={transfers.map((e) => ({ key: e.id, text: summary(e), editLabel: `Edit ${summary(e)}`, onEdit: () => setEditing(e.id) }))}
      empty={targets.length ? `None in ${scenario.name}.` : noTargets}
      form={editing !== null && (
        <TransferForm
          key={`${sel}:${editing}`} scenario={scenario} source={source} targets={targets} pension={pension} caseStartTaxYear={caseStartTaxYear} holders={holders}
          event={current} onSave={onSave} onDone={() => setEditing(null)} onDelete={current ? () => setDeleting(current) : undefined}
        />
      )}
    >
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this transfer?"
        description={deleting ? `${summary(deleting)}. It’s removed from ${scenario.name} only.` : ''}
        confirmLabel="Delete transfer"
        onConfirm={() => deleting && remove(deleting)}
      />
    </SubCard>
  );
}

type Basis = 'none' | 'rate' | 'amount';
type Key = 'targetAssetId' | 'triggerValue' | 'amount' | 'exitCharge' | 'adviserFee' | 'feeFrom' | 'monthsOutOfMarket' | 'method' | 'segments';

const whole = (t: string) => (t.trim() === '' ? 0 : /^\d+$/.test(t.trim()) ? Number(t) : Number.NaN);
const chargeText = (c: TransferParams['exitCharge']) => (c == null ? '' : c.basis === 'rate' ? percentInput(c.value) : String(c.value));
const chargeOf = (basis: Basis, text: string) =>
  basis === 'none' ? null : { basis, value: (basis === 'rate' ? parsePercent(text) : parseMoney(text)) ?? Number.NaN };

function TransferForm({ scenario, source, targets, pension, caseStartTaxYear, holders, event, onSave, onDone, onDelete }: {
  scenario: ScenarioRef; source: PlanTransfersProps['source']; targets: TransferTarget[]; pension?: PlanTransfersProps['pension'];
  caseStartTaxYear: number; holders: PlanTransfersProps['holders']; event: ScenarioEvent | null; onSave: PlanTransfersProps['onSave']; onDone: () => void; onDelete?: () => void;
}) {
  const current = event ? eventParams(event) : null;
  const p = (current?.ok && current.eventType === 'transfer' ? current.params : null) as TransferParams | null;
  const [to, setTo] = useState(event?.targetAssetId ?? targets[0]?.id ?? '');
  const [year, setYear] = useState(String(event?.triggerValue ?? caseStartTaxYear));
  const [all, setAll] = useState(p == null || p.amount === 'all');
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
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const target = targets.find((t) => t.id === to);
  // a block transfer keeps protections, so it's offered only for everything into a new plan from a protected pot
  const blockOffered = all && target?.newInScenario === true && pension?.protectedPot === true;
  // a GIA to GIA move can go in specie or in cash; no other move has a choice
  // Bed and ISA (FAT-174): the amount is what goes into the ISA, and 'all' fills the allowance left
  const bed = target?.kind === 'bed_and_isa';
  const methodOffered = target?.kind === 'gia_in_specie' || target?.kind === 'gia_cash';
  // a bond (FAT-175) always moves whole: surrendered into a new premium, or assigned with no exit charge, no time out of
  // the market and the fee from cash (taking it from the bond would be a withdrawal)
  const bondMove = target?.method ?? null;
  const assign = bondMove === 'assign_to_spouse';
  const moveAll = bondMove != null || all;
  const values = {
    caseId: scenario.caseId, scenarioId: scenario.id, personId: source.personId, eventType: 'transfer', assetId: source.id, targetAssetId: to,
    triggerKind: 'tax_year', triggerValue: Number(year),
    params: {
      amount: moveAll ? 'all' : parseMoney(amount) ?? Number.NaN,
      exitCharge: assign ? null : chargeOf(exitBasis, exitValue),
      adviserFee: chargeOf(feeBasis, feeValue),
      feeFrom: assign ? 'cash' : feeFrom,
      monthsOutOfMarket: assign ? 0 : whole(months),
      redirectContributions: pension && all ? follow : false,
      blockTransfer: blockOffered ? block : false,
      method: bondMove ?? (methodOffered ? method : null),
      segments: bondMove === 'surrender' && segments.trim() !== '' ? whole(segments) : null,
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

  const years = incomeYearChoices(caseStartTaxYear, [event?.triggerValue ?? null]);
  const allLabel = target?.kind === 'bed_and_sipp' ? 'The most that gets tax relief' : bed || target?.kind === 'cash_to_isa' ? 'The rest of the ISA allowance' : 'All of it';
  const amountHint = bed ? 'What goes into the ISA: enough is sold to pay for it and its charges, and at the end of the year, the capital gains tax it causes.'
    : target?.kind === 'cash_to_isa' ? 'What goes into the ISA, up to the allowance left: its charges come out of the account too.'
    : target?.kind === 'bed_and_sipp' ? 'The net contribution: the provider adds basic rate tax. Enough is sold to pay for it and its charges, and at the end of the year, the capital gains tax it causes.'
    : pension ? undefined : 'If there’s less left, what’s left is moved.';
  const charge = (id: string, k: 'exitCharge' | 'adviserFee', label: string, basis: Basis, setBasis: (b: Basis) => void, value: string, setValue: (v: string) => void) => (
    <>
      <ChoiceField id={id} label={label} value={basis} onChange={setBasis} options={[{ value: 'none', label: 'None' }, { value: 'rate', label: '%' }, { value: 'amount', label: '£' }]} />
      {basis !== 'none' && (
        <PanelInput id={`${id}-value`} label={`${label} ${basis === 'rate' ? 'rate' : 'amount'}`} kind={basis === 'rate' ? 'pct' : 'money'} value={value} onChange={setValue} error={errors[k]} />
      )}
    </>
  );
  const toggle = (id: string, checked: boolean, set: (v: boolean) => void, text: string, hint?: string) => (
    <div className="sm:col-span-2">
      <div className="flex items-start gap-2.5">
        <Switch id={id} checked={checked} onCheckedChange={set} />
        <Label htmlFor={id} className="text-[13.5px] font-normal leading-snug text-ink">{text}</Label>
      </div>
      {hint && <p className="mt-1 text-xs text-ink-muted">{hint}</p>}
    </div>
  );
  const full = 'sm:col-span-2';

  return (
    <SubForm label={`${scenario.name}: transfer from ${source.name}`} onSubmit={submit} onCancel={onDone} saving={saving} onDelete={onDelete}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className={full}>
          <Field id="transfer-to" label="To" error={errors.targetAssetId}>
            <NativeSelect id="transfer-to" value={to} onChange={(e) => setTo(e.target.value)} {...invalid('transfer-to', errors.targetAssetId)}>
              {targets.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </NativeSelect>
          </Field>
        </div>
        <Field id="transfer-year" label="Tax year" error={errors.triggerValue}>
          <NativeSelect id="transfer-year" value={year} onChange={(e) => setYear(e.target.value)} {...invalid('transfer-year', errors.triggerValue)}>
            {years.map((y) => <option key={y} value={String(y)}>{saleYearLabel(y, holders)}</option>)}
          </NativeSelect>
        </Field>
        {bondMove == null && (
          <div className={full}>
            <ChoiceField id="transfer-amount-choice" label="Transfer" value={all ? 'all' : 'amount'} onChange={(v) => setAll(v === 'all')} options={[{ value: 'all', label: allLabel }, { value: 'amount', label: 'An amount' }]} />
          </div>
        )}
        {bondMove == null && !all && <PanelInput id="transfer-amount" label="Amount" kind="money" value={amount} onChange={setAmount} error={errors.amount} hint={amountHint} />}
        {bondMove === 'surrender' && <PanelInput id="transfer-segments" label="Segments bought" kind="num" value={segments} onChange={setSegments} error={errors.segments} hint="The new premium’s segments. Leave blank for as many as the surrendered bond had." />}
        {methodOffered && (
          <div className={full}>
            <ChoiceField id="transfer-method" label="Method" value={method} onChange={setMethod} error={errors.method} hint="In specie re-registers the holdings; in cash sells them, which can make a gain."
              options={[{ value: 'in_specie', label: 'In specie' }, { value: 'cash', label: 'In cash' }]} />
          </div>
        )}
        {!assign && charge('transfer-exit', 'exitCharge', 'Exit charge', exitBasis, setExitBasis, exitValue, setExitValue)}
        {charge('transfer-fee', 'adviserFee', 'Adviser fee', feeBasis, setFeeBasis, feeValue, setFeeValue)}
        {!assign && (
          <ChoiceField id="transfer-fee-from" label="Fee paid from" value={feeFrom} onChange={setFeeFrom} error={errors.feeFrom}
            options={[{ value: 'transfer', label: 'The transfer' }, { value: 'cash', label: 'Cash' }]} />
        )}
        {!assign && <PanelInput id="transfer-months" label="Months out of the market" kind="num" value={months} onChange={setMonths} error={errors.monthsOutOfMarket} />}
        {pension && all && toggle('transfer-follow', follow, setFollow, 'Contributions follow the money after a full transfer')}
        {blockOffered && toggle('transfer-block', block, setBlock, 'Block transfer: keeps protected tax-free cash and pension age', 'Everything, into a new plan with nothing else transferred in')}
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </SubForm>
  );
}
