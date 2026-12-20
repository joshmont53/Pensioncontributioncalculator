import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  CERTAINTIES, DEFAULT_ESCALATION, ESCALATION_TYPES, FREQUENCIES, INCOME_TYPES_ENTERABLE, IncomeSaveSchema, canEndAtRetirement, isCapitalInflow, lastWorkingYear, retirementAgeIn, taxYearLabel,
  type Certainty, type EscalationType, type Frequency, type IncomeSave, type IncomeType, type IncomeWithDetails, type Person, type Property, type Scenario, type ScenarioRetirementAge,
} from '@calc/core/cashflow';
import { ChoiceField, Field, InlineForm, Input, Label, MoreDetail, NativeSelect, Notice, Switch } from '../../kit';
import { fullName } from '../clients';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { formatPounds } from '../../format';
import { incomeYearChoices, parseMoney, parsePercent, percentInput } from '../incomes';
import { CERTAINTY_LABELS, ESCALATION_LABELS, FREQUENCY_LABELS, INCOME_TYPE_LABELS, INCOME_TYPE_NOTES } from '../labels';

type Fields = {
  personId: string;
  incomeType: IncomeType;
  description: string;
  amount: string;
  frequency: Frequency;
  startTaxYear: string;
  endTaxYear: string;
  /** Ends at the recipient's retirement age in each scenario (FAT-199), not in a tax year. */
  endAtRetirement: boolean;
  escalationType: EscalationType;
  /** True once the adviser picks an escalation, so changing the type no longer resets it. */
  escalationChosen: boolean;
  escalationRate: string;
  certainty: Certainty;
  bonusAmount: string;
  isDirector: boolean;
  usesTradingAllowance: boolean;
  /** Rental income (FAT-78). */
  propertyAssetId: string;
  voidMonths: string;
  annualExpenses: string;
  /** A room let in the owner's own home (FAT-79). */
  rentARoom: boolean;
  /** Rent as an amount, or as a gross yield on the property's value (FAT-163). */
  rentBasis: 'amount' | 'yield';
  grossYield: string;
};
type ErrorKey = 'personId' | 'incomeType' | 'amount' | 'frequency' | 'startTaxYear' | 'endTaxYear' | 'escalationType' | 'escalationRate' | 'bonusAmount'
  | 'propertyAssetId' | 'voidMonths' | 'annualExpenses' | 'grossYield';
type Errors = Partial<Record<ErrorKey, string>>;

const money = (n: number | undefined) => (n == null ? '' : String(n));

/** How often a new income of this type starts: rent monthly, money received once (FAT-186), the rest yearly. */
const newFrequency = (t: IncomeType): Frequency => (t === 'rental' ? 'monthly' : isCapitalInflow(t) ? 'one_off' : 'annual');

function fromIncome(i: IncomeWithDetails | undefined, recipients: Person[], properties: Property[], fixedType?: IncomeType): Fields {
  const type: IncomeType = i?.incomeType ?? fixedType ?? 'employment';
  return {
    personId: i?.personId ?? (recipients.length === 1 ? recipients[0].id : ''),
    incomeType: type,
    description: i?.description ?? '',
    amount: money(i?.amount),
    frequency: i?.frequency ?? (fixedType ? newFrequency(type) : 'annual'),
    startTaxYear: i?.startTaxYear == null ? '' : String(i.startTaxYear),
    endTaxYear: i?.endTaxYear == null ? '' : String(i.endTaxYear),
    endAtRetirement: i?.endAtRetirement ?? false,
    escalationType: i?.escalationType ?? DEFAULT_ESCALATION[type],
    escalationChosen: Boolean(i),
    escalationRate: percentInput(i?.escalationRate ?? null),
    certainty: i?.certainty ?? 'confirmed',
    bonusAmount: i?.employment && i.employment.bonusAmount > 0 ? String(i.employment.bonusAmount) : '',
    isDirector: i?.employment?.isDirector ?? false,
    usesTradingAllowance: i?.selfEmployment?.usesTradingAllowance ?? false,
    propertyAssetId: i?.rental?.propertyAssetId ?? (properties.length === 1 ? properties[0].id : ''),
    voidMonths: i?.rental?.voidMonths == null ? '' : String(i.rental.voidMonths),
    annualExpenses: i?.rental && i.rental.annualExpenses > 0 ? String(i.rental.annualExpenses) : '',
    rentARoom: i?.rental?.rentARoom ?? false,
    rentBasis: i?.rental?.grossYield != null ? 'yield' : 'amount',
    grossYield: percentInput(i?.rental?.grossYield ?? null),
  };
}

/** Void months as typed: blank = the setting; otherwise a number (NaN for the schema to refuse). */
const parseMonths = (s: string): number | null => (s.trim() === '' ? null : Number(s.trim()));

/**
 * Form values → what save_income expects. Details are sent only for their own type. Rent-a-room only for a main
 * residence. Rent as a yield saves no amount (0, a year): the engine works it out from the property's value.
 */
function toSave(f: Fields, caseId: string, clientId: string, properties: Property[] = []): IncomeSave {
  const oneOff = f.frequency === 'one_off';
  const rental = f.incomeType === 'rental';
  const byYield = rental && f.rentBasis === 'yield';
  const atRetirement = f.endAtRetirement && !oneOff && canEndAtRetirement(f.incomeType);
  return {
    caseId,
    clientId,
    personId: rental ? null : f.personId || null,
    incomeType: f.incomeType,
    description: f.description,
    amount: byYield ? 0 : (parseMoney(f.amount) as number),
    frequency: byYield ? 'annual' : f.frequency,
    startTaxYear: f.startTaxYear ? Number(f.startTaxYear) : null,
    endTaxYear: oneOff || atRetirement || !f.endTaxYear ? null : Number(f.endTaxYear),
    endAtRetirement: atRetirement,
    escalationType: f.escalationType,
    escalationRate: f.escalationType === 'fixed' ? (parsePercent(f.escalationRate) ?? null) : null,
    certainty: f.certainty,
    employment: f.incomeType === 'employment' ? { bonusAmount: parseMoney(f.bonusAmount) ?? 0, isDirector: f.isDirector } : null,
    selfEmployment: f.incomeType === 'self_employment' ? { usesTradingAllowance: f.usesTradingAllowance } : null,
    rental: rental && f.propertyAssetId
      ? {
        propertyAssetId: f.propertyAssetId, voidMonths: parseMonths(f.voidMonths), annualExpenses: parseMoney(f.annualExpenses) ?? 0,
        rentARoom: f.rentARoom && properties.find((p) => p.id === f.propertyAssetId)?.propertyUse === 'main_residence',
        // blank: NaN, for the schema to ask for it
        grossYield: byYield ? (parsePercent(f.grossYield) ?? Number.NaN) : null,
      }
      : null,
  };
}

/** Schema issues → one message per field (the employment details' bonus shows under the bonus box). */
function toErrors(issues: { path: PropertyKey[]; message: string }[]): Errors {
  const out: Errors = {};
  for (const i of issues) {
    const k = (i.path[0] === 'employment' ? 'bonusAmount' : i.path[0] === 'rental' ? String(i.path[1] ?? 'propertyAssetId') : String(i.path[0])) as ErrorKey;
    out[k] ??= i.message;
  }
  return out;
}

interface Props {
  caseId: string;
  clientId: string;
  /** The case's first projected tax year. */
  caseStartTaxYear: number;
  /** Who can receive it (see incomeRecipients). */
  recipients: Person[];
  /** The case's properties, for rental income (FAT-78). */
  properties?: Property[];
  /** Present when editing. */
  income?: IncomeWithDetails;
  /** Saves; throw to show the error and keep the form open. */
  onSave: (values: IncomeSave) => Promise<void>;
  /** Called after a successful save, and on Cancel. */
  onDone: () => void;
  /** Names the form for screen readers. */
  label: string;
  /** Extra actions on the right, e.g. Delete. */
  extra?: ReactNode;
  /** In a RecordPanel: the panel's Save submits the form (FAT-186). */
  formId?: string;
  /** The type, chosen outside the form (a tile when adding, or the saved type): no type box is shown. */
  fixedType?: IncomeType;
  /** The case's scenarios and retirement ages (FAT-199), for an income that ends at retirement. */
  retirement?: { scenarios: Pick<Scenario, 'id' | 'name' | 'isBase'>[]; ages: ScenarioRetirementAge[] };
}

/** Add or edit an income, in place in the Income panel. Same rules as save_income and the database constraints. */
export function IncomeForm({ caseId, clientId, caseStartTaxYear, recipients, properties = [], income, onSave, onDone, label, extra, formId, fixedType, retirement }: Props) {
  const [fields, setFields] = useState<Fields>(() => fromIncome(income, recipients, properties, fixedType));
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof Fields>(k: K, v: Fields[K]) => setFields((f) => ({ ...f, [k]: v }));
  const text = (k: keyof Fields) => (e: { target: { value: string } }) => set(k, e.target.value as never);

  function setType(t: IncomeType) {
    setFields((f) => ({
      ...f, incomeType: t, escalationType: f.escalationChosen ? f.escalationType : DEFAULT_ESCALATION[t],
      frequency: income ? f.frequency : switchedFrequency(f.incomeType, t, f.frequency),
    }));
  }
  // a new income's type tile changed: same as picking it in the type box
  useEffect(() => {
    if (fixedType && fixedType !== fields.incomeType) setType(fixedType);
  }, [fixedType]); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(e: FormEvent) {
    e.preventDefault();
    const values = toSave(fields, caseId, clientId, properties);
    const parsed = IncomeSaveSchema.safeParse(values);
    const errs = parsed.success ? {} : toErrors(parsed.error.issues);
    // the schema's cross-field rules only run once every field is valid; say this one up front too
    if (!values.personId && values.incomeType !== 'rental') errs.personId ??= 'Choose who receives this income';
    if (values.incomeType === 'rental' && !values.rental) errs.propertyAssetId ??= 'Choose the property';
    setErrors(errs);
    if (!parsed.success) return;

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

  const types = INCOME_TYPES_ENTERABLE.includes(fields.incomeType) ? INCOME_TYPES_ENTERABLE : [...INCOME_TYPES_ENTERABLE, fields.incomeType];
  const years = incomeYearChoices(caseStartTaxYear, [income?.startTaxYear ?? null, income?.endTaxYear ?? null]);
  const oneOff = fields.frequency === 'one_off';
  const amountHint =
    fields.incomeType === 'self_employment' && fields.usesTradingAllowance
      ? 'Gross trading income: no expenses are claimed, so the trading allowance is deducted instead.'
      : INCOME_TYPE_NOTES[fields.incomeType];
  const firstYear = taxYearLabel(caseStartTaxYear);
  const rental = fields.incomeType === 'rental';
  const byYield = rental && fields.rentBasis === 'yield';
  const property = properties.find((p) => p.id === fields.propertyAssetId);
  const yieldRate = parsePercent(fields.grossYield);
  const yieldHint = property && yieldRate != null && yieldRate > 0 && Number.isFinite(yieldRate)
    ? `${formatPounds(yieldRate * property.value)} a year on ${property.name}’s ${formatPounds(property.value)} value. Each year it follows the property’s value, so it rises with the property’s growth.`
    : 'Gross: before voids and expenses. Each year’s rent is this % of the property’s value at the start of the year, so it rises with the property’s growth.';
  // rental growth is for rent; offered elsewhere only if an income already has it
  const escalations = ESCALATION_TYPES.filter((t) => t !== 'rental' || rental || fields.escalationType === 'rental');
  const frequencies = rental ? FREQUENCIES.filter((f) => f !== 'one_off' || fields.frequency === 'one_off') : FREQUENCIES;

  const moneyReceived = isCapitalInflow(fields.incomeType);
  const heading = (text: string) => <h3 className="pt-2 text-xs font-semibold tracking-[0.06em] text-ink-muted uppercase">{text}</h3>;

  const recipientField = rental ? (
    <Field
      id="income-property" label="Property" error={errors.propertyAssetId}
      hint={properties.length === 0 ? 'Add the property under Assets first.' : 'Split between its owners by their shares.'}
    >
      <NativeSelect id="income-property" value={fields.propertyAssetId} onChange={text('propertyAssetId')} {...invalid('income-property', errors.propertyAssetId)}>
        <option value="">Choose…</option>
        {properties.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </NativeSelect>
    </Field>
  ) : (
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
  );
  const typeField = !fixedType && (
    <Field id="income-type" label="Type of income" error={errors.incomeType}>
      <NativeSelect id="income-type" value={fields.incomeType} onChange={(e) => setType(e.target.value as IncomeType)}>
        {types.map((t) => (
          <option key={t} value={t}>
            {INCOME_TYPE_LABELS[t]}
          </option>
        ))}
      </NativeSelect>
    </Field>
  );
  const descriptionField = (
    <Field id="income-description" label="Description (optional)" hint="For example the employer or business name.">
      <Input id="income-description" value={fields.description} onChange={text('description')} />
    </Field>
  );
  const amountField = (
    <Field id="income-amount" label="Amount (£)" error={errors.amount} hint={amountHint}>
      <Input id="income-amount" inputMode="decimal" value={fields.amount} onChange={text('amount')} {...invalid('income-amount', errors.amount)} />
    </Field>
  );
  const frequencyField = (
    <Field id="income-frequency" label="How often" error={errors.frequency}>
      <NativeSelect id="income-frequency" value={fields.frequency} onChange={text('frequency')}>
        {frequencies.map((f) => (
          <option key={f} value={f}>
            {FREQUENCY_LABELS[f]}
          </option>
        ))}
      </NativeSelect>
    </Field>
  );
  const startField = (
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
  );
  // FAT-199: an income can end in a tax year or at the recipient's retirement, in each scenario
  const canRetire = !oneOff && canEndAtRetirement(fields.incomeType);
  const atRetirement = canRetire && fields.endAtRetirement;
  const endsField = canRetire && (
    <div className="sm:col-span-2">
      <ChoiceField
        id="income-ends" label="Ends" value={fields.endAtRetirement ? 'retirement' : 'year'}
        options={[{ value: 'year', label: 'In a tax year' }, { value: 'retirement', label: 'At retirement' }]}
        onChange={(v) => set('endAtRetirement', v === 'retirement')}
      />
    </div>
  );
  const recipient = recipients.find((p) => p.id === fields.personId);
  const retirementDetail = atRetirement && (
    <RetirementEnd person={recipient} scenarios={retirement?.scenarios ?? []} ages={retirement?.ages ?? []} />
  );
  const endField = !oneOff && !atRetirement && (
    <Field id="income-end" label="Last tax year" optional error={errors.endTaxYear} hint="Leave blank if it runs until death.">
      <NativeSelect id="income-end" value={fields.endTaxYear} onChange={text('endTaxYear')} {...invalid('income-end', errors.endTaxYear)}>
        <option value="">No end date</option>
        {years.map((y) => (
          <option key={y} value={y}>
            {taxYearLabel(y)}
          </option>
        ))}
      </NativeSelect>
    </Field>
  );
  const escalationFields = (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field
        id="income-escalation"
        label={byYield ? 'How the expenses increase' : 'How it increases'}
        error={errors.escalationType}
        hint={byYield
          ? 'The rent follows the property’s value; this is for the expenses. Rates come from the case’s settings.'
          : 'Rates come from the case’s settings. Increases start the year after the first projected year.'}
      >
        <NativeSelect
          id="income-escalation"
          value={fields.escalationType}
          onChange={(e) => setFields((f) => ({ ...f, escalationType: e.target.value as EscalationType, escalationChosen: true }))}
        >
          {escalations.map((t) => (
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
  );
  const certaintyField = (
    <Field id="income-certainty" label="Certainty" hint="For reference only: every income is included in the projection.">
      <NativeSelect id="income-certainty" value={fields.certainty} onChange={text('certainty')}>
        {CERTAINTIES.map((c) => (
          <option key={c} value={c}>
            {CERTAINTY_LABELS[c]}
          </option>
        ))}
      </NativeSelect>
    </Field>
  );
  const saveError = error && (
    <p role="alert" className="text-sm text-danger">
      {error}
    </p>
  );
  const form = (children: ReactNode) => (
    <InlineForm label={label} onSubmit={submit} onCancel={onDone} saving={saving} submitLabel={income ? 'Save changes' : 'Add income'} extra={extra} formId={formId}>
      {children}
    </InlineForm>
  );

  // money received (FAT-99): the board's details; how often and growth, rarely needed, under More detail (FAT-186)
  if (moneyReceived) {
    return form(
      <>
        {heading('Details')}
        <div className="grid gap-4 sm:grid-cols-2">
          {recipientField}
          {typeField}
        </div>
        {descriptionField}
        <div className="grid gap-4 sm:grid-cols-2">
          {amountField}
          {startField}
        </div>
        {certaintyField}
        <MoreDetail>
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              {frequencyField}
              {endField}
            </div>
            {escalationFields}
          </div>
        </MoreDetail>
        {saveError}
      </>,
    );
  }

  return form(
    <>
      {heading('Details')}
      <div className="grid gap-4 sm:grid-cols-2">
        {recipientField}
        {typeField}
      </div>

      {descriptionField}

      {rental && (
        <Field id="income-rent-basis" label="Rent given as">
          <NativeSelect id="income-rent-basis" value={fields.rentBasis} onChange={text('rentBasis')}>
            <option value="amount">An amount (£)</option>
            <option value="yield">A yield (% of the property’s value)</option>
          </NativeSelect>
        </Field>
      )}

      {byYield ? (
        <Field id="income-yield" label="Gross yield (% a year)" error={errors.grossYield} hint={yieldHint}>
          <Input id="income-yield" inputMode="decimal" value={fields.grossYield} onChange={text('grossYield')} {...invalid('income-yield', errors.grossYield)} />
        </Field>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {amountField}
          {frequencyField}
        </div>
      )}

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

      {rental && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="income-voids" label="Void months a year (optional)" error={errors.voidMonths} hint="Months it’s empty, with no rent. Leave blank to use the rental void months setting.">
            <Input id="income-voids" inputMode="decimal" value={fields.voidMonths} onChange={text('voidMonths')} {...invalid('income-voids', errors.voidMonths)} />
          </Field>
          <Field
            id="income-expenses" label="Expenses a year (£, optional)" error={errors.annualExpenses}
            hint={`Allowable letting costs: agent’s fees, repairs, insurance, service charges. Not mortgage interest, which comes in later. ${byYield ? 'Rise as set under “How the expenses increase”.' : 'Rise with the rent.'}`}
          >
            <Input id="income-expenses" inputMode="decimal" value={fields.annualExpenses} onChange={text('annualExpenses')} {...invalid('income-expenses', errors.annualExpenses)} />
          </Field>
        </div>
      )}

      {rental && properties.find((p) => p.id === fields.propertyAssetId)?.propertyUse === 'main_residence' && (
        <div className="flex items-start gap-3 rounded-lg border border-line p-3">
          <Switch id="income-rent-a-room" checked={fields.rentARoom} onCheckedChange={(v) => set('rentARoom', v)} />
          <div className="space-y-1">
            <Label htmlFor="income-rent-a-room">Room in my home (a lodger)</Label>
            <p className="text-xs text-ink-muted">
              Furnished rooms let in the owners’ own home: rent-a-room relief makes rent up to the Rent a Room limit tax-free (see Settings), halved for each owner if they share the rent.
            </p>
          </div>
        </div>
      )}

      {fields.incomeType === 'self_employment' && (
        <div className="flex items-start gap-3 rounded-lg border border-line p-3">
          <Switch id="income-trading-allowance" checked={fields.usesTradingAllowance} onCheckedChange={(v) => set('usesTradingAllowance', v)} />
          <div className="space-y-1">
            <Label htmlFor="income-trading-allowance">No expenses claimed (use the trading allowance)</Label>
            <p className="text-xs text-ink-muted">Turn on if the amount above is gross trading income rather than profit.</p>
          </div>
        </div>
      )}

      {heading('When')}
      <div className="grid gap-4 sm:grid-cols-2">
        {startField}
        {endsField}
        {endField}
      </div>
      {retirementDetail}

      {heading('Growth and certainty')}
      {escalationFields}
      {certaintyField}

      {saveError}
    </>,
  );
}

/**
 * The recipient's retirement in each scenario, under "At retirement" (FAT-199; board RetireIncome): the age and the
 * last tax year paid. With no age anywhere, a warning that it keeps running.
 */
function RetirementEnd({ person, scenarios, ages }: { person: Person | undefined; scenarios: Pick<Scenario, 'id' | 'name' | 'isBase'>[]; ages: ScenarioRetirementAge[] }) {
  if (!person) return null;
  const baseId = scenarios.find((x) => x.isBase)?.id ?? null;
  const rows = scenarios.map((sc) => ({ sc, a: retirementAgeIn(ages, sc.id, baseId, person.id) }));
  const pronoun = person.sex === 'female' ? 'her' : person.sex === 'male' ? 'his' : 'their';
  if (rows.every((r) => !r.a)) {
    return (
      <Notice role="status">
        {person.firstName} has no retirement age in any scenario, so this keeps running until {pronoun} death. Set one on People, under Retirement in each scenario.
      </Notice>
    );
  }
  const title = `${person.firstName}’s retirement in each scenario`;
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium text-ink">{title}</p>
      <table aria-label={title} className="w-full border-collapse overflow-hidden rounded-lg border border-line text-[13px]">
        <thead>
          <tr className="bg-surface-muted text-left text-xs text-ink-muted">
            <th scope="col" className="px-2.5 py-[7px] font-medium">Scenario</th>
            <th scope="col" className="px-2.5 py-[7px] font-medium">Retires at</th>
            <th scope="col" className="px-2.5 py-[7px] font-medium">Last tax year paid</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ sc, a }) => (
            <tr key={sc.id} className="border-t border-line-soft tabular-nums">
              <td className="px-2.5 py-[7px]">{sc.name}</td>
              <td className="px-2.5 py-[7px]">{a ? `${a.age}${a.from === 'base' ? ' (as Base)' : ''}` : 'Not set'}</td>
              <td className="px-2.5 py-[7px]">{!a ? 'Keeps running' : person.dateOfBirth ? taxYearLabel(lastWorkingYear(person.dateOfBirth, a.age)) : 'No date of birth'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-ink-muted">Set on People. Changing it in a scenario moves this end, and the pension contributions through this job, in that scenario only.</p>
    </div>
  );
}

/** A new income's frequency when its type changes: rent starts monthly, money received once; a default is undone. */
function switchedFrequency(from: IncomeType, to: IncomeType, current: Frequency): Frequency {
  if (current === newFrequency(from)) return newFrequency(to);
  if (to === 'rental' && current === 'annual') return 'monthly';
  return current;
}
