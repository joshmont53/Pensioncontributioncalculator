import { useState, type FormEvent } from 'react';
import {
  STUDENT_LOAN_CUTOFF, STUDENT_LOAN_PLAN_LABELS, STUDENT_LOAN_PLANS, StudentLoanSaveSchema, taxYearLabel,
  type Person, type StudentLoan, type StudentLoanPlan, type StudentLoanSave,
} from '@calc/core/cashflow';
import { Button, ConfirmDialog, Field, InlineForm, Input, NativeSelect } from '../../kit';
import { fullName } from '../clients';
import { useRepository } from '../data/RepositoryProvider';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { parseMoney } from '../incomes';
import { firstRepaymentYearChoices, studentLoanSummary, studentLoansOf } from '../studentLoans';

interface Props {
  caseId: string;
  clientId: string;
  caseStartTaxYear: number;
  valuationDate: string;
  /** Everyone in the household, archived included (a loan may name someone since archived). */
  people: Person[];
  studentLoans: StudentLoan[];
  reload: () => void;
}

/**
 * The Liabilities section. Student loans so far (FAT-86): one loan per plan per
 * client, repaid from income through PAYE or self-assessment. Case facts, so the
 * same in every scenario. Mortgages and other loans come in Phase 4.
 */
export function LiabilitiesPanel({ caseId, clientId, caseStartTaxYear, valuationDate, people, studentLoans, reload }: Props) {
  const repo = useRepository();
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<StudentLoan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const clients = people.filter((p) => p.isClient && !p.archivedAt && !p.dateOfDeath);
  // the clients, plus anyone a loan still names
  const shown = people.filter((p) => clients.includes(p) || studentLoans.some((l) => l.personId === p.id));

  async function save(id: string | null, values: StudentLoanSave) {
    await repo.studentLoans.save(id, values);
    reload();
  }
  async function remove(l: StudentLoan) {
    setError(null);
    try {
      await repo.studentLoans.delete(l.id);
      reload();
    } catch (err) {
      setError(toRepositoryError(err).message);
    }
  }
  const form = (p: Person, l: StudentLoan | null) => (
    <StudentLoanForm
      caseId={caseId} clientId={clientId} caseStartTaxYear={caseStartTaxYear} valuationDate={valuationDate} person={p} loan={l}
      taken={studentLoansOf(studentLoans, p.id).filter((x) => x.id !== l?.id).map((x) => x.plan)}
      onSave={save} onDone={() => setEditing(null)}
    />
  );

  if (clients.length === 0 && studentLoans.length === 0) return <p className="text-sm text-ink-muted">Add a client under People first.</p>;

  return (
    <div className="space-y-6 text-sm">
      {shown.map((p) => {
        const loans = studentLoansOf(studentLoans, p.id);
        const name = fullName(p);
        const canAdd = clients.includes(p) && loans.length < STUDENT_LOAN_PLANS.length && editing !== `new:${p.id}`;
        return (
          <section key={p.id} aria-label={name} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-medium text-ink">{name}</h3>
              {canAdd && (
                <Button type="button" size="sm" variant="secondary" onClick={() => setEditing(`new:${p.id}`)} aria-label={`Add student loan for ${name}`}>Add student loan</Button>
              )}
            </div>
            <div role="group" aria-label={`${name}’s student loans`} className="space-y-1">
              <p className="text-ink-muted">Student loans</p>
              {loans.length === 0 && editing !== `new:${p.id}` && <p className="text-ink-muted">None.</p>}
              <ul className="space-y-1">
                {loans.map((l) => (
                  <li key={l.id} aria-label={studentLoanSummary(l)}>
                    {editing === l.id ? form(p, l) : (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line px-4 py-2">
                        <span className="text-ink">{studentLoanSummary(l)}</span>
                        <span className="flex gap-2">
                          <Button type="button" size="sm" variant="secondary" onClick={() => setEditing(l.id)} aria-label={`Edit ${studentLoanSummary(l)}`}>Edit</Button>
                          <Button type="button" size="sm" variant="secondary" className="text-danger" onClick={() => setDeleting(l)} aria-label={`Delete ${studentLoanSummary(l)}`}>Delete</Button>
                        </span>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              {editing === `new:${p.id}` && form(p, null)}
            </div>
          </section>
        );
      })}
      <p className="text-ink-muted">
        Repayments are worked out from each year’s income at the plan’s threshold and rate. Through PAYE, each job is looked at on its own; through
        self-assessment (when the client has self-employment, partnership or property income, unearned income over the threshold, or higher rate
        relief to claim), all earned income counts, and unearned income too if it’s over the threshold. The balance entered is taken as the
        balance at the start of the first year. Interest is added each year at the plan’s rate (Plan 2’s by income), the last repayment is
        no more than what’s owed, and the loan is written off after the plan’s term (older Plan 1 and Plan 4 loans at 65) or cancelled on death.
      </p>
      {error && <p role="alert" className="text-danger">{error}</p>}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this student loan?"
        description={deleting ? `${studentLoanSummary(deleting)}. It’s removed from every scenario.` : ''}
        confirmLabel="Delete loan"
        onConfirm={() => deleting && remove(deleting)}
      />
    </div>
  );
}

type Key = 'plan' | 'balance' | 'balanceAsAt' | 'firstRepaymentTaxYear' | 'firstLoanBeforeCutoff';

function StudentLoanForm({ caseId, clientId, caseStartTaxYear, valuationDate, person, loan: l, taken, onSave, onDone }: {
  caseId: string; clientId: string; caseStartTaxYear: number; valuationDate: string; person: Person; loan: StudentLoan | null;
  /** Plans the person already has (one loan per plan). */
  taken: StudentLoanPlan[];
  onSave: (id: string | null, values: StudentLoanSave) => Promise<void>; onDone: () => void;
}) {
  const plans = STUDENT_LOAN_PLANS.filter((p) => !taken.includes(p));
  const [plan, setPlan] = useState<StudentLoanPlan | ''>(l?.plan ?? '');
  const [balance, setBalance] = useState(l ? String(l.balance) : '');
  const [asAt, setAsAt] = useState(l?.balanceAsAt ?? valuationDate);
  const [firstYear, setFirstYear] = useState(l ? String(l.firstRepaymentTaxYear) : '');
  const [beforeCutoff, setBeforeCutoff] = useState(l?.firstLoanBeforeCutoff ? 'yes' : 'no');
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cutoff = plan ? STUDENT_LOAN_CUTOFF[plan] : undefined;
  const years = firstRepaymentYearChoices(plan || 'plan_1', caseStartTaxYear, l?.firstRepaymentTaxYear ?? null);

  const values: StudentLoanSave = {
    caseId, clientId, personId: person.id,
    plan: (plan || undefined) as StudentLoanPlan,
    balance: parseMoney(balance) as number,
    balanceAsAt: asAt,
    firstRepaymentTaxYear: (firstYear === '' ? undefined : Number(firstYear)) as number,
    firstLoanBeforeCutoff: cutoff !== undefined && beforeCutoff === 'yes',
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = StudentLoanSaveSchema.safeParse(values);
    const errs: Partial<Record<Key, string>> = {};
    if (!r.success) for (const i of r.error.issues) errs[String(i.path[0]) as Key] ??= i.message;
    setErrors(errs);
    if (!r.success) return;
    setError(null);
    setSaving(true);
    try {
      await onSave(l?.id ?? null, values);
      onDone();
    } catch (err) {
      setError(toRepositoryError(err).message);
    } finally {
      setSaving(false);
    }
  }

  const select = (id: string, k: Key, label: string, value: string, set: (v: string) => void, options: [string, string][], hint?: string) => (
    <Field id={id} label={label} error={errors[k]} hint={hint}>
      <NativeSelect id={id} value={value} onChange={(e) => set(e.target.value)} {...invalid(id, errors[k])}>
        {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </NativeSelect>
    </Field>
  );
  const box = (id: string, k: Key, label: string, value: string, set: (v: string) => void, hint?: string, type?: string) => (
    <Field id={id} label={label} error={errors[k]} hint={hint}>
      <Input id={id} type={type} inputMode={type ? undefined : 'decimal'} value={value} onChange={(e) => set(e.target.value)} {...invalid(id, errors[k])} />
    </Field>
  );

  return (
    <InlineForm label={`Student loan for ${fullName(person)}`} onSubmit={submit} onCancel={onDone} saving={saving} submitLabel={l ? 'Save loan' : 'Add loan'}>
      <div className="grid gap-4 sm:grid-cols-3">
        {select('student-loan-plan', 'plan', 'Plan', plan, (v) => setPlan(v as StudentLoanPlan | ''),
          [['', 'Choose…'], ...plans.map((p) => [p, STUDENT_LOAN_PLAN_LABELS[p]] as [string, string])],
          'One loan per plan. A Postgraduate Loan is repaid alongside any other plan.')}
        {box('student-loan-balance', 'balance', 'Balance (£)', balance, setBalance, 'From the client’s Student Loans Company statement.')}
        {box('student-loan-as-at', 'balanceAsAt', 'As at', asAt, setAsAt, undefined, 'date')}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {select('student-loan-first-year', 'firstRepaymentTaxYear', 'Repayments due from', firstYear, setFirstYear,
          [['', 'Choose a year'], ...years.map((y) => [String(y), taxYearLabel(y)] as [string, string])],
          'Usually the April after the course ends. Years before then pay nothing.')}
        {cutoff && select('student-loan-cutoff', 'firstLoanBeforeCutoff', 'First loan taken out', beforeCutoff, setBeforeCutoff,
          [['no', `On or after ${cutoff}`], ['yes', `Before ${cutoff}`]],
          `Loans from before ${cutoff} are written off at 65.`)}
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </InlineForm>
  );
}
