// Contribution screen helpers: pension contributions (FAT-82), Gift Aid (FAT-83) and Lifetime ISA payments (FAT-97). No components, so Vite can hot-reload.

import { ageOn6April, CONTRIBUTION_METHOD_LABELS, PAYMENTS_PER_YEAR, taxYearLabel, type Contribution, type IncomeWithDetails, type LisaSettings } from '@calc/core/cashflow';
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

/**
 * Whether a client's Lifetime ISA payments will go in, by their age on 6 April (FAT-97): only from
 * `minAge` until `maxAge` (the settings). Null when all of them will; 'none' when none will (or the date
 * of birth isn't known, as the projection does); 'some' with the years that will. Open-ended payments
 * are checked until the age limit, so they always stop at `maxAge`.
 */
export function lisaAgeNote(
  c: Pick<Contribution, 'startTaxYear' | 'endTaxYear'>, person: { firstName: string; dateOfBirth: string | null }, caseStartTaxYear: number, terms: LisaSettings,
): { level: 'none' | 'some'; text: string } | null {
  const rule = `Lifetime ISA payments can only be made from age ${terms.minAge} until ${terms.maxAge}`;
  const from = Math.max(c.startTaxYear ?? caseStartTaxYear, caseStartTaxYear);
  const dob = person.dateOfBirth;
  if (!dob) return { level: 'none', text: `None of these payments will be paid in: ${person.firstName}’s date of birth isn’t known, and ${rule}.` };
  // open-ended: until the year they reach the upper age, and no later
  const to = c.endTaxYear ?? Math.max(from, from + terms.maxAge - ageOn6April(dob, from));
  const years = Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
  const ok = years.filter((y) => { const a = ageOn6April(dob, y); return a >= terms.minAge && a < terms.maxAge; });
  if (ok.length === 0) {
    return { level: 'none', text: `None of these payments will be paid in: ${person.firstName} is ${ageOn6April(dob, from)} on 6 April ${from}, and ${rule}.` }; // not-config: the date in words
  }
  if (ok.length === years.length) return null;
  return { level: 'some', text: `Only the payments from ${taxYearLabel(ok[0])} to ${taxYearLabel(ok[ok.length - 1])} will be paid in: ${rule}, taking ${person.firstName}’s age on 6 April.` }; // not-config: the date in words
}

/**
 * A payment's first-year amount a year, for the Contributions page's rows (FAT-187): £ amounts as entered, a % of
 * salary on the job's pay. Null when it can't be worked out (a % with no job). A one-off is its amount.
 */
export function contributionYearly(c: Contribution, incomes: readonly IncomeWithDetails[]): number | null {
  const job = c.employmentIncomeId ? incomes.find((i) => i.id === c.employmentIncomeId) : null;
  const pay = job ? job.amount * PAYMENTS_PER_YEAR[job.frequency] : null;
  let total = 0;
  for (const [basis, value] of [[c.employeeBasis, c.employeeValue], [c.employerBasis, c.employerValue]] as const) {
    if (basis == null || value == null) continue;
    if (basis === 'percent') {
      if (pay == null) return null;
      total += pay * value;
    } else total += value * PAYMENTS_PER_YEAR[c.frequency];
  }
  return total;
}
