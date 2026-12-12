import { useState, type FormEvent } from 'react';
import {
  DB_INDEXATION_TYPES, DbPensionSaveSchema, TAX_FREE_CASH_CHOICES,
  type DbIndexation, type DbPension, type DbPensionSave, type Person, type TaxFreeCashChoice,
} from '@calc/core/cashflow';
import { ChoiceField, Field, Label, NativeSelect, PanelSection, Switch } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { fieldErrors } from '../formHelpers';
import { PanelInput, type BoxKind } from './panelFields';
import { parseMoney, parsePercent, percentInput } from '../incomes';

type Fields = {
  personId: string;
  schemeName: string;
  inPayment: boolean;
  annualPension: string;
  pensionAsAt: string;
  normalRetirementAge: string;
  startAgeYears: string;
  startAgeMonths: string;
  revaluationType: DbIndexation;
  revaluationRate: string;
  revaluationCap: string;
  increaseType: DbIndexation;
  increaseRate: string;
  increaseCap: string;
  earlyRetirementFactor: string;
  lateRetirementFactor: string;
  commutationFactor: string;
  taxFreeCash: TaxFreeCashChoice;
  taxFreeCashAmount: string;
  survivorRate: string;
  cetv: string;
  cetvAsAt: string;
};
type ErrorKey = keyof DbPensionSave;
type Errors = Partial<Record<ErrorKey, string>>;

const TAX_FREE_CASH_LABELS: Record<TaxFreeCashChoice, string> = { none: 'None', maximum: 'The most allowed', amount: 'An amount' };
/** Suggested caps: the statutory minimums for recent service (2.5%); schemes often pay more for older service. */
const SUGGESTED_CAP = '2.5';

const num = (n: number | null | undefined) => (n == null ? '' : String(n));
const whole = (t: string) => (t.trim() === '' ? null : /^\d+$/.test(t.trim()) ? Number(t) : Number.NaN);
const money = (t: string) => parseMoney(t) ?? null;
const percent = (t: string) => parsePercent(t) ?? null;

function fromRecord(d: DbPension | undefined, personId: string, valuationDate: string): Fields {
  return {
    personId,
    schemeName: d?.schemeName ?? '',
    inPayment: d?.inPayment ?? false,
    annualPension: num(d?.annualPension),
    pensionAsAt: d?.pensionAsAt ?? valuationDate,
    normalRetirementAge: num(d?.normalRetirementAge ?? 65),
    startAgeYears: num(d?.startAgeYears),
    startAgeMonths: String(d?.startAgeMonths ?? 0),
    revaluationType: d?.revaluationType ?? 'cpi',
    revaluationRate: percentInput(d?.revaluationRate ?? null),
    revaluationCap: d ? percentInput(d.revaluationCap) : SUGGESTED_CAP,
    increaseType: d?.increaseType ?? 'cpi',
    increaseRate: percentInput(d?.increaseRate ?? null),
    increaseCap: d ? percentInput(d.increaseCap) : SUGGESTED_CAP,
    earlyRetirementFactor: percentInput(d?.earlyRetirementFactor ?? null),
    lateRetirementFactor: percentInput(d?.lateRetirementFactor ?? null),
    commutationFactor: num(d?.commutationFactor),
    taxFreeCash: d?.taxFreeCash ?? 'none',
    taxFreeCashAmount: num(d?.taxFreeCashAmount),
    survivorRate: percentInput(d?.survivorRate ?? null),
    cetv: num(d?.cetv),
    cetvAsAt: d?.cetvAsAt ?? '',
  };
}

/** Form values → what is saved. Fields that don't apply (a rate for CPI, a start age once paid) are cleared. */
function toSave(f: Fields, caseId: string, clientId: string): DbPensionSave {
  const indexation = (type: DbIndexation, rate: string, cap: string) => ({
    rate: type === 'fixed' ? percent(rate) : null,
    cap: type === 'cpi' || type === 'rpi' ? percent(cap) : null,
  });
  const reval = indexation(f.revaluationType, f.revaluationRate, f.revaluationCap);
  const inc = indexation(f.increaseType, f.increaseRate, f.increaseCap);
  const paid = f.inPayment;
  const cetv = money(f.cetv);
  return {
    caseId, clientId, personId: f.personId,
    schemeName: f.schemeName,
    inPayment: paid,
    annualPension: money(f.annualPension) as number,
    pensionAsAt: f.pensionAsAt,
    normalRetirementAge: whole(f.normalRetirementAge) as number,
    startAgeYears: paid ? null : whole(f.startAgeYears),
    startAgeMonths: paid || f.startAgeYears.trim() === '' ? 0 : Number(f.startAgeMonths),
    revaluationType: f.revaluationType, revaluationRate: reval.rate, revaluationCap: reval.cap,
    increaseType: f.increaseType, increaseRate: inc.rate, increaseCap: inc.cap,
    earlyRetirementFactor: percent(f.earlyRetirementFactor) ?? 0,
    lateRetirementFactor: percent(f.lateRetirementFactor) ?? 0,
    commutationFactor: money(f.commutationFactor),
    taxFreeCash: paid ? 'none' : f.taxFreeCash,
    taxFreeCashAmount: !paid && f.taxFreeCash === 'amount' ? money(f.taxFreeCashAmount) : null,
    survivorRate: percent(f.survivorRate),
    cetv,
    cetvAsAt: cetv != null || f.cetvAsAt ? f.cetvAsAt || null : null,
  };
}

/** The board's short names (FactPensions). */
const INDEXATION_SHORT: Record<DbIndexation, string> = { cpi: 'CPI', rpi: 'RPI', fixed: 'Fixed', none: 'None' };
const TAX_FREE_CASH_SHORT: Record<TaxFreeCashChoice, string> = { none: 'None', maximum: 'Maximum', amount: 'An amount' };

interface Props {
  /** The record panel's Save submits this form. */
  formId: string;
  caseId: string;
  clientId: string;
  valuationDate: string;
  /** Clients who can be chosen. */
  people: Person[];
  record?: DbPension;
  onSave: (values: DbPensionSave) => Promise<void>;
  onDone: () => void;
  /** Names the form. */
  label: string;
}

/**
 * Add or edit a defined benefit pension, in the Pensions record panel (FAT-64; as the FactPensions board from
 * FAT-187). Same rules as the db_pensions table.
 */
export function DbPensionForm({ formId, caseId, clientId, valuationDate, people, record, onSave, onDone, label }: Props) {
  const [fields, setFields] = useState<Fields>(() => fromRecord(record, record?.personId ?? (people.length === 1 ? people[0].id : ''), valuationDate));
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof Fields>(k: K, v: Fields[K]) => setFields((f) => ({ ...f, [k]: v }));
  const text = (k: keyof Fields) => (e: { target: { value: string } }) => set(k, e.target.value as never);
  const input = (id: string, k: keyof Fields & ErrorKey, lab: string, kind: BoxKind, opts: { optional?: boolean; hint?: string; placeholder?: string } = {}) => (
    <PanelInput id={id} label={lab} kind={kind} value={fields[k] as string} onChange={(v) => set(k, v as never)} error={errors[k]} {...opts} />
  );
  /** Revaluation or increases: the type as pills, then its rate or cap. */
  const indexation = (prefix: 'revaluation' | 'increase', title: string) => {
    const type = fields[`${prefix}Type`];
    return (
      <>
        <div className="sm:col-span-2">
          <ChoiceField id={`db-${prefix}`} label={title} options={DB_INDEXATION_TYPES.map((t) => ({ value: t, label: INDEXATION_SHORT[t] }))} value={type} onChange={(v) => set(`${prefix}Type`, v)} />
        </div>
        {type === 'fixed' && input(`db-${prefix}-rate`, `${prefix}Rate`, 'Rate', 'pct')}
        {(type === 'cpi' || type === 'rpi') && input(`db-${prefix}-cap`, `${prefix}Cap`, 'Capped at', 'pct', { optional: true })}
      </>
    );
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    const values = toSave(fields, caseId, clientId);
    const parsed = DbPensionSaveSchema.safeParse(values);
    const errs = parsed.success ? {} : fieldErrors<ErrorKey>(parsed.error.issues);
    if (!fields.personId) errs.personId = 'Choose whose pension this is';
    setErrors(errs);
    if (!parsed.success || !fields.personId) return;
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

  const paid = fields.inPayment;
  const whose = record ? people.filter((p) => p.id === record.personId) : people;
  const has = (...keys: ErrorKey[]) => keys.some((k) => errors[k]);
  return (
    <form id={formId} aria-label={label} noValidate onSubmit={submit}>
      <PanelSection title="The scheme">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <ChoiceField id="db-person" label="Whose pension" options={whose.map((p) => ({ value: p.id, label: p.firstName }))} value={fields.personId || null} onChange={(v) => set('personId', v)} error={errors.personId} />
          </div>
          {input('db-name', 'schemeName', 'Scheme name', 'text')}
          <div className="sm:col-span-2">
            <div className="flex items-start gap-2.5">
              <Switch id="db-in-payment" checked={paid} onCheckedChange={(v) => set('inPayment', v)} />
              <Label htmlFor="db-in-payment" className="text-[13.5px] font-normal leading-snug text-ink">Already being paid</Label>
            </div>
            <p className="mt-1 text-xs text-ink-muted">On: enter the pension being paid now; only the increases apply.</p>
          </div>
          {input('db-amount', 'annualPension', 'Pension a year', 'money', { hint: paid ? undefined : 'At normal retirement age, from the latest statement, before any tax-free cash.' })}
          {input('db-as-at', 'pensionAsAt', 'As at', 'date')}
          {!paid && (
            <>
              {input('db-nra', 'normalRetirementAge', 'Normal retirement age', 'num')}
              {input('db-start', 'startAgeYears', 'Taken at (age)', 'num', { hint: 'and months, if any. Blank: the normal retirement age.' })}
              <Field id="db-start-months" label="and months">
                <NativeSelect id="db-start-months" value={fields.startAgeMonths} onChange={text('startAgeMonths')} disabled={fields.startAgeYears.trim() === ''}>
                  {Array.from({ length: 12 }, (_, m) => <option key={m} value={m}>{m}</option>)}
                </NativeSelect>
              </Field>
            </>
          )}
        </div>
      </PanelSection>

      <PanelSection title="Increases">
        <div className="grid gap-3.5 sm:grid-cols-2">
          {!paid && indexation('revaluation', 'Revaluation before it’s paid')}
          {indexation('increase', 'Increases once paid')}
        </div>
      </PanelSection>

      {!paid && (
        <PanelSection title="Early and late retirement" more forceOpen={has('earlyRetirementFactor', 'lateRetirementFactor', 'commutationFactor')}>
          <div className="grid gap-3.5 sm:grid-cols-2">
            {input('db-erf', 'earlyRetirementFactor', 'Early retirement reduction a year', 'pct')}
            {input('db-lrf', 'lateRetirementFactor', 'Late retirement increase a year', 'pct')}
            {input('db-commutation', 'commutationFactor', 'Commutation factor', 'num', { hint: '£ of cash for each £1 of pension given up' })}
          </div>
        </PanelSection>
      )}

      <PanelSection title="Tax-free cash, death and transfer value" more forceOpen={has('taxFreeCash', 'taxFreeCashAmount', 'survivorRate', 'cetv', 'cetvAsAt')}>
        <div className="grid gap-3.5 sm:grid-cols-2">
          {!paid && (
            <>
              <div className="sm:col-span-2">
                <ChoiceField id="db-tfc" label="Tax-free cash" options={TAX_FREE_CASH_CHOICES.map((c) => ({ value: c, label: TAX_FREE_CASH_SHORT[c] }))} value={fields.taxFreeCash} onChange={(v) => set('taxFreeCash', v)} error={errors.taxFreeCash} />
              </div>
              {fields.taxFreeCash === 'amount' && input('db-tfc-amount', 'taxFreeCashAmount', 'Amount', 'money')}
            </>
          )}
          {input('db-survivor', 'survivorRate', 'Spouse’s pension', 'pct', { optional: true, hint: 'Used from Phase 8.' })}
          {input('db-cetv', 'cetv', 'Transfer value (CETV)', 'money', { optional: true })}
          {input('db-cetv-date', 'cetvAsAt', 'CETV date', 'date', { optional: true })}
        </div>
      </PanelSection>

      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
    </form>
  );
}
