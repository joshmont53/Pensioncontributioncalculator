import { useState, type FormEvent, type ReactNode } from 'react';
import {
  DB_INDEXATION_TYPES, DbPensionSaveSchema, TAX_FREE_CASH_CHOICES,
  type DbIndexation, type DbPension, type DbPensionSave, type Person, type TaxFreeCashChoice,
} from '@calc/core/cashflow';
import { Field, InlineForm, Input, Label, NativeSelect, Switch } from '../../kit';
import { fullName } from '../clients';
import { toRepositoryError } from '../data/errors';
import { INDEXATION_LABELS } from '../dbPensions';
import { fieldErrors, invalid } from '../formHelpers';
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

interface Props {
  caseId: string;
  clientId: string;
  valuationDate: string;
  /** Clients who can be chosen. */
  people: Person[];
  record?: DbPension;
  onSave: (values: DbPensionSave) => Promise<void>;
  onDone: () => void;
  label: string;
  extra?: ReactNode;
}

/** Add or edit a defined benefit pension, in place in the Pensions section (FAT-64). Same rules as the db_pensions table. */
export function DbPensionForm({ caseId, clientId, valuationDate, people, record, onSave, onDone, label, extra }: Props) {
  const [fields, setFields] = useState<Fields>(() => fromRecord(record, record?.personId ?? (people.length === 1 ? people[0].id : ''), valuationDate));
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof Fields>(k: K, v: Fields[K]) => setFields((f) => ({ ...f, [k]: v }));
  const text = (k: keyof Fields) => (e: { target: { value: string } }) => set(k, e.target.value as never);
  const box = (id: string, k: keyof Fields & ErrorKey, lab: string, hint?: string, type?: string) => (
    <Field id={id} label={lab} error={errors[k]} hint={hint}>
      <Input id={id} type={type} inputMode={type ? undefined : 'decimal'} value={fields[k] as string} onChange={text(k)} {...invalid(id, errors[k])} />
    </Field>
  );
  const indexation = (prefix: 'revaluation' | 'increase', title: string, hint: string) => {
    const type = fields[`${prefix}Type`];
    return (
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`db-${prefix}`} label={title} hint={hint}>
          <NativeSelect id={`db-${prefix}`} value={type} onChange={(e) => set(`${prefix}Type`, e.target.value as DbIndexation)}>
            {DB_INDEXATION_TYPES.map((t) => <option key={t} value={t}>{INDEXATION_LABELS[t]}</option>)}
          </NativeSelect>
        </Field>
        {type === 'fixed' && box(`db-${prefix}-rate`, `${prefix}Rate`, 'Rate a year (%)')}
        {(type === 'cpi' || type === 'rpi') && box(`db-${prefix}-cap`, `${prefix}Cap`, 'Capped at (% a year, optional)', 'Statutory minimums: 5% for older service, 2.5% for recent.')}
      </div>
    );
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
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
  return (
    <InlineForm label={label} onSubmit={submit} onCancel={onDone} saving={saving} submitLabel={record ? 'Save changes' : 'Add scheme'} extra={extra}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="db-person" label="Whose pension" error={errors.personId}>
          <NativeSelect id="db-person" value={fields.personId} onChange={text('personId')} disabled={Boolean(record)} {...invalid('db-person', errors.personId)}>
            <option value="">Choose…</option>
            {people.map((p) => <option key={p.id} value={p.id}>{fullName(p)}</option>)}
          </NativeSelect>
        </Field>
        {box('db-name', 'schemeName', 'Scheme name', undefined, 'text')}
      </div>

      <div className="flex items-start gap-3 rounded-lg border border-line p-3">
        <Switch id="db-in-payment" checked={paid} onCheckedChange={(v) => set('inPayment', v)} />
        <div className="space-y-1">
          <Label htmlFor="db-in-payment">Already being paid</Label>
          <p className="text-xs text-ink-muted">On: enter the pension being paid now; only the increases apply.</p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {box('db-amount', 'annualPension', paid ? 'Pension being paid (£ a year)' : 'Pension at normal retirement age (£ a year)', paid ? undefined : 'From the latest statement, before any tax-free cash.')}
        {box('db-as-at', 'pensionAsAt', 'As at', undefined, 'date')}
      </div>

      {!paid && (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            {box('db-nra', 'normalRetirementAge', 'Normal retirement age')}
            <Field id="db-start" label="Taken at (age)" error={errors.startAgeYears} hint="Leave blank for the normal retirement age.">
              <Input id="db-start" inputMode="numeric" value={fields.startAgeYears} onChange={text('startAgeYears')} {...invalid('db-start', errors.startAgeYears)} />
            </Field>
            <Field id="db-start-months" label="and months">
              <NativeSelect id="db-start-months" value={fields.startAgeMonths} onChange={text('startAgeMonths')} disabled={fields.startAgeYears.trim() === ''}>
                {Array.from({ length: 12 }, (_, m) => <option key={m} value={m}>{m}</option>)}
              </NativeSelect>
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {box('db-erf', 'earlyRetirementFactor', 'Early retirement reduction (% a year)', 'For each year before normal retirement age, pro rata by month.')}
            {box('db-lrf', 'lateRetirementFactor', 'Late retirement increase (% a year)', 'For each year after normal retirement age, pro rata by month.')}
          </div>
          {indexation('revaluation', 'Revaluation until it starts', 'How the pension grows while deferred.')}
        </>
      )}
      {indexation('increase', 'Increases once paid', 'Each April after it starts.')}

      {!paid && (
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="db-tfc" label="Tax-free cash" error={errors.taxFreeCash}>
            <NativeSelect id="db-tfc" value={fields.taxFreeCash} onChange={(e) => set('taxFreeCash', e.target.value as TaxFreeCashChoice)}>
              {TAX_FREE_CASH_CHOICES.map((c) => <option key={c} value={c}>{TAX_FREE_CASH_LABELS[c]}</option>)}
            </NativeSelect>
          </Field>
          {fields.taxFreeCash === 'amount' && box('db-tfc-amount', 'taxFreeCashAmount', 'Amount (£)')}
          {box('db-commutation', 'commutationFactor', 'Commutation factor', '£ of cash for each £1 a year of pension given up.')}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        {box('db-survivor', 'survivorRate', 'Survivor’s pension (%, optional)', 'Used from Phase 8.')}
        {box('db-cetv', 'cetv', 'Transfer value (£, optional)')}
        {box('db-cetv-date', 'cetvAsAt', 'Transfer value date', undefined, 'date')}
      </div>

      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </InlineForm>
  );
}
