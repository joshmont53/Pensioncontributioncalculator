import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  GIFT_TREATMENTS, GIFT_TREATMENT_LABELS, OUTGOING_CATEGORIES, OUTGOING_CATEGORY_LABELS, OutgoingSaveSchema, taxYearLabel,
  type GiftTreatment, type Outgoing, type OutgoingCategory, type OutgoingEndKind, type OutgoingEscalation, type OutgoingKind, type OutgoingSave,
  type OutgoingStartKind, type OutgoingStepKind, type Person,
} from '@calc/core/cashflow';
import { ChoiceField, Field, Input, MoneyInput, NativeSelect, PanelSection } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { parseMoney, parsePercent, percentInput } from '../incomes';
import type { SpendingPreset } from '../spending';
import { PanelInput } from './panelFields';

const JOINT = 'joint';
const OTHER = 'other';

type StepFields = { fromKind: OutgoingStepKind | ''; fromTaxYear: string; fromAge: string; personId: string; amount: string };
type Fields = {
  description: string;
  category: OutgoingCategory;
  isEssential: boolean;
  /** A client's id, or JOINT. */
  payer: string;
  amount: string;
  monthly: boolean;
  everyYears: string;
  /** A gift: each year rather than once. */
  yearly: boolean;
  startKind: OutgoingStartKind;
  startTaxYear: string;
  startAge: string;
  startAgePersonId: string;
  endKind: OutgoingEndKind;
  endTaxYear: string;
  endAge: string;
  endAgePersonId: string;
  escalation: OutgoingEscalation;
  rate: string;
  keep: string;
  steps: StepFields[];
  /** A household member's id, or OTHER. */
  recipient: string;
  recipientName: string;
  treatment: GiftTreatment | '';
};

/** Which part of the form shows: the Add page's step 2 (what and when) or step 3 (over time); the panel shows all. */
export type SpendingFormPart = 'details' | 'later' | 'all';
type ErrorKey = keyof OutgoingSave | 'recipient';
type StepErrors = Partial<Record<keyof StepFields, string>>[];

const STARTS: { value: OutgoingStartKind; label: string }[] = [
  { value: 'now', label: 'Now' }, { value: 'tax_year', label: 'A tax year' }, { value: 'age', label: 'An age' }, { value: 'retirement', label: 'At retirement' },
];
const ENDS: { value: OutgoingEndKind; label: string }[] = [
  { value: 'never', label: 'Never' }, { value: 'tax_year', label: 'A tax year' }, { value: 'age', label: 'An age' },
  { value: 'first_death', label: 'At the first death' }, { value: 'second_death', label: 'At the second death' },
];
const RISES: { value: OutgoingEscalation; label: string }[] = [
  { value: 'cpi', label: 'CPI' }, { value: 'rpi', label: 'RPI' }, { value: 'cpi_plus', label: 'CPI + a margin' }, { value: 'fixed', label: 'A set rate' }, { value: 'none', label: 'None' },
];
const STEP_FROM: { value: OutgoingStepKind; label: string }[] = [
  { value: 'retirement', label: 'Retirement' }, { value: 'tax_year', label: 'A tax year' }, { value: 'age', label: 'An age' },
];
// which part each error is on, for the Add page
const LATER_KEYS: ErrorKey[] = ['steps', 'escalationType', 'escalationRate', 'survivorShare'];

const text = (n: number | null | undefined) => (n == null ? '' : String(n));
const blankStep = (): StepFields => ({ fromKind: 'retirement', fromTaxYear: '', fromAge: '', personId: '', amount: '' });

function fromRecord(o: Outgoing | undefined, kind: OutgoingKind, clients: Person[], preset: SpendingPreset | undefined, firstYear: number, retirementYear: number | null): Fields {
  const p = preset ?? {};
  const year = (offset: number | undefined) => (offset == null ? '' : String(firstYear + offset));
  const once = kind === 'one_off' || (kind === 'gift' && !p.yearly);
  return {
    description: o?.description ?? p.description ?? '',
    category: o?.category ?? p.category ?? (kind === 'gift' ? 'gifts_support' : 'living_costs'),
    isEssential: o?.isEssential ?? p.isEssential ?? kind !== 'gift',
    payer: o ? o.personId ?? JOINT : clients.length === 1 ? clients[0].id : JOINT,
    amount: o ? String(o.amount) : text(p.amount),
    monthly: o?.frequency === 'monthly',
    everyYears: o ? text(o.everyYears) : text(p.everyYears ?? (kind === 'repeating' ? 6 : undefined)),
    yearly: o ? o.kind === 'gift' && o.frequency === 'annual' : Boolean(p.yearly),
    startKind: o?.startKind ?? (once || p.startIn != null || (kind === 'gift' && p.yearly) ? 'tax_year' : 'now'),
    startTaxYear: o ? text(o.startTaxYear) : p.atRetirement && retirementYear != null ? String(retirementYear) : once || p.yearly ? year(p.startIn ?? 0) : year(p.startIn),
    startAge: text(o?.startAge),
    startAgePersonId: o?.startAgePersonId ?? '',
    endKind: o?.endKind ?? (p.endIn != null ? 'tax_year' : 'never'),
    endTaxYear: o ? text(o.endTaxYear) : year(p.endIn),
    endAge: text(o?.endAge),
    endAgePersonId: o?.endAgePersonId ?? '',
    escalation: o?.escalationType ?? (kind === 'gift' ? 'none' : 'cpi'),
    rate: percentInput(o?.escalationRate ?? null),
    keep: percentInput(o?.survivorShare ?? null),
    steps: o ? o.steps.map((s) => ({ fromKind: s.fromKind, fromTaxYear: text(s.fromTaxYear), fromAge: text(s.fromAge), personId: s.personId ?? '', amount: String(s.amount) })) : [],
    recipient: o?.gift ? o.gift.recipientPersonId ?? OTHER : '',
    recipientName: o?.gift?.recipientName ?? '',
    treatment: o?.gift?.treatment ?? p.treatment ?? (kind === 'gift' ? 'pet' : ''),
  };
}

const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(/,/g, '')));

/** Form values → what is saved. A one-off is paid in its tax year; a gift once in its year, or each year between two. */
function toSave(f: Fields, kind: OutgoingKind, caseId: string, clientId: string): OutgoingSave {
  const once = kind === 'one_off' || (kind === 'gift' && !f.yearly);
  const datedOnly = kind === 'one_off' || kind === 'gift';
  const joint = f.payer === JOINT || f.payer === '';
  const startKind: OutgoingStartKind = datedOnly ? 'tax_year' : f.startKind;
  const endKind: OutgoingEndKind = once ? 'never' : kind === 'gift' ? (f.endTaxYear ? 'tax_year' : 'never') : f.endKind;
  const plusRate = f.escalation === 'cpi_plus' || f.escalation === 'fixed';
  return {
    caseId, clientId, kind,
    description: f.description,
    category: f.category,
    isEssential: f.isEssential,
    personId: joint ? null : f.payer,
    amount: parseMoney(f.amount) as number,
    frequency: once ? 'once' : kind === 'regular' && f.monthly ? 'monthly' : 'annual',
    everyYears: kind === 'repeating' ? (num(f.everyYears) as number) : null,
    startKind,
    startTaxYear: startKind === 'tax_year' ? num(f.startTaxYear) : null,
    startAge: startKind === 'age' ? num(f.startAge) : null,
    startAgePersonId: startKind === 'age' && joint ? f.startAgePersonId || null : null,
    endKind,
    endTaxYear: endKind === 'tax_year' ? num(f.endTaxYear) : null,
    endAge: endKind === 'age' ? num(f.endAge) : null,
    endAgePersonId: endKind === 'age' && joint ? f.endAgePersonId || null : null,
    escalationType: kind === 'gift' && f.escalation !== 'cpi' ? 'none' : f.escalation,
    escalationRate: plusRate && kind !== 'gift' ? (parsePercent(f.rate) as number) : null,
    survivorShare: kind === 'gift' ? null : parsePercent(f.keep) ?? null,
    gift: kind === 'gift'
      ? { recipientPersonId: f.recipient && f.recipient !== OTHER ? f.recipient : null, recipientName: f.recipient === OTHER ? f.recipientName : null, treatment: f.treatment as GiftTreatment }
      : null,
    steps: kind === 'regular' || kind === 'repeating'
      ? f.steps.map((s) => ({
        fromKind: s.fromKind as OutgoingStepKind,
        fromTaxYear: s.fromKind === 'tax_year' ? num(s.fromTaxYear) : null,
        fromAge: s.fromKind === 'age' ? num(s.fromAge) : null,
        personId: s.fromKind !== 'tax_year' && joint ? s.personId || null : null,
        amount: parseMoney(s.amount) as number,
      }))
      : [],
  };
}

interface Props {
  /** The record panel's (or the Add page's) Save submits this form. */
  formId: string;
  label: string;
  caseId: string;
  clientId: string;
  kind: OutgoingKind;
  /** The living clients, who pay it. */
  clients: Person[];
  /** Everyone in the household: who a gift can go to. */
  people: Person[];
  /** The tax years to choose from. */
  years: number[];
  /** When both clients have retired, for a preset "at retirement". */
  retirementYear?: number | null;
  record?: Outgoing;
  preset?: SpendingPreset;
  part?: SpendingFormPart;
  onSave: (values: OutgoingSave) => Promise<void>;
  onDone: () => void;
  /** Told the values as they're typed, unchecked (the Add page's preview). */
  onChange?: (values: OutgoingSave) => void;
  /** On the Add page: the part an error is on, to go to it. */
  onInvalid?: (part: 'details' | 'later') => void;
}

/**
 * An item of spending (FAT-100; boards FactSpending and AddSpending): what it is, when it's paid, how it changes over
 * time, inflation and deaths, and for a gift who gets it. The same form in the record panel and on the Add page, where
 * step 2 shows what and when and step 3 the rest; the whole form stays mounted, so nothing typed is lost.
 */
export function SpendingForm({
  formId, label, caseId, clientId, kind, clients, people, years, retirementYear = null, record, preset, part = 'all', onSave, onDone, onChange, onInvalid,
}: Props) {
  const firstYear = years[0];
  const [fields, setFields] = useState<Fields>(() => fromRecord(record, kind, clients, preset, firstYear, retirementYear));
  const [errors, setErrors] = useState<Partial<Record<ErrorKey, string>>>({});
  const [stepErrors, setStepErrors] = useState<StepErrors>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const changed = useRef(onChange);
  changed.current = onChange;
  useEffect(() => {
    changed.current?.(toSave(fields, kind, caseId, clientId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fields]);

  const set = <K extends keyof Fields>(k: K, v: Fields[K]) => setFields((f) => ({ ...f, [k]: v }));
  const setStep = (i: number, k: keyof StepFields, v: string) => set('steps', fields.steps.map((s, j) => (j === i ? { ...s, [k]: v } : s)));
  const joint = fields.payer === JOINT;
  const twoClients = clients.length > 1;
  const once = kind === 'one_off' || (kind === 'gift' && !fields.yearly);
  const show = (p: 'details' | 'later') => part === 'all' || part === p;
  const otherPeople = people.filter((p) => !p.isClient && !p.archivedAt);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    const values = toSave(fields, kind, caseId, clientId);
    const errs: Partial<Record<ErrorKey, string>> = {};
    const perStep: StepErrors = fields.steps.map(() => ({}));
    const r = OutgoingSaveSchema.safeParse(values);
    if (!r.success) {
      for (const i of r.error.issues) {
        const [k, row, field] = i.path;
        if (k === 'steps' && typeof row === 'number' && typeof field === 'string') perStep[row][field as keyof StepFields] ??= i.message;
        else if (k === 'gift' && row === 'treatment') errs.gift ??= i.message;
        else if (k === 'gift') errs.recipient ??= i.message;
        else errs[String(k) as ErrorKey] ??= i.message;
      }
    }
    if (kind === 'gift' && !fields.recipient) errs.recipient = 'Choose who gets it';
    if (kind === 'gift' && fields.recipient === OTHER && !fields.recipientName.trim()) errs.recipient = 'Enter who gets it';
    fields.steps.forEach((s, i) => { if (s.fromKind === 'age' && joint && twoClients && !s.personId) perStep[i].personId = 'Choose whose age'; });
    setErrors(errs);
    setStepErrors(perStep);
    const keys = Object.keys(errs) as ErrorKey[];
    const stepBad = perStep.some((s) => Object.keys(s).length > 0);
    if (keys.length > 0 || stepBad) {
      if (onInvalid) onInvalid(keys.some((k) => !LATER_KEYS.includes(k)) ? 'details' : 'later');
      return;
    }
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

  const yearSelect = (id: string, lab: string, value: string, onPick: (v: string) => void, err?: string, optional = false) => (
    <Field id={id} label={lab} error={err} optional={optional}>
      <NativeSelect id={id} value={value} onChange={(e) => onPick(e.target.value)} {...invalid(id, err)}>
        <option value="">{optional ? 'None' : 'Choose a tax year'}</option>
        {years.map((y) => <option key={y} value={String(y)}>{taxYearLabel(y)}</option>)}
      </NativeSelect>
    </Field>
  );
  const whose = (id: string, value: string, onPick: (v: string) => void, err?: string) => (joint && twoClients ? (
    <div className="sm:col-span-2">
      <ChoiceField id={id} label="Whose age" options={clients.map((p) => ({ value: p.id, label: p.firstName }))} value={value || null} onChange={onPick} error={err} />
    </div>
  ) : null);

  return (
    <form id={formId} aria-label={label} noValidate onSubmit={submit}>
      <div hidden={!show('details')}>
        <PanelSection title="What">
          <div className="grid gap-3.5 sm:grid-cols-2">
            <PanelInput id="spending-description" label="Description" kind="text" value={fields.description} onChange={(v) => set('description', v)} error={errors.description} />
            <Field id="spending-category" label="Category" error={errors.category}>
              <NativeSelect id="spending-category" value={fields.category} onChange={(e) => set('category', e.target.value as OutgoingCategory)}>
                {OUTGOING_CATEGORIES.map((c) => <option key={c} value={c}>{OUTGOING_CATEGORY_LABELS[c]}</option>)}
              </NativeSelect>
            </Field>
            <div className="sm:col-span-2">
              <ChoiceField
                id="spending-type" label="Type" hint="Discretionary is left unpaid first when savings run out."
                options={[{ value: 'essential', label: 'Essential' }, { value: 'discretionary', label: 'Discretionary' }]}
                value={fields.isEssential ? 'essential' : 'discretionary'} onChange={(v) => set('isEssential', v === 'essential')}
              />
            </div>
            <div className="sm:col-span-2">
              <ChoiceField
                id="spending-payer" label="Paid by" error={errors.personId}
                options={[...(twoClients ? [{ value: JOINT, label: 'Joint' }] : []), ...clients.map((p) => ({ value: p.id, label: p.firstName }))]}
                value={fields.payer} onChange={(v) => set('payer', v)}
                hint={joint && twoClients ? 'Split equally between them while both are alive.' : undefined}
              />
            </div>
            <PanelInput id="spending-amount" label={kind === 'repeating' ? 'Amount each time' : 'Amount'} kind="money" value={fields.amount} onChange={(v) => set('amount', v)} error={errors.amount} hint="In today’s money." />
            {kind === 'regular' && (
              <ChoiceField
                id="spending-frequency" label="How often" error={errors.frequency}
                options={[{ value: 'monthly', label: 'Monthly' }, { value: 'annual', label: 'Each year' }]}
                value={fields.monthly ? 'monthly' : 'annual'} onChange={(v) => set('monthly', v === 'monthly')}
              />
            )}
            {kind === 'repeating' && (
              <PanelInput id="spending-every" label="Every (years)" kind="num" value={fields.everyYears} onChange={(v) => set('everyYears', v)} error={errors.everyYears} />
            )}
          </div>
        </PanelSection>

        <PanelSection title="When">
          <div className="grid gap-3.5 sm:grid-cols-2">
            {kind === 'one_off' && yearSelect('spending-year', 'Tax year', fields.startTaxYear, (v) => set('startTaxYear', v), errors.startTaxYear)}
            {kind === 'gift' && (
              <>
                <div className="sm:col-span-2">
                  <ChoiceField
                    id="spending-gift-often" label="How often" options={[{ value: 'once', label: 'Once' }, { value: 'yearly', label: 'Each year' }]}
                    value={fields.yearly ? 'yearly' : 'once'} onChange={(v) => set('yearly', v === 'yearly')}
                  />
                </div>
                {once
                  ? yearSelect('spending-year', 'Tax year', fields.startTaxYear, (v) => set('startTaxYear', v), errors.startTaxYear)
                  : (
                    <>
                      {yearSelect('spending-first-year', 'First tax year', fields.startTaxYear, (v) => set('startTaxYear', v), errors.startTaxYear)}
                      {yearSelect('spending-last-year', 'Last tax year', fields.endTaxYear, (v) => set('endTaxYear', v), errors.endTaxYear, true)}
                    </>
                  )}
              </>
            )}
            {(kind === 'regular' || kind === 'repeating') && (
              <>
                <div className="sm:col-span-2">
                  <ChoiceField id="spending-starts" label="Starts" options={STARTS} value={fields.startKind} onChange={(v) => set('startKind', v)} error={errors.startKind} />
                </div>
                {fields.startKind === 'tax_year' && yearSelect('spending-start-year', 'Tax year', fields.startTaxYear, (v) => set('startTaxYear', v), errors.startTaxYear)}
                {fields.startKind === 'age' && (
                  <>
                    <PanelInput id="spending-start-age" label="Age" kind="num" value={fields.startAge} onChange={(v) => set('startAge', v)} error={errors.startAge} />
                    {whose('spending-start-whose', fields.startAgePersonId, (v) => set('startAgePersonId', v), errors.startAgePersonId)}
                  </>
                )}
                <div className="sm:col-span-2">
                  <ChoiceField id="spending-ends" label="Ends" options={ENDS} value={fields.endKind} onChange={(v) => set('endKind', v)} error={errors.endKind} />
                </div>
                {fields.endKind === 'tax_year' && yearSelect('spending-end-year', 'Tax year', fields.endTaxYear, (v) => set('endTaxYear', v), errors.endTaxYear)}
                {fields.endKind === 'age' && (
                  <>
                    <PanelInput id="spending-end-age" label="Age" kind="num" value={fields.endAge} onChange={(v) => set('endAge', v)} error={errors.endAge} hint="The last year paid is the one before." />
                    {whose('spending-end-whose', fields.endAgePersonId, (v) => set('endAgePersonId', v), errors.endAgePersonId)}
                  </>
                )}
              </>
            )}
          </div>
        </PanelSection>

        {kind === 'gift' && (
          <PanelSection title="Who gets it and inheritance tax">
            <div className="grid gap-3.5 sm:grid-cols-2">
              <Field id="spending-to" label="To" error={errors.recipient}>
                <NativeSelect id="spending-to" value={fields.recipient} onChange={(e) => set('recipient', e.target.value)} {...invalid('spending-to', errors.recipient)}>
                  <option value="">Choose who</option>
                  {otherPeople.map((p) => <option key={p.id} value={p.id}>{`${p.firstName} ${p.lastName}`.trim()}</option>)}
                  <option value={OTHER}>Someone else</option>
                </NativeSelect>
              </Field>
              {fields.recipient === OTHER && (
                <PanelInput id="spending-to-name" label="Their name" kind="text" value={fields.recipientName} onChange={(v) => set('recipientName', v)} />
              )}
              <div className="sm:col-span-2">
                <ChoiceField
                  id="spending-treatment" label="Treatment" error={errors.gift}
                  hint="Regular gifts from income are exempt only while there’s a surplus; the drill-down checks each year (Phase 8)."
                  options={GIFT_TREATMENTS.map((t) => ({ value: t, label: GIFT_TREATMENT_LABELS[t] }))}
                  value={fields.treatment || null} onChange={(v) => set('treatment', v)}
                />
              </div>
            </div>
          </PanelSection>
        )}
      </div>

      <div hidden={!show('later')}>
        {(kind === 'regular' || kind === 'repeating') && (
          <PanelSection title="Changes over time" note="Step changes at an age, a year or an event.">
            <div role="group" aria-label="Changes over time" className="space-y-2">
              {fields.steps.length > 0 && (
                <div className="grid grid-cols-[1.3fr_1fr_1fr_32px] gap-2 text-xs text-ink-muted"><span>From</span><span /><span>New amount</span><span /></div>
              )}
              {fields.steps.map((s, i) => {
                const err = stepErrors[i] ?? {};
                const id = `spending-step-${i}`;
                return (
                  <div key={i} className="space-y-1">
                    <div className="grid grid-cols-[1.3fr_1fr_1fr_32px] items-start gap-2">
                      <NativeSelect aria-label={`Change ${i + 1} from`} value={s.fromKind} onChange={(e) => setStep(i, 'fromKind', e.target.value)}>
                        {STEP_FROM.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                      </NativeSelect>
                      {s.fromKind === 'tax_year' ? (
                        <NativeSelect aria-label={`Change ${i + 1} tax year`} value={s.fromTaxYear} onChange={(e) => setStep(i, 'fromTaxYear', e.target.value)} {...invalid(`${id}-year`, err.fromTaxYear)}>
                          <option value="">Tax year</option>
                          {years.map((y) => <option key={y} value={String(y)}>{taxYearLabel(y)}</option>)}
                        </NativeSelect>
                      ) : s.fromKind === 'age' ? (
                        <Input aria-label={`Change ${i + 1} age`} inputMode="numeric" placeholder="Age" value={s.fromAge} onChange={(e) => setStep(i, 'fromAge', e.target.value)} {...invalid(`${id}-age`, err.fromAge)} />
                      ) : joint && twoClients ? (
                        <NativeSelect aria-label={`Change ${i + 1} whose retirement`} value={s.personId} onChange={(e) => setStep(i, 'personId', e.target.value)}>
                          <option value="">Both retired</option>
                          {clients.map((p) => <option key={p.id} value={p.id}>{p.firstName}’s</option>)}
                        </NativeSelect>
                      ) : <span />}
                      <MoneyInput aria-label={`Change ${i + 1} new amount`} value={s.amount} onChange={(e) => setStep(i, 'amount', e.target.value)} {...invalid(`${id}-amount`, err.amount)} />
                      <button type="button" aria-label={`Remove change ${i + 1}`} onClick={() => set('steps', fields.steps.filter((_, j) => j !== i))} className="h-9 rounded-md text-lg text-ink-muted hover:text-ink">×</button>
                    </div>
                    {s.fromKind === 'age' && joint && twoClients && (
                      <ChoicePillsRow id={`${id}-whose`} value={s.personId} onPick={(v) => setStep(i, 'personId', v)} clients={clients} error={err.personId} />
                    )}
                    {(err.fromTaxYear || err.fromAge || err.amount || err.fromKind) && (
                      <p className="text-sm text-danger">{err.fromTaxYear ?? err.fromAge ?? err.amount ?? err.fromKind}</p>
                    )}
                  </div>
                );
              })}
              <button type="button" onClick={() => set('steps', [...fields.steps, blankStep()])} className="text-[13px] font-medium text-brand hover:underline">
                {fields.steps.length ? '+ Add another' : '+ Add a change'}
              </button>
              {errors.steps && <p className="text-sm text-danger">{errors.steps}</p>}
            </div>
          </PanelSection>
        )}

        <PanelSection title="Inflation and deaths">
          <div className="grid gap-3.5 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <ChoiceField
                id="spending-rises" label="Rises with" error={errors.escalationType}
                options={kind === 'gift' ? RISES.filter((r) => r.value === 'cpi' || r.value === 'none') : RISES}
                value={fields.escalation} onChange={(v) => set('escalation', v)}
              />
            </div>
            {kind !== 'gift' && (fields.escalation === 'cpi_plus' || fields.escalation === 'fixed') && (
              <PanelInput id="spending-rate" label="Margin or rate" kind="pct" value={fields.rate} onChange={(v) => set('rate', v)} error={errors.escalationRate} />
            )}
            {kind !== 'gift' && (
              <PanelInput id="spending-keep" label="After a death, keep" kind="pct" optional value={fields.keep} onChange={(v) => set('keep', v)} error={errors.survivorShare} hint="Of the amount, for the survivor. Blank: all of it." />
            )}
          </div>
        </PanelSection>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
    </form>
  );
}

/** Whose age a step is at, for a joint item. */
function ChoicePillsRow({ id, value, onPick, clients, error }: { id: string; value: string; onPick: (v: string) => void; clients: Person[]; error?: string }) {
  return <ChoiceField id={id} label="Whose age" options={clients.map((p) => ({ value: p.id, label: p.firstName }))} value={value || null} onChange={onPick} error={error} />;
}
