import { useState, type FormEvent } from 'react';
import {
  LIABILITY_CATEGORY_LABELS, LOAN_CATEGORIES, LiabilitySaveSchema, REPAYMENT_TYPES, REPAYMENT_TYPE_LABELS, REVERSIONS, REVERSION_LABELS,
  type Liability, type LiabilitySave, type LoanCategory, type Person, type RepaymentType, type Reversion,
} from '@calc/core/cashflow';
import { ChoiceField, Field, Label, NativeSelect, PanelSection, Switch } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { parseMoney, parsePercent, percentInput } from '../incomes';
import { PanelInput } from './panelFields';

// FAT-101: the mortgage and loan forms on the Liabilities page, as the FactLiabilities board. Rulings (not on the
// board): "Offset savings" under "Overpayments and charges"; borrowers are the clients.

type Named = { id: string; name: string };
type Errors = Partial<Record<keyof LiabilitySave | 'form', string>>;

interface Common {
  formId: string;
  label: string;
  caseId: string;
  clientId: string;
  valuationDate: string;
  /** The living clients: the borrowers to choose from. */
  clients: Person[];
  record?: Liability | null;
  onSave: (values: LiabilitySave) => Promise<void>;
  onDone: () => void;
}

const JOINT = 'joint';
/** A month box's value from a stored date: "2036-03-01" → "2036-03". */
const toMonth = (iso: string | null | undefined) => (iso ? iso.slice(0, 7) : '');
/** A stored date from a month box: "2036-03" → "2036-03-01"; blank → null. */
const fromMonth = (m: string) => (m ? `${m}-01` : null);
const money = (n: number | null | undefined) => (n == null ? '' : String(n));

/** Ann, Bob or Joint: whose it is, and the shares. */
function useBorrowers(clients: Person[], record?: Liability | null) {
  const initial = record ? (record.owners.length > 1 ? JOINT : record.owners[0]?.personId ?? null) : clients.length === 1 ? clients[0].id : null;
  const [who, setWho] = useState<string | null>(initial);
  const options = [
    ...clients.map((p) => ({ value: p.id, label: p.firstName })),
    ...(clients.length > 1 ? [{ value: JOINT, label: 'Joint' }] : []),
  ];
  const owners = who === JOINT ? clients.map((p) => ({ personId: p.id, share: 1 / clients.length })) : who ? [{ personId: who, share: 1 }] : [];
  return { who, setWho, options, owners };
}

/** The first message for each field. */
function errorsOf(values: LiabilitySave): Errors {
  const r = LiabilitySaveSchema.safeParse(values);
  const errs: Errors = {};
  if (!r.success) for (const i of r.error.issues) errs[String(i.path[0]) as keyof Errors] ??= i.message;
  return errs;
}

function useSubmit(values: LiabilitySave, validate: () => Errors, onSave: Common['onSave'], onDone: Common['onDone']) {
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    const errs = validate();
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;
    setError(null);
    setSaving(true);
    try {
      await onSave(values);
      onDone();
    } catch (err) {
      setError(toRepositoryError(err).message);
    } finally {
      setSaving(false);
    }
  }
  return { errors, error, submit };
}

/** A mortgage: the mortgage, its interest, and overpayments and charges (folded). */
export function MortgageForm({ formId, label, caseId, clientId, valuationDate, clients, record: m, onSave, onDone, properties, cashAccounts }: Common & {
  /** The case's properties: what it can be secured on. */
  properties: Named[];
  /** The case's cash accounts: what can be offset against it. */
  cashAccounts: Named[];
}) {
  const borrowers = useBorrowers(clients, m);
  const [name, setName] = useState(m?.name ?? '');
  const [securedOn, setSecuredOn] = useState(m?.securedOnAssetId ?? (properties.length === 1 ? properties[0].id : ''));
  const [balance, setBalance] = useState(money(m?.balance));
  const [asAt, setAsAt] = useState(m?.balanceAsAt ?? valuationDate);
  const [type, setType] = useState<RepaymentType>(m?.repaymentType ?? 'repayment');
  const [ioPart, setIoPart] = useState(money(m?.interestOnlyPart));
  const [termEnd, setTermEnd] = useState(toMonth(m?.termEnd));
  const [rate, setRate] = useState(percentInput(m?.interestRate ?? null));
  const [fixedUntil, setFixedUntil] = useState(toMonth(m?.fixedUntil));
  const [after, setAfter] = useState<Reversion>(m?.reversion ?? 'base');
  const [margin, setMargin] = useState(percentInput(m?.reversionMargin ?? null));
  const [setRateAfter, setSetRateAfter] = useState(percentInput(m?.reversionRate ?? null));
  const [payment, setPayment] = useState(money(m?.monthlyPayment));
  const [overpay, setOverpay] = useState(money(m?.overpayYearly));
  const [erc, setErc] = useState(percentInput(m?.ercRate ?? null));
  const [offset, setOffset] = useState(m?.offsetAssetId ?? '');

  const fixed = fixedUntil !== '';
  const blankOr = <T,>(text: string, parse: (t: string) => T) => (text.trim() === '' ? null : parse(text));
  const values: LiabilitySave = {
    caseId, clientId, category: 'mortgage', name, owners: borrowers.owners,
    balance: parseMoney(balance) as number, balanceAsAt: asAt, interestRate: parsePercent(rate) as number,
    securedOnAssetId: securedOn || null, repaymentType: type,
    interestOnlyPart: type === 'part_and_part' ? (parseMoney(ioPart) as number) : null,
    termEnd: fromMonth(termEnd), fixedUntil: fromMonth(fixedUntil),
    reversion: fixed ? after : null,
    reversionMargin: fixed && after === 'base' ? (parsePercent(margin) as number) : null,
    reversionRate: fixed && after === 'set' ? (parsePercent(setRateAfter) as number) : null,
    monthlyPayment: blankOr(payment, (t) => parseMoney(t) as number),
    overpayYearly: blankOr(overpay, (t) => parseMoney(t) as number),
    ercRate: blankOr(erc, (t) => parsePercent(t) as number),
    offsetAssetId: offset || null,
  };
  const { errors, error, submit } = useSubmit(values, () => {
    const errs = errorsOf(values);
    // the schema's checks across fields only run once every field reads: say these at once
    if (!borrowers.who) errs.owners = 'Choose the borrowers';
    if (!securedOn) errs.securedOnAssetId = 'Choose the property';
    if (!termEnd) errs.termEnd = 'Enter when the term ends';
    if (type === 'part_and_part' && ioPart.trim() === '') errs.interestOnlyPart = 'Enter the interest-only part';
    if (fixed && after === 'base' && margin.trim() === '') errs.reversionMargin = 'Enter the margin';
    if (fixed && after === 'set' && setRateAfter.trim() === '') errs.reversionRate = 'Enter the rate';
    return errs;
  }, onSave, onDone);
  const moreErrors = Boolean(errors.overpayYearly || errors.ercRate || errors.offsetAssetId);

  return (
    <form id={formId} aria-label={label} noValidate onSubmit={submit}>
      <PanelSection title="The mortgage">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <PanelInput id="mortgage-name" label="Lender or name" kind="text" value={name} onChange={setName} error={errors.name} />
          <Field id="mortgage-secured-on" label="Secured on" error={errors.securedOnAssetId}>
            <NativeSelect id="mortgage-secured-on" value={securedOn} onChange={(e) => setSecuredOn(e.target.value)} {...invalid('mortgage-secured-on', errors.securedOnAssetId)}>
              <option value="">Choose a property</option>
              {properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </NativeSelect>
          </Field>
          <div className="sm:col-span-2">
            <ChoiceField id="mortgage-borrowers" label="Borrowers" error={errors.owners} options={borrowers.options} value={borrowers.who} onChange={borrowers.setWho} />
          </div>
          <PanelInput id="mortgage-balance" label="Balance" kind="money" value={balance} onChange={setBalance} error={errors.balance} />
          <PanelInput id="mortgage-as-at" label="As at" kind="date" value={asAt} onChange={setAsAt} error={errors.balanceAsAt} />
          <div className="sm:col-span-2">
            <ChoiceField
              id="mortgage-repayment-type" label="Repayment type" error={errors.repaymentType}
              options={REPAYMENT_TYPES.map((t) => ({ value: t, label: REPAYMENT_TYPE_LABELS[t] }))} value={type} onChange={setType}
            />
          </div>
          {type === 'part_and_part' && (
            <PanelInput id="mortgage-io-part" label="Interest-only part" kind="money" value={ioPart} onChange={setIoPart} error={errors.interestOnlyPart} />
          )}
          <PanelInput id="mortgage-term-end" label="Term ends" kind="month" value={termEnd} onChange={setTermEnd} error={errors.termEnd} />
        </div>
      </PanelSection>
      <PanelSection title="Interest">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <PanelInput id="mortgage-rate" label="Rate now" kind="pct" value={rate} onChange={setRate} error={errors.interestRate} />
          <PanelInput id="mortgage-fixed-until" label="Fixed until" kind="month" value={fixedUntil} onChange={setFixedUntil} error={errors.fixedUntil} optional />
          <div className="sm:col-span-2">
            <ChoiceField
              id="mortgage-after" label="After that" hint={fixed ? undefined : 'Used once there’s a fixed period; without one, the rate now applies to the end.'}
              options={REVERSIONS.map((r) => ({ value: r, label: REVERSION_LABELS[r] }))} value={after} onChange={setAfter}
            />
          </div>
          {after === 'base' && (
            <PanelInput id="mortgage-margin" label="Margin over base rate" kind="pct" value={margin} onChange={setMargin} error={errors.reversionMargin} hint="The base rate is a setting, with each year’s figure." />
          )}
          {after === 'set' && <PanelInput id="mortgage-set-rate" label="Rate" kind="pct" value={setRateAfter} onChange={setSetRateAfter} error={errors.reversionRate} />}
          <PanelInput id="mortgage-payment" label="Monthly payment" kind="money" value={payment} onChange={setPayment} error={errors.monthlyPayment} optional hint="Blank: worked out from the rate and term" />
        </div>
      </PanelSection>
      <PanelSection title="Overpayments and charges" more forceOpen={moreErrors}>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <PanelInput id="mortgage-overpay" label="Overpay a year" kind="money" value={overpay} onChange={setOverpay} error={errors.overpayYearly} optional />
          <PanelInput id="mortgage-erc" label="Early repayment charge" kind="pct" value={erc} onChange={setErc} error={errors.ercRate} optional hint="On sums repaid inside the fixed period." />
          <Field id="mortgage-offset" label="Offset savings" optional error={errors.offsetAssetId} hint="Interest is on the balance less this account.">
            <NativeSelect id="mortgage-offset" value={offset} onChange={(e) => setOffset(e.target.value)} {...invalid('mortgage-offset', errors.offsetAssetId)}>
              <option value="">None</option>
              {cashAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </NativeSelect>
          </Field>
        </div>
      </PanelSection>
      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
    </form>
  );
}

/** A loan or credit card: the type, whose, the balance, the rate, the payment and when it ends. */
export function LoanForm({ formId, label, caseId, clientId, valuationDate, clients, record: l, onSave, onDone }: Common) {
  const borrowers = useBorrowers(clients, l);
  const [type, setType] = useState<LoanCategory>(l && l.category !== 'mortgage' ? l.category : 'personal_loan');
  const [name, setName] = useState(l?.name ?? '');
  const [balance, setBalance] = useState(money(l?.balance));
  const [asAt, setAsAt] = useState(l?.balanceAsAt ?? valuationDate);
  const [cleared, setCleared] = useState(l?.clearedMonthly ?? false);
  const [rate, setRate] = useState(percentInput(l?.interestRate ?? null));
  const [payment, setPayment] = useState(money(l?.monthlyPayment));
  const [ends, setEnds] = useState(toMonth(l?.termEnd));
  const isCard = type === 'credit_card';
  const clearedNow = isCard && cleared;

  const values: LiabilitySave = {
    caseId, clientId, category: type, name: name.trim() === '' ? LIABILITY_CATEGORY_LABELS[type] : name, owners: borrowers.owners,
    balance: parseMoney(balance) as number, balanceAsAt: asAt,
    // a card cleared every month isn't projected: its rate is kept if given, else nil
    interestRate: (clearedNow && rate.trim() === '' ? 0 : parsePercent(rate)) as number,
    monthlyPayment: payment.trim() === '' ? (clearedNow ? null : (undefined as unknown as number)) : (parseMoney(payment) as number),
    termEnd: fromMonth(ends), clearedMonthly: clearedNow,
  };
  const { errors, error, submit } = useSubmit(values, () => {
    const errs = errorsOf(values);
    if (!borrowers.who) errs.owners = 'Choose whose it is';
    if (!clearedNow && payment.trim() === '') errs.monthlyPayment = 'Enter the monthly payment';
    return errs;
  }, onSave, onDone);

  return (
    <form id={formId} aria-label={label} noValidate onSubmit={submit}>
      <PanelSection title="The loan">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <ChoiceField
              id="loan-type" label="Type" error={errors.category}
              options={LOAN_CATEGORIES.map((c) => ({ value: c, label: LIABILITY_CATEGORY_LABELS[c] }))} value={type} onChange={setType}
            />
          </div>
          <PanelInput id="loan-name" label="Name" kind="text" value={name} onChange={setName} error={errors.name} placeholder={LIABILITY_CATEGORY_LABELS[type]} />
          <div className="sm:col-span-2">
            <ChoiceField id="loan-whose" label="Whose" error={errors.owners} options={borrowers.options} value={borrowers.who} onChange={borrowers.setWho} />
          </div>
          <PanelInput id="loan-balance" label="Balance" kind="money" value={balance} onChange={setBalance} error={errors.balance} />
          <PanelInput id="loan-as-at" label="As at" kind="date" value={asAt} onChange={setAsAt} error={errors.balanceAsAt} />
          {isCard && (
            <div className="sm:col-span-2">
              <div className="flex items-start gap-2.5">
                <Switch id="loan-cleared" checked={cleared} onCheckedChange={setCleared} />
                <Label htmlFor="loan-cleared" className="text-[13.5px] font-normal leading-snug text-ink">Cleared every month</Label>
              </div>
              <p className="mt-1 text-xs text-ink-muted">Not projected as a debt</p>
            </div>
          )}
          <PanelInput id="loan-rate" label="Interest a year" kind="pct" value={rate} onChange={setRate} error={errors.interestRate} optional={clearedNow} />
          <PanelInput
            id="loan-payment" label="Monthly payment" kind="money" value={payment} onChange={setPayment} error={errors.monthlyPayment} optional={clearedNow}
            hint={isCard && !clearedNow ? 'What’s paid each month: the minimum or more.' : undefined}
          />
          <PanelInput id="loan-ends" label="Ends" kind="month" value={ends} onChange={setEnds} error={errors.termEnd} optional hint="Anything left then is paid in one sum, as car finance’s final payment." />
        </div>
      </PanelSection>
      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
    </form>
  );
}
