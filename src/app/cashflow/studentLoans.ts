// Student loans on the Liabilities section (FAT-86). No components here, so Vite can hot-reload.

import { longDate, STUDENT_LOAN_CUTOFF, STUDENT_LOAN_FIRST_REPAYMENT_YEAR, STUDENT_LOAN_PLAN_LABELS, taxYearLabel, type StudentLoan, type StudentLoanPlan, type StudentLoanRate, type StudentLoanRateSource } from '@calc/core/cashflow';
import { formatMoney, formatPounds } from '../format';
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

const pct3 = (r: number) => `${Number((r * 100).toFixed(3))}%`;
const SOURCE_WORDS: Record<StudentLoanRateSource, string> = { published: 'published', projected: 'projected from the RPI assumption', adviser: 'from your settings' };

/**
 * How a year's student loan interest rate is worked out, for the rate's tooltip (FAT-88): rates change on
 * 1 September but the projection runs in tax years, so the year's rate is 5/12 of the rate set the September
 * before and 7/12 of this September's (decided with the adviser, FAT-87).
 */
export function studentLoanRateExplanation(r: StudentLoanRate, year: number): string[] {
  const lines = [
    `Rates change on 1 September, but the projection runs in tax years, so ${taxYearLabel(year)}’s rate is a blend:`,
    `April to August (5/12): ${pct3(r.previous)}, set September ${year - 1} (${SOURCE_WORDS[r.sources.previous]})`,
    `September to March (7/12): ${pct3(r.current)}, set September ${year} (${SOURCE_WORDS[r.sources.current]})`,
    `= ${pct3(r.rate)} for the year, charged on the balance at the start of the year.`,
  ];
  if (r.plan2 === 'studying') lines.push('Plan 2 charges its highest rate until repayments are due.');
  else if (r.plan2) {
    // in that year's money, whatever the view: the scale is set in it (FAT-88)
    const pounds = formatPounds;
    lines.push(`Plan 2’s rate depends on income: the lowest rate at ${pounds(r.plan2.lower)} or less, rising to ${pct3(r.plan2.margin)} more at ${pounds(r.plan2.upper)}, never above the highest rate. This year’s income: ${pounds(r.plan2.income)}. (In ${taxYearLabel(year)} money, not adjusted for inflation.)`);
  }
  return lines;
}
