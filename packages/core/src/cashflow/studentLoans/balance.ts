// FAT-87: a student loan's balance through the projection: interest, the final-year
// cap, and write-off.
//
// Decided with the user (8 Dec 2026):
//   interest     on the balance at the start of the tax year (the model's flows are at
//                the end of the year), at a blend of the two rates in force in it: the
//                rate set the September before for April to August (5/12) and the one
//                set this September for September to March (7/12).
//   Plan 2       the lowest rate on income at or below the Plan 2 threshold, rising on a
//                sliding scale by the margin to the upper threshold, never above the
//                highest rate (which carries any government cap); the highest rate
//                while studying, i.e. before repayments are due (SLC, "How interest is
//                calculated - Plan 2"). The income is the income repaid on.
//   cap          a repayment is no more than the balance plus interest; the excess is
//                refunded, not moved to another plan. A loan repaid in full drops out,
//                so the other plans' bands change from the next year.
//   write-off    25, 30 or 40 years after the April repayments were first due
//                (by plan), at the start of that tax year. Plan 1 loans first taken
//                before 1 September 2006 at 65; Plan 4 before 1 August 2007 at 65 or
//                the term, whichever is sooner. In the year of the 65th birthday,
//                interest and repayments run to the birthday (by days), then the rest
//                is written off.
//   death        the balance left at the end of the person's last year is cancelled.
//
// Nothing is rounded.

import type { YearConfig } from '../config/resolve.js';
import type { ConfigKey } from '../config/registry.js';
import { formatMoney } from '../money.js';
import { settingNumber } from '../tax/settings.js';
import { publishedTaxValue } from '../taxTables/resolve.js';
import type { TaxKey } from '../taxTables/data.js';
import { taxYearLabel } from '../taxYear.js';
import { STUDENT_LOAN_CUTOFF, STUDENT_LOAN_PLAN_LABELS, type StudentLoanPlan } from '../schemas/studentLoans.js';
import { studentLoanRepayments, type StudentLoanFacts, type StudentLoanIncome, type StudentLoanSettings, type StudentLoanYear } from './repayment.js';

/** Months of a tax year before the rates change on 1 September (April to August). */
const MONTHS_BEFORE_SEPTEMBER = 5; // not-config(not a tax figure): calendar (6 April to 31 August), agreed with the user
const MONTHS = 12; // not-config: months in a year

/** The rates set on one 1 September. */
export interface SeptemberRates {
  plan_1: number;
  plan_4: number;
  plan_5: number;
  postgraduate: number;
  plan2Min: number;
  plan2Max: number;
}

/** Where a rate came from: the published figure, projected from the RPI assumption, or the adviser's setting. */
export type StudentLoanRateSource = 'published' | 'projected' | 'adviser';

export interface StudentLoanBalanceSettings {
  /** Rates set the September before the tax year began (April to August). */
  previous: SeptemberRates;
  /** Rates set in September of the tax year (September to March). */
  current: SeptemberRates;
  /** True if the previous rates are the published ones (before the settings start), so overrides don't reach them. */
  previousPublished: boolean;
  /** Where each rate came from (FAT-88). */
  sources: { previous: Record<keyof SeptemberRates, StudentLoanRateSource>; current: Record<keyof SeptemberRates, StudentLoanRateSource> };
  plan2Margin: number;
  /** The Plan 2 repayment threshold: the lowest rate applies at or below it. */
  plan2Lower: number;
  plan2Upper: number;
  writeOffYears: Record<StudentLoanPlan, number>;
  writeOffAge: number;
}

const RATE_KEYS: Record<keyof SeptemberRates, TaxKey & ConfigKey> = {
  plan_1: 'studentLoans.plan1InterestRate',
  plan_4: 'studentLoans.plan4InterestRate',
  plan_5: 'studentLoans.plan5InterestRate',
  postgraduate: 'studentLoans.postgraduateInterestRate',
  plan2Min: 'studentLoans.plan2InterestRateMin',
  plan2Max: 'studentLoans.plan2InterestRateMax',
};

function septemberRates(read: (key: TaxKey & ConfigKey) => number): SeptemberRates {
  return Object.fromEntries(Object.entries(RATE_KEYS).map(([k, key]) => [k, read(key)])) as unknown as SeptemberRates;
}

type WithSources = Pick<YearConfig, 'year' | 'values'> & Partial<Pick<YearConfig, 'sources'>>;
function rateSources(cfg: WithSources | null): Record<keyof SeptemberRates, StudentLoanRateSource> {
  return Object.fromEntries(Object.entries(RATE_KEYS).map(([k, key]) => {
    const src = cfg?.sources?.[key];
    const s: StudentLoanRateSource = !cfg || !src ? 'published' : src.kind === 'tax' ? (src.provenance.status === 'projected' ? 'projected' : 'published') : 'adviser';
    return [k, s];
  })) as Record<keyof SeptemberRates, StudentLoanRateSource>;
}

/**
 * A year's settings. `prev` is the year before's; null if it's before the settings start
 * (2026/27 blends with the rates published for September 2025).
 */
export function studentLoanBalanceSettings(cfg: WithSources, prev: WithSources | null): StudentLoanBalanceSettings {
  const published = (key: TaxKey) => {
    const v = publishedTaxValue(key, cfg.year - 1);
    if (typeof v !== 'number') throw new Error(`No published ${key} for ${taxYearLabel(cfg.year - 1)}`);
    return v;
  };
  return {
    previous: septemberRates((key) => (prev ? settingNumber(prev, key) : published(key))),
    current: septemberRates((key) => settingNumber(cfg, key)),
    previousPublished: prev === null,
    sources: { previous: rateSources(prev), current: rateSources(cfg) },
    plan2Margin: settingNumber(cfg, 'studentLoans.plan2InterestMargin'),
    plan2Lower: settingNumber(cfg, 'studentLoans.plan2Threshold'),
    plan2Upper: settingNumber(cfg, 'studentLoans.plan2InterestUpperThreshold'),
    writeOffYears: {
      plan_1: settingNumber(cfg, 'studentLoans.plan1WriteOffYears'),
      plan_2: settingNumber(cfg, 'studentLoans.plan2WriteOffYears'),
      plan_4: settingNumber(cfg, 'studentLoans.plan4WriteOffYears'),
      plan_5: settingNumber(cfg, 'studentLoans.plan5WriteOffYears'),
      postgraduate: settingNumber(cfg, 'studentLoans.postgraduateWriteOffYears'),
    },
    writeOffAge: settingNumber(cfg, 'studentLoans.writeOffAge'),
  };
}

export type StudentLoanEvent = 'repaid' | 'written_off' | 'cancelled_on_death';

/** A loan between years: its balance, and whether it has ended. */
export interface StudentLoanState {
  balance: number;
  ended: StudentLoanEvent | null;
}
export type StudentLoanStates = ReadonlyMap<string, StudentLoanState>;

/** Each loan at the start of the projection: the balance entered. */
export function initialStudentLoanStates(loans: readonly StudentLoanFacts[]): Map<string, StudentLoanState> {
  return new Map(loans.map((l) => [l.id, { balance: l.balance, ended: null }]));
}

export interface StudentLoanRate {
  /** The rate for the tax year: 5/12 of `previous` and 7/12 of `current`. */
  rate: number;
  previous: number;
  current: number;
  /** Plan 2: the income the sliding scale used, or 'studying' (the highest rate). */
  plan2?: { income: number; lower: number; upper: number; margin: number } | 'studying';
  /** Where the two September rates came from. */
  sources: { previous: StudentLoanRateSource; current: StudentLoanRateSource };
}

export interface StudentLoanBalanceYear {
  loanId: string;
  plan: StudentLoanPlan;
  /** Balance at the start of the tax year. */
  opening: number;
  interestRate: StudentLoanRate;
  interest: number;
  /** What the income would repay before the cap. */
  beforeCap: number;
  /** What's repaid: no more than the balance plus interest. */
  repayment: number;
  writtenOff: number;
  /** Balance at the end of the tax year. */
  closing: number;
  /** What ended the loan this year, if anything. */
  event: StudentLoanEvent | null;
  /** Why it was written off. */
  writeOffReason?: string;
  /** Share of the year before the write-off (1 = all of it; the year of a 65th birthday is part of it). */
  share: number;
  /** Repayments are due this year (else it's before the first repayment year: studying). */
  repaying: boolean;
  /** The balance entered (at the start of the projection), for how much is left (FAT-88). */
  entered: number;
  /** When it's written off and why, this year or later; null if never (an older loan with no date of birth). */
  writeOffOn: { date: string; reason: string } | null;
}

export interface StudentLoansForYear {
  /** The repayments, capped (null if no loan is repaid this year). */
  repayments: StudentLoanYear | null;
  /** Every loan still running at the start of the year. */
  balances: StudentLoanBalanceYear[];
  states: Map<string, StudentLoanState>;
}

const day = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))); // not-config(not a tax figure): positions in an ISO date (YYYY-MM-DD)
const MS_PER_DAY = 86_400_000; // not-config: milliseconds in a day

/** A birthday at `age` (born 29 February: 1 March in other years). */
function birthday(dateOfBirth: string, age: number): string {
  const d = new Date(Date.UTC(Number(dateOfBirth.slice(0, 4)) + age, Number(dateOfBirth.slice(5, 7)) - 1, Number(dateOfBirth.slice(8, 10)))); // not-config(not a tax figure): positions in an ISO date (YYYY-MM-DD)
  return d.toISOString().slice(0, 10); // not-config: length of an ISO date (YYYY-MM-DD)
}

/** When a loan is written off, and why; null if it never is (an older loan with no date of birth). */
function writeOff(loan: StudentLoanFacts, dateOfBirth: string | null, s: StudentLoanBalanceSettings): { date: string; reason: string } | null {
  const termYear = loan.firstRepaymentTaxYear + s.writeOffYears[loan.plan];
  const term = { date: `${termYear}-04-06`, reason: `${s.writeOffYears[loan.plan]} years after repayments were first due in April ${loan.firstRepaymentTaxYear}` };
  const cutoff = STUDENT_LOAN_CUTOFF[loan.plan];
  if (!cutoff || !loan.firstLoanBeforeCutoff) return term;
  const atAge = dateOfBirth ? { date: birthday(dateOfBirth, s.writeOffAge), reason: `at ${s.writeOffAge} (first loan before ${cutoff})` } : null;
  // Plan 1: at the age only; Plan 4: the age or the term, whichever is sooner
  if (loan.plan === 'plan_1') return atAge;
  return atAge && atAge.date < term.date ? atAge : term;
}

/** The rate set one September for a loan. */
function septemberRate(plan: StudentLoanPlan, r: SeptemberRates, plan2: StudentLoanRate['plan2'], margin: number): number {
  if (plan !== 'plan_2') return r[plan];
  if (plan2 === undefined || plan2 === 'studying') return r.plan2Max;
  const along = plan2.upper > plan2.lower ? Math.min(1, Math.max(0, (plan2.income - plan2.lower) / (plan2.upper - plan2.lower))) : plan2.income > plan2.lower ? 1 : 0;
  return Math.min(r.plan2Max, r.plan2Min + margin * along);
}

function interestRate(plan: StudentLoanPlan, s: StudentLoanBalanceSettings, plan2?: StudentLoanRate['plan2']): StudentLoanRate {
  const previous = septemberRate(plan, s.previous, plan2, s.plan2Margin);
  const current = septemberRate(plan, s.current, plan2, s.plan2Margin);
  const rate = (MONTHS_BEFORE_SEPTEMBER * previous + (MONTHS - MONTHS_BEFORE_SEPTEMBER) * current) / MONTHS;
  // Plan 2's rate comes from its lowest rate and its highest; say where the lowest came from (they're set together)
  const k: keyof SeptemberRates = plan === 'plan_2' ? (plan2 === 'studying' ? 'plan2Max' : 'plan2Min') : plan;
  const sources = { previous: s.sources.previous[k], current: s.sources.current[k] };
  return plan === 'plan_2' ? { rate, previous, current, plan2, sources } : { rate, previous, current, sources };
}

/**
 * A person's student loans for a year: interest, repayments (capped at what's owed),
 * write-off and, in their last year, cancellation.
 */
export function studentLoansForYear(a: {
  loans: readonly StudentLoanFacts[];
  states: StudentLoanStates;
  year: number;
  dateOfBirth: string | null;
  income: StudentLoanIncome;
  repayment: StudentLoanSettings;
  balance: StudentLoanBalanceSettings;
  /** The person's last year: what's left at the end is cancelled. */
  finalYear: boolean;
}): StudentLoansForYear {
  const { year, balance: s } = a;
  const start = day(`${year}-04-06`);
  const length = day(`${year + 1}-04-06`) - start;
  const states = new Map(a.states);

  const running = a.loans
    .map((loan) => ({ loan, state: a.states.get(loan.id) ?? { balance: loan.balance, ended: null } }))
    .filter(({ state }) => state.ended === null && state.balance > 0);
  const live = running.map(({ loan, state }) => {
    const w = writeOff(loan, a.dateOfBirth, s);
    const at = w ? day(w.date) : Infinity;
    const share = at <= start ? 0 : at < start + length ? Math.round((at - start) / MS_PER_DAY) / Math.round(length / MS_PER_DAY) : 1;
    return { loan, opening: state.balance, share, writeOff: share < 1 ? w : null, writeOffOn: w };
  });

  // repayments on the year's income, from loans due and not written off at the start of the year
  const due = live.filter((l) => l.share > 0 && l.loan.firstRepaymentTaxYear <= year);
  const uncapped = studentLoanRepayments(due.map((l) => ({ ...l.loan, balance: l.opening })), year, a.income, a.repayment);
  const before = new Map(uncapped?.loans.map((r) => [r.loanId, r.repayment]) ?? []);

  const balances: StudentLoanBalanceYear[] = live.map(({ loan, opening, share, writeOff: w, writeOffOn }) => {
    const repaying = loan.firstRepaymentTaxYear <= year;
    const plan2 = loan.plan !== 'plan_2' ? undefined
      : !repaying ? 'studying' as const
      : { income: uncapped?.income ?? 0, lower: s.plan2Lower, upper: s.plan2Upper, margin: s.plan2Margin };
    const interestRate_ = interestRate(loan.plan, s, plan2);
    const interest = opening * interestRate_.rate * share;
    const beforeCap = (before.get(loan.id) ?? 0) * share;
    const owed = opening + interest;
    const repayment = Math.min(beforeCap, owed);
    let closing = owed - repayment;
    let event: StudentLoanEvent | null = beforeCap > 0 && beforeCap >= owed ? 'repaid' : null;
    let writtenOff = 0;
    if (event === null && w) {
      writtenOff = closing;
      closing = 0;
      event = 'written_off';
    } else if (event === null && a.finalYear && closing > 0) {
      writtenOff = closing;
      closing = 0;
      event = 'cancelled_on_death';
    }
    states.set(loan.id, { balance: closing, ended: event });
    return {
      loanId: loan.id, plan: loan.plan, opening, interestRate: interestRate_, interest, beforeCap, repayment, writtenOff, closing, event,
      ...(event === 'written_off' && w ? { writeOffReason: w.reason } : {}), share, repaying, entered: loan.balance, writeOffOn,
    };
  });

  let repayments: StudentLoanYear | null = null;
  if (uncapped) {
    const loans = uncapped.loans.map((r) => ({ ...r, repayment: balances.find((b) => b.loanId === r.loanId)!.repayment }));
    repayments = { ...uncapped, loans, total: loans.reduce((t, l) => t + l.repayment, 0) };
  }
  return { repayments, balances, states };
}

const pct = (rate: number) => `${Number((rate * 100).toFixed(3))}%`; // not-config: rate as a percentage, to 3 decimal places

/** How a year's rate was worked out. */
export function studentLoanRateText(r: StudentLoanRate, year: number): string {
  const blend = r.previous === r.current
    ? `${pct(r.rate)}`
    : `${pct(r.rate)} (5/12 at ${pct(r.previous)}, set September ${year - 1}, and 7/12 at ${pct(r.current)}, set September ${year})`;
  if (r.plan2 === 'studying') return `${blend}, the highest Plan 2 rate before repayments are due`;
  if (r.plan2) return `${blend}, on income of ${formatMoney(r.plan2.income)} (lowest rate at ${formatMoney(r.plan2.lower)} or less, up to ${pct(r.plan2.margin)} more by ${formatMoney(r.plan2.upper)})`;
  return blend;
}

/** The audit line for a loan's year. */
export function studentLoanBalanceText(b: StudentLoanBalanceYear, year: number): string {
  const name = STUDENT_LOAN_PLAN_LABELS[b.plan];
  const part = b.share < 1 && b.share > 0 ? ` for ${Number((b.share * 100).toFixed(1))}% of the year, to the write-off` : ''; // not-config: shown to 1 decimal place
  const parts = [`${name}: ${formatMoney(b.opening)} at the start of the year`];
  if (b.share > 0) parts.push(`interest ${formatMoney(b.interest)} at ${studentLoanRateText(b.interestRate, year)}${part}`);
  if (b.repaying && b.share > 0) parts.push(`repaid ${formatMoney(b.repayment)}`);
  else if (!b.repaying) parts.push(`no repayments until ${taxYearLabel(year + 1)} or later`);
  let end = `${formatMoney(b.closing)} at the end`;
  if (b.event === 'repaid') end = `repaid in full (the repayment is capped at the ${formatMoney(b.opening + b.interest)} owed; ${formatMoney(b.beforeCap - b.repayment)} more would have been taken and is refunded)`;
  if (b.event === 'written_off') end = `${formatMoney(b.writtenOff)} written off ${b.writeOffReason}`;
  if (b.event === 'cancelled_on_death') end = `${formatMoney(b.writtenOff)} cancelled on death`;
  return `${parts.join('; ')}; ${end}.`;
}
