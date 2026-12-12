import { useState, type FormEvent } from 'react';
import {
  STUDENT_LOAN_CUTOFF, STUDENT_LOAN_PLANS, StudentLoanSaveSchema, taxYearLabel,
  type Person, type StudentLoan, type StudentLoanPlan, type StudentLoanSave,
} from '@calc/core/cashflow';
import { ChoiceField, Field, Label, NativeSelect, PanelSection, Switch } from '../../kit';
import { toRepositoryError } from '../data/errors';
import { invalid } from '../formHelpers';
import { parseMoney } from '../incomes';
import { firstRepaymentYearChoices } from '../studentLoans';
import { PanelInput } from './panelFields';

/** The Plan pills, as the FactLiabilities board. */
export const STUDENT_LOAN_PILLS: Record<StudentLoanPlan, string> = {
  plan_1: 'Plan 1', plan_2: 'Plan 2', plan_4: 'Plan 4', plan_5: 'Plan 5', postgraduate: 'Postgraduate',
};

type Key = 'personId' | 'plan' | 'balance' | 'balanceAsAt' | 'firstRepaymentTaxYear' | 'firstLoanBeforeCutoff';

/**
 * A student loan (FAT-86; as the FactLiabilities board from FAT-188), in the record panel: whose, the plan, the
 * balance and when repayments are due from. One loan per plan per person: plans already held are disabled.
 */
export function StudentLoanForm({ formId, label, caseId, clientId, caseStartTaxYear, valuationDate, people, loan: l, takenFor, onSave, onDone }: {
  formId: string;
  label: string;
  caseId: string;
  clientId: string;
  caseStartTaxYear: number;
  valuationDate: string;
  /** Who can have one: the clients (and, editing, the loan's holder). */
  people: Person[];
  loan?: StudentLoan | null;
  /** The plans a person already has, this loan left out. */
  takenFor: (personId: string) => StudentLoanPlan[];
  onSave: (values: StudentLoanSave) => Promise<void>;
  onDone: () => void;
}) {
  const [personId, setPersonId] = useState<string | null>(l?.personId ?? (people.length === 1 ? people[0].id : null));
  const [plan, setPlan] = useState<StudentLoanPlan | null>(l?.plan ?? null);
  const [balance, setBalance] = useState(l ? String(l.balance) : '');
  const [asAt, setAsAt] = useState(l?.balanceAsAt ?? valuationDate);
  const [firstYear, setFirstYear] = useState(l ? String(l.firstRepaymentTaxYear) : '');
  const [beforeCutoff, setBeforeCutoff] = useState(l?.firstLoanBeforeCutoff ?? false);
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cutoff = plan ? STUDENT_LOAN_CUTOFF[plan] : undefined;
  const taken = personId ? takenFor(personId) : [];
  const years = firstRepaymentYearChoices(plan ?? 'plan_1', caseStartTaxYear, l?.firstRepaymentTaxYear ?? null);

  const values: StudentLoanSave = {
    caseId, clientId, personId: personId as string,
    plan: (plan ?? undefined) as StudentLoanPlan,
    balance: parseMoney(balance) as number,
    balanceAsAt: asAt,
    firstRepaymentTaxYear: (firstYear === '' ? undefined : Number(firstYear)) as number,
    firstLoanBeforeCutoff: cutoff !== undefined && beforeCutoff,
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    const r = StudentLoanSaveSchema.safeParse(values);
    const errs: Partial<Record<Key, string>> = {};
    if (!r.success) for (const i of r.error.issues) errs[String(i.path[0]) as Key] ??= i.message;
    if (!personId) errs.personId = 'Choose whose loan it is';
    if (plan && taken.includes(plan)) errs.plan = 'They already have a loan on this plan';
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

  return (
    <form id={formId} aria-label={label} noValidate onSubmit={submit}>
      <PanelSection title="The loan" note="Repayments come from income each year and the balance is written off at the end of the term.">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <ChoiceField
              id="student-loan-whose" label="Whose" error={errors.personId}
              options={people.map((p) => ({ value: p.id, label: p.firstName, disabled: Boolean(l) && p.id !== l?.personId }))}
              value={personId} onChange={setPersonId}
            />
          </div>
          <div className="sm:col-span-2">
            <ChoiceField
              id="student-loan-plan" label="Plan" error={errors.plan} hint="One loan per plan. A Postgraduate Loan is repaid alongside any other plan."
              options={STUDENT_LOAN_PLANS.map((p) => ({ value: p, label: STUDENT_LOAN_PILLS[p], disabled: taken.includes(p), title: taken.includes(p) ? 'They already have one' : undefined }))}
              value={plan} onChange={setPlan}
            />
          </div>
          <PanelInput id="student-loan-balance" label="Balance" kind="money" value={balance} onChange={setBalance} error={errors.balance} hint="From the client’s Student Loans Company statement." />
          <PanelInput id="student-loan-as-at" label="As at" kind="date" value={asAt} onChange={setAsAt} error={errors.balanceAsAt} />
          <Field id="student-loan-first-year" label="First repayment tax year" error={errors.firstRepaymentTaxYear} hint="Usually the April after the course ends. Years before then pay nothing.">
            <NativeSelect id="student-loan-first-year" value={firstYear} onChange={(e) => setFirstYear(e.target.value)} {...invalid('student-loan-first-year', errors.firstRepaymentTaxYear)}>
              <option value="">Choose a year</option>
              {years.map((y) => <option key={y} value={String(y)}>{taxYearLabel(y)}</option>)}
            </NativeSelect>
          </Field>
          {cutoff && (
            <div className="sm:col-span-2">
              <div className="flex items-start gap-2.5">
                <Switch id="student-loan-cutoff" checked={beforeCutoff} onCheckedChange={setBeforeCutoff} />
                <Label htmlFor="student-loan-cutoff" className="text-[13.5px] font-normal leading-snug text-ink">First loan before the cut-off date (Plan 1 or 4 rules)</Label>
              </div>
              <p className="mt-1 text-xs text-ink-muted">Loans from before {cutoff} are written off at 65.</p>
              {errors.firstLoanBeforeCutoff && <p className="mt-1 text-sm text-danger">{errors.firstLoanBeforeCutoff}</p>}
            </div>
          )}
        </div>
      </PanelSection>
      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
    </form>
  );
}
