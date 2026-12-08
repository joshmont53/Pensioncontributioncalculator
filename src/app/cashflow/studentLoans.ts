// Student loans on the Liabilities section (FAT-86). No components here, so Vite can hot-reload.

import { longDate, STUDENT_LOAN_CUTOFF, STUDENT_LOAN_FIRST_REPAYMENT_YEAR, STUDENT_LOAN_PLAN_LABELS, taxYearLabel, type StudentLoan, type StudentLoanPlan } from '@calc/core/cashflow';
import { formatMoney } from '../format';
import { incomeYearChoices } from './incomes';

/** "Plan 2: £42,000.00 (5 April 2026), repaying from 2019/20" */
export function studentLoanSummary(l: Pick<StudentLoan, 'plan' | 'balance' | 'balanceAsAt' | 'firstRepaymentTaxYear' | 'firstLoanBeforeCutoff'>): string {
  const cutoff = STUDENT_LOAN_CUTOFF[l.plan];
  return `${STUDENT_LOAN_PLAN_LABELS[l.plan]}: ${formatMoney(l.balance)} (${longDate(l.balanceAsAt)}), repaying from ${taxYearLabel(l.firstRepaymentTaxYear)}`
    + (cutoff && l.firstLoanBeforeCutoff ? `, first loan before ${cutoff}` : '');
}

/** A person's loans, in plan order. */
export function studentLoansOf(loans: StudentLoan[], personId: string): StudentLoan[] {
  const order = Object.keys(STUDENT_LOAN_PLAN_LABELS);
  return loans.filter((l) => l.personId === personId).sort((a, b) => order.indexOf(a.plan) - order.indexOf(b.plan));
}

/** Tax years a plan's first repayment can be in: from when the plan began to the years offered for income. */
export function firstRepaymentYearChoices(plan: StudentLoanPlan, caseStartTaxYear: number, keep: number | null): number[] {
  const offered = incomeYearChoices(caseStartTaxYear, [keep]);
  const years: number[] = [];
  for (let y = STUDENT_LOAN_FIRST_REPAYMENT_YEAR[plan]; y <= offered[offered.length - 1]; y++) years.push(y);
  if (keep != null && !years.includes(keep)) years.unshift(keep);
  return years;
}
