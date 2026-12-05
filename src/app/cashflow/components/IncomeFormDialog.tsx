import { useEffect, useState, type FormEvent } from 'react';
import {
  CERTAINTIES, DEFAULT_ESCALATION, ESCALATION_TYPES, FREQUENCIES, INCOME_TYPES_ENTERABLE, IncomeSaveSchema, taxYearLabel,
  type Certainty, type EscalationType, type Frequency, type IncomeSave, type IncomeType, type IncomeWithDetails, type Person,
} from '@calc/core/cashflow';
import { Button } from '../../components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Switch } from '../../components/ui/switch';
import { fullName } from '../clients';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { incomeYearChoices, parseMoney, parsePercent, percentInput } from '../incomes';
import { CERTAINTY_LABELS, ESCALATION_LABELS, FREQUENCY_LABELS, INCOME_TYPE_LABELS, INCOME_TYPE_NOTES } from '../labels';
import { Field, NativeSelect } from './form';

type Fields = {
  personId: string;
  incomeType: IncomeType;
  description: string;
  amount: string;
  frequency: Frequency;
  startTaxYear: string;
  endTaxYear: string;
  escalationType: EscalationType;
  /** True once the adviser picks an escalation, so changing the type no longer resets it. */
  escalationChosen: boolean;
  escalationRate: string;
  certainty: Certainty;
  bonusAmount: string;
  isDirector: boolean;
  usesTradingAllowance: boolean;
};
type ErrorKey = 'personId' | 'incomeType' | 'amount' | 'frequency' | 'startTaxYear' | 'endTaxYear' | 'escalationType' | 'escalationRate' | 'bonusAmount';
type Errors = Partial<Record<ErrorKey, string>>;

const money = (n: number | undefined) => (n == null ? '' : String(n));

function fromIncome(i: IncomeWithDetails | undefined, recipients: Person[]): Fields {
  const type: IncomeType = i?.incomeType ?? 'employment';
  return {
    personId: i?.personId ?? (recipients.length === 1 ? recipients[0].id : ''),
    incomeType: type,
    description: i?.description ?? '',
    amount: money(i?.amount),
    frequency: i?.frequency ?? 'annual',
    startTaxYear: i?.startTaxYear == null ? '' : String(i.startTaxYear),
    endTaxYear: i?.endTaxYear == null ? '' : String(i.endTaxYear),
    escalationType: i?.escalationType ?? DEFAULT_ESCALATION[type],
    escalationChosen: Boolean(i),
    escalationRate: percentInput(i?.escalationRate ?? null),
    certainty: i?.certainty ?? 'confirmed',
    bonusAmount: i?.employment && i.employment.bonusAmount > 0 ? String(i.employment.bonusAmount) : '',
    isDirector: i?.employment?.isDirector ?? false,
    usesTradingAllowance: i?.selfEmployment?.usesTradingAllowance ?? false,
  };
}

/** Form values → what save_income expects. Details are sent only for their own type. */
function toSave(f: Fields, caseId: string, clientId: string): IncomeSave {
  const oneOff = f.frequency === 'one_off';
  return {
    caseId,
    clientId,
    personId: f.personId || null,
    incomeType: f.incomeType,
    description: f.description,
    amount: parseMoney(f.amount) as number,
    frequency: f.frequency,
    startTaxYear: f.startTaxYear ? Number(f.startTaxYear) : null,
    endTaxYear: oneOff || !f.endTaxYear ? null : Number(f.endTaxYear),
    escalationType: f.escalationType,
    escalationRate: f.escalationType === 'fixed' ? (parsePercent(f.escalationRate) ?? null) : null,
    certainty: f.certainty,
    employment: f.incomeType === 'employment' ? { bonusAmount: parseMoney(f.bonusAmount) ?? 0, isDirector: f.isDirector } : null,
    selfEmployment: f.incomeType === 'self_employment' ? { usesTradingAllowance: f.usesTradingAllowance } : null,
  };
}

/** Schema issues → one message per field (the employment details' bonus shows under the bonus box). */
function toErrors(issues: { path: PropertyKey[]; message: string }[]): Errors {
  const out: Errors = {};
  for (const i of issues) {
    const k = (i.path[0] === 'employment' ? 'bonusAmount' : String(i.path[0])) as ErrorKey;
    out[k] ??= i.message;
  }
  return out;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  caseId: string;
  clientId: string;
  /** The case's first projected tax year. */
  caseStartTaxYear: number;
  /** Who can receive it (see incomeRecipients). */
  recipients: Person[];
  /** Present when editing. */
  income?: IncomeWithDetails;
  /** Saves; throw to show the error and keep the dialog open. */
  onSave: (values: IncomeSave) => Promise<void>;
}

/** Add or edit an income. Same rules as save_income and the database constraints. */
export function IncomeFormDialog({ open, onOpenChange, caseId, clientId, caseStartTaxYear, recipients, income, onSave }: Props) {
  const [fields, setFields] = useState<Fields>(() => fromIncome(income, recipients));
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setFields(fromIncome(income, recipients));
      setErrors({});
      setError(null);
    }
    // recipients is rebuilt on every render of the section; the dialog only resets when it opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, income]);

  const set = <K extends keyof Fields>(k: K, v: Fields[K]) => setFields((f) => ({ ...f, [k]: v }));
  const text = (k: keyof Fields) => (e: { target: { value: string } }) => set(k, e.target.value as never);

  function setType(t: IncomeType) {
    setFields((f) => ({ ...f, incomeType: t, escalationType: f.escalationChosen ? f.escalationType : DEFAULT_ESCALATION[t] }));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const values = toSave(fields, caseId, clientId);
    const parsed = IncomeSaveSchema.safeParse(values);
    const errs = parsed.success ? {} : toErrors(parsed.error.issues);
    // the schema's cross-field rules only run once every field is valid; say this one up front too
    if (!values.personId && values.incomeType !== 'rental') errs.personId ??= 'Choose who receives this income';
    setErrors(errs);
    if (!parsed.success) return;

    setError(null);
    setSaving(true);
    try {
      await onSave(values);
      onOpenChange(false);
    } catch (err) {
      setError(toRepositoryError(err).message);
    } finally {
      setSaving(false);
    }
  }

  const types = INCOME_TYPES_ENTERABLE.includes(fields.incomeType) ? INCOME_TYPES_ENTERABLE : [...INCOME_TYPES_ENTERABLE, fields.incomeType];
  const years = incomeYearChoices(caseStartTaxYear, [income?.startTaxYear ?? null, income?.endTaxYear ?? null]);
  const oneOff = fields.frequency === 'one_off';
  const amountHint =
    fields.incomeType === 'self_employment' && fields.usesTradingAllowance
      ? 'Gross trading income: no expenses are claimed, so the trading allowance is deducted instead.'
      : INCOME_TYPE_NOTES[fields.incomeType];
  const firstYear = taxYearLabel(caseStartTaxYear);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
        <form onSubmit={submit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{income ? 'Edit income' : 'Add income'}</DialogTitle>
            <DialogDescription>
              Earnings and other income this case starts with. Amounts are in today’s money, as at the valuation date.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="income-person" label="Received by" error={errors.personId}>
              <NativeSelect id="income-person" value={fields.personId} onChange={text('personId')} {...invalid('income-person', errors.personId)}>
                <option value="">Choose…</option>
                {recipients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {fullName(p)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="income-type" label="Type of income" error={errors.incomeType}>
              <NativeSelect id="income-type" value={fields.incomeType} onChange={(e) => setType(e.target.value as IncomeType)}>
                {types.map((t) => (
                  <option key={t} value={t}>
                    {INCOME_TYPE_LABELS[t]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>

          <Field id="income-description" label="Description (optional)" hint="For example the employer or business name.">
            <Input id="income-description" value={fields.description} onChange={text('description')} />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="income-amount" label="Amount (£)" error={errors.amount} hint={amountHint}>
              <Input id="income-amount" inputMode="decimal" value={fields.amount} onChange={text('amount')} {...invalid('income-amount', errors.amount)} />
            </Field>
            <Field id="income-frequency" label="How often" error={errors.frequency}>
              <NativeSelect id="income-frequency" value={fields.frequency} onChange={text('frequency')}>
                {FREQUENCIES.map((f) => (
                  <option key={f} value={f}>
                    {FREQUENCY_LABELS[f]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>

          {fields.incomeType === 'employment' && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="income-bonus" label="Bonus a year (£, optional)" error={errors.bonusAmount} hint="Rises with the salary.">
                <Input id="income-bonus" inputMode="decimal" value={fields.bonusAmount} onChange={text('bonusAmount')} {...invalid('income-bonus', errors.bonusAmount)} />
              </Field>
              <div className="flex items-start gap-3 pt-7">
                <Switch id="income-director" checked={fields.isDirector} onCheckedChange={(v) => set('isDirector', v)} />
                <Label htmlFor="income-director">Company director</Label>
              </div>
            </div>
          )}

          {fields.incomeType === 'self_employment' && (
            <div className="flex items-start gap-3 rounded-lg border border-black/8 p-3">
              <Switch id="income-trading-allowance" checked={fields.usesTradingAllowance} onCheckedChange={(v) => set('usesTradingAllowance', v)} />
              <div className="space-y-1">
                <Label htmlFor="income-trading-allowance">No expenses claimed (use the trading allowance)</Label>
                <p className="text-xs text-[#8a8a84]">Turn on if the amount above is gross trading income rather than profit.</p>
              </div>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="income-start" label={oneOff ? 'Tax year received' : 'First tax year'} error={errors.startTaxYear}>
              <NativeSelect id="income-start" value={fields.startTaxYear} onChange={text('startTaxYear')}>
                <option value="">{oneOff ? `${firstYear} (the case’s first year)` : `From the start (${firstYear})`}</option>
                {years.map((y) => (
                  <option key={y} value={y}>
                    {taxYearLabel(y)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            {!oneOff && (
              <Field id="income-end" label="Last tax year" error={errors.endTaxYear} hint="Leave open if it runs until retirement or death.">
                <NativeSelect id="income-end" value={fields.endTaxYear} onChange={text('endTaxYear')} {...invalid('income-end', errors.endTaxYear)}>
                  <option value="">No end date</option>
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {taxYearLabel(y)}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id="income-escalation"
              label="How it increases"
              error={errors.escalationType}
              hint="Rates come from the case’s settings. Increases start the year after the first projected year."
            >
              <NativeSelect
                id="income-escalation"
                value={fields.escalationType}
                onChange={(e) => setFields((f) => ({ ...f, escalationType: e.target.value as EscalationType, escalationChosen: true }))}
              >
                {ESCALATION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {ESCALATION_LABELS[t]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            {fields.escalationType === 'fixed' && (
              <Field id="income-rate" label="Increase a year (%)" error={errors.escalationRate}>
                <Input id="income-rate" inputMode="decimal" value={fields.escalationRate} onChange={text('escalationRate')} {...invalid('income-rate', errors.escalationRate)} />
              </Field>
            )}
          </div>

          <Field id="income-certainty" label="Certainty" hint="For reference only: every income is included in the projection.">
            <NativeSelect id="income-certainty" value={fields.certainty} onChange={text('certainty')}>
              {CERTAINTIES.map((c) => (
                <option key={c} value={c}>
                  {CERTAINTY_LABELS[c]}
                </option>
              ))}
            </NativeSelect>
          </Field>

          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving…' : income ? 'Save changes' : 'Add income'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
