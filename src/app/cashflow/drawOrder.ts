// The Draw order page (FAT-113, the DrawOrder board): a scenario's plans in the order a shortfall draws on them,
// what's held back, and the strategies compared. The order comes from the engine's steps and tie-break; what's held
// back, and until when, from the projection (each year's funding.heldBack).

import {
  isTaxFreeWrapper, orderFor, taxYearLabel,
  type Bond, type CashAccount, type DcPension, type FundingCandidate, type FundingHeldBackRule, type FundingLimit,
  type FundingPerson, type FundingPlanKind, type FundingStrategy, type Investment, type Person, type Projection, type ScenarioFundingRows,
  type YearConfig,
} from '@calc/core/cashflow';
import { formatMoney } from '../format';
import { WRAPPER_PILLS } from './assetList';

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

/** A strategy's order, plan by plan. Custom: the scenario's own list, for plans it still has. */
export function orderLines(strategy: FundingStrategy, plans: DrawPlan[], people: Pick<Person, 'id' | 'isClient'>[], custom: OrderLine[]): OrderLine[] {
  if (strategy === 'custom') {
    const ids = new Set(plans.map((p) => p.id));
    return custom.filter((l) => ids.has(l.planId));
  }
  const candidates: FundingCandidate[] = plans.map((p) => ({ planId: p.id, kind: p.kind, name: p.name, owners: p.owners, available: 1 }));
  return orderFor(strategy, candidates, tieBreakPeople(people)).map((l) => ({ planId: l.candidate.planId, limit: l.limit }));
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

/** What a strategy does over the plan, in today's money (the strategies compared). */
export interface StrategyOutcome {
  /** Income tax and CGT over the plan. */
  tax: number;
  /** Savings (liquid plans) at the end of the plan, and the age of the first client then. */
  left: number;
  /** Spending not paid over the plan, and the first year any is. */
  unpaid: number;
  unpaidFrom: number | null;
}

export function strategyOutcome(p: Projection, clientId: string | null): StrategyOutcome {
  const years = p.years;
  const alive = clientId ? years.filter((y) => y.people.find((x) => x.personId === clientId)?.alive) : years;
  const end = alive[alive.length - 1] ?? years[years.length - 1];
  const today = (amount: number, cpi: number) => amount / (cpi || 1);
  const short = years.find((y) => y.household.unfundedShortfall > 0.5);
  return {
    tax: years.reduce((t, y) => t + today(y.household.tax + y.household.capitalGainsTax, y.cpiIndex), 0),
    left: end ? today(end.assets.filter((a) => a.liquid).reduce((t, a) => t + a.closing, 0), end.cpiIndex) : 0,
    unpaid: years.reduce((t, y) => t + today(y.household.unfundedShortfall, y.cpiIndex), 0),
    unpaidFrom: short?.year ?? null,
  };
}
