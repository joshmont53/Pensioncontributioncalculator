// Transfers between DC pensions (FAT-173), for the Pensions section. No components here, so Vite can hot-reload.

import { eventParams, isTransfer, taxYearLabel, type DcPension, type ScenarioEvent, type TransferParams } from '@calc/core/cashflow';
import { formatMoney } from '../format';

const pct = (r: number) => `${Number((r * 100).toFixed(2))}%`; // not-config: as a percentage, to 2 decimal places

/** A scenario's transfers out of a pot, in the order they were added. */
export function transfersFor(events: readonly ScenarioEvent[], scenarioId: string, dcPensionId: string): ScenarioEvent[] {
  return events.filter((e) => e.scenarioId === scenarioId && e.assetId === dcPensionId && isTransfer(e.eventType));
}

const cost = (c: TransferParams['exitCharge']) => (c == null ? '' : c.basis === 'rate' ? pct(c.value) : formatMoney(c.value));

/**
 * One line for a transfer: "Transfer everything to New SIPP in 2027/28 · exit charge 2% · adviser fee £1,500 from cash ·
 * 3 months out of the market · contributions follow".
 */
export function transferSummary(e: Pick<ScenarioEvent, 'eventType' | 'params' | 'triggerValue' | 'targetAssetId'>, pots: readonly Pick<DcPension, 'id' | 'provider'>[]): string {
  const p = eventParams(e);
  if (!p.ok || p.eventType !== 'transfer') return `Transfer: can’t be read (${p.ok ? 'not a transfer' : p.reason})`;
  const x = p.params;
  const to = pots.find((d) => d.id === e.targetAssetId)?.provider ?? 'a plan no longer in the case';
  const all = x.amount === 'all';
  return [
    `Transfer ${all ? 'everything' : formatMoney(x.amount as number)} to ${to} in ${taxYearLabel(e.triggerValue ?? 0)}`,
    x.blockTransfer ? 'block transfer' : null,
    x.exitCharge ? `exit charge ${cost(x.exitCharge)}` : null,
    x.adviserFee ? `adviser fee ${cost(x.adviserFee)}${x.feeFrom === 'cash' ? ' from cash' : ''}` : null,
    x.monthsOutOfMarket > 0 ? `${x.monthsOutOfMarket} month${x.monthsOutOfMarket === 1 ? '' : 's'} out of the market` : null,
    all && x.redirectContributions ? 'contributions follow' : null,
  ].filter(Boolean).join(' · ');
}
