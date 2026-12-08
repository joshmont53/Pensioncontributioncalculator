// FAT-86: a person's student loan repayments for a tax year.
//
// Two ways to work them out (decided with the user, 8 Dec 2026), and the model
// picks per person and year:
//
//   self-assessment  when the model can see a tax return is needed: self-employment or
//                    partnership profits, property income, unearned income over £2,000,
//                    or higher rate relief on pension contributions or Gift Aid to claim.
//                    The year's total income (ITA 2007 s23 step 1), with unearned income
//                    left out unless it's over £2,000 (then all of it counts), less gross
//                    relief at source contributions (Education (Student Loans) (Repayment)
//                    Regulations 2009, reg 29(4), (5)). Unearned income is anything not
//                    taxed as employment, pension or trading income: savings, dividends,
//                    property and other income.
//   PAYE             otherwise: each job on its own, on its pay for National Insurance (after
//                    salary sacrifice, before net pay pension contributions), against the
//                    annual threshold (CSLM16030). Nothing is taken from pensions.
//
// Plans 1, 2, 4 and 5 are repaid at the repayment rate on income over the lowest of
// the person's thresholds (reg 29(5A)); the repayment is split between the plans in
// bands between their thresholds, the lowest first (gov.uk "Repaying your student
// loan: when your repayment gets split between loans"). A Postgraduate Loan is
// repaid alongside, at its own rate over its own threshold (reg 29(3A)).
//
// A loan is repaid from its first repayment tax year. The balance, interest, the
// final-year cap and write-off are FAT-87. Nothing is rounded.

import type { YearConfig } from '../config/resolve.js';
import { formatMoney } from '../money.js';
import { settingNumber } from '../tax/settings.js';
import { STUDENT_LOAN_PLAN_LABELS, type StudentLoan, type StudentLoanPlan } from '../schemas/studentLoans.js';

export type StudentLoanFacts = Pick<StudentLoan, 'id' | 'personId' | 'plan' | 'balance' | 'balanceAsAt' | 'firstRepaymentTaxYear' | 'firstLoanBeforeCutoff'>;

export interface StudentLoanSettings {
  thresholds: Record<StudentLoanPlan, number>;
  /** Plans 1, 2, 4 and 5 (studentLoans.repaymentRate). */
  repaymentRate: number;
  postgraduateRepaymentRate: number;
  /** Unearned income is left out unless it's over this; then all of it counts (studentLoans.unearnedIncomeThreshold). */
  unearnedIncomeThreshold: number;
}

/** A year's student loan settings. */
export function studentLoanSettings(cfg: Pick<YearConfig, 'year' | 'values'>): StudentLoanSettings {
  return {
    thresholds: {
      plan_1: settingNumber(cfg, 'studentLoans.plan1Threshold'),
      plan_2: settingNumber(cfg, 'studentLoans.plan2Threshold'),
      plan_4: settingNumber(cfg, 'studentLoans.plan4Threshold'),
      plan_5: settingNumber(cfg, 'studentLoans.plan5Threshold'),
      postgraduate: settingNumber(cfg, 'studentLoans.postgraduateThreshold'),
    },
    repaymentRate: settingNumber(cfg, 'studentLoans.repaymentRate'),
    postgraduateRepaymentRate: settingNumber(cfg, 'studentLoans.postgraduateRepaymentRate'),
    unearnedIncomeThreshold: settingNumber(cfg, 'studentLoans.unearnedIncomeThreshold'),
  };
}

/** A person's income for the year, as the repayment rules need it. */
export interface StudentLoanIncome {
  /** Each job's pay for National Insurance (after salary sacrifice, before net pay contributions): the PAYE basis. */
  jobs: { incomeId: string; label: string; pay: number }[];
  /** Employment income for tax (after salary sacrifice and net pay), pensions and trading profits. */
  earned: number;
  /** Savings interest, dividends, property income and other taxable income. */
  unearned: number;
  /** Gross relief at source pension contributions given relief (reg 29(4)(j)). */
  reliefAtSourceGross: number;
  /** Self-employment or partnership profits, property income: a return is needed. */
  hasTradingOrPropertyIncome: { trading: boolean; property: boolean };
  /** Higher rate relief on relief at source contributions or Gift Aid to claim: a return is needed. */
  higherRateReliefToClaim: boolean;
}

export type StudentLoanBasis = 'paye' | 'self_assessment';

export interface StudentLoanRepayment {
  loanId: string;
  plan: StudentLoanPlan;
  threshold: number;
  rate: number;
  repayment: number;
}

export interface StudentLoanYear {
  basis: StudentLoanBasis;
  /** Why a return is needed (self-assessment basis). */
  reasons: string[];
  /** The income repaid on: total income after the exclusions (self-assessment), or the jobs' pay added up (PAYE). */
  income: number;
  unearnedIncome: number;
  /** Self-assessment: unearned income over the threshold, so all of it counts. */
  unearnedCounted: boolean;
  reliefAtSourceDeducted: number;
  /** PAYE: each job's pay. */
  jobs: { incomeId: string; label: string; pay: number }[];
  loans: StudentLoanRepayment[];
  total: number;
}

const POSTGRADUATE: StudentLoanPlan = 'postgraduate'; // not-config: plan name
const percent = (rate: number) => `${Number((rate * 100).toFixed(2))}%`; // not-config: rate as a percentage, to 2 decimal places

/** The repayments on `income` for each loan: undergraduate plans split in bands between thresholds, Postgraduate alongside. */
function repaymentsOn(income: number, loans: readonly StudentLoanFacts[], s: StudentLoanSettings): Map<string, number> {
  const out = new Map<string, number>();
  const undergraduate = loans.filter((l) => l.plan !== POSTGRADUATE).sort((a, b) => s.thresholds[a.plan] - s.thresholds[b.plan]);
  undergraduate.forEach((loan, k) => {
    const from = s.thresholds[loan.plan];
    const to = k + 1 < undergraduate.length ? s.thresholds[undergraduate[k + 1].plan] : Infinity;
    out.set(loan.id, s.repaymentRate * Math.max(0, Math.min(income, to) - from));
  });
  for (const loan of loans.filter((l) => l.plan === POSTGRADUATE)) {
    out.set(loan.id, s.postgraduateRepaymentRate * Math.max(0, income - s.thresholds.postgraduate));
  }
  return out;
}

/** A person's repayments for `year`, or null if no loan is being repaid. */
export function studentLoanRepayments(
  loans: readonly StudentLoanFacts[], year: number, income: StudentLoanIncome, s: StudentLoanSettings,
): StudentLoanYear | null {
  const repaying = loans.filter((l) => l.firstRepaymentTaxYear <= year && l.balance > 0);
  if (repaying.length === 0) return null;

  const unearnedOver = income.unearned > s.unearnedIncomeThreshold;
  const reasons = [
    income.hasTradingOrPropertyIncome.trading ? 'self-employment or partnership profits' : '',
    income.hasTradingOrPropertyIncome.property ? 'property income' : '',
    unearnedOver ? `unearned income over ${formatMoney(s.unearnedIncomeThreshold)}` : '',
    income.higherRateReliefToClaim ? 'higher rate relief to claim' : '',
  ].filter(Boolean);
  const basis: StudentLoanBasis = reasons.length > 0 ? 'self_assessment' : 'paye';

  const byLoan = new Map<string, number>(repaying.map((l) => [l.id, 0]));
  let repaidOn: number;
  if (basis === 'self_assessment') {
    repaidOn = Math.max(0, income.earned + (unearnedOver ? income.unearned : 0) - income.reliefAtSourceGross);
    for (const [id, r] of repaymentsOn(repaidOn, repaying, s)) byLoan.set(id, r);
  } else {
    repaidOn = income.jobs.reduce((t, j) => t + j.pay, 0);
    for (const job of income.jobs) for (const [id, r] of repaymentsOn(job.pay, repaying, s)) byLoan.set(id, byLoan.get(id)! + r);
  }

  const result: StudentLoanRepayment[] = repaying.map((l) => ({
    loanId: l.id, plan: l.plan, threshold: s.thresholds[l.plan],
    rate: l.plan === POSTGRADUATE ? s.postgraduateRepaymentRate : s.repaymentRate, repayment: byLoan.get(l.id)!,
  }));
  return {
    basis, reasons, income: repaidOn, unearnedIncome: income.unearned, unearnedCounted: basis === 'self_assessment' && unearnedOver,
    reliefAtSourceDeducted: basis === 'self_assessment' ? Math.min(income.reliefAtSourceGross, income.earned + (unearnedOver ? income.unearned : 0)) : 0,
    jobs: basis === 'paye' ? income.jobs : [], loans: result, total: result.reduce((t, l) => t + l.repayment, 0),
  };
}

/** How a year's repayments were worked out, for the audit line. */
export function studentLoanText(y: StudentLoanYear): string {
  const parts = y.loans.map((l) => `${STUDENT_LOAN_PLAN_LABELS[l.plan]} ${formatMoney(l.repayment)}`);
  const over = [...new Set(y.loans.map((l) => `${percent(l.rate)} over ${formatMoney(l.threshold)} (${STUDENT_LOAN_PLAN_LABELS[l.plan]})`))];
  if (y.basis === 'self_assessment') {
    const unearned = y.unearnedIncome > 0
      ? y.unearnedCounted ? `, all ${formatMoney(y.unearnedIncome)} of unearned income included` : `, ${formatMoney(y.unearnedIncome)} of unearned income left out (not over the threshold)`
      : '';
    const ras = y.reliefAtSourceDeducted > 0 ? `, less ${formatMoney(y.reliefAtSourceDeducted)} of gross relief at source pension contributions` : '';
    return `Through self-assessment (a return is needed for ${y.reasons.join(', ')}): on total income of ${formatMoney(y.income)}${unearned}${ras}; ${over.join('; ')}. ${parts.join(', ')}.`;
  }
  const jobs = y.jobs.length === 0 ? 'no pay from a job, so nothing is taken' : y.jobs.map((j) => `${j.label} ${formatMoney(j.pay)}`).join(', ');
  return `Through PAYE, each job on its own (${jobs}); ${over.join('; ')}. Pensions and other income aren’t included without a tax return. ${parts.join(', ')}.`;
}
