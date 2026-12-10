// Pension contributions (FAT-82): one person's contributions for a tax year,
// and what they do to their pay, their tax and their pots. Pure; every rate
// comes from the resolved settings.
//
//   Salary sacrifice   pay given up in return for an employer contribution of the
//                      same amount: the pay is lower for income tax and NI. From
//                      6 April 2029 only the first £2,000 a year (the setting
//                      ni.salarySacrificeNicExemptCap; per job, as each employer
//                      runs it through its own payroll) is free of NI; the rest is
//                      earnings for NI (HM Treasury, "Changes to salary sacrifice
//                      for pensions from April 2029").
//   Net pay            taken from pay before income tax (FA 2004 s193); NI is on
//                      the full pay.
//   Relief at source   paid net of basic rate tax; the provider claims the tax and
//                      adds it (FA 2004 s192): gross = net / (1 − basic rate).
//   Employer           into the pot only: never the client's income (ITEPA 2003 s308).
//
// Tax relief is limited to the higher of relevant UK earnings and the basic
// amount (£3,600, pensions.reliefBasicAmount), the basic amount only for
// relief at source (FA 2004 ss190, 191(7)). Relevant UK earnings are the
// person's employment pay after salary sacrifice and their trading and
// partnership profits (s189). Net pay is relieved first, as it comes off pay;
// relief at source gets what's left. What's over the limit goes in with no
// relief: net pay over it is taxed as pay, and relief at source over it gets
// no top-up (the client pays it gross), with a warning.
//
// A % is of the linked employment's basic salary for the year (not its
// bonus). A contribution linked to an employment runs only in years that
// employment pays (decided with the user, 8 Dec 2026). Higher and additional
// rate relief on relief at source (band extension) is FAT-83. Nothing is rounded.

import { incomeInYear, type RateLookup } from '../escalation.js';
import { formatMoney as money } from '../money.js';
import type { Contribution, ContributionMethod } from '../schemas/contributions.js';

export type ContributionFacts = Pick<
  Contribution,
  | 'id' | 'personId' | 'assetId' | 'employmentIncomeId' | 'method' | 'employeeBasis' | 'employeeValue' | 'employeeAmountIsNet'
  | 'employerBasis' | 'employerValue' | 'frequency' | 'startTaxYear' | 'endTaxYear' | 'escalationType' | 'escalationRate'
>;

/** An employment's pay for the year. */
export interface EmploymentPay {
  /** Basic salary (what a % is of). */
  salary: number;
  bonus: number;
}

export interface PensionContributionSettings {
  /** The basic rate: relief at source and the provider's top-up (incomeTax.basicRate). */
  basicRate: number;
  /** £3,600: relief at source relief when earnings are lower (pensions.reliefBasicAmount). */
  reliefBasicAmount: number;
  /** Salary sacrifice free of NI a year, per job; null = no cap (before 6 April 2029). */
  salarySacrificeNiCap: number | null;
}

/** One contribution's year. */
export interface ContributionYear {
  contributionId: string;
  assetId: string;
  method: ContributionMethod;
  employmentIncomeId: string | null;
  /** The employee's contribution into the pot, gross (with any top-up). */
  employee: number;
  /** The employer's contribution into the pot; for salary sacrifice, the pay given up as well. */
  employer: number;
  /** Salary given up (salary sacrifice), included in `employer`. */
  sacrificed: number;
  /** Basic rate tax the provider adds (relief at source). */
  topUp: number;
  /** What the client pays from take-home pay: net pay, or relief at source net of the top-up. */
  clientPays: number;
  /** Gross contribution given tax relief: net pay or relief at source within the limit, or the pay given up by salary sacrifice. */
  relieved: number;
  /** Gross contribution over the relief limit, so with no relief. */
  unrelieved: number;
  /** Into the pot: employee + employer. */
  total: number;
}

export interface PensionContributionsYear {
  contributions: ContributionYear[];
  /** Each employment's pay after salary sacrifice, for income tax (before net pay). */
  payForTax: Map<string, number>;
  /** Each employment's earnings for NI: pay after salary sacrifice, plus sacrifice over the NI cap. */
  payForNi: Map<string, number>;
  /** Net pay contributions taken off employment income for income tax (within the limit). */
  netPayRelief: number;
  /** Relief at source contributions given relief, gross: extends the bands from FAT-83. */
  reliefAtSourceGross: number;
  /** Relevant UK earnings (FA 2004 s189), for the relief limit. */
  relevantEarnings: number;
  /** The relief limit (s190). */
  reliefLimit: number;
  /** Paid by the client from take-home pay. */
  clientPays: number;
  /** From outside the household: employer contributions (salary sacrifice included) and the provider's top-up. */
  fromOthers: number;
  warnings: string[];
}

/** What a contribution would pay this year before any limits: the employee's part (gross, or net if entered net) and the employer's. */
export function contributionAmounts(
  c: ContributionFacts, year: number, base: number, rates: RateLookup, pay: EmploymentPay | null,
): { employee: number; employer: number } | null {
  // a contribution through an employment runs only in years it pays
  if (c.employmentIncomeId != null && (pay == null || pay.salary + pay.bonus <= 0)) return null;
  const terms = { frequency: c.frequency, startTaxYear: c.startTaxYear, endTaxYear: c.endTaxYear, escalationType: c.escalationType, escalationRate: c.escalationRate, employment: null };
  // the years and escalation of a £ amount; a % follows the salary but keeps the contribution's own years
  const inYears = incomeInYear({ ...terms, amount: 1 }, year, base, rates).total > 0;
  if (!inYears) return null;
  const part = (basis: Contribution['employeeBasis'], value: number | null) => {
    if (basis == null || value == null) return 0;
    if (basis === 'percent') return (pay?.salary ?? 0) * value;
    return incomeInYear({ ...terms, amount: value }, year, base, rates).total;
  };
  return { employee: part(c.employeeBasis, c.employeeValue), employer: part(c.employerBasis, c.employerValue) };
}

/**
 * A person's pension contributions for a year.
 *
 * @param pay each employment's pay this year, by income id (all their employments, for relevant UK earnings)
 * @param tradingProfits self-employment and partnership profits (relevant UK earnings)
 */
export function pensionContributionsYear(
  contributions: readonly ContributionFacts[], year: number, base: number, rates: RateLookup,
  pay: ReadonlyMap<string, EmploymentPay>, tradingProfits: number, s: PensionContributionSettings,
): PensionContributionsYear {
  const warnings: string[] = [];
  const payForTax = new Map<string, number>();
  for (const [id, p] of pay) payForTax.set(id, p.salary + p.bonus);
  const active = contributions
    .filter((c) => c.method !== 'gift_aid' && c.method !== 'personal_no_relief') // Gift Aid donations: giftAid.ts; Lifetime ISAs: lisa.ts
    .map((c) => ({ c, a: contributionAmounts(c, year, base, rates, c.employmentIncomeId ? pay.get(c.employmentIncomeId) ?? null : null) }))
    .filter((x): x is { c: ContributionFacts; a: { employee: number; employer: number } } => x.a != null && x.a.employee + x.a.employer > 0);

  // 1. salary sacrifice: pay given up, never more than the job pays
  const sacrificed = new Map<string, number>();
  const sacrificedByJob = new Map<string, number>();
  for (const { c, a } of active) {
    if (c.method !== 'salary_sacrifice' || a.employee <= 0) continue;
    const job = c.employmentIncomeId!;
    const left = payForTax.get(job) ?? 0;
    const amount = Math.min(a.employee, left);
    if (amount < a.employee) warnings.push(`Salary sacrifice of ${money(a.employee)} is more than the pay left (${money(left)}), so only ${money(amount)} is sacrificed.`);
    sacrificed.set(c.id, amount);
    payForTax.set(job, left - amount);
    sacrificedByJob.set(job, (sacrificedByJob.get(job) ?? 0) + amount);
  }
  // from 2029/30: NI on sacrifice over the cap, job by job
  const payForNi = new Map(payForTax);
  if (s.salarySacrificeNiCap != null) {
    for (const [job, amount] of sacrificedByJob) payForNi.set(job, (payForNi.get(job) ?? 0) + Math.max(0, amount - s.salarySacrificeNiCap));
  }

  // 2. the relief limit: relevant UK earnings, or the basic amount for relief at source
  const relevantEarnings = [...payForTax.values()].reduce((t, v) => t + v, 0) + Math.max(0, tradingProfits);
  const netPay = active.filter(({ c }) => c.method === 'net_pay');
  const netPayTotal = netPay.reduce((t, { a }) => t + a.employee, 0);
  const netPayRelief = Math.min(netPayTotal, relevantEarnings);
  if (netPayRelief < netPayTotal) {
    warnings.push(`Net pay pension contributions of ${money(netPayTotal)} are more than relevant UK earnings of ${money(relevantEarnings)} (FA 2004 s190): ${money(netPayTotal - netPayRelief)} gets no tax relief.`);
  }
  const ras = active.filter(({ c }) => c.method === 'relief_at_source' && c.employeeBasis != null);
  // each contribution's gross before the limit: a net amount grossed up at the basic rate
  const intendedGross = (c: ContributionFacts, employee: number) => (c.employeeAmountIsNet ? employee / (1 - s.basicRate) : employee);
  const rasIntended = ras.reduce((t, { c, a }) => t + intendedGross(c, a.employee), 0);
  const hasRas = rasIntended > 0;
  const reliefLimit = hasRas ? Math.max(relevantEarnings, s.reliefBasicAmount) : relevantEarnings;
  const rasRoom = Math.max(0, reliefLimit - netPayRelief);
  const reliefAtSourceGross = Math.min(rasIntended, rasRoom);
  if (reliefAtSourceGross < rasIntended) {
    warnings.push(`Relief at source pension contributions of ${money(rasIntended)} gross are more than the relief limit left (${money(rasRoom)}; the higher of relevant UK earnings and ${money(s.reliefBasicAmount)}, FA 2004 s190): ${money(rasIntended - reliefAtSourceGross)} goes in with no basic rate top-up.`);
  }
  const rasShare = rasIntended > 0 ? reliefAtSourceGross / rasIntended : 0;

  // 3. each contribution
  const years: ContributionYear[] = active.map(({ c, a }) => {
    // a pension contribution always has its pot (contributions_pension_pot)
    const base = { contributionId: c.id, assetId: c.assetId as string, method: c.method, employmentIncomeId: c.employmentIncomeId };
    switch (c.method) {
      case 'salary_sacrifice': {
        const given = sacrificed.get(c.id) ?? 0;
        return { ...base, employee: 0, employer: a.employer + given, sacrificed: given, topUp: 0, clientPays: 0, relieved: given, unrelieved: 0, total: a.employer + given };
      }
      case 'net_pay': {
        const relieved = netPayTotal > 0 ? a.employee * (netPayRelief / netPayTotal) : 0;
        return { ...base, employee: a.employee, employer: a.employer, sacrificed: 0, topUp: 0, clientPays: a.employee, relieved, unrelieved: a.employee - relieved, total: a.employee + a.employer };
      }
      case 'relief_at_source': {
        const gross = intendedGross(c, a.employee);
        const relieved = gross * rasShare;
        const topUp = relieved * s.basicRate;
        // net entered: the client pays the amount and the pot gets the top-up on top; gross entered: the pot gets the amount
        const clientPays = c.employeeAmountIsNet ? a.employee : a.employee - topUp;
        const employee = clientPays + topUp;
        return { ...base, employee, employer: a.employer, sacrificed: 0, topUp, clientPays, relieved, unrelieved: employee - relieved, total: employee + a.employer };
      }
      case 'employer_only':
      case 'gift_aid': // filtered out above
      case 'personal_no_relief':
        return { ...base, employee: 0, employer: a.employer, sacrificed: 0, topUp: 0, clientPays: 0, relieved: 0, unrelieved: 0, total: a.employer };
    }
  });

  return {
    contributions: years, payForTax, payForNi, netPayRelief, reliefAtSourceGross, relevantEarnings, reliefLimit,
    clientPays: years.reduce((t, y) => t + y.clientPays, 0),
    fromOthers: years.reduce((t, y) => t + y.employer + y.topUp, 0),
    warnings,
  };
}
