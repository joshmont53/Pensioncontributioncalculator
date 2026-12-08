import { z } from 'zod';
import { id, isoDate, taxYear, timestamp } from './common.js';
import { taxYearLabel } from '../taxYear.js';

// FAT-86: student loans, one per plan per person per case. The lists and limits
// match the database's check constraints (student_loans). Thresholds, rates and
// write-off terms are settings.

export const STUDENT_LOAN_PLANS = ['plan_1', 'plan_2', 'plan_4', 'plan_5', 'postgraduate'] as const;
export type StudentLoanPlan = (typeof STUDENT_LOAN_PLANS)[number];

/**
 * The first tax year each plan's repayments can have been due: income-contingent Plan 1 (and Plan 4) loans from
 * April 2000, Plan 2 from April 2016, Postgraduate from April 2019, Plan 5 from April 2026 (student_loans_first_year).
 */
export const STUDENT_LOAN_FIRST_REPAYMENT_YEAR: Record<StudentLoanPlan, number> = {
  plan_1: 2000, plan_2: 2016, plan_4: 2000, plan_5: 2026, postgraduate: 2019, // not-config(not a tax figure): the tax years each plan began (statute)
};

/** Plans whose older loans are written off at 65, and the date the first loan must be before (student_loans_cutoff_plan). */
export const STUDENT_LOAN_CUTOFF: Partial<Record<StudentLoanPlan, string>> = { // not-config: statute (CSLM16025)
  plan_1: '1 September 2006', plan_4: '1 August 2007',
};

const MAX_MONEY = 999_999_999_999.99; // not-config: numeric(14,2) column

export const StudentLoanSchema = z.object({
  id,
  ownerId: id,
  caseId: id,
  clientId: id,
  personId: id,
  plan: z.enum(STUDENT_LOAN_PLANS),
  balance: z.number(),
  balanceAsAt: isoDate,
  firstRepaymentTaxYear: z.number().int(),
  firstLoanBeforeCutoff: z.boolean(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type StudentLoan = z.infer<typeof StudentLoanSchema>;

/** Create or replace a student loan (every field is saved). */
export const StudentLoanSaveSchema = z
  .object({
    caseId: id,
    clientId: id,
    personId: id,
    plan: z.enum(STUDENT_LOAN_PLANS, { error: 'Choose the plan' }),
    balance: z.number({ error: 'Enter the balance' }).min(0, 'The balance can’t be negative').max(MAX_MONEY, 'The balance is too large'),
    balanceAsAt: isoDate,
    firstRepaymentTaxYear: taxYear,
    firstLoanBeforeCutoff: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    const first = STUDENT_LOAN_FIRST_REPAYMENT_YEAR[v.plan];
    if (v.firstRepaymentTaxYear < first) issue('firstRepaymentTaxYear', `${STUDENT_LOAN_PLAN_LABELS[v.plan]} repayments start in ${taxYearLabel(first)} at the earliest`);
    if (v.firstLoanBeforeCutoff && !STUDENT_LOAN_CUTOFF[v.plan]) issue('firstLoanBeforeCutoff', 'Only Plan 1 and Plan 4 loans can be from before the cut-off');
  });
export type StudentLoanSave = z.input<typeof StudentLoanSaveSchema>;

export const STUDENT_LOAN_PLAN_LABELS: Record<StudentLoanPlan, string> = {
  plan_1: 'Plan 1', plan_2: 'Plan 2', plan_4: 'Plan 4', plan_5: 'Plan 5', postgraduate: 'Postgraduate Loan',
};
