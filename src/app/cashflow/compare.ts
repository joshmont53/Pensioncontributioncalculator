// Compare scenarios (FAT-121), as the CompareP7 board: each scenario's key numbers from its own projection, its chart
// lines, and what's different from the first. No components here, so Vite can hot-reload.

import {
  eventParams, isDcAnnuity, isDcWithdrawal, retirementAgesFor, taxYearLabel,
  type Bond, type CashAccount, type DbPension, type DcPension, type Investment, type Liability, type OtherAsset, type Outgoing, type Person,
  type Projection, type ProtectionPolicy, type ScenarioEvent, type ScenarioRetirementAge, type StatePension,
} from '@calc/core/cashflow';
import { accountPaymentSummary, bondTopUpSummary } from './accountPayments';
import { withdrawalSummary } from './bonds';
import { dbStartAge } from './dbPensions';
import { planSummary } from './dcWithdrawals';
import { saleSummary, subscriptionSummary } from './investments';
import { liabilityChangeLine, liabilityTitle } from './liabilities';
import { assetSaleSummary } from './otherAssets';
import { chartRows, type ChartRow } from './projection';
import { propertySaleSummary } from './properties';
import { policyName, protectionChangeLine } from './protection';
import { deferralText } from './scenarioChoices';
import { changeLine } from './spending';
import { transferSummary } from './transfers';
import { formatMoney } from '../format';

/** Two to four scenarios side by side, as the board. */
export const COMPARE_MIN = 2; // not-config(not a tax figure): the board's least
export const COMPARE_MAX = 4; // not-config(not a tax figure): the board's most
/** The ages the key numbers start at, as the board; up to four. */
export const COMPARE_DEFAULT_AGES = [65, 75, 85]; // not-config(not a tax figure): the board's starting ages
export const COMPARE_MAX_AGES = 4; // not-config(not a tax figure): the board's most
/** The ages offered when one is added. */
export const COMPARE_AGES_OFFERED = [55, 60, 65, 70, 75, 80, 85, 90, 95, 100]; // not-config(not a tax figure): ages to choose from
/** The lines' colours, in the columns' order, as the board. */
export const COMPARE_COLOURS = ['#257DE0', '#F47230', '#00B894', '#8E6BD8']; // not-config(not a tax figure): the board's colours

type Named = Pick<Person, 'id' | 'firstName' | 'isClient'>;

// ------------------------------------------------------------------ the page address

export interface CompareState { ids: string[]; ages: number[]; chart: 'assets' | 'cashflow' }

/**
 * The comparison from the page address (`?s=a,b,c&ages=65,75&chart=cashflow`), kept to the scenarios that exist: the
 * open scenario first, then the others in order, when there's no choice yet or too few are left.
 */
export function readCompare(search: URLSearchParams, scenarioIds: readonly string[], openId: string): CompareState {
  const known = new Set(scenarioIds);
  const picked = [...new Set((search.get('s') ?? '').split(',').filter((x) => known.has(x)))].slice(0, COMPARE_MAX);
  const fallback = [openId, ...scenarioIds.filter((x) => x !== openId)].filter((x) => known.has(x));
  const ids = picked.length >= COMPARE_MIN ? picked : [...picked, ...fallback.filter((x) => !picked.includes(x))].slice(0, Math.max(COMPARE_MIN, Math.min(3, fallback.length))); // not-config(not a tax figure): three to start, as the board
  const raw = search.get('ages');
  const ages = raw == null ? COMPARE_DEFAULT_AGES : [...new Set(raw.split(',').map(Number).filter((a) => COMPARE_AGES_OFFERED.includes(a)))].slice(0, COMPARE_MAX_AGES);
  return { ids, ages: [...ages].sort((a, b) => a - b), chart: search.get('chart') === 'cashflow' ? 'cashflow' : 'assets' };
}

/** The address for a comparison: only what differs from where it starts. */
export function compareSearch(s: CompareState): string {
  const q = new URLSearchParams();
  q.set('s', s.ids.join(','));
  if (s.ages.join(',') !== COMPARE_DEFAULT_AGES.join(',')) q.set('ages', s.ages.join(','));
  if (s.chart === 'cashflow') q.set('chart', 'cashflow');
  return `?${q.toString().replace(/%2C/g, ',')}`;
}

/** Moves the column at `from` to `to` (drag and drop, or the arrow keys). */
export function moveColumn(ids: readonly string[], from: number, to: number): string[] {
  const out = [...ids];
  if (from < 0 || from >= out.length || to < 0 || to >= out.length) return out;
  const [x] = out.splice(from, 1);
  out.splice(to, 0, x);
  return out;
}

// ------------------------------------------------------------------ the key numbers

export interface ScenarioFigures {
  /** The first client's age in the last year before the first shortfall; 'end' if there's none; null if the first year falls short or the age isn't known. */
  savingsLastTo: number | 'end' | null;
  /** The tax year of the first shortfall; null for none. */
  firstShortfall: number | null;
  /** Net assets and savings (cash, investments and pensions) at the end of the year the first client is each age, in today's money; null if not in the plan. */
  atAge: Record<number, { net: number; savings: number } | null>;
  /** Income tax, NI, student loan repayments, CGT and Lifetime ISA charges over the plan, in today's money. */
  tax: number;
  /** Net assets at the end of the last year, in today's money, and that year. */
  end: number;
  endYear: number;
  /** For the charts: each year's net assets, and income after tax less spending, in today's money. */
  series: { year: number; net: number; cashflow: number }[];
}

const SHORT = 0.5; // not-config(not a tax figure): under 50p isn't a shortfall (rounding)

/** One scenario's figures, from its own projection (today's money, as the board). */
export function scenarioFigures(p: Projection, people: readonly Named[], ages: readonly number[]): ScenarioFigures {
  const rows: ChartRow[] = chartRows(p, [...people], 'real');
  const first = people.find((x) => x.isClient);
  const ageIn = (year: number) => p.years.find((y) => y.year === year)?.people.find((x) => x.personId === first?.id)?.age ?? null;
  const short = p.years.find((y) => y.household.unfundedShortfall > SHORT);
  const savingsLastTo = short == null ? 'end' : short.year === p.years[0]?.year ? null : ageIn(short.year - 1);
  const atAge: ScenarioFigures['atAge'] = {};
  for (const a of ages) {
    const y = p.years.find((x) => x.people.some((q) => q.personId === first?.id && q.alive && q.age === a));
    const r = y && rows.find((x) => x.year === y.year);
    atAge[a] = r ? { net: r.netWorth, savings: r.cash + r.investments + r.pensions } : null;
  }
  const last = rows[rows.length - 1];
  return {
    savingsLastTo,
    firstShortfall: short?.year ?? null,
    atAge,
    tax: rows.reduce((t, r) => t + r.taxWithCgt, 0),
    end: last?.netWorth ?? 0,
    endYear: last?.year ?? 0,
    series: rows.map((r) => ({ year: r.year, net: r.netWorth, cashflow: r.net - r.outgoings })),
  };
}

export type Better = 'same' | 'better' | 'worse';
export interface KeyCell { text: string; better: Better }
export interface KeyRow { key: string; label: string; sub?: string; cells: KeyCell[] }

const millions = (v: number) => `£${(v / 1_000_000).toFixed(2)}m`; // not-config(not a tax figure): a million
const pounds = (v: number) => (Math.abs(v) >= 1_000_000 ? millions(v) : formatMoney(Math.round(v / 1000) * 1000)); // not-config(not a tax figure): to the nearest £1,000

/** Compares a cell with the first column's: higher is better unless `lower`. Null (not in the plan) is never better or worse. */
function cellsOf<T>(values: readonly (T | null)[], text: (v: T | null) => string, rank: (v: T) => number, lower = false): KeyCell[] {
  const f = values[0];
  return values.map((v, i) => {
    if (i === 0 || v == null || f == null) return { text: text(v), better: 'same' };
    const a = rank(v), b = rank(f);
    const d = Math.round(a) - Math.round(b);
    return { text: text(v), better: d === 0 ? 'same' : (lower ? d < 0 : d > 0) ? 'better' : 'worse' };
  });
}

/** The board's rows, for the scenarios in column order. `firstName` is the first client's, for the ages. */
export function keyRows(figs: readonly ScenarioFigures[], ages: readonly number[], firstName: string): KeyRow[] {
  const END = 1e9; // not-config(not a tax figure): "the end of the plan" outranks any age or year
  const rows: KeyRow[] = [
    {
      key: 'last', label: 'Savings last to', sub: `${firstName}’s age, while there’s money to draw`,
      cells: cellsOf(figs.map((f) => f.savingsLastTo), (v) => (v === 'end' ? 'The end of the plan' : v == null ? 'Not at all' : `Age ${v}`), (v) => (v === 'end' ? END : v)),
    },
    {
      key: 'shortfall', label: 'First shortfall', sub: 'The first year spending can’t be paid',
      cells: cellsOf(figs.map((f) => f.firstShortfall ?? Infinity), (v) => (v === Infinity || v == null ? 'Never' : taxYearLabel(v)), (v) => (v === Infinity ? END : v)),
    },
  ];
  for (const a of ages) {
    rows.push({ key: `net-${a}`, label: `Net assets at ${a}`, cells: cellsOf(figs.map((f) => f.atAge[a]?.net ?? null), (v) => (v == null ? '—' : millions(v)), (v) => v) });
    rows.push({ key: `savings-${a}`, label: `Savings at ${a}`, cells: cellsOf(figs.map((f) => f.atAge[a]?.savings ?? null), (v) => (v == null ? '—' : pounds(v)), (v) => v) });
  }
  rows.push({
    key: 'tax', label: 'Tax and NI over the plan', sub: 'Income tax, NI, student loans and CGT, every year added up',
    cells: cellsOf(figs.map((f) => f.tax), (v) => millions(v ?? 0), (v) => v, true),
  });
  const endYear = figs[0]?.endYear;
  rows.push({
    key: 'end', label: 'Left at the end of the plan', sub: endYear ? `Net assets in ${taxYearLabel(endYear)}` : undefined,
    cells: cellsOf(figs.map((f) => f.end), (v) => millions(v ?? 0), (v) => v),
  });
  return rows;
}

// ------------------------------------------------------------------ what's different

/** Everything in the case, every scenario's own included: what a scenario's decisions name. */
export interface CompareRecords {
  people: readonly Person[];
  statePensions: readonly StatePension[];
  dbPensions: readonly DbPension[];
  dcPensions: readonly DcPension[];
  investments: readonly Investment[];
  cashAccounts: readonly CashAccount[];
  bonds: readonly Bond[];
  properties: readonly { id: string; name: string }[];
  otherAssets: readonly OtherAsset[];
  outgoings: readonly Outgoing[];
  liabilities: readonly Liability[];
  protectionPolicies: readonly ProtectionPolicy[];
  events: readonly ScenarioEvent[];
  retirementAges: readonly ScenarioRetirementAge[];
}

/** An event as it would be in any scenario: what decides whether two scenarios made the same decision. */
const sameAs = (e: ScenarioEvent) => JSON.stringify([
  e.eventType, e.personId, e.statePensionId, e.dbPensionId, e.dcPensionId, e.investmentId, e.propertyId, e.bondId, e.assetId, e.targetAssetId,
  e.outgoingId, e.liabilityId, e.policyId, e.triggerKind, e.triggerValue, e.params,
]);

/** One line for a decision, worded as on its page, with what it's about first: "Acme SIPP: Drawdown from 60: …". */
export function decisionLine(e: ScenarioEvent, r: CompareRecords): string {
  const name = (list: readonly { id: string; name: string }[], id: string | null) => list.find((x) => x.id === id)?.name ?? 'A record no longer in the case';
  const first = (id: string | null) => r.people.find((p) => p.id === id)?.firstName ?? 'Someone';
  const pot = r.dcPensions.find((d) => d.id === e.dcPensionId);
  const plans = [
    ...r.dcPensions.map((d) => ({ id: d.id, provider: d.provider, wrapper: 'pension' as const })),
    ...r.investments.map((x) => ({ id: x.id, name: x.name, wrapper: x.wrapper })), ...r.cashAccounts.map((x) => ({ id: x.id, name: x.name })),
    ...r.bonds.map((x) => ({ id: x.id, name: x.name })),
  ];
  const planName = (id: string | null) => {
    const p = plans.find((x) => x.id === id);
    return p ? ('provider' in p ? p.provider : p.name) : 'A plan no longer in the case';
  };
  const p = eventParams(e);
  if (isDcWithdrawal(e.eventType) || isDcAnnuity(e.eventType)) return `${pot?.provider ?? 'A pension no longer in the case'}: ${planSummary(e)}`;
  switch (e.eventType) {
    case 'defer_state_pension': {
      const sp = r.statePensions.find((x) => x.id === e.statePensionId);
      return `${first(sp?.personId ?? e.personId)}’s State Pension: ${p.ok && p.eventType === 'defer_state_pension' ? deferralText(p.params.deferralYears) : 'can’t be read'}`;
    }
    case 'take_db_pension': {
      const db = r.dbPensions.find((x) => x.id === e.dbPensionId);
      if (!db || !p.ok || p.eventType !== 'take_db_pension') return `${db?.schemeName ?? 'A scheme no longer in the case'}: can’t be read`;
      const t = p.params;
      const cash = t.taxFreeCash === 'none' ? 'no tax-free cash' : t.taxFreeCash === 'maximum' ? 'maximum tax-free cash' : `${formatMoney(t.taxFreeCashAmount ?? 0)} tax-free cash`;
      return `${db.schemeName}: taken at ${dbStartAge({ ...db, ...t })}, ${cash}`;
    }
    case 'investment_sale': return `${name(r.investments, e.investmentId)}: ${saleSummary(e)}`;
    case 'investment_subscription': return `${name(r.investments, e.investmentId)}: ${subscriptionSummary(e)}`;
    case 'property_sale': return `${name(r.properties, e.propertyId)}: ${propertySaleSummary(e)}`;
    case 'bond_withdrawal': return `${name(r.bonds, e.bondId)}: ${withdrawalSummary(e)}`;
    case 'asset_sale': return `${name(r.otherAssets, e.assetId)}: ${assetSaleSummary(e)}`;
    case 'transfer': return `${planName(e.assetId)}: ${transferSummary(e, plans)}`;
    case 'account_payment': return `Payments into ${planName(e.targetAssetId)}: ${accountPaymentSummary(e)}`;
    case 'bond_top_up': return `Top-ups to ${planName(e.targetAssetId)}: ${bondTopUpSummary(e)}`;
    case 'spending_change': {
      const o = r.outgoings.find((x) => x.id === e.outgoingId);
      if (!o || !p.ok || p.eventType !== 'spending_change') return 'Spending: can’t be read';
      return changeLine(o, { eventId: e.id, outgoingId: o.id, change: p.params.change, amount: p.params.amount, taxYear: e.triggerValue ?? null });
    }
    case 'liability_change': {
      const l = r.liabilities.find((x) => x.id === e.liabilityId);
      if (!p.ok || p.eventType !== 'liability_change' || e.triggerValue == null) return 'A debt: can’t be read';
      return `${l ? liabilityTitle(l, r.properties) : 'A debt no longer in the case'}: ${liabilityChangeLine({ eventId: e.id, year: e.triggerValue, params: p.params })}`;
    }
    case 'protection_change': {
      const pol = r.protectionPolicies.find((x) => x.id === e.policyId);
      if (!p.ok || p.eventType !== 'protection_change' || e.triggerValue == null) return 'A policy: can’t be read';
      return `${pol ? policyName(pol, r.people) : 'A policy no longer in the case'}: ${protectionChangeLine({ eventId: e.id, year: e.triggerValue, params: p.params })}`;
    }
    default: return 'A decision that can’t be shown';
  }
}

const upperFirst = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * What's different in a scenario from the first, one line each: retirement ages that differ, plans new in it, and its
 * decisions the first doesn't share, in the order they were added.
 */
export function differences(scenarioId: string, firstId: string, baseId: string | null, firstName: string, r: CompareRecords): string[] {
  const out: string[] = [];
  const mine = retirementAgesFor(r.retirementAges, scenarioId, baseId);
  const theirs = retirementAgesFor(r.retirementAges, firstId, baseId);
  for (const p of r.people.filter((x) => x.isClient && !x.archivedAt)) {
    const a = mine[p.id], b = theirs[p.id];
    if (a === b) continue;
    out.push(a == null ? `${p.firstName} has no retirement age (${firstName}: ${b})` : `${p.firstName} retires at ${a}${b == null ? '' : ` (${firstName}: ${b})`}`);
  }
  const plans = [
    ...r.dcPensions.map((x) => ({ s: x.scenarioId, n: x.provider })), ...r.investments.map((x) => ({ s: x.scenarioId, n: x.name })),
    ...r.cashAccounts.map((x) => ({ s: x.scenarioId, n: x.name })), ...r.bonds.map((x) => ({ s: x.scenarioId, n: x.name })),
  ];
  for (const x of plans) if (x.s === scenarioId) out.push(`A new plan: ${x.n}`);
  const shared = new Set(r.events.filter((e) => e.scenarioId === firstId).map(sameAs));
  for (const e of r.events) if (e.scenarioId === scenarioId && !shared.has(sameAs(e))) out.push(upperFirst(decisionLine(e, r)));
  return out;
}
