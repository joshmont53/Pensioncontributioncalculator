import { useState, type FormEvent } from 'react';
import {
  ScenarioEventSaveSchema, eventParams, type Person, type ScenarioEvent, type ScenarioEventSave, type TransferParams,
} from '@calc/core/cashflow';
import { Button, ConfirmDialog, Field, InlineForm, Input, Label, NativeSelect, Switch } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { incomeYearChoices, parseMoney, parsePercent, percentInput } from '../incomes';
import { transferSummary, type SummaryPlan, type TransferTarget } from '../transfers';
import { saleYearLabel } from './InvestmentSales';

export interface PlanTransfersProps {
  scenario: { id: string; name: string; caseId: string };
  /** The plan the money leaves: its holder (null for a jointly held plan). */
  source: { id: string; name: string; personId: string | null };
  /** Where the money can go in this scenario, existing plans and new ones. */
  targets: TransferTarget[];
  /** For a pension: contributions can follow the money, and a protected pot can make a block transfer into a new plan. */
  pension?: { protectedPot: boolean };
  /** The case's first tax year, the default year of a transfer. */
  caseStartTaxYear: number;
  /** The holders, for their ages beside each tax year. */
  holders: Pick<Person, 'firstName' | 'dateOfBirth'>[];
  /** This scenario's transfers out of the plan. */
  transfers: ScenarioEvent[];
  /** The plans the summaries can name. */
  summaryPlans: readonly SummaryPlan[];
  /** What to say when there's nothing to transfer into. */
  noTargets: string;
  onSave: (id: string | null, values: ScenarioEventSave) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

/**
 * A plan's transfers out in the open scenario, under its row: a pension (FAT-173) or an investment or cash ISA (FAT-174),
 * into the plans the move is allowed to, existing or new in the scenario. The base scenario has them too.
 */
export function PlanTransfers({ scenario, source, targets, pension, caseStartTaxYear, holders, transfers, summaryPlans, noTargets, onSave, onDelete }: PlanTransfersProps) {
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [deleting, setDeleting] = useState<ScenarioEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const summary = (e: ScenarioEvent) => transferSummary(e, summaryPlans);

  async function remove(e: ScenarioEvent) {
    setError(null);
    try {
      await onDelete(e.id);
    } catch (err) {
      setError(toRepositoryError(err).message);
    }
  }

  const form = (event: ScenarioEvent | null) => (
    <TransferForm scenario={scenario} source={source} targets={targets} pension={pension} caseStartTaxYear={caseStartTaxYear} holders={holders} event={event} onSave={onSave} onDone={() => setEditing(null)} />
  );
  return (
    <div className="border-t border-line px-4 py-3 text-sm" role="group" aria-label={`Transfers from ${source.name} in ${scenario.name}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-ink">Transfers in {scenario.name}</span>
        {editing !== 'new' && targets.length > 0 && <Button type="button" size="sm" variant="secondary" onClick={() => setEditing('new')}>Add transfer</Button>}
      </div>
      {transfers.length === 0 && editing !== 'new' && (
        <p className="mt-1 text-ink-muted">{targets.length ? 'None.' : noTargets}</p>
      )}
      <ul className="mt-1 space-y-1">
        {transfers.map((e) => (
          <li key={e.id} aria-label={summary(e)}>
            {editing === e.id ? form(e) : (
              <div className="flex flex-wrap items-center justify-between gap-2 py-1">
                <span className="text-ink">{summary(e)}</span>
                <span className="flex gap-2">
                  <Button type="button" size="sm" variant="secondary" onClick={() => setEditing(e.id)} aria-label={`Edit ${summary(e)}`}>Edit</Button>
                  <Button type="button" size="sm" variant="secondary" className="text-danger" onClick={() => setDeleting(e)} aria-label={`Delete ${summary(e)}`}>Delete</Button>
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
        title="Delete this transfer?"
        description={deleting ? `${summary(deleting)}. It’s removed from ${scenario.name} only.` : ''}
        confirmLabel="Delete transfer"
        onConfirm={() => deleting && remove(deleting)}
      />
    </div>
  );
}

type Basis = 'none' | 'rate' | 'amount';
type Key = 'targetAssetId' | 'triggerValue' | 'amount' | 'exitCharge' | 'adviserFee' | 'feeFrom' | 'monthsOutOfMarket' | 'method' | 'segments';

const whole = (t: string) => (t.trim() === '' ? 0 : /^\d+$/.test(t.trim()) ? Number(t) : Number.NaN);
const chargeText = (c: TransferParams['exitCharge']) => (c == null ? '' : c.basis === 'rate' ? percentInput(c.value) : String(c.value));
const chargeOf = (basis: Basis, text: string) =>
  basis === 'none' ? null : { basis, value: (basis === 'rate' ? parsePercent(text) : parseMoney(text)) ?? Number.NaN };

function TransferForm({ scenario, source, targets, pension, caseStartTaxYear, holders, event, onSave, onDone }: {
  scenario: PlanTransfersProps['scenario']; source: PlanTransfersProps['source']; targets: TransferTarget[]; pension?: PlanTransfersProps['pension'];
  caseStartTaxYear: number; holders: PlanTransfersProps['holders']; event: ScenarioEvent | null; onSave: PlanTransfersProps['onSave']; onDone: () => void;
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
  const box = (id: string, k: Key, label: string, value: string, set: (v: string) => void, hint?: string, inputMode: 'decimal' | 'numeric' = 'decimal') => (
    <Field id={id} label={label} error={errors[k]} hint={hint}>
      <Input id={id} inputMode={inputMode} value={value} onChange={(e) => set(e.target.value)} {...invalid(id, errors[k])} />
    </Field>
  );
  const charge = (id: string, k: 'exitCharge' | 'adviserFee', label: string, basis: Basis, setBasis: (b: Basis) => void, value: string, setValue: (v: string) => void, hint: string) => (
    <>
      <Field id={id} label={label} hint={hint}>
        <NativeSelect id={id} value={basis} onChange={(e) => setBasis(e.target.value as Basis)}>
          <option value="none">None</option>
          <option value="rate">A percentage</option>
          <option value="amount">An amount</option>
        </NativeSelect>
      </Field>
      {basis !== 'none' && box(`${id}-value`, k, `${label} (${basis === 'rate' ? '%' : '£'})`, value, setValue)}
    </>
  );
  const toggle = (id: string, checked: boolean, set: (v: boolean) => void, text: string) => (
    <div className="flex items-start gap-3">
      <Switch id={id} checked={checked} onCheckedChange={set} />
      <Label htmlFor={id}>{text}</Label>
    </div>
  );

  return (
    <InlineForm label={`${scenario.name}: transfer from ${source.name}`} onSubmit={submit} onCancel={onDone} saving={saving} submitLabel={event ? 'Save transfer' : 'Add transfer'}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="transfer-to" label="To" error={errors.targetAssetId}>
          <NativeSelect id="transfer-to" value={to} onChange={(e) => setTo(e.target.value)} {...invalid('transfer-to', errors.targetAssetId)}>
            {targets.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </NativeSelect>
        </Field>
        <Field id="transfer-year" label="Tax year" error={errors.triggerValue} hint="Moved at the start of the tax year, before withdrawals and growth. Ages are on 6 April.">
          <NativeSelect id="transfer-year" value={year} onChange={(e) => setYear(e.target.value)} {...invalid('transfer-year', errors.triggerValue)}>
            {years.map((y) => <option key={y} value={String(y)}>{saleYearLabel(y, holders)}</option>)}
          </NativeSelect>
        </Field>
        {bondMove == null && <Field id="transfer-amount-choice" label="Transfer">
          <NativeSelect id="transfer-amount-choice" value={all ? 'all' : 'amount'} onChange={(e) => setAll(e.target.value === 'all')}>
            <option value="all">{target?.kind === 'bed_and_sipp' ? 'The most that gets tax relief' : bed || target?.kind === 'cash_to_isa' ? 'The rest of the ISA allowance' : 'Everything'}</option>
            <option value="amount">An amount</option>
          </NativeSelect>
        </Field>}
        {bondMove == null && !all && box('transfer-amount', 'amount', 'Amount (£)', amount, setAmount, bed ? 'What goes into the ISA: enough is sold to pay for it and its charges, and at the end of the year, the capital gains tax it causes.' : target?.kind === 'cash_to_isa' ? 'What goes into the ISA, up to the allowance left: its charges come out of the account too.' : target?.kind === 'bed_and_sipp' ? 'The net contribution: the provider adds basic rate tax. Enough is sold to pay for it and its charges, and at the end of the year, the capital gains tax it causes.' : `${pension ? 'Taken from the uncrystallised and crystallised parts in proportion. ' : ''}If there’s less left, what’s left is moved.`)}
        {bondMove === 'surrender' && box('transfer-segments', 'segments', 'Segments bought', segments, setSegments, 'The new premium’s segments. Leave blank for as many as the surrendered bond had.', 'numeric')}
        {methodOffered && (
          <Field id="transfer-method" label="Method" error={errors.method} hint="In specie re-registers the holdings; in cash sells them, which can make a gain.">
            <NativeSelect id="transfer-method" value={method} onChange={(e) => setMethod(e.target.value as 'in_specie' | 'cash')}>
              <option value="in_specie">In specie</option>
              <option value="cash">In cash</option>
            </NativeSelect>
          </Field>
        )}
      </div>
      {!assign && <div className="grid gap-4 sm:grid-cols-3">
        {charge('transfer-exit', 'exitCharge', 'Exit charge', exitBasis, setExitBasis, exitValue, setExitValue, 'Kept by the old provider.')}
      </div>}
      <div className="grid gap-4 sm:grid-cols-3">
        {charge('transfer-fee', 'adviserFee', 'Adviser fee', feeBasis, setFeeBasis, feeValue, setFeeValue, 'The initial fee for the advice.')}
        {!assign && <Field id="transfer-fee-from" label="Fee paid from" error={errors.feeFrom}>
          <NativeSelect id="transfer-fee-from" value={feeFrom} onChange={(e) => setFeeFrom(e.target.value as 'transfer' | 'cash')}>
            <option value="transfer">The transfer</option>
            <option value="cash">Cash</option>
          </NativeSelect>
        </Field>}
      </div>
      {!assign && <div className="grid gap-4 sm:grid-cols-3">
        {box('transfer-months', 'monthsOutOfMarket', 'Months out of the market', months, setMonths, 'While the money moves it earns no growth: 0 to 12.', 'numeric')}
      </div>}
      {pension && all && toggle('transfer-follow', follow, setFollow, 'Contributions follow the money (contributions into this pot go into the new one from that year)')}
      {blockOffered && toggle('transfer-block', block, setBlock, 'Block transfer (the new plan keeps this pot’s protected tax-free cash and pension age; it must be the only money transferred into it)')}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </InlineForm>
  );
}
