import { useState, type FormEvent } from 'react';
import { SubscriptionLotSaveSchema, longDate, taxYearLabel, taxYearOf, type Investment, type SubscriptionLot, type SubscriptionLotSave, type VentureScheme, type VentureSettings } from '@calc/core/cashflow';
import { Button, ConfirmDialog, Field, InlineForm, Input, NativeSelect } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { parseMoney, parsePercent, percentInput } from '../incomes';
import { lotSummary } from '../investments';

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
 * A VCT, EIS or SEIS holding's existing subscriptions (FAT-98), under its row in the Assets section: one each, with its
 * date (its holding clock), amount and the relief claimed. They belong to the case, not a scenario.
 */
export function SubscriptionLots({ caseId, investment, scheme, lots, caseStartTaxYear, terms, onSave, onDelete }: Props) {
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [deleting, setDeleting] = useState<SubscriptionLot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const summary = (l: SubscriptionLot) => lotSummary(l, scheme, terms);
  const form = (lot: SubscriptionLot | null) => (
    <LotForm caseId={caseId} investment={investment} scheme={scheme} lot={lot} caseStartTaxYear={caseStartTaxYear} terms={terms} onSave={onSave} onDone={() => setEditing(null)} />
  );

  async function remove(l: SubscriptionLot) {
    setError(null);
    try {
      await onDelete(l.id);
    } catch (err) {
      setError(toRepositoryError(err).message);
    }
  }

  return (
    <div className="border-t border-line px-4 py-3 text-sm" role="group" aria-label={`Subscriptions to ${investment.name}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-ink">Subscriptions</span>
        {editing !== 'new' && <Button type="button" size="sm" variant="secondary" onClick={() => setEditing('new')}>Add subscription</Button>}
      </div>
      {lots.length === 0 && editing !== 'new' && (
        <p className="mt-1 text-ink-muted">None recorded: add each subscription, with its date and the relief claimed. Without them, a sale is treated as having no cost and no relief.</p>
      )}
      <ul className="mt-1 space-y-1">
        {lots.map((l) => (
          <li key={l.id} aria-label={summary(l)}>
            {editing === l.id ? form(l) : (
              <div className="flex flex-wrap items-center justify-between gap-2 py-1">
                <span className="text-ink">{summary(l)}</span>
                <span className="flex gap-2">
                  <Button type="button" size="sm" variant="secondary" onClick={() => setEditing(l.id)} aria-label={`Edit ${summary(l)}`}>Edit</Button>
                  <Button type="button" size="sm" variant="secondary" className="text-danger" onClick={() => setDeleting(l)} aria-label={`Delete ${summary(l)}`}>Delete</Button>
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
        description={deleting ? `${summary(deleting)}. It’s removed from this case and every scenario in it.` : ''}
        confirmLabel="Delete subscription"
        onConfirm={() => deleting && remove(deleting)}
      />
    </div>
  );
}

type Key = 'subscriptionDate' | 'amount' | 'reliefRate' | 'reliefAmount' | 'claimTaxYear';

function LotForm({ caseId, investment, scheme, lot, caseStartTaxYear, terms, onSave, onDone }: {
  caseId: string; investment: Investment; scheme: VentureScheme; lot: SubscriptionLot | null; caseStartTaxYear: number; terms: VentureSettings;
  onSave: Props['onSave']; onDone: () => void;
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

  const box = (id: string, k: Key, label: string, value: string, set: (v: string) => void, hint?: string, type?: string) => (
    <Field id={id} label={label} error={errors[k]} hint={hint}>
      <Input id={id} type={type} inputMode={type ? undefined : 'decimal'} value={value} onChange={(e) => set(e.target.value)} {...invalid(id, errors[k])} />
    </Field>
  );
  // claims run up to the case's first year and the year after (a subscription then can be carried back to it)
  const first = Math.max(CLAIM_YEAR_MIN, caseStartTaxYear - CLAIM_YEARS_BACK);
  const years = Array.from({ length: caseStartTaxYear + 1 - first + 1 }, (_, k) => caseStartTaxYear + 1 - k);
  const saved = lot?.claimTaxYear;
  if (saved != null && !years.includes(saved)) years.push(saved);

  return (
    <InlineForm label={`Subscription to ${investment.name}`} onSubmit={submit} onCancel={onDone} saving={saving} submitLabel={lot ? 'Save subscription' : 'Add subscription'}>
      <div className="grid gap-4 sm:grid-cols-3">
        {box('lot-date', 'subscriptionDate', 'Date subscribed', date, setDate, `When the shares were issued: the ${terms.holdingYears[scheme]}-year holding clock starts then.`, 'date')}
        {box('lot-amount', 'amount', 'Amount (£)', amount, setAmount)}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {box('lot-rate', 'reliefRate', 'Relief rate (%)', rate, setRate, 'Blank: no relief (e.g. shares bought second-hand).')}
        {reliefRate != null && box('lot-given', 'reliefAmount', 'Relief given (£, optional)', given, setGiven, 'Blank: the rate × the amount. Less if the tax was less.')}
        {reliefRate != null && (
          <Field id="lot-claim" label="Tax year claimed" error={errors.claimTaxYear} hint={date ? `Its own year (${taxYearLabel(taxYearOf(date))})${scheme === 'vct' ? '' : ', or the year before if carried back'}.` : undefined}>
            <NativeSelect id="lot-claim" value={claim} onChange={(e) => setClaim(e.target.value)} {...invalid('lot-claim', errors.claimTaxYear)}>
              <option value="">Choose…</option>
              {years.map((y) => <option key={y} value={String(y)}>{taxYearLabel(y)}</option>)}
            </NativeSelect>
          </Field>
        )}
      </div>
      <p className="text-sm text-ink-muted">
        Relief claimed before {taxYearLabel(caseStartTaxYear)} has been given; relief claimed in a projected year comes off that year’s income tax. Sold within {terms.holdingYears[scheme]} years, the relief is withdrawn.
      </p>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </InlineForm>
  );
}
