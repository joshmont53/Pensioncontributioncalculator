import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import {
  PAYMENT_INCREASE_TYPES, ScenarioEventSaveSchema, eventParams, taxYearLabel,
  type Bond, type PaidFrom, type PaymentFrequency, type PaymentIncreaseType, type Person, type ScenarioEvent, type ScenarioEventSave,
} from '@calc/core/cashflow';
import { ChoiceField, Field, Label, NativeSelect, PanelSection, Switch } from '../../kit';
import { formatMoney } from '../../format';
import { INCREASE_TEXT, type PayableAccount } from '../accountPayments';
import { invalid } from '../formHelpers';
import { incomeYearChoices, parseMoney, parsePercent, percentInput } from '../incomes';
import { copyChanges, type CopyChanges, type CopyGroup } from '../subscriptionCopies';
import { PanelInput } from './panelFields';

type Key = 'targetAssetId' | 'triggerValue' | 'amount' | 'premium' | 'segments' | 'frequency' | 'endTaxYear' | 'increase' | 'increaseRate' | 'paidFrom' | 'scenarios';
const yearOf = (v: string) => (v === '' ? null : Number(v));
const yearValue = (y: number | null | undefined) => (y == null ? '' : String(y));
const JOINT = 'joint';
const NEW_HERE = '__new_here';
const ADD_ON_ASSETS = '__add_on_assets';

const PAY_FREQUENCIES: { value: PaymentFrequency; label: string }[] = [{ value: 'monthly', label: 'Monthly' }, { value: 'annual', label: 'Each year' }, { value: 'one_off', label: 'One-off' }];
const TOP_UP_FREQUENCIES: { value: 'one_off' | 'annual'; label: string }[] = [{ value: 'one_off', label: 'One-off' }, { value: 'annual', label: 'Each year' }];
const PAID_FROM: { value: PaidFrom; label: string }[] = [{ value: 'cash', label: 'Cash, each year' }, { value: 'surplus', label: 'Only from surplus income' }];
const INCREASES: { value: PaymentIncreaseType; label: string }[] = PAYMENT_INCREASE_TYPES.map((t) => ({ value: t, label: INCREASE_TEXT[t] }));

interface Common {
  formId: string;
  label: string;
  caseId: string;
  caseStartTaxYear: number;
  /** The case's live scenarios, one switch each. */
  scenarios: { id: string; name: string }[];
  /** The open scenario: ticked when adding, and where a new plan is made. */
  openScenarioId: string;
  /** The copies being edited, or null to add. */
  group: CopyGroup | null;
  /** The case's scenario events, so a scenario never gets the same payment twice. */
  events: ScenarioEvent[];
  /** A new payment's plan, e.g. back from making one on Add asset. */
  initialAssetId?: string | null;
  /** Add asset, with the plan new in the open scenario (it comes back here), and as an ordinary asset. */
  newPlanHref: string;
  addPlanHref: string;
  onApply: (changes: Extract<CopyChanges, { ok: true }>) => Promise<void>;
  onDone: () => void;
}

/** Saves the copies, after checking every ticked scenario's values. */
function useCopies(group: CopyGroup | null, events: ScenarioEvent[], onApply: Common['onApply'], onDone: () => void) {
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(ev: FormEvent, values: Omit<ScenarioEventSave, 'scenarioId'>, ticked: string[], extra: Partial<Record<Key, string>> = {}) {
    ev.preventDefault();
    if (saving) return;
    const errs: Partial<Record<Key, string>> = { ...extra };
    const r = ScenarioEventSaveSchema.safeParse({ ...values, scenarioId: ticked[0] ?? '00000000-0000-4000-8000-000000000000' });
    if (!r.success) {
      for (const i of r.error.issues) {
        const k = String(i.path[0] === 'params' ? i.path[1] : i.path[0]) as Key;
        errs[k] ??= i.message;
      }
    }
    const changes = copyChanges(group, ticked, values, events);
    if (!changes.ok) errs.scenarios = changes.error;
    setErrors(errs);
    if (Object.keys(errs).length > 0 || !changes.ok) return;
    setError(null);
    setSaving(true);
    try {
      await onApply(changes);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }
  return { errors, error, submit };
}

function ScenarioSwitches({ prefix, scenarios, ticked, setTicked, only, error }: {
  prefix: string; scenarios: { id: string; name: string }[]; ticked: string[]; setTicked: (t: string[]) => void; only: string | null; error?: string;
}) {
  const onlyName = scenarios.find((s) => s.id === only)?.name;
  return (
    <PanelSection title="In which scenarios" note="Saved once for each scenario ticked; change one later without changing the others.">
      <div className="space-y-2.5">
        {scenarios.map((s) => (
          <div key={s.id} className="flex items-start gap-2.5">
            <Switch id={`${prefix}-in-${s.id}`} checked={ticked.includes(s.id)} disabled={only != null && s.id !== only}
              onCheckedChange={(on) => setTicked(on ? [...ticked, s.id] : ticked.filter((x) => x !== s.id))} />
            <Label htmlFor={`${prefix}-in-${s.id}`} className="text-[13.5px] font-normal leading-snug text-ink">{s.name}</Label>
          </div>
        ))}
        {only && <p className="text-xs text-ink-muted">This plan is new in {onlyName ?? 'one scenario'}, so it’s paid into only there.</p>}
        {error && <p className="text-sm text-danger">{error}</p>}
      </div>
    </PanelSection>
  );
}

function YearSelect({ id, label, value, onChange, years, blank, error }: {
  id: string; label: string; value: string; onChange: (v: string) => void; years: number[]; blank: string | null; error?: string;
}) {
  return (
    <Field id={id} label={label} optional={blank != null} error={error}>
      <NativeSelect id={id} value={value} onChange={(e) => onChange(e.target.value)} {...invalid(id, error)}>
        {blank != null && <option value="">{blank}</option>}
        {years.map((y) => <option key={y} value={String(y)}>{taxYearLabel(y)}</option>)}
      </NativeSelect>
    </Field>
  );
}

/**
 * A payment into an ISA, general investment account or cash account (FAT-103), as the FactContributions board's
 * "ISA or general account" form: whose, the account, the amount and how often, paid from cash or only from surplus
 * income, the years and increases, and which scenarios it's in. Saving writes one copy into each scenario ticked.
 */
export function AccountPaymentForm({ clients, people, accounts, isaLimit, ...c }: Common & {
  clients: Person[];
  people: Person[];
  /** The accounts the open scenario sees. */
  accounts: PayableAccount[];
  /** isa.annualLimit, for the note. */
  isaLimit: number;
}) {
  const navigate = useNavigate();
  const first = c.group?.events[0] ?? null;
  const read = first ? eventParams(first) : null;
  const p = read?.ok && read.eventType === 'account_payment' ? read.params : null;
  const account0 = accounts.find((a) => a.id === (first ? first.targetAssetId : c.initialAssetId)) ?? null;
  const whoOf = (a: PayableAccount | null) => (a == null ? null : a.owners.length > 1 ? JOINT : a.owners[0]?.personId ?? null);
  const whoOptions = [...(first ? people.filter((x) => x.id === whoOf(account0)) : clients).map((x) => ({ value: x.id, label: x.firstName })),
    ...(!first || whoOf(account0) === JOINT ? [{ value: JOINT, label: 'Joint' }] : [])];
  const [who, setWho] = useState<string | null>(whoOf(account0) ?? (clients.length === 1 ? clients[0].id : null));
  const mineOf = (w: string | null) => accounts.filter((a) => whoOf(a) === w);
  const [accountId, setAccountId] = useState(account0?.id ?? mineOf(who)[0]?.id ?? '');
  const [amount, setAmount] = useState(p ? String(p.amount) : '');
  const [frequency, setFrequency] = useState<PaymentFrequency>(p?.frequency ?? 'annual');
  const [paidFrom, setPaidFrom] = useState<PaidFrom>(p?.paidFrom ?? 'cash');
  const [firstYear, setFirstYear] = useState(yearValue(first?.triggerValue ?? c.caseStartTaxYear));
  const [endYear, setEndYear] = useState(yearValue(p?.endTaxYear));
  const [increase, setIncrease] = useState<PaymentIncreaseType>(p?.increase ?? 'none');
  const [increaseRate, setIncreaseRate] = useState(percentInput(p?.increaseRate ?? null));
  const account = accounts.find((a) => a.id === accountId) ?? null;
  const only = account?.scenarioId ?? null;
  const [ticked, setTicked] = useState<string[]>(c.group ? c.group.scenarioIds : [only ?? c.openScenarioId]);
  const { errors, error, submit } = useCopies(c.group, c.events, c.onApply, c.onDone);

  const once = frequency === 'one_off';
  const rises: PaymentIncreaseType = once ? 'none' : increase;
  const values = {
    caseId: c.caseId, personId: who === JOINT ? null : who, eventType: 'account_payment', targetAssetId: accountId, triggerKind: 'tax_year', triggerValue: yearOf(firstYear) as number,
    params: {
      amount: parseMoney(amount) ?? null, frequency, endTaxYear: once ? null : yearOf(endYear), increase: rises,
      increaseRate: rises === 'fixed' ? parsePercent(increaseRate) ?? null : null, paidFrom,
    },
  } as Omit<ScenarioEventSave, 'scenarioId'>;

  function pickWho(w: string) {
    setWho(w);
    setAccountId(mineOf(w)[0]?.id ?? '');
  }
  function pickAccount(id: string) {
    if (id === NEW_HERE) return navigate(c.newPlanHref);
    if (id === ADD_ON_ASSETS) return navigate(c.addPlanHref);
    setAccountId(id);
    const a = accounts.find((x) => x.id === id);
    if (a?.scenarioId) setTicked([a.scenarioId]);
  }

  const mine = mineOf(who);
  const years = incomeYearChoices(c.caseStartTaxYear, [first?.triggerValue ?? null, p?.endTaxYear ?? null]);
  return (
    <form id={c.formId} aria-label={c.label} noValidate onSubmit={(e) => submit(e, values, only ? ticked.filter((t) => t === only) : ticked)}>
      <PanelSection title="Into">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className="sm:col-span-2"><ChoiceField id="pay-who" label="Whose" options={whoOptions} value={who} onChange={pickWho} /></div>
          <div className="sm:col-span-2">
            <Field id="pay-account" label="Account" error={errors.targetAssetId}>
              <NativeSelect id="pay-account" value={accountId} onChange={(e) => pickAccount(e.target.value)} {...invalid('pay-account', errors.targetAssetId)}>
                {mine.length === 0 && <option value="">{who ? 'No account yet' : 'Choose whose first'}</option>}
                {mine.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                <option value={NEW_HERE}>A new account in this scenario…</option>
                <option value={ADD_ON_ASSETS}>Add a new account on Assets…</option>
              </NativeSelect>
            </Field>
          </div>
        </div>
      </PanelSection>

      <PanelSection title="How much">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <PanelInput id="pay-amount" label="Amount" kind="money" value={amount} onChange={setAmount} error={errors.amount} />
          <div className="sm:col-span-2"><ChoiceField id="pay-frequency" label="How often" options={PAY_FREQUENCIES} value={frequency} onChange={setFrequency} error={errors.frequency} /></div>
          <div className="sm:col-span-2">
            <ChoiceField id="pay-from" label="Paid from" options={PAID_FROM} value={paidFrom} onChange={setPaidFrom} error={errors.paidFrom}
              hint="Surplus only: pays in what is left after spending, up to this amount" />
          </div>
          <p className="rounded-lg bg-surface-muted px-2.5 py-2 text-[12.5px] leading-snug text-ink-2 sm:col-span-2">
            ISA allowance: {formatMoney(isaLimit)} a year each, less Lifetime ISA payments and Bed and ISA. Anything over goes to cash, with a warning.
          </p>
        </div>
      </PanelSection>

      <PanelSection title="When and growth">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <YearSelect id="pay-first" label="First tax year" value={firstYear} onChange={setFirstYear} years={years} blank={null} error={errors.triggerValue} />
          {!once && <YearSelect id="pay-last" label="Last tax year" value={endYear} onChange={setEndYear} years={years} blank="Every year" error={errors.endTaxYear} />}
          {!once && <div className="sm:col-span-2"><ChoiceField id="pay-increase" label="Increases" options={INCREASES} value={increase} onChange={setIncrease} error={errors.increase} /></div>}
          {!once && increase === 'fixed' && <PanelInput id="pay-increase-rate" label="Increase a year" kind="pct" value={increaseRate} onChange={setIncreaseRate} error={errors.increaseRate} />}
        </div>
      </PanelSection>

      <ScenarioSwitches prefix="pay" scenarios={c.scenarios} ticked={ticked} setTicked={setTicked} only={only} error={errors.scenarios} />
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </form>
  );
}

/**
 * A bond top-up (FAT-103), as the FactContributions board's "Bond top-up" form: the bond, the premium, its segments,
 * one-off or each year, the years, and which scenarios it's in. Paid from cash by the bond's owners in their shares.
 */
export function BondTopUpForm({ bonds, allowanceRateText, ...c }: Common & {
  /** The bonds the open scenario sees. */
  bonds: Bond[];
  /** bonds.allowanceRate, as text ("5%"), for the note. */
  allowanceRateText: string;
}) {
  const navigate = useNavigate();
  const first = c.group?.events[0] ?? null;
  const read = first ? eventParams(first) : null;
  const p = read?.ok && read.eventType === 'bond_top_up' ? read.params : null;
  const [bondId, setBondId] = useState(first?.targetAssetId ?? (bonds.some((b) => b.id === c.initialAssetId) ? c.initialAssetId! : bonds[0]?.id ?? ''));
  const [premium, setPremium] = useState(p ? String(p.premium) : '');
  const [segments, setSegments] = useState(String(p?.segments ?? 20)); // not-config(not a tax figure): the board's default
  const [frequency, setFrequency] = useState<'one_off' | 'annual'>(p?.frequency ?? 'one_off');
  const [firstYear, setFirstYear] = useState(yearValue(first?.triggerValue ?? c.caseStartTaxYear));
  const [endYear, setEndYear] = useState(yearValue(p?.endTaxYear));
  const bond = bonds.find((b) => b.id === bondId) ?? null;
  const only = bond?.scenarioId ?? null;
  const [ticked, setTicked] = useState<string[]>(c.group ? c.group.scenarioIds : [only ?? c.openScenarioId]);
  const { errors, error, submit } = useCopies(c.group, c.events, c.onApply, c.onDone);

  const once = frequency === 'one_off';
  const segs = segments.trim() === '' ? Number.NaN : /^\d+$/.test(segments.trim()) ? Number(segments) : Number.NaN;
  const values = {
    caseId: c.caseId, personId: bond && bond.owners.length === 1 ? bond.owners[0].personId : null, eventType: 'bond_top_up', targetAssetId: bondId,
    triggerKind: 'tax_year', triggerValue: yearOf(firstYear) as number,
    params: { premium: parseMoney(premium) ?? null, segments: segs, frequency, endTaxYear: once ? null : yearOf(endYear) },
  } as Omit<ScenarioEventSave, 'scenarioId'>;

  function pickBond(id: string) {
    if (id === NEW_HERE) return navigate(c.newPlanHref);
    setBondId(id);
    const b = bonds.find((x) => x.id === id);
    if (b?.scenarioId) setTicked([b.scenarioId]);
  }
  const years = incomeYearChoices(c.caseStartTaxYear, [first?.triggerValue ?? null, p?.endTaxYear ?? null]);
  return (
    <form id={c.formId} aria-label={c.label} noValidate onSubmit={(e) => submit(e, values, only ? ticked.filter((t) => t === only) : ticked)}>
      <PanelSection title="Into">
        <Field id="top-bond" label="Bond" error={errors.targetAssetId}>
          <NativeSelect id="top-bond" value={bondId} onChange={(e) => pickBond(e.target.value)} {...invalid('top-bond', errors.targetAssetId)}>
            {bonds.length === 0 && <option value="">No bond yet</option>}
            {bonds.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            <option value={NEW_HERE}>A new bond in this scenario…</option>
          </NativeSelect>
        </Field>
      </PanelSection>

      <PanelSection title="How much">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <PanelInput id="top-premium" label="Premium" kind="money" value={premium} onChange={setPremium} error={errors.premium} />
          <PanelInput id="top-segments" label="Segments" kind="num" value={segments} onChange={setSegments} error={errors.segments} />
          <div className="sm:col-span-2"><ChoiceField id="top-frequency" label="How often" options={TOP_UP_FREQUENCIES} value={frequency} onChange={setFrequency} error={errors.frequency} /></div>
          <p className="rounded-lg bg-surface-muted px-2.5 py-2 text-[12.5px] leading-snug text-ink-2 sm:col-span-2">
            Each premium starts its own {allowanceRateText} allowance from the year it is paid.
          </p>
        </div>
      </PanelSection>

      <PanelSection title="When">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <YearSelect id="top-first" label="First tax year" value={firstYear} onChange={setFirstYear} years={years} blank={null} error={errors.triggerValue} />
          {!once && <YearSelect id="top-last" label="Last tax year" value={endYear} onChange={setEndYear} years={years} blank="Every year" error={errors.endTaxYear} />}
        </div>
      </PanelSection>

      <ScenarioSwitches prefix="top" scenarios={c.scenarios} ticked={ticked} setTicked={setTicked} only={only} error={errors.scenarios} />
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </form>
  );
}
