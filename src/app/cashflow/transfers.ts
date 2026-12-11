// Transfers between plans (FAT-173 pensions, FAT-174 investments and cash ISAs), for the Pensions and Assets sections.
// No components here, so Vite can hot-reload.

import {
  eventParams, isTransfer, isVentureWrapper, taxYearLabel, transferKind, transferOwnersOk,
  type CashAccount, type Investment, type InvestmentTransferKind, type ScenarioEvent, type TransferParams, type TransferPlanWrapper,
} from '@calc/core/cashflow';
import { formatMoney } from '../format';

const pct = (r: number) => `${Number((r * 100).toFixed(2))}%`; // not-config: as a percentage, to 2 decimal places

/** A scenario's transfers out of a plan, in the order they were added. */
export function transfersFor(events: readonly ScenarioEvent[], scenarioId: string, planId: string): ScenarioEvent[] {
  return events.filter((e) => e.scenarioId === scenarioId && e.assetId === planId && isTransfer(e.eventType));
}

/** A plan a transfer summary can name: a pension (provider) or an investment or account (name), with its wrapper if it has one. */
export type SummaryPlan = { id: string; wrapper?: TransferPlanWrapper } & ({ provider: string } | { name: string });

const cost = (c: TransferParams['exitCharge']) => (c == null ? '' : c.basis === 'rate' ? pct(c.value) : formatMoney(c.value));
const nameOf = (p: SummaryPlan) => ('provider' in p ? p.provider : p.name);

/**
 * One line for a transfer: "Transfer everything to New SIPP in 2027/28 · exit charge 2% · adviser fee £1,500 from cash ·
 * 3 months out of the market · contributions follow"; "Bed and ISA £20,000 to Vanguard ISA in 2026/27"; a GIA to GIA
 * move adds "· in specie" or "· in cash".
 */
export function transferSummary(e: Pick<ScenarioEvent, 'eventType' | 'params' | 'triggerValue' | 'targetAssetId' | 'assetId'>, plans: readonly SummaryPlan[]): string {
  const p = eventParams(e);
  if (!p.ok || p.eventType !== 'transfer') return `Transfer: can’t be read (${p.ok ? 'not a transfer' : p.reason})`;
  const x = p.params;
  const src = plans.find((d) => d.id === e.assetId);
  const tgt = plans.find((d) => d.id === e.targetAssetId);
  const to = tgt ? nameOf(tgt) : 'a plan no longer in the case';
  const kind = src?.wrapper && tgt?.wrapper ? transferKind(src.wrapper, tgt.wrapper, x.method) : null;
  const all = x.amount === 'all';
  const pension = !src?.wrapper;
  return [
    `${kind === 'bed_and_isa' ? 'Bed and ISA' : 'Transfer'} ${all ? (kind === 'bed_and_isa' ? 'the rest of the ISA allowance' : 'everything') : formatMoney(x.amount as number)} to ${to} in ${taxYearLabel(e.triggerValue ?? 0)}`,
    kind === 'gia_in_specie' ? 'in specie' : kind === 'gia_cash' ? 'in cash' : null,
    pension && x.blockTransfer ? 'block transfer' : null,
    x.exitCharge ? `exit charge ${cost(x.exitCharge)}` : null,
    x.adviserFee ? `adviser fee ${cost(x.adviserFee)}${x.feeFrom === 'cash' ? ' from cash' : ''}` : null,
    x.monthsOutOfMarket > 0 ? `${x.monthsOutOfMarket} month${x.monthsOutOfMarket === 1 ? '' : 's'} out of the market` : null,
    pension && all && x.redirectContributions ? 'contributions follow' : null,
  ].filter(Boolean).join(' · ');
}

/** Where a transfer can go: a plan, how it's shown, and (for investments) the kind of move. */
export interface TransferTarget {
  id: string;
  label: string;
  newInScenario: boolean;
  kind?: InvestmentTransferKind;
}

/** An investment's or cash account's wrapper, as a transfer sees it. */
export function planWrapper(p: Investment | CashAccount): TransferPlanWrapper {
  return 'wrapper' in p ? p.wrapper : p.isCashIsa ? 'cash_isa' : 'cash';
}

/**
 * The investments and cash ISAs a plan can be transferred into (FAT-174): the moves `transferKind` allows (a GIA to a
 * GIA in specie by default), with owners `transferOwnersOk` allows. None for a VCT, EIS or SEIS holding.
 */
export function investmentTransferTargets(
  source: Investment | CashAccount, investments: readonly Investment[], cashAccounts: readonly CashAccount[], scenarioName: string,
): TransferTarget[] {
  const from = planWrapper(source);
  if (from !== 'cash' && from !== 'cash_isa' && isVentureWrapper(from)) return [];
  return [...investments, ...cashAccounts].flatMap((t): TransferTarget[] => {
    if (t.id === source.id) return [];
    const kind = transferKind(from, planWrapper(t), null);
    if (!kind || !transferOwnersOk(kind, source.owners, t.owners)) return [];
    return [{ id: t.id, label: t.scenarioId ? `${t.name} (new in ${scenarioName})` : t.name, newInScenario: t.scenarioId != null, kind }];
  });
}
