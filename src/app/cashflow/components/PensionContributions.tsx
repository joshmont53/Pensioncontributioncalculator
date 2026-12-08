import { useState, type FormEvent } from 'react';
import {
  CONTRIBUTION_ESCALATION_TYPES, CONTRIBUTION_METHODS, CONTRIBUTION_METHOD_LABELS, ContributionSaveSchema, WORKPLACE_METHODS, taxYearLabel,
  type Contribution, type ContributionBasis, type ContributionEscalationType, type ContributionFrequency, type ContributionMethod, type ContributionSave,
  type DcPension, type IncomeWithDetails,
} from '@calc/core/cashflow';
import { Button, ConfirmDialog, Field, InlineForm, Input, NativeSelect } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { CONTRIBUTION_METHOD_NOTES, contributionSummary, employmentLabel } from '../contributions';
import { incomeYearChoices, parseMoney, parsePercent, percentInput } from '../incomes';
import { ESCALATION_LABELS } from '../labels';

interface Props {
  caseId: string;
  clientId: string;
  caseStartTaxYear: number;
  pot: DcPension;
  /** The contributions into this pot. */
  contributions: Contribution[];
  /** The pot holder's employments, to pay through. */
  employments: IncomeWithDetails[];
  onSave: (id: string | null, values: ContributionSave) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

/**
 * A pot's regular contributions (FAT-82), under its row in the Pensions section.
 * Case facts, so the same in every scenario.
 */
export function PensionContributions({ caseId, clientId, caseStartTaxYear, pot, contributions, employments, onSave, onDelete }: Props) {
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Contribution | null>(null);
  const [error, setError] = useState<string | null>(null);
  const summary = (c: Contribution) => contributionSummary(c, employments, caseStartTaxYear);

  async function remove(c: Contribution) {
    setError(null);
    try {
      await onDelete(c.id);
    } catch (err) {
      setError(toRepositoryError(err).message);
    }
  }

  const form = (c: Contribution | null) => (
    <ContributionForm caseId={caseId} clientId={clientId} caseStartTaxYear={caseStartTaxYear} pot={pot} contribution={c} employments={employments} onSave={onSave} onDone={() => setEditing(null)} />
  );

  return (
    <div className="border-t border-line px-4 py-3 text-sm" role="group" aria-label={`Contributions into ${pot.provider}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-ink">Contributions</span>
        {editing !== 'new' && <Button type="button" size="sm" variant="secondary" onClick={() => setEditing('new')}>Add contribution</Button>}
      </div>
      {contributions.length === 0 && editing !== 'new' && <p className="mt-1 text-ink-muted">None.</p>}
      <ul className="mt-1 space-y-1">
        {contributions.map((c) => (
          <li key={c.id} aria-label={summary(c)}>
            {editing === c.id ? form(c) : (
              <div className="flex flex-wrap items-center justify-between gap-2 py-1">
                <span className="text-ink">{summary(c)}</span>
                <span className="flex gap-2">
                  <Button type="button" size="sm" variant="secondary" onClick={() => setEditing(c.id)} aria-label={`Edit ${summary(c)}`}>Edit</Button>
                  <Button type="button" size="sm" variant="secondary" className="text-danger" onClick={() => setDeleting(c)} aria-label={`Delete ${summary(c)}`}>Delete</Button>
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
        title="Delete this contribution?"
        description={deleting ? `${summary(deleting)}. It’s removed from every scenario.` : ''}
        confirmLabel="Delete contribution"
        onConfirm={() => deleting && remove(deleting)}
      />
    </div>
  );
}

type Key = 'method' | 'employmentIncomeId' | 'employeeBasis' | 'employeeValue' | 'employeeAmountIsNet' | 'employerBasis' | 'employerValue'
  | 'frequency' | 'startTaxYear' | 'endTaxYear' | 'escalationType' | 'escalationRate';

const valueInput = (basis: ContributionBasis | null, v: number | null) => (v == null ? '' : basis === 'percent' ? percentInput(v) : String(v));
/** A % box holds up to four decimal places of a percent (numeric(14,4) as a fraction is finer); £ to the penny. */
const parseValue = (basis: ContributionBasis, text: string) => (basis === 'percent' ? parsePercent(text) : parseMoney(text));

function ContributionForm({ caseId, clientId, caseStartTaxYear, pot, contribution: c, employments, onSave, onDone }: {
  caseId: string; clientId: string; caseStartTaxYear: number; pot: DcPension; contribution: Contribution | null; employments: IncomeWithDetails[];
  onSave: Props['onSave']; onDone: () => void;
}) {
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
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const workplace = WORKPLACE_METHODS.includes(method);
  const employerOnly = method === 'employer_only';
  const linked = workplace || jobId !== '';
  // a personal relief at source contribution needs no employment; a % or employer money does
  const percentAllowed = linked;
  const eBasis: ContributionBasis = percentAllowed ? employeeBasis : 'amount';
  const rBasis: ContributionBasis | 'none' = linked ? employerBasis : 'none';
  const anyAmount = (!employerOnly && eBasis === 'amount') || rBasis === 'amount';
  const years = incomeYearChoices(caseStartTaxYear, [c?.startTaxYear ?? null, c?.endTaxYear ?? null]);

  const values: ContributionSave = {
    caseId, clientId, personId: pot.personId, assetId: pot.id,
    employmentIncomeId: linked && jobId !== '' ? jobId : null,
    method,
    employeeBasis: employerOnly ? null : eBasis,
    employeeValue: employerOnly ? null : (parseValue(eBasis, employeeValue) ?? (undefined as unknown as null)),
    employeeAmountIsNet: method === 'relief_at_source' && eBasis === 'amount' && net,
    employerBasis: rBasis === 'none' ? null : rBasis,
    employerValue: rBasis === 'none' ? null : (parseValue(rBasis, employerValue) ?? (undefined as unknown as null)),
    frequency: anyAmount ? frequency : 'annual',
    startTaxYear: startYear === '' ? null : Number(startYear),
    endTaxYear: endYear === '' || (frequency === 'one_off' && anyAmount) ? null : Number(endYear),
    escalationType: anyAmount ? escalation : 'none',
    escalationRate: anyAmount && escalation === 'fixed' ? (parsePercent(escalationRate) ?? (undefined as unknown as null)) : null,
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = ContributionSaveSchema.safeParse(values);
    const errs: Partial<Record<Key, string>> = {};
    if (!r.success) for (const i of r.error.issues) errs[String(i.path[0]) as Key] ??= i.message;
    setErrors(errs);
    if (!r.success) return;
    setError(null);
    setSaving(true);
    try {
      await onSave(c?.id ?? null, values);
      onDone();
    } catch (err) {
      setError(toRepositoryError(err).message);
    } finally {
      setSaving(false);
    }
  }

  const select = <T extends string>(id: string, k: Key, label: string, value: T, set: (v: T) => void, options: [T, string][], hint?: string) => (
    <Field id={id} label={label} error={errors[k]} hint={hint}>
      <NativeSelect id={id} value={value} onChange={(e) => set(e.target.value as T)} {...invalid(id, errors[k])}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </NativeSelect>
    </Field>
  );
  const box = (id: string, k: Key, label: string, value: string, set: (v: string) => void, hint?: string) => (
    <Field id={id} label={label} error={errors[k]} hint={hint}>
      <Input id={id} inputMode="decimal" value={value} onChange={(e) => set(e.target.value)} {...invalid(id, errors[k])} />
    </Field>
  );
  const basisOptions = (withNone: boolean): [string, string][] => [...(withNone ? [['none', 'None'] as [string, string]] : []), ['percent', '% of salary'], ['amount', 'An amount (£)']];
  const yearOptions = (blank: string): [string, string][] => [['', blank], ...years.map((y) => [String(y), taxYearLabel(y)] as [string, string])];

  return (
    <InlineForm label={`Contribution into ${pot.provider}`} onSubmit={submit} onCancel={onDone} saving={saving} submitLabel={c ? 'Save contribution' : 'Add contribution'}>
      <div className="grid gap-4 sm:grid-cols-2">
        {select('contribution-method', 'method', 'How it’s paid', method, setMethod, CONTRIBUTION_METHODS.map((m) => [m, CONTRIBUTION_METHOD_LABELS[m]]), CONTRIBUTION_METHOD_NOTES[method])}
        {select('contribution-job', 'employmentIncomeId', 'Through the employment', jobId, setJobId,
          [...(workplace ? [] : [['', 'None: a personal pension'] as [string, string]]), ...employments.map((i) => [i.id, employmentLabel(i)] as [string, string])],
          employments.length === 0 ? 'Add the employment in Income first.' : 'It stops when the employment stops.')}
      </div>

      {!employerOnly && (
        <div className="grid gap-4 sm:grid-cols-3">
          {percentAllowed
            ? select('contribution-employee-basis', 'employeeBasis', method === 'salary_sacrifice' ? 'Salary given up' : 'Client’s contribution', employeeBasis, setEmployeeBasis, basisOptions(false) as [ContributionBasis, string][])
            : <p className="text-ink-muted sm:col-span-1">An amount (a % of salary needs the employment).</p>}
          {box('contribution-employee', 'employeeValue', eBasis === 'percent' ? '% of basic salary' : 'Amount (£)', employeeValue, setEmployeeValue,
            eBasis === 'percent' ? 'Of the basic salary, not the bonus.' : undefined)}
          {method === 'relief_at_source' && eBasis === 'amount' && select('contribution-net', 'employeeAmountIsNet', 'Amount is', net ? 'net' : 'gross', (v) => setNet(v === 'net'),
            [['net', 'What the client pays (net)'], ['gross', 'What goes in (gross)']], net ? 'The provider adds basic rate tax on top.' : 'The client pays this less basic rate tax.')}
        </div>
      )}

      {linked && (
        <div className="grid gap-4 sm:grid-cols-3">
          {select('contribution-employer-basis', 'employerBasis', 'Employer’s contribution', employerBasis, setEmployerBasis, basisOptions(!employerOnly) as [ContributionBasis | 'none', string][])}
          {rBasis !== 'none' && box('contribution-employer', 'employerValue', rBasis === 'percent' ? 'Employer % of basic salary' : 'Employer amount (£)', employerValue, setEmployerValue)}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        {anyAmount && select('contribution-frequency', 'frequency', 'Amounts are', frequency, setFrequency, [['monthly', 'A month'], ['annual', 'A year'], ['one_off', 'One-off']])}
        {select('contribution-start', 'startTaxYear', frequency === 'one_off' && anyAmount ? 'Paid in' : 'First year', startYear, setStartYear, yearOptions(frequency === 'one_off' && anyAmount ? 'Choose a year' : 'From the start'))}
        {!(frequency === 'one_off' && anyAmount) && select('contribution-end', 'endTaxYear', 'Last year (optional)', endYear, setEndYear, yearOptions(workplace || jobId !== '' ? 'While the job lasts' : 'For as long as modelled'))}
      </div>

      {anyAmount && frequency !== 'one_off' && (
        <div className="grid gap-4 sm:grid-cols-3">
          {select('contribution-escalation', 'escalationType', 'How the amount increases', escalation, setEscalation,
            CONTRIBUTION_ESCALATION_TYPES.map((t) => [t, ESCALATION_LABELS[t]]), 'A % of salary follows the salary.')}
          {escalation === 'fixed' && box('contribution-escalation-rate', 'escalationRate', 'Increase (% a year)', escalationRate, setEscalationRate)}
        </div>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </InlineForm>
  );
}
