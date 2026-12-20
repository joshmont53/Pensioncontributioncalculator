import {
  eventParams, LIFE_KIND_LABELS, POLICY_TYPE_LABELS, policyTitle, PROTECTION_CHANGE_LABELS, taxYearLabel,
  type ProjectionYear, type ProtectionChangeParams, type ProtectionPolicy, type ScenarioEvent,
} from '@calc/core/cashflow';
import { formatMoney, formatPounds } from '../format';

// FAT-104: the Protection page's words and figures (boards Protection and FactProtection). Rulings:
// docs/superpowers/plans/2026-12-13-protection.md.

type Named = { id: string; firstName: string };
type Policy = ProtectionPolicy;

const MONTHS_A_YEAR = 12; // not-config(not a tax figure): months in a year
/** The timeline's span from the case's first year (ruling 13), as the board: 2026 to 2046. */
export const TIMELINE_YEARS = 20; // not-config(not a tax figure): the board's span
const MIN_HEIGHT = 0.15; // not-config(not a tax figure): the shortest bar, so a small policy still shows
const INCOME_HEIGHT = 0.6; // not-config(not a tax figure): an income's bar, as the board
/** The board's colours: life cover (and family income benefit), income protection, critical illness. */
export const POLICY_COLOURS: Record<Policy['policyType'], string> = {
  life: '#257DE0', family_income_benefit: '#257DE0', income_protection: '#F47230', critical_illness: '#00B894',
};

const nameOf = (people: readonly Named[]) => (id: string) => people.find((p) => p.id === id)?.firstName ?? 'Someone no longer in the household';
/** The calendar year of a stored date: "2036-03-01" → 2036. */
const yearOf = (iso: string | null) => (iso ? Number(iso.slice(0, 4)) : null);

/** "Bob’s mortgage life cover", "Critical illness, first claim" (ruling 2). */
export function policyName(p: Policy, people: readonly Named[]): string {
  return policyTitle(p, nameOf(people));
}

/** Whose lives: "Bob"; "Ann and Bob"; joint policies add when they pay ("first death", "first claim"). */
export function policyLives(p: Policy, people: readonly Named[], withBasis = true): string {
  const names = p.lives.map(nameOf(people));
  if (p.basis === 'single') return names[0] ?? 'No one';
  const who = names.join(' and ');
  if (!withBasis) return who;
  if (p.policyType === 'critical_illness') return `${who}, first claim`;
  return `${who}, ${p.basis === 'joint_first' ? 'first' : 'second'} death`;
}

type Premium = Pick<Policy, 'premiumAmount' | 'premiumFrequency' | 'premiumPaidBy'>;
/** Paid by the employer (FAT-198): it costs the household nothing. */
export const employerPaid = (p: Pick<Policy, 'premiumPaidBy'>) => p.premiumPaidBy === 'employer';

/** The premium the household pays a month, an annual premium counted as a twelfth (ruling 3); none when the employer pays. */
export const monthlyPremium = (p: Premium) => {
  if (employerPaid(p)) return 0;
  const amount = p.premiumAmount ?? 0;
  return p.premiumFrequency === 'monthly' ? amount : amount / MONTHS_A_YEAR;
};

/** "£30 a month", "£360 a year": the premium as entered; "Paid by employer" when the employer pays (FAT-198). */
export function premiumText(p: Premium): string {
  if (employerPaid(p)) return 'Paid by employer';
  return `${formatMoney(p.premiumAmount ?? 0)} ${p.premiumFrequency === 'monthly' ? 'a month' : 'a year'}`;
}

/** The premiums the household pays, a month: "£95 a month". Policies the employer pays aren't counted. */
export function premiumsTotal(policies: readonly Premium[]): string {
  const total = Math.round(policies.reduce((t, p) => t + monthlyPremium(p), 0) * 100) / 100; // not-config(not a tax figure): to the penny
  return `${formatMoney(total)} a month`;
}

/** After the table's total, as the board: "(not counting Bob’s life cover, paid by employer)"; '' if the employer pays none. */
export function employerPaidNote(policies: readonly Policy[], people: readonly Named[]): string {
  const names = policies.filter(employerPaid).map((p) => policyName(p, people));
  if (names.length === 0) return '';
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
  return `(not counting ${list}, paid by employer)`;
}

/** What it pays: "£140,000", "4 times salary", "£2,500 a month", "£24,000 a year". */
export function policyCover(p: Policy): string {
  if (p.policyType === 'income_protection') return `${formatPounds(p.benefitAmount ?? 0)} a month`;
  if (p.policyType === 'family_income_benefit') return `${formatPounds(p.benefitAmount ?? 0)} a year`;
  if (p.coverAmount == null && p.salaryMultiple != null) return `${p.salaryMultiple} times salary`;
  return formatPounds(p.coverAmount ?? 0);
}

const ends = (p: Policy) => (p.endDate ? `ends ${yearOf(p.endDate)}` : null);
const increase = (p: Policy) => (p.benefitIncrease === 'rpi' ? 'rises with RPI' : p.benefitIncrease === 'rate' ? `rises ${Math.round((p.benefitIncreaseRate ?? 0) * 1000) / 10}% a year` : null);
const stops = (p: Policy) => (p.benefitPeriod === 'one_year' ? 'pays for 1 year' : p.benefitPeriod === 'two_years' ? 'pays for 2 years' : null);

/**
 * The row's line under the title, as the board: "Decreasing term · falls with the mortgage · ends 2036 · in trust",
 * "13 weeks waiting · to 60", "Ann and Bob · level · ends 2041".
 */
export function policySub(p: Policy, people: readonly Named[]): string {
  const trust = p.inTrust ? 'in trust' : p.inTrust === false ? 'not in trust' : null;
  const job = p.employmentIncomeId ? 'through a job' : null;
  const parts: (string | null)[] = (() => {
    switch (p.policyType) {
      case 'life': return [
        p.lifeKind ? LIFE_KIND_LABELS[p.lifeKind] : null,
        p.basis !== 'single' ? policyLives(p, people) : null,
        p.coverFallsWith === 'mortgage' ? 'falls with the mortgage' : p.coverFallsWith === 'rate' ? `falls ${Math.round((p.coverFallRate ?? 0) * 1000) / 10}% a year` : null,
        ends(p), trust, job,
      ];
      case 'family_income_benefit': return [policyLives(p, people), increase(p), p.endDate ? `paid until ${yearOf(p.endDate)}` : null, trust, job];
      case 'critical_illness': return [policyLives(p, people, false), p.coverShape === 'decreasing' ? 'decreasing' : 'level', ends(p), p.childrenCover ? 'children’s cover' : null, job];
      case 'income_protection': return [`${p.waitingWeeks} weeks waiting`, stops(p), `to ${p.endAge}`, increase(p), job];
    }
  })();
  return parts.filter(Boolean).join(' · ');
}

/** The table's Policy column, as the board: "Decreasing term life", "Income protection". */
export function policyKind(p: Policy): string {
  if (p.policyType !== 'life' || !p.lifeKind) return POLICY_TYPE_LABELS[p.policyType];
  return p.lifeKind === 'whole_of_life' ? 'Whole of life' : `${LIFE_KIND_LABELS[p.lifeKind]} life`;
}

/** The table's Term column, as the board: "Falls with the mortgage, ends 2036", "After 13 weeks off work, to age 60", "Level, ends 2041". */
export function policyTerm(p: Policy): string {
  const end = yearOf(p.endDate);
  switch (p.policyType) {
    case 'life':
      if (p.lifeKind === 'whole_of_life') return 'For life';
      if (p.coverFallsWith === 'mortgage') return `Falls with the mortgage, ends ${end}`;
      if (p.coverFallsWith === 'rate') return `Falls ${Math.round((p.coverFallRate ?? 0) * 1000) / 10}% a year, ends ${end}`;
      return `Level, ends ${end}`;
    case 'family_income_benefit': return `Paid until ${end}`;
    case 'critical_illness': return `${p.coverShape === 'decreasing' ? 'Decreasing' : 'Level'}, ends ${end}`;
    case 'income_protection': {
      const pays = p.benefitPeriod === 'one_year' ? ', pays for 1 year' : p.benefitPeriod === 'two_years' ? ', pays for 2 years' : '';
      return `After ${p.waitingWeeks} weeks off work${pays}, to age ${p.endAge}`;
    }
  }
}

/** Every policy's cover lane on the Timeline (ruling 13). Positions are fractions of the span. */
export interface PolicyLane {
  id: string;
  /** "Decreasing term life". */
  kind: string;
  /** "Bob · £140,000 falling". */
  sub: string;
  colour: string;
  x: number;
  width: number;
  height: number;
  falling: boolean;
  /** "Ends 2036", "Ends at 60, 2041", "For life". */
  end: string;
  /** The tooltip: "£140,000 in 2026, falling to nothing by 2036". */
  title: string;
}

/**
 * The lanes, from the case's first year for 20 years. Height shows the cover: a lump sum against the largest lump sum
 * (at least 15% high); an income (family income benefit, income protection) can't be set against a lump sum, so it is
 * drawn at the board's 60%.
 */
export function policyLanes(
  policies: readonly Policy[], people: readonly (Named & { dateOfBirth: string | null })[], firstYear: number,
  /** Each job with a set last tax year, by income id: the calendar year it ends (its last tax year's end). Cover through it ends with it. */
  jobEnds: ReadonlyMap<string, number> = new Map(),
): PolicyLane[] {
  const last = firstYear + TIMELINE_YEARS;
  const span = (y: number) => Math.min(1, Math.max(0, (y - firstYear) / TIMELINE_YEARS));
  const ipEnd = (p: Policy) => {
    const born = yearOf(people.find((x) => x.id === p.lives[0])?.dateOfBirth ?? null);
    return born != null && p.endAge != null ? born + p.endAge : null;
  };
  const ownEnd = (p: Policy) => (p.policyType === 'income_protection' ? ipEnd(p) : yearOf(p.endDate));
  const jobEnd = (p: Policy) => (p.employmentIncomeId ? jobEnds.get(p.employmentIncomeId) ?? null : null);
  /** Through a job that ends first: the cover ends with it. */
  const withJob = (p: Policy) => { const j = jobEnd(p); const o = ownEnd(p); return j != null && (o == null || j < o); };
  const endYear = (p: Policy) => (withJob(p) ? jobEnd(p) : ownEnd(p));
  const income = (p: Policy) => p.policyType === 'income_protection' || p.policyType === 'family_income_benefit';
  const largest = Math.max(1, ...policies.filter((p) => !income(p)).map((p) => p.coverAmount ?? 0));
  const height = (p: Policy) => (income(p) ? INCOME_HEIGHT : Math.max(MIN_HEIGHT, (p.coverAmount ?? largest) / largest));
  return policies.map((p) => {
    const from = Math.max(firstYear, yearOf(p.startDate) ?? firstYear);
    const to = endYear(p);
    const falling = (p.policyType === 'life' && p.lifeKind === 'decreasing_term') || (p.policyType === 'critical_illness' && p.coverShape === 'decreasing');
    const x = span(from);
    const width = Math.max(0, span(to ?? last) - x);
    const cover = policyCover(p);
    const shape = falling ? ' falling' : p.policyType === 'critical_illness' || (p.policyType === 'life' && p.lifeKind === 'level_term') ? ' level' : '';
    const end = withJob(p) ? `Ends with the job, ${to}` : p.policyType === 'income_protection' ? `Ends at ${p.endAge}${to != null ? `, ${to}` : ''}` : to != null ? `Ends ${to}` : 'For life';
    const title = falling
      ? `${cover} in ${from}, falling to nothing by ${to}`
      : `${cover}${p.policyType === 'income_protection' ? ` after ${p.waitingWeeks} weeks, to age ${p.endAge}` : to != null ? ` to ${to}` : ' for life'}`;
    const paid = employerPaid(p) ? '; paid by the employer' : '';
    return {
      id: p.id, kind: policyKind(p), sub: `${policyLives(p, people, false)} · ${cover}${shape}`, colour: POLICY_COLOURS[p.policyType],
      x, width, height: height(p), falling, end, title: title + paid,
    };
  });
}

/** "Gap: no life cover on Ann at any point." for each living client no life cover or family income benefit covers. */
export function coverGaps(policies: readonly Policy[], clients: readonly Named[]): string[] {
  const covered = new Set(policies.filter((p) => p.policyType === 'life' || p.policyType === 'family_income_benefit').flatMap((p) => p.lives));
  return clients.filter((c) => !covered.has(c.id)).map((c) => `Gap: no life cover on ${c.firstName} at any point.`);
}

/** A life policy's changes in a scenario (stop paying, take out), by tax year. */
export interface ProtectionChangeFact { eventId: string; year: number; params: ProtectionChangeParams }

export function protectionChanges(events: readonly ScenarioEvent[], scenarioId: string, policyId: string): ProtectionChangeFact[] {
  return events
    .filter((e) => e.scenarioId === scenarioId && e.eventType === 'protection_change' && e.policyId === policyId && e.triggerValue != null)
    .flatMap((e) => {
      const r = eventParams(e);
      return r.ok && r.eventType === 'protection_change' ? [{ eventId: e.id, year: e.triggerValue!, params: r.params }] : [];
    })
    .sort((a, b) => a.year - b.year);
}

/** "Stop paying from 2030/31". */
export const protectionChangeLine = (c: ProtectionChangeFact) => `${PROTECTION_CHANGE_LABELS[c.params.change]} ${taxYearLabel(c.year)}`;

/** The year's premiums, paid from cash: the Spending page's "Insurance premiums *". */
export const premiumsInYear = (year: Pick<ProjectionYear, 'protection'> | undefined) => (year?.protection ?? []).reduce((t, p) => t + p.premium, 0);
