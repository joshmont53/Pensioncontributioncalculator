// FAT-105: what the drill-down's Outflow tab shows (board DrillOutflow), worked out from one projected year. Every figure
// comes from the engine: spending items, each debt's repayments, each policy's premiums, Gift Aid and adviser fees, and
// what the engine moved into or out of the cash reserves and paid in tax. No components here, so Vite can hot-reload.

import { OUTGOING_CATEGORY_LABELS, STUDENT_LOAN_PLAN_LABELS, taxYearLabel, type Person, type ProjectionYear } from '@calc/core/cashflow';
import { formatPounds } from '../format';
import { yearCash } from './drilldown';
import { liabilityTitle, repaymentOutgoings } from './liabilities';
import { plansDrawn } from './shortfall';
import { UNPAID_NIL } from './yearSummary';

type Named = Pick<Person, 'id' | 'firstName'>;
type Places = readonly { id: string; name: string }[];

/** Spending is essential or discretionary; everything else is made from another tab: "Auto". */
export type OutflowType = 'Essential' | 'Discretionary' | 'Auto';

export interface OutflowRow {
  key: string;
  /** A client's first name, or "Joint". */
  who: string;
  category: string;
  description: string;
  type: OutflowType;
  amount: number;
}

/** Under half a penny is nothing. */
const NOTHING = 0.005; // not-config: rounding

const whoOf = (payers: readonly { personId: string }[], people: readonly Named[]) =>
  payers.length === 1 ? people.find((p) => p.id === payers[0].personId)?.firstName ?? 'Someone no longer in the household' : 'Joint';

/**
 * The year's outflows, one row each: spending (essential, then discretionary, largest first), then the Auto rows
 * (debt repayments, insurance premiums, Gift Aid donations and adviser fees paid from cash), largest first. They add up
 * to the year's outgoings.
 */
export function outflowRows(year: ProjectionYear, people: readonly Named[], properties: Places): OutflowRow[] {
  const spending = (year.household.spendingItems ?? []).filter((it) => it.amount > NOTHING).map((it): OutflowRow => ({
    key: `spending:${it.outgoingId}`, who: whoOf(it.paidBy ?? [], people), category: OUTGOING_CATEGORY_LABELS[it.category], description: it.description,
    type: it.isEssential ? 'Essential' : 'Discretionary', amount: it.amount,
  }));
  const debts = repaymentOutgoings(year, people, properties).map((o): OutflowRow => ({
    key: `debt:${o.liabilityId}`, who: o.who, category: o.category, description: o.description, type: 'Auto', amount: o.amount,
  }));
  const premiums = (year.protection ?? []).filter((p) => p.premium > NOTHING).map((p): OutflowRow => ({
    key: `premium:${p.policyId}`, who: whoOf(p.payers, people), category: 'Insurance premium', description: p.title, type: 'Auto', amount: p.premium,
  }));
  const giftAid = year.people.filter((py) => (py.taxDetail?.giftAid?.paid ?? 0) > NOTHING).map((py): OutflowRow => ({
    key: `gift-aid:${py.personId}`, who: whoOf([py], people), category: 'Gifts and support', description: 'Gift Aid donations', type: 'Auto', amount: py.taxDetail!.giftAid!.paid,
  }));
  const fees = year.people.filter((py) => (py.adviserFeesFromCash ?? 0) > NOTHING).map((py): OutflowRow => ({
    key: `fees:${py.personId}`, who: whoOf([py], people), category: 'Professional fees', description: 'Adviser fees on transfers', type: 'Auto', amount: py.adviserFeesFromCash!,
  }));
  const order: Record<OutflowType, number> = { Essential: 0, Discretionary: 1, Auto: 2 };
  return [...spending, ...debts, ...premiums, ...giftAid, ...fees].sort((a, b) => order[a.type] - order[b.type] || b.amount - a.amount);
}

/** The rows' total, by type. */
export function outflowTotals(rows: readonly OutflowRow[]): Record<OutflowType, number> & { all: number } {
  const t = { Essential: 0, Discretionary: 0, Auto: 0, all: 0 };
  for (const r of rows) { t[r.type] += r.amount; t.all += r.amount; }
  return t;
}

/** The board's "By category" rows: spending by its category, debt, premiums and contributions together, and the rest. */
export const DEBT_PREMIUMS_CONTRIBUTIONS = 'Debt, premiums, contributions';

export function outflowByCategory(year: ProjectionYear, rows: readonly OutflowRow[]): { label: string; amount: number }[] {
  const cash = yearCash(year);
  const by = new Map<string, number>();
  let debt = 0;
  for (const r of rows) {
    if (r.category === 'Debt repayment' || r.category === 'Insurance premium') debt += r.amount;
    else by.set(r.category, (by.get(r.category) ?? 0) + r.amount);
  }
  // contributions from take-home pay: pensions, Lifetime ISAs, VCT, EIS and SEIS, payments into accounts and bond top-ups
  const contributions = cash.paidIn + cash.lisaPaid + cash.subscribed + cash.accountsPaid + cash.topUps;
  return [
    ...[...by].map(([label, amount]) => ({ label, amount })).sort((a, b) => b.amount - a.amount),
    // the board always shows this row, £0 included
    { label: DEBT_PREMIUMS_CONTRIBUTIONS, amount: debt + contributions },
  ];
}

/** "Made by the model this year": what the engine moved to fund a shortfall or keep a surplus, and the tax it paid. */
export interface ModelRow { key: string; what: string; from: string; to: string; amount: number; why: string }

export function madeByModel(year: ProjectionYear, people: readonly Named[], money: (v: number) => string = formatPounds, settings: Record<string, unknown> = {}): ModelRow[] {
  const name = (id: string) => people.find((p) => p.id === id)?.firstName ?? 'Someone';
  // the plans drawn to cover the shortfall (FAT-116), in the order drawn
  const rows: ModelRow[] = plansDrawn(year, money, name, settings).map((d) => ({ key: `plan:${d.planId}`, what: d.what, from: d.plan, to: 'Cash', amount: d.amount, why: d.why }));
  for (const a of year.assets.filter((x) => x.assetId.startsWith('cash-reserve:'))) {
    const who = name(a.assetId.replace('cash-reserve:', ''));
    if (a.withdrawals > NOTHING) rows.push({ key: `drawn:${a.assetId}`, what: 'Cash used', from: `${who}’s cash reserve`, to: 'Spending', amount: a.withdrawals, why: 'Shortfall funding: income after tax didn’t cover the outflows' });
    if (a.contributions > NOTHING) rows.push({ key: `saved:${a.assetId}`, what: 'Surplus saved', from: 'Cash', to: `${who}’s cash reserve`, amount: a.contributions, why: 'Income left after tax and outflows' });
  }
  // what nothing could pay: discretionary spending first, then essential (FAT-195)
  const f = year.household.funding;
  const discretionary = Math.min(year.household.unfundedShortfall, f?.unpaidDiscretionary ?? 0);
  const essential = year.household.unfundedShortfall - discretionary;
  if (discretionary + essential >= UNPAID_NIL && discretionary > NOTHING) rows.push({ key: 'unpaid:discretionary', what: 'Discretionary not paid', from: '—', to: 'Spending', amount: discretionary, why: 'Savings ran out, so discretionary spending is left unpaid first' });
  if (discretionary + essential >= UNPAID_NIL && essential > NOTHING) rows.push({ key: 'unpaid:essential', what: 'Essential not paid', from: '—', to: 'Spending', amount: essential, why: discretionary > NOTHING ? 'Savings ran out, and all the discretionary spending was already unpaid' : 'Savings ran out' });
  for (const py of year.people) {
    const who = name(py.personId);
    const lines = year.lines.filter((l) => l.category === 'tax' && l.personId === py.personId);
    const sum = (f: (id: string) => boolean) => lines.filter((l) => f(l.id)).reduce((t, l) => t + l.amount, 0);
    const ni = sum((id) => id.includes(':ni-'));
    const loans = sum((id) => id.endsWith(':student-loan'));
    const cgt = sum((id) => id.endsWith(':capital-gains-tax'));
    const incomeTax = py.tax - ni - loans;
    const plans = [...new Set((py.studentLoans ?? []).filter((b) => b.repayment > NOTHING).map((b) => STUDENT_LOAN_PLAN_LABELS[b.plan]))];
    if (incomeTax > NOTHING) rows.push({ key: `income-tax:${py.personId}`, what: 'Income tax', from: 'Cash', to: 'HMRC', amount: incomeTax, why: `On ${who}’s income` });
    if (ni > NOTHING) rows.push({ key: `ni:${py.personId}`, what: 'National Insurance', from: 'Cash', to: 'HMRC', amount: ni, why: `On ${who}’s earnings` });
    if (loans > NOTHING) rows.push({ key: `student-loan:${py.personId}`, what: 'Student loan repayments', from: 'Cash', to: 'Student Loans Company', amount: loans, why: `${who}’s ${plans.join(' and ') || 'student loan'}, by income` });
    if (cgt > NOTHING) rows.push({ key: `cgt:${py.personId}`, what: 'Capital gains tax', from: 'Cash', to: 'HMRC', amount: cgt, why: `On ${who}’s gains this year` });
    if ((py.lisaWithdrawalCharge ?? 0) > NOTHING) rows.push({ key: `lisa:${py.personId}`, what: 'Lifetime ISA charge', from: 'Cash', to: 'HMRC', amount: py.lisaWithdrawalCharge!, why: `On ${who}’s Lifetime ISA withdrawal` });
  }
  return rows;
}

/**
 * What's left after the year's outflows: net income and money received, less what stays in cash accounts, contributions,
 * outgoings, CGT and the Lifetime ISA charges. It equals the surplus saved, less what was drawn and what wasn't funded.
 */
export function yearLeft(year: ProjectionYear): number {
  const h = year.household;
  const cash = yearCash(year);
  return cash.net + cash.inflows - cash.kept - cash.paidIn - h.outgoings - h.capitalGainsTax
    - (cash.lisaPaid + cash.lisaCharge + cash.subscribed + cash.accountsPaid + cash.topUps);
}

/** The board's "Debt and commitments": what's owed, the next one-off spending, and the premiums; `real` for today's money. */
export function debtAndCommitments(
  year: ProjectionYear, years: readonly ProjectionYear[], people: readonly Named[], properties: Places, real = false,
): { debt: { lead: string; rest: string }; commitments: string; premiums: string } {
  const money = (v: number, y: ProjectionYear = year) => formatPounds(real ? v / y.cpiIndex : v);
  const name = (id: string) => people.find((p) => p.id === id)?.firstName ?? 'Someone';
  const title = (l: ProjectionYear['liabilities'][number]) => liabilityTitle({ category: l.category ?? 'other', name: l.name ?? 'A debt', securedOnAssetId: l.securedOnAssetId ?? null }, properties);

  const owed = year.liabilities.filter((l) => l.closing > NOTHING);
  const cleared = year.liabilities.filter((l) => l.opening > NOTHING && l.closing <= NOTHING);
  const loans = year.people.flatMap((py) => (py.studentLoans ?? []).filter((b) => b.closing > NOTHING).map((b) => ({ who: name(py.personId), b })));
  const parts = [
    ...owed.map((l) => `${title(l)} ${money(l.closing)}`),
    ...loans.map(({ who, b }) => `${who}’s ${STUDENT_LOAN_PLAN_LABELS[b.plan]} student loan ${money(b.closing)}`),
  ];
  const total = owed.reduce((t, l) => t + l.closing, 0) + loans.reduce((t, x) => t + x.b.closing, 0);
  const debt = {
    lead: parts.length === 0 ? 'No debt.' : `${money(total)} owed at the end of the year.`,
    rest: [parts.length > 0 ? `${parts.join(', ')}.` : '', ...cleared.map((l) => `${title(l)} is paid off this year.`)].filter(Boolean).join(' '),
  };

  // one-off spending in later years, soonest first
  const later = years
    .filter((y) => y.year > year.year)
    .flatMap((y) => (y.household.spendingItems ?? []).filter((it) => it.kind === 'one_off' && it.amount > NOTHING).map((it) => ({ y, it })))
    .slice(0, 2);
  const commitments = later.length === 0 ? 'None planned.' : `${later.map(({ y, it }) => `${it.description} in ${taxYearLabel(y.year)} (${money(it.amount, y)})`).join(', ')}.`;

  const now = (year.protection ?? []).filter((p) => p.premium > NOTHING);
  const lastPaid = new Map<string, { title: string; year: number }>();
  for (const y of years.filter((x) => x.year < year.year)) for (const p of y.protection ?? []) if (p.premium > NOTHING) lastPaid.set(p.policyId, { title: p.title, year: y.year });
  const ended = [...lastPaid].filter(([id]) => !now.some((p) => p.policyId === id)).map(([, v]) => `${v.title}: last paid ${taxYearLabel(v.year)}`);
  const premiums = [
    now.length === 0 ? 'none this year.' : `${money(now.reduce((t, p) => t + p.premium, 0))} this year: ${now.map((p) => p.title).join(', ')}.`,
    ended.length > 0 ? `${ended.join('; ')}.` : '',
  ].filter(Boolean).join(' ');
  return { debt, commitments, premiums };
}
