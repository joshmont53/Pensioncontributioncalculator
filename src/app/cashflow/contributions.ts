// Contribution screen helpers: pension contributions (FAT-82), Gift Aid (FAT-83) and Lifetime ISA payments (FAT-97). No components, so Vite can hot-reload.

import { CONTRIBUTION_METHOD_LABELS, type Contribution, type IncomeWithDetails } from '@calc/core/cashflow';
import { PER_FREQUENCY } from './labels';
import { formatMoney, formatRate } from '../format';
import { incomeYearsText, riseText } from './incomes';

/** The contributions into one pot, in the order they were added. */
export function contributionsFor(contributions: readonly Contribution[], assetId: string): Contribution[] {
  return contributions.filter((c) => c.assetId === assetId);
}

/** An employment as it's named in a contribution: its description, or "Employment, £60,000 a year". */
export function employmentLabel(i: Pick<IncomeWithDetails, 'description' | 'amount' | 'frequency'>): string {
  return i.description ?? `Employment, ${formatMoney(i.amount)} ${PER_FREQUENCY[i.frequency] ?? ''}`.trim();
}

/** "5% of salary", "£400 a month net", "£3,000 a year". */
function partText(basis: Contribution['employeeBasis'], value: number | null, c: Pick<Contribution, 'frequency'>, net = false): string {
  if (basis == null || value == null) return '';
  if (basis === 'percent') return `${formatRate(value)} of salary`;
  return `${formatMoney(value)}${c.frequency === 'one_off' ? '' : ` ${PER_FREQUENCY[c.frequency]}`}${net ? ' net' : ''}`;
}

/** "Salary sacrifice 5% of salary + employer 3% of salary · Employment, £60,000 a year · every year"; "Gift Aid £20 a month to Oxfam · every year · no increase". */
export function contributionSummary(c: Contribution, employments: readonly IncomeWithDetails[], caseStartTaxYear: number): string {
  if (c.method === 'personal_no_relief') {
    return [`Lifetime ISA payment ${partText(c.employeeBasis, c.employeeValue, c)}`, incomeYearsText(c, caseStartTaxYear), ...(c.frequency !== 'one_off' ? [riseText(c)] : [])].join(' · ');
  }
  if (c.method === 'gift_aid') {
    return [`Gift Aid ${partText(c.employeeBasis, c.employeeValue, c)} to ${c.charityName ?? 'charity'}`, incomeYearsText(c, caseStartTaxYear), ...(c.frequency !== 'one_off' ? [riseText(c)] : [])].join(' · ');
  }
  const employee = partText(c.employeeBasis, c.employeeValue, c, c.employeeAmountIsNet);
  const employer = partText(c.employerBasis, c.employerValue, c);
  const head = c.method === 'employer_only'
    ? `Employer ${employer}`
    : `${CONTRIBUTION_METHOD_LABELS[c.method]} ${employee}${employer ? ` + employer ${employer}` : ''}`;
  const job = c.employmentIncomeId ? employments.find((i) => i.id === c.employmentIncomeId) : null;
  const parts = [head];
  if (job) parts.push(`through ${employmentLabel(job)}`);
  parts.push(incomeYearsText(c, caseStartTaxYear));
  const hasAmount = c.employeeBasis === 'amount' || c.employerBasis === 'amount';
  if (hasAmount && c.frequency !== 'one_off') parts.push(riseText(c));
  if (job) parts.push('stops when the job does');
  return parts.join(' · ');
}

export const CONTRIBUTION_METHOD_NOTES: Record<Contribution['method'], string> = {
  salary_sacrifice: 'Pay given up for an employer contribution: less income tax and NI. From April 2029 NI is due on more than £2,000 a year (a setting).',
  net_pay: 'Taken from pay before income tax, so relieved at the highest rate; NI is still on the full pay.',
  relief_at_source: 'Paid from take-home pay; the provider adds basic rate tax. Higher and additional rate relief comes through the tax bands.',
  employer_only: 'The employer’s contribution alone: into the pension, never the client’s income.',
  gift_aid: 'Paid to a charity from take-home pay; the charity claims basic rate tax on top. Higher and additional rate relief comes through the tax bands.',
  personal_no_relief: 'Paid from take-home pay, with no tax relief.',
};

/** A client's Gift Aid donations, in the order they were added. */
export function giftAidFor(contributions: readonly Contribution[], personId: string): Contribution[] {
  return contributions.filter((c) => c.method === 'gift_aid' && c.personId === personId);
}

/** A client's pension contributions (each into one of their pots), in the order they were added. */
export function pensionContributionsOf(contributions: readonly Contribution[], personId: string): Contribution[] {
  return contributions.filter((c) => c.method !== 'gift_aid' && c.method !== 'personal_no_relief' && c.personId === personId);
}

/** A client's payments into their Lifetime ISAs (FAT-97), in the order they were added. */
export function lisaPaymentsOf(contributions: readonly Contribution[], personId: string): Contribution[] {
  return contributions.filter((c) => c.method === 'personal_no_relief' && c.personId === personId);
}
