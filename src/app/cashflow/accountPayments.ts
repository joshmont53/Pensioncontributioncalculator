// Payments into ISAs, general and cash accounts, and bond top-ups (FAT-103), as the Contributions page lists them (the
// FactContributions board's rows). No components here, so Vite can hot-reload.

import {
  eventParams, isAccountPayment, isBondTopUp, taxYearLabel,
  type AccountPaymentParams, type BondTopUpParams, type Bond, type CashAccount, type Investment, type ScenarioEvent,
} from '@calc/core/cashflow';
import { formatMoney } from '../format';

const pct = (r: number) => `${Number((r * 100).toFixed(2))}%`;

export const PAYMENT_FREQUENCY_TEXT: Record<AccountPaymentParams['frequency'], string> = { annual: 'Each year', monthly: 'Monthly', one_off: 'One-off' };
export const INCREASE_TEXT: Record<AccountPaymentParams['increase'], string> = { none: 'None', cpi: 'CPI', earnings: 'Earnings', fixed: 'Fixed rate' };

/** An account a payment can go into: an ISA, a general investment account or a cash account (a cash ISA included). */
export interface PayableAccount {
  id: string;
  name: string;
  owners: { personId: string; share: number }[];
  kind: 'isa' | 'gia' | 'cash_isa' | 'cash';
  /** The scenario that created it, or null for the case's own. */
  scenarioId: string | null;
}

export function payableAccounts(investments: readonly Investment[], cashAccounts: readonly CashAccount[]): PayableAccount[] {
  return [
    ...investments.filter((i) => i.wrapper === 'isa' || i.wrapper === 'gia')
      .map((i): PayableAccount => ({ id: i.id, name: i.name, owners: i.owners, kind: i.wrapper as 'isa' | 'gia', scenarioId: i.scenarioId ?? null })),
    ...cashAccounts.map((c): PayableAccount => ({ id: c.id, name: c.name, owners: c.owners, kind: c.isCashIsa ? 'cash_isa' : 'cash', scenarioId: c.scenarioId ?? null })),
  ];
}

const years = (first: number, last: number | null) => (last == null ? null : last === first ? taxYearLabel(first) : `${taxYearLabel(first)} to ${taxYearLabel(last)}`);

/** A payment's row text: "Each year · 2026/27 to 2040/41 · rises with CPI · from cash"; "Monthly · £200 · only from surplus income · no end". */
export function accountPaymentSummary(e: Pick<ScenarioEvent, 'eventType' | 'params' | 'triggerValue'>): string {
  const p = eventParams(e);
  if (!p.ok || p.eventType !== 'account_payment' || e.triggerValue == null) return 'Payment: can’t be read';
  const x = p.params;
  const last = x.frequency === 'one_off' ? e.triggerValue : x.endTaxYear;
  const rises = x.frequency === 'one_off' || x.increase === 'none' ? null
    : x.increase === 'fixed' ? `rises ${pct(x.increaseRate ?? 0)} a year` : `rises with ${x.increase === 'cpi' ? 'CPI' : 'earnings'}`;
  return [
    PAYMENT_FREQUENCY_TEXT[x.frequency],
    x.frequency === 'monthly' ? formatMoney(x.amount) : null,
    years(e.triggerValue, last),
    rises,
    x.paidFrom === 'cash' ? 'from cash' : 'only from surplus income',
    last == null ? 'no end' : null,
  ].filter(Boolean).join(' · ');
}

/** A top-up's row text: "One-off · 2027/28 · 20 segments". */
export function bondTopUpSummary(e: Pick<ScenarioEvent, 'eventType' | 'params' | 'triggerValue'>): string {
  const p = eventParams(e);
  if (!p.ok || p.eventType !== 'bond_top_up' || e.triggerValue == null) return 'Top-up: can’t be read';
  const x = p.params;
  const last = x.frequency === 'one_off' ? e.triggerValue : x.endTaxYear;
  return [x.frequency === 'one_off' ? 'One-off' : 'Each year', years(e.triggerValue, last), `${x.segments} segment${x.segments === 1 ? '' : 's'}`, last == null ? 'no end' : null]
    .filter(Boolean).join(' · ');
}

/** The first year's amount, and whether it recurs: for the row's value and the group's total a year. */
export function paymentYearly(e: Pick<ScenarioEvent, 'eventType' | 'params'>): { amount: number | null; recurring: boolean } {
  const p = eventParams(e);
  if (!p.ok) return { amount: null, recurring: false };
  if (p.eventType === 'account_payment') {
    const x: AccountPaymentParams = p.params;
    return { amount: x.frequency === 'monthly' ? x.amount * 12 : x.amount, recurring: x.frequency !== 'one_off' }; // not-config: months in a year
  }
  if (p.eventType === 'bond_top_up') {
    const x: BondTopUpParams = p.params;
    return { amount: x.premium, recurring: x.frequency === 'annual' };
  }
  return { amount: null, recurring: false };
}

/** A bond a top-up can go into, with its owners. */
export const bondName = (bonds: readonly Bond[], id: string | null | undefined) => bonds.find((b) => b.id === id)?.name ?? 'a bond';

/** What's paid into a plan in a scenario, for its "Paying in" card: "£10,000 a year · Each year · 2026/27 to 2040/41 · from cash". */
export function paymentsIntoText(events: readonly ScenarioEvent[], scenarioId: string, planId: string): { key: string; id: string; text: string }[] {
  return events.filter((e) => e.scenarioId === scenarioId && e.targetAssetId === planId && (isAccountPayment(e.eventType) || isBondTopUp(e.eventType)))
    .map((e) => {
      const y = paymentYearly(e);
      const amount = y.amount == null ? '' : `${formatMoney(y.amount)}${y.recurring ? ' a year' : ' once'} · `;
      return { key: e.id, id: e.id, text: `${isBondTopUp(e.eventType) ? 'Top-up ' : ''}${amount}${isBondTopUp(e.eventType) ? bondTopUpSummary(e) : accountPaymentSummary(e)}` };
    });
}
