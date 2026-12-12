import { useState, type FormEvent, type ReactNode } from 'react';
import {
  CONTRIBUTION_ESCALATION_TYPES, ContributionSaveSchema, PENSION_METHODS, WORKPLACE_METHODS, taxYearLabel,
  type Contribution, type ContributionBasis, type ContributionEscalationType, type ContributionFrequency, type ContributionMethod, type ContributionSave,
  type DcPension, type IncomeWithDetails, type Investment, type LisaSettings, type Person,
} from '@calc/core/cashflow';
import { ChoiceField, Field, Label, NativeSelect, PanelSection, Switch } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { employmentLabel, lisaAgeNote } from '../contributions';
import { incomeYearChoices, parseMoney, parsePercent, percentInput } from '../incomes';
import { formatMoney, formatRate } from '../../format';
import { PanelInput } from './panelFields';

/** The board's pills for each choice on the Contributions forms (FAT-187). */
const METHOD_LABELS: Partial<Record<ContributionMethod, string>> = {
  salary_sacrifice: 'Salary sacrifice', net_pay: 'Net pay', relief_at_source: 'Relief at source', employer_only: 'Employer only',
};
const FREQUENCY_OPTIONS: { value: ContributionFrequency; label: string }[] = [
  { value: 'monthly', label: 'Monthly' }, { value: 'annual', label: 'Each year' }, { value: 'one_off', label: 'One-off' },
];
const INCREASE_LABELS: Record<ContributionEscalationType, string> = { none: 'None', cpi: 'CPI', rpi: 'RPI', earnings: 'Earnings', salary: 'Salary', fixed: 'Fixed rate' };
const INCREASE_OPTIONS = CONTRIBUTION_ESCALATION_TYPES.map((t) => ({ value: t, label: INCREASE_LABELS[t] }));

type Key = 'personId' | 'assetId' | 'charityName' | 'method' | 'employmentIncomeId' | 'employeeBasis' | 'employeeValue' | 'employeeAmountIsNet' | 'employerBasis' | 'employerValue'
  | 'frequency' | 'startTaxYear' | 'endTaxYear' | 'escalationType' | 'escalationRate';

const valueInput = (basis: ContributionBasis | null, v: number | null) => (v == null ? '' : basis === 'percent' ? percentInput(v) : String(v));
/** A % box holds up to four decimal places of a percent (numeric(14,4) as a fraction is finer); £ to the penny. */
const parseValue = (basis: ContributionBasis, text: string) => (basis === 'percent' ? parsePercent(text) : parseMoney(text));

/** Who a payment is for: the clients, or only the record's person once it's saved. */
export function whoseOptions(clients: Person[], everyone: Person[], c: Contribution | null) {
  const people = c ? everyone.filter((p) => p.id === c.personId) : clients;
  return people.map((p) => ({ value: p.id, label: p.firstName }));
}

/** Saving a form: check it, save it, and close the panel; or show what's wrong. */
function useSave(values: ContributionSave, id: string | null, onSave: (id: string | null, v: ContributionSave) => Promise<void>, onDone: () => void) {
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    const r = ContributionSaveSchema.safeParse(values);
    const errs: Partial<Record<Key, string>> = {};
    if (!r.success) for (const i of r.error.issues) errs[String(i.path[0]) as Key] ??= i.message;
    setErrors(errs);
    if (!r.success) return;
    setError(null);
    setSaving(true);
    try {
      await onSave(id, values);
      onDone();
    } catch (err) {
      setError(toRepositoryError(err).message);
    } finally {
      setSaving(false);
    }
  }
  return { errors, error, submit };
}

/** The tax year selects of the "When" sections. */
function YearFields({ years, oneOff, startYear, setStartYear, endYear, setEndYear, errors, endBlank = 'Every year' }: {
  years: number[]; oneOff: boolean; startYear: string; setStartYear: (v: string) => void; endYear: string; setEndYear: (v: string) => void;
  errors: Partial<Record<Key, string>>; endBlank?: string;
}) {
  return (
    <>
      <Field id="pay-start" label="First tax year" error={errors.startTaxYear}>
        <NativeSelect id="pay-start" value={startYear} onChange={(e) => setStartYear(e.target.value)} {...invalid('pay-start', errors.startTaxYear)}>
          <option value="">{oneOff ? 'Choose a tax year' : 'From the start'}</option>
          {years.map((y) => <option key={y} value={String(y)}>{taxYearLabel(y)}</option>)}
        </NativeSelect>
      </Field>
      {!oneOff && (
        <Field id="pay-end" label="Last tax year" optional error={errors.endTaxYear}>
          <NativeSelect id="pay-end" value={endYear} onChange={(e) => setEndYear(e.target.value)} {...invalid('pay-end', errors.endTaxYear)}>
            <option value="">{endBlank}</option>
            {years.map((y) => <option key={y} value={String(y)}>{taxYearLabel(y)}</option>)}
          </NativeSelect>
        </Field>
      )}
    </>
  );
}

function Increases({ escalation, setEscalation, rate, setRate, errors }: {
  escalation: ContributionEscalationType; setEscalation: (v: ContributionEscalationType) => void; rate: string; setRate: (v: string) => void; errors: Partial<Record<Key, string>>;
}) {
  return (
    <>
      <div className="sm:col-span-2">
        <ChoiceField id="pay-escalation" label="Increases" options={INCREASE_OPTIONS} value={escalation} onChange={setEscalation} error={errors.escalationType} />
      </div>
      {escalation === 'fixed' && <PanelInput id="pay-escalation-rate" label="Increase a year" kind="pct" value={rate} onChange={setRate} error={errors.escalationRate} />}
    </>
  );
}

const Grid = ({ children }: { children: ReactNode }) => <div className="grid gap-3.5 sm:grid-cols-2">{children}</div>;
const Wide = ({ children }: { children: ReactNode }) => <div className="sm:col-span-2">{children}</div>;
const Toggle = ({ id, checked, onChange, children }: { id: string; checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) => (
  <div className="flex items-start gap-2.5 sm:col-span-2">
    <Switch id={id} checked={checked} onCheckedChange={onChange} />
    <Label htmlFor={id} className="text-[13.5px] font-normal leading-snug text-ink">{children}</Label>
  </div>
);

interface Common {
  formId: string;
  label: string;
  caseId: string;
  clientId: string;
  caseStartTaxYear: number;
  /** The clients a new payment can be for. */
  clients: Person[];
  /** Everyone in the household, for a saved payment's person. */
  people: Person[];
  contribution: Contribution | null;
  onSave: (id: string | null, values: ContributionSave) => Promise<void>;
  onDone: () => void;
}

/**
 * A pension contribution, as the FactContributions board (FAT-82; on the Contributions page from FAT-187): into which pot,
 * how it's paid and through which job, how much from the client and the employer, and when.
 */
export function PensionContributionForm({ formId, label, caseId, clientId, caseStartTaxYear, clients, people, contribution: c, pots, incomes, initialPotId, onSave, onDone }: Common & {
  /** The pots this scenario sees. */
  pots: DcPension[];
  incomes: IncomeWithDetails[];
  /** The pot to start on (from a pension's "Add contribution"). */
  initialPotId?: string | null;
}) {
  const startPot = pots.find((p) => p.id === (c?.assetId ?? initialPotId));
  const whose = whoseOptions(clients, people, c);
  const [personId, setPersonId] = useState<string | null>(c?.personId ?? startPot?.personId ?? (whose.length === 1 ? whose[0].value : null));
  const jobsOf = (id: string | null) => incomes.filter((i) => i.incomeType === 'employment' && i.personId === id);
  const potsOf = (id: string | null) => pots.filter((p) => p.personId === id);
  const employments = jobsOf(personId);
  const [potId, setPotId] = useState(c?.assetId ?? startPot?.id ?? potsOf(personId)[0]?.id ?? '');
  const [method, setMethod] = useState<ContributionMethod>(c?.method ?? (employments.length > 0 ? 'salary_sacrifice' : 'relief_at_source'));
  const [jobId, setJobId] = useState<string>(c?.employmentIncomeId ?? employments[0]?.id ?? '');
  const [employeeBasis, setEmployeeBasis] = useState<ContributionBasis>(c?.employeeBasis ?? (employments.length > 0 ? 'percent' : 'amount'));
  const [employeeValue, setEmployeeValue] = useState(valueInput(c?.employeeBasis ?? null, c?.employeeValue ?? null));
  const [net, setNet] = useState(c?.employeeAmountIsNet ?? true);
  const [employerBasis, setEmployerBasis] = useState<ContributionBasis | 'none'>(c?.employerBasis ?? 'none');
  const [employerValue, setEmployerValue] = useState(valueInput(c?.employerBasis ?? null, c?.employerValue ?? null));
  const [frequency, setFrequency] = useState<ContributionFrequency>(c?.frequency ?? 'monthly');
  const [startYear, setStartYear] = useState(c?.startTaxYear != null ? String(c.startTaxYear) : '');
  const [endYear, setEndYear] = useState(c?.endTaxYear != null ? String(c.endTaxYear) : '');
  const [escalation, setEscalation] = useState<ContributionEscalationType>(c?.escalationType ?? 'none');
  const [escalationRate, setEscalationRate] = useState(percentInput(c?.escalationRate ?? null));

  function choosePerson(id: string) {
    setPersonId(id);
    setPotId(potsOf(id)[0]?.id ?? '');
    setJobId(jobsOf(id)[0]?.id ?? '');
  }

  const workplace = WORKPLACE_METHODS.includes(method);
  const employerOnly = method === 'employer_only';
  const linked = workplace || jobId !== '';
  // a personal relief at source contribution needs no employment; a % or employer money does
  const eBasis: ContributionBasis = linked ? employeeBasis : 'amount';
  const rBasis: ContributionBasis | 'none' = linked ? employerBasis : 'none';
  const anyAmount = (!employerOnly && eBasis === 'amount') || rBasis === 'amount';
  const oneOff = frequency === 'one_off' && anyAmount;
  const years = incomeYearChoices(caseStartTaxYear, [c?.startTaxYear ?? null, c?.endTaxYear ?? null]);

  const values: ContributionSave = {
    caseId, clientId, personId: personId as string, assetId: potId || null,
    employmentIncomeId: linked && jobId !== '' ? jobId : null,
    method,
    employeeBasis: employerOnly ? null : eBasis,
    employeeValue: employerOnly ? null : (parseValue(eBasis, employeeValue) ?? (undefined as unknown as null)),
    employeeAmountIsNet: method === 'relief_at_source' && eBasis === 'amount' && net,
    employerBasis: rBasis === 'none' ? null : rBasis,
    employerValue: rBasis === 'none' ? null : (parseValue(rBasis, employerValue) ?? (undefined as unknown as null)),
    frequency: anyAmount ? frequency : 'annual',
    startTaxYear: startYear === '' ? null : Number(startYear),
    endTaxYear: endYear === '' || oneOff ? null : Number(endYear),
    escalationType: anyAmount ? escalation : 'none',
    escalationRate: anyAmount && escalation === 'fixed' ? (parsePercent(escalationRate) ?? (undefined as unknown as null)) : null,
  };
  const { errors, error, submit } = useSave(values, c?.id ?? null, onSave, onDone);
  const mine = potsOf(personId);
  const basisOptions = [{ value: 'percent' as const, label: '% of salary' }, { value: 'amount' as const, label: '£ amount' }];

  return (
    <form id={formId} aria-label={label} noValidate onSubmit={submit}>
      <PanelSection title="Into">
        <Grid>
          <Wide><ChoiceField id="pay-person" label="Whose" options={whose} value={personId} onChange={choosePerson} error={errors.personId} /></Wide>
          <Field id="pay-pot" label="Pension" error={errors.assetId}>
            <NativeSelect id="pay-pot" value={potId} onChange={(e) => setPotId(e.target.value)} disabled={mine.length === 0} {...invalid('pay-pot', errors.assetId)}>
              {mine.length === 0 && <option value="">Add a pension for them on Pensions first</option>}
              {mine.map((p) => <option key={p.id} value={p.id}>{p.provider}</option>)}
            </NativeSelect>
          </Field>
          <Wide>
            <ChoiceField id="pay-method" label="Method" options={PENSION_METHODS.map((m) => ({ value: m, label: METHOD_LABELS[m]! }))} value={method} onChange={setMethod} error={errors.method} />
          </Wide>
          <Field id="pay-job" label="Paid through" error={errors.employmentIncomeId} hint={employments.length === 0 ? 'Add the employment in Income first.' : undefined}>
            <NativeSelect id="pay-job" value={jobId} onChange={(e) => setJobId(e.target.value)} {...invalid('pay-job', errors.employmentIncomeId)}>
              {!workplace && <option value="">None: a personal pension</option>}
              {workplace && employments.length === 0 && <option value="">No employment</option>}
              {employments.map((i) => <option key={i.id} value={i.id}>{employmentLabel(i)}</option>)}
            </NativeSelect>
          </Field>
        </Grid>
      </PanelSection>

      <PanelSection title="How much">
        <Grid>
          {!employerOnly && linked && (
            <Wide><ChoiceField id="pay-employee-basis" label="Employee contribution as" options={basisOptions} value={employeeBasis} onChange={setEmployeeBasis} error={errors.employeeBasis} /></Wide>
          )}
          {!employerOnly && (
            <PanelInput id="pay-employee" label="Employee" kind={eBasis === 'percent' ? 'pct' : 'money'} value={employeeValue} onChange={setEmployeeValue} error={errors.employeeValue}
              placeholder={eBasis === 'percent' ? '% of salary' : undefined} />
          )}
          {method === 'relief_at_source' && eBasis === 'amount' && (
            <Toggle id="pay-net" checked={net} onChange={setNet}>The amount entered is net: basic-rate relief is added on top</Toggle>
          )}
          {linked && (
            <Wide>
              <ChoiceField id="pay-employer-basis" label="Employer contribution as" value={employerBasis} onChange={setEmployerBasis} error={errors.employerBasis}
                options={[...(employerOnly ? [] : [{ value: 'none' as const, label: 'None' }]), ...basisOptions]} />
            </Wide>
          )}
          {rBasis !== 'none' && <PanelInput id="pay-employer" label="Employer" kind={rBasis === 'percent' ? 'pct' : 'money'} value={employerValue} onChange={setEmployerValue} error={errors.employerValue} />}
          {anyAmount && <Wide><ChoiceField id="pay-frequency" label="How often" options={FREQUENCY_OPTIONS} value={frequency} onChange={setFrequency} error={errors.frequency} /></Wide>}
        </Grid>
      </PanelSection>

      <PanelSection title="When and growth">
        <Grid>
          <YearFields years={years} oneOff={oneOff} startYear={startYear} setStartYear={setStartYear} endYear={endYear} setEndYear={setEndYear} errors={errors}
            endBlank={linked ? 'While the job lasts' : 'Every year'} />
          {anyAmount && !oneOff && <Increases escalation={escalation} setEscalation={setEscalation} rate={escalationRate} setRate={setEscalationRate} errors={errors} />}
        </Grid>
      </PanelSection>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </form>
  );
}

/**
 * A Lifetime ISA payment (FAT-97) or a Gift Aid donation (FAT-83), as the board: into which Lifetime ISA or to which
 * charity, how much and how often, and when. Both are paid from take-home pay, the same in every scenario.
 */
export function PaymentForm({ formId, label, kind, caseId, clientId, caseStartTaxYear, clients, people, contribution: c, lisas = [], initialLisaId, terms, onSave, onDone }: Common & {
  kind: 'lisa' | 'gift_aid';
  /** The household's Lifetime ISAs (for a payment). */
  lisas?: Investment[];
  /** A new payment's account, e.g. from "Add on Contributions" on the account's record (FAT-188). */
  initialLisaId?: string | null;
  terms?: LisaSettings;
}) {
  const lisa = kind === 'lisa';
  const whose = whoseOptions(clients, people, c);
  const startLisa = c ? null : lisas.find((i) => i.id === initialLisaId) ?? null;
  const [personId, setPersonId] = useState<string | null>(c?.personId ?? startLisa?.owners[0]?.personId ?? (whose.length === 1 ? whose[0].value : null));
  const lisasOf = (id: string | null) => lisas.filter((i) => i.owners.some((o) => o.personId === id));
  const [account, setAccount] = useState(c?.assetId ?? startLisa?.id ?? lisasOf(personId)[0]?.id ?? '');
  const [charity, setCharity] = useState(c?.charityName ?? '');
  const [amount, setAmount] = useState(c?.employeeValue != null ? String(c.employeeValue) : '');
  const [frequency, setFrequency] = useState<ContributionFrequency>(c?.frequency ?? (lisa ? 'annual' : 'monthly'));
  const [startYear, setStartYear] = useState(c?.startTaxYear != null ? String(c.startTaxYear) : '');
  const [endYear, setEndYear] = useState(c?.endTaxYear != null ? String(c.endTaxYear) : '');
  const [escalation, setEscalation] = useState<ContributionEscalationType>(c?.escalationType ?? 'none');
  const [escalationRate, setEscalationRate] = useState(percentInput(c?.escalationRate ?? null));
  const oneOff = frequency === 'one_off';
  const years = incomeYearChoices(caseStartTaxYear, [c?.startTaxYear ?? null, c?.endTaxYear ?? null]);
  const who = people.find((p) => p.id === personId);

  const values: ContributionSave = {
    caseId, clientId, personId: personId as string, employmentIncomeId: null,
    ...(lisa
      ? { assetId: account || null, charityName: null, method: 'personal_no_relief' as const, employeeAmountIsNet: false }
      : { assetId: null, charityName: charity, method: 'gift_aid' as const, employeeAmountIsNet: true }),
    employeeBasis: 'amount', employeeValue: parseMoney(amount) ?? (undefined as unknown as null),
    employerBasis: null, employerValue: null,
    frequency,
    startTaxYear: startYear === '' ? null : Number(startYear),
    endTaxYear: endYear === '' || oneOff ? null : Number(endYear),
    escalationType: oneOff ? 'none' : escalation,
    escalationRate: !oneOff && escalation === 'fixed' ? (parsePercent(escalationRate) ?? (undefined as unknown as null)) : null,
  };
  const { errors, error, submit } = useSave(values, c?.id ?? null, onSave, onDone);
  const mine = lisasOf(personId);
  const ageNote = lisa && who && terms
    ? lisaAgeNote({ startTaxYear: startYear ? Number(startYear) : null, endTaxYear: endYear ? Number(endYear) : null }, who, caseStartTaxYear, terms)
    : null;

  return (
    <form id={formId} aria-label={label} noValidate onSubmit={submit}>
      <PanelSection title={lisa ? 'Into' : 'To'}>
        <Grid>
          <Wide>
            <ChoiceField id="pay-person" label={lisa ? 'Whose' : 'Who gives'} options={whose} value={personId} error={errors.personId}
              onChange={(id) => { setPersonId(id); if (lisa) setAccount(lisasOf(id)[0]?.id ?? ''); }} />
          </Wide>
          {lisa ? (
            <Field id="pay-lisa" label="Lifetime ISA" error={errors.assetId}>
              <NativeSelect id="pay-lisa" value={account} onChange={(e) => setAccount(e.target.value)} disabled={mine.length === 0} {...invalid('pay-lisa', errors.assetId)}>
                {mine.length === 0 && <option value="">Add a Lifetime ISA on Assets first</option>}
                {mine.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </NativeSelect>
            </Field>
          ) : (
            <PanelInput id="pay-charity" label="Charity" kind="text" value={charity} onChange={setCharity} error={errors.charityName} />
          )}
        </Grid>
      </PanelSection>

      <PanelSection title="How much">
        <Grid>
          <PanelInput
            id="pay-amount" label={lisa ? 'Amount' : 'Amount paid'} kind="money" value={amount} onChange={setAmount} error={errors.employeeValue}
            hint={lisa
              ? terms && `Up to ${formatMoney(terms.limit)} a year, from ${terms.minAge} to ${terms.maxAge}. ${formatRate(terms.bonusRate)} bonus added.`
              : 'Net: the charity claims basic rate tax on top'}
          />
          <Wide><ChoiceField id="pay-frequency" label="How often" options={FREQUENCY_OPTIONS} value={frequency} onChange={setFrequency} error={errors.frequency} /></Wide>
        </Grid>
      </PanelSection>

      <PanelSection title="When and growth">
        <Grid>
          <YearFields years={years} oneOff={oneOff} startYear={startYear} setStartYear={setStartYear} endYear={endYear} setEndYear={setEndYear} errors={errors} />
          {!oneOff && <Increases escalation={escalation} setEscalation={setEscalation} rate={escalationRate} setRate={setEscalationRate} errors={errors} />}
          {ageNote && (
            <p role={ageNote.level === 'none' ? 'alert' : undefined} className={`text-[13px] sm:col-span-2 ${ageNote.level === 'none' ? 'text-danger' : 'text-ink-muted'}`}>{ageNote.text}</p>
          )}
        </Grid>
      </PanelSection>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </form>
  );
}
