import { useState, type FormEvent } from 'react';
import {
  ScenarioEventSaveSchema, eventParams, type DcPension, type Person, type ScenarioEvent, type ScenarioEventSave, type TransferParams,
} from '@calc/core/cashflow';
import { Button, ConfirmDialog, Field, InlineForm, Input, Label, NativeSelect, Switch } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { incomeYearChoices, parseMoney, parsePercent, percentInput } from '../incomes';
import { transferSummary } from '../transfers';
import { saleYearLabel } from './InvestmentSales';

interface Props {
  scenario: { id: string; name: string; caseId: string };
  pot: DcPension;
  /** The holder's other pots this scenario sees, existing and new in it: where the money can go. */
  targets: DcPension[];
  /** The case's first tax year, the default year of a transfer. */
  caseStartTaxYear: number;
  /** The holder, for their age beside each tax year. */
  holder: Pick<Person, 'firstName' | 'dateOfBirth'>;
  /** This scenario's transfers out of the pot. */
  transfers: ScenarioEvent[];
  onSave: (id: string | null, values: ScenarioEventSave) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

/**
 * A pot's transfers out in the open scenario (FAT-173), under its row in the Pensions section: into any of the
 * holder's other pots, existing or new in the scenario. The base scenario has them too.
 */
export function DcTransfers({ scenario, pot, targets, caseStartTaxYear, holder, transfers, onSave, onDelete }: Props) {
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [deleting, setDeleting] = useState<ScenarioEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pots = [pot, ...targets];
  const summary = (e: ScenarioEvent) => transferSummary(e, pots);

  async function remove(e: ScenarioEvent) {
    setError(null);
    try {
      await onDelete(e.id);
    } catch (err) {
      setError(toRepositoryError(err).message);
    }
  }

  const form = (event: ScenarioEvent | null) => (
    <TransferForm scenario={scenario} pot={pot} targets={targets} caseStartTaxYear={caseStartTaxYear} holder={holder} event={event} onSave={onSave} onDone={() => setEditing(null)} />
  );
  return (
    <div className="border-t border-line px-4 py-3 text-sm" role="group" aria-label={`Transfers from ${pot.provider} in ${scenario.name}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-ink">Transfers in {scenario.name}</span>
        {editing !== 'new' && targets.length > 0 && <Button type="button" size="sm" variant="secondary" onClick={() => setEditing('new')}>Add transfer</Button>}
      </div>
      {transfers.length === 0 && editing !== 'new' && (
        <p className="mt-1 text-ink-muted">{targets.length ? 'None.' : 'None. To transfer it, add another pension for them first (it can be new in this scenario).'}</p>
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
type Key = 'targetAssetId' | 'triggerValue' | 'amount' | 'exitCharge' | 'adviserFee' | 'feeFrom' | 'monthsOutOfMarket';

const whole = (t: string) => (t.trim() === '' ? 0 : /^\d+$/.test(t.trim()) ? Number(t) : Number.NaN);
const chargeText = (c: TransferParams['exitCharge']) => (c == null ? '' : c.basis === 'rate' ? percentInput(c.value) : String(c.value));
const chargeOf = (basis: Basis, text: string) =>
  basis === 'none' ? null : { basis, value: (basis === 'rate' ? parsePercent(text) : parseMoney(text)) ?? Number.NaN };

function TransferForm({ scenario, pot, targets, caseStartTaxYear, holder, event, onSave, onDone }: {
  scenario: Props['scenario']; pot: DcPension; targets: DcPension[]; caseStartTaxYear: number; holder: Props['holder']; event: ScenarioEvent | null;
  onSave: Props['onSave']; onDone: () => void;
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
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const target = targets.find((t) => t.id === to);
  // a block transfer keeps protections, so it's offered only for everything into a new plan from a protected pot
  const blockOffered = all && target?.scenarioId != null && (pot.tfcRate != null || pot.protectedPensionAge != null);
  const values = {
    caseId: scenario.caseId, scenarioId: scenario.id, personId: pot.personId, eventType: 'transfer', assetId: pot.id, targetAssetId: to,
    triggerKind: 'tax_year', triggerValue: Number(year),
    params: {
      amount: all ? 'all' : parseMoney(amount) ?? Number.NaN,
      exitCharge: chargeOf(exitBasis, exitValue),
      adviserFee: chargeOf(feeBasis, feeValue),
      feeFrom,
      monthsOutOfMarket: whole(months),
      redirectContributions: all ? follow : false,
      blockTransfer: blockOffered ? block : false,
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
    <InlineForm label={`${scenario.name}: transfer from ${pot.provider}`} onSubmit={submit} onCancel={onDone} saving={saving} submitLabel={event ? 'Save transfer' : 'Add transfer'}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="transfer-to" label="To" error={errors.targetAssetId}>
          <NativeSelect id="transfer-to" value={to} onChange={(e) => setTo(e.target.value)} {...invalid('transfer-to', errors.targetAssetId)}>
            {targets.map((t) => <option key={t.id} value={t.id}>{t.scenarioId ? `${t.provider} (new in ${scenario.name})` : t.provider}</option>)}
          </NativeSelect>
        </Field>
        <Field id="transfer-year" label="Tax year" error={errors.triggerValue} hint="Moved at the start of the tax year, before withdrawals and growth. Ages are on 6 April.">
          <NativeSelect id="transfer-year" value={year} onChange={(e) => setYear(e.target.value)} {...invalid('transfer-year', errors.triggerValue)}>
            {years.map((y) => <option key={y} value={String(y)}>{saleYearLabel(y, [holder])}</option>)}
          </NativeSelect>
        </Field>
        <Field id="transfer-amount-choice" label="Transfer">
          <NativeSelect id="transfer-amount-choice" value={all ? 'all' : 'amount'} onChange={(e) => setAll(e.target.value === 'all')}>
            <option value="all">Everything</option>
            <option value="amount">An amount</option>
          </NativeSelect>
        </Field>
        {!all && box('transfer-amount', 'amount', 'Amount (£)', amount, setAmount, 'Taken from the uncrystallised and crystallised parts in proportion. If there’s less left, what’s left is moved.')}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {charge('transfer-exit', 'exitCharge', 'Exit charge', exitBasis, setExitBasis, exitValue, setExitValue, 'Kept by the old provider.')}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {charge('transfer-fee', 'adviserFee', 'Adviser fee', feeBasis, setFeeBasis, feeValue, setFeeValue, 'The initial fee for the advice.')}
        <Field id="transfer-fee-from" label="Fee paid from" error={errors.feeFrom}>
          <NativeSelect id="transfer-fee-from" value={feeFrom} onChange={(e) => setFeeFrom(e.target.value as 'transfer' | 'cash')}>
            <option value="transfer">The transfer</option>
            <option value="cash">Cash</option>
          </NativeSelect>
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {box('transfer-months', 'monthsOutOfMarket', 'Months out of the market', months, setMonths, 'While the money moves it earns no growth: 0 to 12.', 'numeric')}
      </div>
      {all && toggle('transfer-follow', follow, setFollow, 'Contributions follow the money (contributions into this pot go into the new one from that year)')}
      {blockOffered && toggle('transfer-block', block, setBlock, 'Block transfer (the new plan keeps this pot’s protected tax-free cash and pension age; it must be the only money transferred into it)')}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </InlineForm>
  );
}
