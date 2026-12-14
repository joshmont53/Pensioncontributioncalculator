// FAT-101: what the Liabilities page shows of a mortgage, loan or credit card (board FactLiabilities): its title, the
// line under it, its tags, and each scenario's changes.

import {
  LIABILITY_CATEGORY_LABELS, LIABILITY_CHANGE_LABELS, LIABILITY_PAID_FROM_LABELS, REPAYMENT_TYPE_LABELS, eventParams, firstMonthlyPayment,
  taxYearLabel, type Liability, type LiabilityChangeParams, type Person, type ProjectionYear, type ScenarioEvent,
} from '@calc/core/cashflow';
import { formatPounds } from '../format';

type Named = Pick<Person, 'id' | 'firstName'>;

/** "Ann", or "Joint" for more than one borrower. */
export function borrowersText(l: Pick<Liability, 'owners'>, people: readonly Named[]): string {
  if (l.owners.length !== 1) return 'Joint';
  return people.find((p) => p.id === l.owners[0].personId)?.firstName ?? 'Someone no longer in the household';
}

/** The year of an ISO date: "2036". */
const yearOf = (iso: string) => iso.slice(0, 4);

/** A rate as the board writes it: "3.9%". */
export const ratePct = (r: number) => `${Number((r * 100).toFixed(2))}%`;

/** The list title: "Mortgage on Family home"; a loan's own name. */
export function liabilityTitle(l: Pick<Liability, 'category' | 'name' | 'securedOnAssetId'>, properties: readonly { id: string; name: string }[]): string {
  if (l.category !== 'mortgage') return l.name;
  const on = properties.find((p) => p.id === l.securedOnAssetId);
  return on ? `Mortgage on ${on.name}` : l.name;
}

/** The line under it: "Joint · repayment · 3.9% fixed to 2028 · ends 2036"; "Ann · cleared monthly". */
export function liabilitySub(l: Liability, people: readonly Named[]): string {
  const who = borrowersText(l, people);
  if (l.category === 'mortgage') {
    return [
      who,
      l.repaymentType ? REPAYMENT_TYPE_LABELS[l.repaymentType].toLowerCase() : '',
      `${ratePct(l.interestRate)}${l.fixedUntil ? ` fixed to ${yearOf(l.fixedUntil)}` : ''}`,
      l.termEnd ? `ends ${yearOf(l.termEnd)}` : '',
    ].filter(Boolean).join(' · ');
  }
  if (l.clearedMonthly) return `${who} · cleared monthly`;
  return [who, LIABILITY_CATEGORY_LABELS[l.category].toLowerCase(), ratePct(l.interestRate), l.termEnd ? `ends ${yearOf(l.termEnd)}` : ''].filter(Boolean).join(' · ');
}

/** The tags: "£1,160 a month". */
export function liabilityTags(l: Liability, firstTaxYear: number, baseRate: number): string[] {
  const pay = firstMonthlyPayment(l, firstTaxYear, baseRate);
  return pay != null && pay > 0 ? [`${formatPounds(pay)} a month`] : [];
}

/** The page's groups, as the board: Mortgages, then Loans and credit. */
export function liabilityGroups(liabilities: readonly Liability[]): { name: string; items: Liability[] }[] {
  return [
    { name: 'Mortgages', items: liabilities.filter((l) => l.category === 'mortgage') },
    { name: 'Loans and credit', items: liabilities.filter((l) => l.category !== 'mortgage') },
  ].filter((g) => g.items.length > 0);
}

/** A scenario's change, read from its event. */
export interface LiabilityChangeFact { eventId: string; year: number; params: LiabilityChangeParams }

/** A scenario's changes to a liability, in tax-year order; ones whose params don't fit are left out. */
export function liabilityChanges(events: readonly ScenarioEvent[], scenarioId: string, liabilityId: string): LiabilityChangeFact[] {
  return events
    .filter((e) => e.scenarioId === scenarioId && e.eventType === 'liability_change' && e.liabilityId === liabilityId && e.triggerValue != null)
    .flatMap((e) => {
      const r = eventParams(e);
      return r.ok && r.eventType === 'liability_change' ? [{ eventId: e.id, year: e.triggerValue!, params: r.params }] : [];
    })
    .sort((a, b) => a.year - b.year);
}

/** "Pay off in 2030/31, from cash"; "Overpay £10,000 in 2027/28, from cash"; "Remortgage at 4.5% from 2028/29"; "Move with the home from 2035/36". */
export function liabilityChangeLine(c: LiabilityChangeFact): string {
  const p = c.params;
  const from = p.paidFrom ? `, from ${LIABILITY_PAID_FROM_LABELS[p.paidFrom].toLowerCase()}` : '';
  switch (p.change) {
    case 'pay_off': return `Pay off in ${taxYearLabel(c.year)}${from}`;
    case 'overpay': return `Overpay ${formatPounds(p.amount ?? 0)} in ${taxYearLabel(c.year)}${from}`;
    case 'remortgage': return `Remortgage at ${ratePct(p.rate ?? 0)} from ${taxYearLabel(c.year)}`;
    case 'move_with_home': return `${LIABILITY_CHANGE_LABELS.move_with_home} from ${taxYearLabel(c.year)}`;
  }
}

/**
 * A debt's repayments in a year, as a read-only "Auto" outgoing (FAT-102): made from the liability, never entered as
 * spending, so editing the liability changes it. The Spending page totals them as "Debt repayment"; the Outflow tab
 * lists them (FAT-105).
 */
export interface AutoOutgoing {
  key: string;
  liabilityId: string;
  /** "Mortgage on 12 Elm Road", a loan's name. */
  description: string;
  /** Who pays: a client's first name, or "Joint". */
  who: string;
  category: 'Debt repayment';
  type: 'Auto';
  /** The year's monthly payments, overpayments, lump sums, final payment and any early repayment charge. */
  amount: number;
}

/** The year's debt repayments as Auto outgoings, largest first. */
export function repaymentOutgoings(
  year: Pick<ProjectionYear, 'year' | 'liabilities'>, people: readonly Named[], properties: readonly { id: string; name: string }[],
): AutoOutgoing[] {
  return year.liabilities
    .filter((l) => l.detail && l.category)
    .map((l) => ({
      key: `${year.year}:${l.liabilityId}`, liabilityId: l.liabilityId, type: 'Auto' as const, category: 'Debt repayment' as const,
      description: liabilityTitle({ category: l.category!, name: l.name ?? 'A debt', securedOnAssetId: l.securedOnAssetId ?? null }, properties),
      who: (l.payers ?? []).length === 1 ? people.find((p) => p.id === l.payers![0].personId)?.firstName ?? 'Someone no longer in the household' : 'Joint',
      amount: l.repayments + l.detail!.earlyRepaymentCharge,
    }))
    .filter((o) => o.amount > 0)
    .sort((a, b) => b.amount - a.amount);
}
