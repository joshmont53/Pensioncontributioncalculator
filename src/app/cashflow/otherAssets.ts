// Business, car, art and other asset helpers (FAT-107). No components here, so Vite can hot-reload.

import { eventParams, isAssetSale, OTHER_ASSET_KIND_LABELS, taxYearLabel, type OtherAsset, type ScenarioEvent } from '@calc/core/cashflow';
import { formatMoney } from '../format';

const pct = (r: number) => `${Number((r * 100).toFixed(2))}%`; // not-config: as a percentage, to 2 decimal places

/** The Assets list's short line: "Car · held at value", "Business · 4% a year · business relief". */
export function otherAssetSub(a: Pick<OtherAsset, 'kind' | 'projectValue' | 'growthRate' | 'businessRelief' | 'isWasting' | 'baseCost'>): string {
  const growth = !a.projectValue ? 'held at value' : a.growthRate == null ? 'business growth setting' : `${pct(a.growthRate)} a year`;
  return [
    OTHER_ASSET_KIND_LABELS[a.kind],
    growth,
    a.businessRelief ? 'business relief' : '',
    a.isWasting ? 'wasting asset' : '',
    a.baseCost != null ? `base cost ${formatMoney(a.baseCost)}` : '',
  ].filter(Boolean).join(' · ');
}

/** A scenario's sale of an asset, if any (at most one). */
export function assetSaleFor(events: readonly ScenarioEvent[], scenarioId: string, assetId: string): ScenarioEvent | null {
  return events.find((e) => e.scenarioId === scenarioId && e.assetId === assetId && isAssetSale(e.eventType)) ?? null;
}

/** One line for a sale: "Sell in 2030/31 at its value then" or "Sell in 2030/31 for £40,000, with 5% sale costs". */
export function assetSaleSummary(e: Pick<ScenarioEvent, 'eventType' | 'params' | 'triggerValue'>): string {
  const p = eventParams(e);
  if (!p.ok) return `Sale: can’t be read (${p.reason})`;
  if (p.eventType !== 'asset_sale' || e.triggerValue == null) return 'Not a sale';
  const x = p.params;
  return `Sell in ${taxYearLabel(e.triggerValue)} ${x.price == null ? 'at its value then' : `for ${formatMoney(x.price)}`}`
    + `${x.saleCostsRate == null || x.saleCostsRate === 0 ? '' : `, with ${pct(x.saleCostsRate)} sale costs`}`;
}
