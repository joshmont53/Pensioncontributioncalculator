// A business, car, art and collectables, or something else in the projection (FAT-107; rulings 13 December 2026).
//
// Held at today's value unless its value is projected: then it grows each year on its value at 6 April at its own rate
// (negative for things that lose value) or, for a business with no rate of its own, the business growth setting. It is
// never drawn on to fund a shortfall (not liquid); a sale in a scenario sells all of it on 6 April of the sale year, at
// the price entered or its value then, less sale costs, and the rest goes to the owners' cash reserves by their shares.
//
// Capital gains tax on the sale: a car is exempt (TCGA 1992 s263), as is art or another asset marked as a wasting asset
// (s45). Art is a chattel (s262): no gain if it sells for the chattels exemption (cgt.chattelsExemption) or less, and
// above that the gain is no more than 5/3 of the excess; a loss on a sale below the exemption is worked out as if it
// sold for the exemption. Otherwise the gain is the net proceeds less the base cost, or isn't worked out with no base
// cost. Business Asset Disposal Relief isn't modelled yet. On a death each share passes on, rebased to its value then
// (s62), as a property's does.

import type { RateLookup } from '../escalation.js';
import type { AssetSaleParams } from '../schemas/scenarioEvents.js';
import type { OtherAsset, OtherAssetKind } from '../schemas/otherAssets.js';

export type OtherAssetFacts = Pick<OtherAsset, 'id' | 'kind' | 'name' | 'value' | 'valueAsAt' | 'growthRate' | 'projectValue' | 'baseCost' | 'isWasting' | 'businessRelief' | 'owners'>;

/** The marginal relief on a chattel sold for more than the exemption: the gain is at most 5/3 of the excess (TCGA 1992 s262(2)). */
const CHATTELS_MARGINAL_FRACTION = 5 / 3; // not-config(not a tax figure): the statutory marginal relief formula, TCGA 1992 s262(2) (a fraction, not a rate or amount)

/** Where this year's growth rate comes from. */
export type OtherGrowthSource = 'own' | 'setting' | 'held';

/** The growth rate for a year: none if it's held at value; else its own rate, or the business growth setting for a business. */
export function otherAssetGrowth(f: Pick<OtherAssetFacts, 'kind' | 'growthRate' | 'projectValue'>, year: number, rates: RateLookup): { rate: number; source: OtherGrowthSource } {
  if (!f.projectValue) return { rate: 0, source: 'held' };
  if (f.growthRate != null) return { rate: f.growthRate, source: 'own' };
  if (f.kind === 'business') return { rate: rates('economic.businessGrowth', year), source: 'setting' };
  return { rate: 0, source: 'held' }; // the form and the database require a rate here
}

/** Why a sale has no capital gains tax, if it hasn't. */
export type OtherSaleExemption = 'car' | 'wasting' | 'chattel';

export interface OtherAssetSaleResult {
  /** The price: entered, or its value on 6 April. */
  price: number;
  priceEntered: boolean;
  costsRate: number;
  saleCosts: number;
  /** What the owners receive. */
  netProceeds: number;
  /** The base cost; null if none was entered (and the sale isn't exempt). */
  cost: number | null;
  /** Exempt from CGT, and why; null if not. */
  exempt: OtherSaleExemption | null;
  /** The gain before the chattels marginal relief (negative: a loss); null if exempt or the cost isn't known. */
  gainBeforeRelief: number | null;
  /** The chattels marginal relief (≥ 0), or a loss restricted to a sale at the exemption. */
  relief: number;
  /** The chargeable gain or allowable loss; null if the cost isn't known. 0 if exempt. */
  gain: number | null;
}

/** Sell all of it at the start of the year (FAT-107). */
export function otherAssetSale(i: {
  kind: OtherAssetKind; isWasting: boolean; value: number; cost: number | null; params: AssetSaleParams; chattelsExemption: number;
}): OtherAssetSaleResult {
  const price = i.params.price ?? i.value;
  const costsRate = i.params.saleCostsRate ?? 0;
  const saleCosts = price * costsRate;
  const netProceeds = price - saleCosts;
  const base = { price, priceEntered: i.params.price != null, costsRate, saleCosts, netProceeds };
  const exempt: OtherSaleExemption | null = i.kind === 'car' ? 'car' : i.isWasting ? 'wasting' : null;
  if (exempt) return { ...base, cost: i.cost, exempt, gainBeforeRelief: null, relief: 0, gain: 0 };
  if (i.cost == null) return { ...base, cost: null, exempt: null, gainBeforeRelief: null, relief: 0, gain: null };
  const raw = netProceeds - i.cost;
  if (i.kind !== 'art') return { ...base, cost: i.cost, exempt: null, gainBeforeRelief: raw, relief: 0, gain: raw };
  // chattels (s262): exempt at or below the exemption, except that a loss is worked out as if it sold for the exemption
  const ex = i.chattelsExemption;
  if (price <= ex) {
    if (raw >= 0) return { ...base, cost: i.cost, exempt: 'chattel', gainBeforeRelief: raw, relief: raw, gain: 0 };
    const loss = Math.min(0, ex - saleCosts - i.cost);
    return { ...base, cost: i.cost, exempt: null, gainBeforeRelief: raw, relief: loss - raw, gain: loss };
  }
  if (raw <= 0) return { ...base, cost: i.cost, exempt: null, gainBeforeRelief: raw, relief: 0, gain: raw };
  const cap = CHATTELS_MARGINAL_FRACTION * (price - ex);
  const gain = Math.min(raw, cap);
  return { ...base, cost: i.cost, exempt: null, gainBeforeRelief: raw, relief: raw - gain, gain };
}
