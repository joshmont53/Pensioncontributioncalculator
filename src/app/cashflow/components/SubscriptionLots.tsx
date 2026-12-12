import { useState, type FormEvent } from 'react';
import { SubscriptionLotSaveSchema, longDate, taxYearLabel, taxYearOf, type Investment, type SubscriptionLot, type SubscriptionLotSave, type VentureScheme, type VentureSettings } from '@calc/core/cashflow';
import { ConfirmDialog, Field, NativeSelect, SubCard, SubForm } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { parseMoney, parsePercent, percentInput } from '../incomes';
import { lotSummary } from '../investments';
import { PanelInput } from './panelFields';

const CLAIM_YEARS_BACK = 20; // not-config(not a tax figure): how far back the claim year list goes
const CLAIM_YEAR_MIN = 2000; // not-config(not a tax figure): input limit (subscription_lots.claim_tax_year check)

interface Props {
  caseId: string;
  investment: Investment;
  scheme: VentureScheme;
  /** The holding's existing subscriptions, oldest first. */
  lots: SubscriptionLot[];
  /** The case's first tax year: claims can be up to the year after (carried back from it). */
  caseStartTaxYear: number;
  /** The scheme's terms in the case's first year, for the default rate and the holding clock. */
  terms: VentureSettings;
  onSave: (id: string | null, values: SubscriptionLotSave) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

/**
 * A VCT, EIS or SEIS holding's existing subscriptions (FAT-98; a sub-card as the FactAssets board from FAT-188): one
 * each, with its date (its holding clock), amount and the relief claimed. They belong to the case, not a scenario.
 */
export function SubscriptionLots({ caseId, investment, scheme, lots, caseStartTaxYear, terms, onSave, onDelete }: Props) {
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [deleting, setDeleting] = useState<SubscriptionLot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const summary = (l: SubscriptionLot) => lotSummary(l, scheme, terms);
  const current = editing && editing !== 'new' ? lots.find((l) => l.id === editing) ?? null : null;

  async function remove(l: SubscriptionLot) {
    setError(null);
    try {
      await onDelete(l.id);
      setEditing(null);
    } catch (err) {
      setError(toRepositoryError(err).message);
    }
  }

  return (
    <SubCard
      title="Subscription lots (VCT, EIS, SEIS)"
      note="Each lot has its own relief, holding period and carry-back."
      addLabel="Add subscription"
      adding={editing !== null}
      onAdd={() => setEditing(editing === null ? 'new' : null)}
      items={lots.map((l) => ({ key: l.id, text: summary(l), editLabel: `Edit ${summary(l)}`, onEdit: () => setEditing(l.id) }))}
      empty="None recorded: add each subscription, with its date and the relief claimed. Without them, a sale is treated as having no cost and no relief."
      form={editing !== null && (
        <LotForm
          key={editing} caseId={caseId} investment={investment} scheme={scheme} lot={current} caseStartTaxYear={caseStartTaxYear} terms={terms}
          onSave={onSave} onDone={() => setEditing(null)} onDelete={current ? () => setDeleting(current) : undefined}
        />
      )}
    >
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this subscription?"
        description={deleting ? `${summary(deleting)}. It’s removed from this case and every scenario in it.` : ''}
        confirmLabel="Delete subscription"
        onConfirm={() => deleting && remove(deleting)}
      />
    </SubCard>
  );
}

type Key = 'subscriptionDate' | 'amount' | 'reliefRate' | 'reliefAmount' | 'claimTaxYear';

function LotForm({ caseId, investment, scheme, lot, caseStartTaxYear, terms, onSave, onDone, onDelete }: {
  caseId: string; investment: Investment; scheme: VentureScheme; lot: SubscriptionLot | null; caseStartTaxYear: number; terms: VentureSettings;
  onSave: Props['onSave']; onDone: () => void; onDelete?: () => void;
}) {
  const [date, setDate] = useState(lot?.subscriptionDate ?? '');
  const [amount, setAmount] = useState(lot ? String(lot.amount) : '');
  const [rate, setRate] = useState(lot ? percentInput(lot.reliefRate) : percentInput(terms.rate[scheme]));
  const [given, setGiven] = useState(lot?.reliefAmount == null ? '' : String(lot.reliefAmount));
  const [claim, setClaim] = useState(lot?.claimTaxYear == null ? '' : String(lot.claimTaxYear));
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reliefRate = parsePercent(rate) ?? null;
  const values: SubscriptionLotSave = {
    caseId, assetId: investment.id, subscriptionDate: date, amount: parseMoney(amount) as number, reliefRate,
    reliefAmount: reliefRate == null ? null : parseMoney(given) ?? null,
    claimTaxYear: reliefRate == null || claim === '' ? null : Number(claim),
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = SubscriptionLotSaveSchema.safeParse(values);
    const errs: Partial<Record<Key, string>> = {};
    if (!r.success) for (const i of r.error.issues) errs[String(i.path[0]) as Key] ??= i.message;
    if (!errs.subscriptionDate && date > investment.valueAsAt) errs.subscriptionDate = `Must be on or before the value’s date, ${longDate(investment.valueAsAt)}`;
    if (!date) errs.subscriptionDate = 'Enter the date subscribed';
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;
    setError(null);
    setSaving(true);
    try {
      await onSave(lot?.id ?? null, values);
      onDone();
    } catch (err) {
      setError(toRepositoryError(err).message);
    } finally {
      setSaving(false);
    }
  }

  // claims run up to the case's first year and the year after (a subscription then can be carried back to it)
  const first = Math.max(CLAIM_YEAR_MIN, caseStartTaxYear - CLAIM_YEARS_BACK);
  const years = Array.from({ length: caseStartTaxYear + 1 - first + 1 }, (_, k) => caseStartTaxYear + 1 - k);
  const saved = lot?.claimTaxYear;
  if (saved != null && !years.includes(saved)) years.push(saved);

  return (
    <SubForm label={`Subscription to ${investment.name}`} onSubmit={submit} onCancel={onDone} saving={saving} onDelete={onDelete}>
      <div className="grid gap-3 sm:grid-cols-2">
        <PanelInput id="lot-date" label="Subscribed on" kind="date" value={date} onChange={setDate} error={errors.subscriptionDate} hint={`When the shares were issued: the ${terms.holdingYears[scheme]}-year holding clock starts then.`} />
        <PanelInput id="lot-amount" label="Amount" kind="money" value={amount} onChange={setAmount} error={errors.amount} />
        <PanelInput id="lot-rate" label="Relief rate" kind="pct" value={rate} onChange={setRate} error={errors.reliefRate} hint="Blank: no relief (e.g. shares bought second-hand)." />
        {reliefRate != null && <PanelInput id="lot-given" label="Relief given" kind="money" optional value={given} onChange={setGiven} error={errors.reliefAmount} hint="Blank: the rate × the amount. Less if the tax was less." />}
        {reliefRate != null && (
          <Field id="lot-claim" label="Tax year relief claimed" error={errors.claimTaxYear} hint={date ? `Its own year (${taxYearLabel(taxYearOf(date))})${scheme === 'vct' ? '' : ', or the year before if carried back'}.` : undefined}>
            <NativeSelect id="lot-claim" value={claim} onChange={(e) => setClaim(e.target.value)} {...invalid('lot-claim', errors.claimTaxYear)}>
              <option value="">Choose…</option>
              {years.map((y) => <option key={y} value={String(y)}>{taxYearLabel(y)}</option>)}
            </NativeSelect>
          </Field>
        )}
      </div>
      <p className="text-[12.5px] leading-snug text-ink-muted">
        Relief claimed before {taxYearLabel(caseStartTaxYear)} has been given; relief claimed in a projected year comes off that year’s income tax. Sold within {terms.holdingYears[scheme]} years, the relief is withdrawn.
      </p>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </SubForm>
  );
}
