// The Draw order page (FAT-113, the DrawOrder board): a scenario's plans in the order a shortfall draws on them,
// what's held back, and the strategies compared. The order comes from the engine's steps and tie-break; what's held
// back, and until when, from the projection (each year's funding.heldBack).

import {
  isTaxFreeWrapper, orderFor, orderForCustom, taxYearLabel,
  type Bond, type CashAccount, type DcPension, type FundingCandidate, type FundingHeldBackRule, type FundingLimit,
  type FundingPerson, type FundingPlanKind, type FundingStrategy, type Investment, type Person, type Projection, type ScenarioFundingRows,
  type YearConfig,
} from '@calc/core/cashflow';
import { formatMoney } from '../format';
import { WRAPPER_PILLS } from './assetList';
import { balanceSheet } from './yearSummary';

/** A plan a shortfall can draw on. */
export interface DrawPlan {
  id: string;
  kind: FundingPlanKind;
  name: string;
  owners: { personId: string; share: number }[];
  /** "Pension · Ann · £150,000 · from 2038/39, when Ann is 57". */
  meta: string;
  /** How a draw is taxed. */
  tax: string;
  /** A cash account's own "Keep at least" (null: none); undefined for other plans. */
  keepAtLeast?: number | null;
}

/** A line of the order: a plan, with how much that line can take. */
export interface OrderLine { planId: string; limit: FundingLimit }

export interface DrawOrderPlans {
  cashAccounts: CashAccount[];
  dcPensions: DcPension[];
  investments: Investment[];
  bonds: Bond[];
}

const pct = (r: number) => `${Number((r * 100).toFixed(2))}%`;

/** The scenario's plans that a shortfall can draw on, clients' first then by name. */
export function drawPlans(p: DrawOrderPlans, people: Pick<Person, 'id' | 'firstName' | 'isClient'>[], scenarioName: string, year: YearConfig, projection: Projection | null): DrawPlan[] {
  const name = (id: string) => people.find((x) => x.id === id)?.firstName ?? 'Someone';
  const ownerText = (owners: { personId: string }[]) => (owners.length > 1 ? 'Joint' : owners[0] ? name(owners[0].personId) : '');
  const value = (v: number, scenarioId: string | null) => (scenarioId ? `new in ${scenarioName}, starts at nil` : formatMoney(v));
  const aea = formatMoney(Number(year.values['cgt.annualExemptAmount'] ?? 0));
  const bondRate = pct(Number(year.values['bonds.allowanceRate'] ?? 0));
  const firstYear = projection?.years[0];
  const out: DrawPlan[] = [];

  for (const a of p.cashAccounts) {
    const type = a.isPremiumBonds ? 'Premium Bonds' : a.isCashIsa ? 'Cash ISA' : 'Cash';
    out.push({
      id: a.id, kind: a.isCashIsa ? 'isa' : 'cash', name: a.name, owners: a.owners,
      meta: [type, ownerText(a.owners), value(a.balance, a.scenarioId)].join(' · '),
      tax: a.isCashIsa ? 'Tax-free' : a.isPremiumBonds ? 'No tax' : 'No tax: interest is taxed as it’s earned, not when it’s drawn',
      keepAtLeast: a.keepAtLeast ?? null,
    });
  }
  for (const d of p.dcPensions) {
    const who = name(d.personId);
    // when the pot can be drawn: the projection's minimum pension age and the date it's reached
    const asset = firstYear?.assets.find((x) => x.dcPension?.dcPensionId === d.id)?.dcPension;
    const from = asset?.accessibleFrom ?? null;
    const startYear = from ? Number(from.slice(0, 4)) + (from.slice(5) > '04-06' ? 1 : 0) : null;
    const later = startYear != null && firstYear != null && startYear > firstYear.year;
    const age = asset?.minimumPensionAge?.age;
    out.push({
      id: d.id, kind: 'pension', name: d.provider, owners: [{ personId: d.personId, share: 1 }],
      meta: ['Pension', who, value(d.fundValue, d.scenarioId), later ? `from ${taxYearLabel(startYear)}${age != null ? `, when ${who} is ${age}` : ''}` : ''].filter(Boolean).join(' · '),
      tax: `Taxed as ${who}’s income; a quarter tax-free on uncrystallised money`,
    });
  }
  for (const i of p.investments) {
    const isa = isTaxFreeWrapper(i.wrapper);
    out.push({
      id: i.id, kind: isa ? 'isa' : 'gia', name: i.name, owners: i.owners,
      meta: [WRAPPER_PILLS[i.wrapper], ownerText(i.owners), value(i.value, i.scenarioId), i.wrapper === 'gia' && i.baseCost != null ? `base cost ${formatMoney(i.baseCost)}` : ''].filter(Boolean).join(' · '),
      tax: isa ? 'Tax-free' : `The gain part of a sale pays CGT, after the ${aea} exempt amount`,
    });
  }
  for (const b of p.bonds) {
    out.push({
      id: b.id, kind: 'bond', name: b.name, owners: b.owners,
      meta: ['Bond', ownerText(b.owners), value(b.value, b.scenarioId)].join(' · '),
      tax: `Up to ${bondRate} a year of the premiums is tax-deferred; above that, a gain taxed as income (top-slicing relief)`,
    });
  }
  return out;
}

/** The people for the tie-break: clients in order, the first ranked first (as if their shortfall were larger). */
const tieBreakPeople = (people: Pick<Person, 'id' | 'isClient'>[]): FundingPerson[] =>
  people.filter((p) => p.isClient).map((p, i, all) => ({
    personId: p.id, otherTaxable: 0, personalAllowance: 0, basicRateTop: 0, rates: [], aeaLeft: 0, cgtRate: 0, shortfall: all.length - i,
  }));

/**
 * A strategy's order, plan by plan, as the engine takes it. Custom: the scenario's own list, for plans it still has,
 * then any plan not on it at the end; with no list yet, the Standard order.
 */
export function orderLines(strategy: FundingStrategy, plans: DrawPlan[], people: Pick<Person, 'id' | 'isClient'>[], custom: OrderLine[]): OrderLine[] {
  const candidates: FundingCandidate[] = plans.map((p) => ({ planId: p.id, kind: p.kind, name: p.name, owners: p.owners, available: 1 }));
  const lines = strategy === 'custom' ? orderForCustom(custom, candidates, tieBreakPeople(people)) : orderFor(strategy, candidates, tieBreakPeople(people));
  return lines.map((l) => ({ planId: l.candidate.planId, limit: l.limit }));
}

/** The plans a custom list doesn't have yet (added to the case since it was set): shown at its end, marked New. */
export function newPlans(custom: OrderLine[], plans: DrawPlan[]): Set<string> {
  if (custom.length === 0) return new Set();
  const on = new Set(custom.map((l) => l.planId));
  return new Set(plans.filter((p) => !on.has(p.id)).map((p) => p.id));
}

/** A scenario's saved custom order. */
export const savedOrder = (rows: ScenarioFundingRows, scenarioId: string): OrderLine[] =>
  rows.order.filter((o) => o.scenarioId === scenarioId).sort((a, b) => a.position - b.position).map((o) => ({ planId: o.assetId, limit: o.drawLimit }));

/** A row on the page: one line, or (Equalised) a couple's pension lines with the same limit, drawn together. */
export interface OrderRow { key: string; lines: OrderLine[]; limit: FundingLimit }

export function orderRows(lines: OrderLine[], plans: DrawPlan[], strategy: FundingStrategy): OrderRow[] {
  const kind = (id: string) => plans.find((p) => p.id === id)?.kind;
  const rows: OrderRow[] = [];
  lines.forEach((l, i) => {
    const prev = rows[rows.length - 1];
    if (strategy === 'equalised' && prev && kind(l.planId) === 'pension' && prev.limit === l.limit && prev.lines.every((x) => kind(x.planId) === 'pension')) {
      prev.lines.push(l);
    } else {
      rows.push({ key: `${l.planId}-${l.limit}-${i}`, lines: [l], limit: l.limit });
    }
  });
  return rows;
}

/**
 * Moves the shown row `from` to `to`, leaving the lines not shown (held back or left out) where they were: the shown
 * rows fill the same places in their new order.
 */
export function moveRow(lines: OrderLine[], shown: OrderRow[], from: number, to: number): OrderLine[] {
  if (from === to || to < 0 || to >= shown.length) return lines;
  const reordered = shown.slice();
  const [r] = reordered.splice(from, 1);
  reordered.splice(to, 0, r);
  const inShown = new Set(shown.flatMap((x) => x.lines));
  const out: OrderLine[] = [];
  let next = 0;
  for (const l of lines) {
    if (!inShown.has(l)) out.push(l);
    else if (shown[next] && shown[next].lines[0] === l) out.push(...reordered[next++].lines);
  }
  return out;
}

/** Why a plan is held back, in words, and until when (the first year it isn't). */
export function heldBackText(rule: FundingHeldBackRule, until: number | null, scenarioName: string): string {
  const to = until != null ? ` until ${taxYearLabel(until)}` : '';
  switch (rule) {
    case 'ventureCapital': return `In its holding period${to}: selling earlier pays back the income tax relief. After that it follows the general accounts.`;
    case 'lisa': return `Held back${to}: a withdrawal before the charge-free age pays the withdrawal charge.`;
    case 'fixedTerm': return `A fixed term, held back${to}, when it ends.`;
    case 'bondSurrender': return `Held back for its planned surrender${until != null ? ` in ${taxYearLabel(until)}` : ''} in ${scenarioName}.`;
    case 'pensionAge': return 'Not until its owner’s minimum pension age.';
  }
}

/** The plans held back in the first projected year (pensions apart), each with its rule and the first year it's free. */
export function heldBackPlans(projection: Projection | null): { planId: string; rule: FundingHeldBackRule; until: number | null }[] {
  const years = projection?.years ?? [];
  const first = years[0]?.household.funding?.heldBack ?? [];
  return first.filter((h) => h.rule !== 'pensionAge').map((h) => {
    const free = years.find((y) => !(y.household.funding?.heldBack ?? []).some((x) => x.planId === h.planId && x.rule === h.rule));
    return { ...h, until: free?.year ?? null };
  });
}

/** What a strategy does over the plan, in today's money (Which strategy suits a scenario). */
export interface StrategyOutcome {
  /** Income tax and CGT over the plan. */
  tax: number;
  /** Spending not paid over the plan, and the first year any is (null: none). */
  unpaid: number;
  unpaidFrom: number | null;
  /** What's owned less what's owed at the end of the plan, before inheritance tax: what's left to pass on. */
  estate: number;
}

export function strategyOutcome(p: Projection): StrategyOutcome {
  const years = p.years;
  const end = years[years.length - 1];
  const today = (amount: number, cpi: number) => amount / (cpi || 1);
  const short = years.find((y) => y.household.unfundedShortfall > 0.5);
  return {
    tax: years.reduce((t, y) => t + today(y.household.tax + y.household.capitalGainsTax, y.cpiIndex), 0),
    unpaid: years.reduce((t, y) => t + today(y.household.unfundedShortfall, y.cpiIndex), 0),
    unpaidFrom: short?.year ?? null,
    estate: end ? today(balanceSheet(end).netEnd, end.cpiIndex) : 0,
  };
}

/** What matters most to the clients, to choose a strategy by. */
export type StrategyGoal = 'last' | 'tax' | 'estate';

export const STRATEGY_GOALS: { id: StrategyGoal; label: string }[] = [
  { id: 'last', label: 'Savings last longest' }, { id: 'tax', label: 'Least tax over the plan' }, { id: 'estate', label: 'Most left to pass on' },
];

/** A strategy's score for a goal: higher is better. Savings that never run out last longest. */
export function goalScore(o: StrategyOutcome, goal: StrategyGoal): number {
  switch (goal) {
    case 'last': return o.unpaidFrom ?? Number.POSITIVE_INFINITY;
    case 'tax': return -o.tax;
    case 'estate': return o.estate;
  }
}

/** Two scores the same to the pound (or both never running out). */
const same = (a: number, b: number) => a === b || Math.abs(a - b) < 0.5;

/** The strategies best first for a goal; ties by savings lasting, then less tax. */
export function rankStrategies<K extends string>(outcomes: [K, StrategyOutcome][], goal: StrategyGoal): [K, StrategyOutcome][] {
  return [...outcomes].sort(([, a], [, b]) => {
    for (const g of [goal, 'last', 'tax'] as StrategyGoal[]) {
      const x = goalScore(a, g), y = goalScore(b, g);
      if (!same(x, y)) return y > x ? 1 : -1;
    }
    return 0;
  });
}

/** Whether an outcome is the best of all for a goal (only when they don't all score the same). */
export function isBest(o: StrategyOutcome, all: StrategyOutcome[], goal: StrategyGoal): boolean {
  const scores = all.map((x) => goalScore(x, goal));
  const top = Math.max(...scores);
  return all.length > 1 && !scores.every((x) => same(x, top)) && same(goalScore(o, goal), top);
}

/** "2074/75", the last year all spending is paid; null when it's paid throughout. */
export const lastPaidYear = (o: StrategyOutcome) => (o.unpaidFrom == null ? null : o.unpaidFrom - 1);

const yearsText = (n: number) => (n === 1 ? 'a year' : `${n} years`);

/**
 * A goal's card: the best strategies for it, and why, against the next best. `name` gives a strategy's name and
 * `money` formats an amount.
 */
export function goalCard<K extends string>(outcomes: [K, StrategyOutcome][], goal: StrategyGoal, name: (k: K) => string, money: (n: number) => string): { best: string; why: string } {
  const ranked = rankStrategies(outcomes, goal);
  if (ranked.length === 0) return { best: '', why: '' };
  const top = goalScore(ranked[0][1], goal);
  const best = ranked.filter(([, o]) => same(goalScore(o, goal), top));
  const next = ranked.find(([, o]) => !same(goalScore(o, goal), top));
  const o = best[0][1];
  const names = best.map(([k]) => name(k)).join(' or ');
  if (!next) return { best: 'No difference', why: 'Every strategy does the same here.' };
  const [nk, no] = next;
  switch (goal) {
    case 'last': {
      if (o.unpaidFrom == null) return { best: names, why: `All spending paid throughout the plan; ${name(nk)} runs short from ${taxYearLabel(no.unpaidFrom!)}.` };
      return { best: names, why: `All spending paid until ${taxYearLabel(o.unpaidFrom - 1)}, ${yearsText(o.unpaidFrom - no.unpaidFrom!)} longer than ${name(nk)}.` };
    }
    case 'tax': {
      const longest = Math.max(...outcomes.map(([, x]) => goalScore(x, 'last')));
      const shortEarlier = o.unpaidFrom != null && o.unpaidFrom < longest;
      return { best: names, why: `${money(o.tax)} of tax and CGT, ${money(no.tax - o.tax)} less than ${name(nk)}${shortEarlier ? `, but savings run out in ${taxYearLabel(o.unpaidFrom!)}` : ''}.` };
    }
    case 'estate':
      return { best: names, why: `${money(o.estate)} left at the end of the plan, ${money(o.estate - no.estate)} more than ${name(nk)}.` };
  }
}
