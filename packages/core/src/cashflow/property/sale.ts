// Property sales and private residence relief (FAT-90), agreed with the adviser on 2026-12-09.
//
// A sale is of the whole property, at the start of its tax year (6 April), as investment sales are:
//   price      the projected value on 6 April, or a price entered for that year;
//   costs      a share of the price (the sale's own, else the property sale costs setting): estate agent, legal and
//              other incidental costs of disposal, taken off the proceeds (TCGA 1992 s38(1)(c));
//   base cost  purchase price + purchase costs + capital improvements (s38(1)(a), (b)); a share passing on a death is
//              rebased to its value then (s62). Unknown without a purchase price: no gain is worked out.
//   gain       net proceeds less the base cost, less private residence relief, split by the owners' shares.
//
// Private residence relief (TCGA 1992 ss222–223, HMRC HS283):
//   - a main residence with no periods entered is taken as the main home throughout: all of the gain is relieved;
//   - otherwise the relieved share is (days lived in as the main home + the final period) ÷ days owned, from the
//     purchase date to the disposal date. The final period (9 months from 6 April 2020, the setting
//     cgt.prrFinalPeriodMonths) counts only if the home was ever the main residence; days are counted once.
//   - the same share restricts a loss (a loss is allowable only as far as a gain would be chargeable, s16(2)).
// Not modelled: the periods HMRC treats as lived in (s223(3): working abroad, up to 4 years working elsewhere in
// the UK, 3 years for any reason) unless the adviser enters them as periods; lettings relief (shared occupancy only
// since 6 April 2020); nominating between two homes; relief for an inherited share's own period of ownership.

import type { RateLookup } from '../escalation.js';
import type { PropertyUse, ResidencePeriod } from '../schemas/properties.js';
import type { PropertySaleParams } from '../schemas/scenarioEvents.js';

/** A scenario's sale of a property (a property_sale event). */
export interface PropertySaleFacts {
  id: string;
  propertyId: string;
  /** The tax year of the sale (2026 = 2026/27). */
  year: number;
  params: PropertySaleParams;
}

/** The sale costs rate for a year: the sale's own, or the property sale costs setting. */
export function saleCostsRate(params: Pick<PropertySaleParams, 'saleCostsRate'>, year: number, rates: RateLookup): number {
  return params.saleCostsRate ?? rates('economic.propertySaleCosts', year);
}

/** The disposal date of a sale in a tax year: 6 April, the start of the year. */
export const disposalDate = (year: number) => `${year}-04-06`;

const DAY_MS = 86_400_000; // not-config: milliseconds in a day
const ms = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

/** The date `months` months before an ISO date (the same day of the month, or the month's last day). */
function monthsBefore(iso: string, months: number): number {
  const d = new Date(ms(iso));
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - Math.floor(months));
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.getTime();
}

type Span = [number, number];
/** Total days covered by spans, overlaps counted once. */
function days(spans: Span[]): number {
  const sorted = spans.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  let total = 0;
  let end = -Infinity;
  for (const [a, b] of sorted) {
    const from = Math.max(a, end);
    if (b > from) total += b - from;
    end = Math.max(end, b);
  }
  return Math.round(total / DAY_MS);
}

export interface PrrResult {
  /** How the relief was worked out. */
  basis: 'main_residence' | 'periods' | 'none';
  /** The share of the gain relieved, 0 to 1. */
  fraction: number;
  /** Days from the purchase date to the disposal date (periods only). */
  ownedDays: number;
  /** Days lived in as the main home, within the ownership. */
  occupiedDays: number;
  /** Days of the final period not already lived in. */
  finalPeriodDays: number;
}

/** The share of a gain private residence relief takes away. */
export function privateResidenceRelief(input: {
  use: PropertyUse;
  purchaseDate: string | null;
  periods: readonly ResidencePeriod[];
  disposalDate: string;
  finalPeriodMonths: number;
}): PrrResult {
  const { use, purchaseDate, periods, finalPeriodMonths } = input;
  if (periods.length === 0) {
    return use === 'main_residence'
      ? { basis: 'main_residence', fraction: 1, ownedDays: 0, occupiedDays: 0, finalPeriodDays: 0 }
      : { basis: 'none', fraction: 0, ownedDays: 0, occupiedDays: 0, finalPeriodDays: 0 };
  }
  const end = ms(input.disposalDate);
  // without a purchase date (which the form asks for), ownership starts with the first period
  const start = purchaseDate ? ms(purchaseDate) : Math.min(...periods.map((p) => ms(p.fromDate)));
  const ownedDays = days([[start, end]]);
  const lived: Span[] = periods.map((p) => [Math.max(start, ms(p.fromDate)), Math.min(end, p.toDate ? ms(p.toDate) : end)]);
  const occupiedDays = days(lived);
  if (occupiedDays === 0 || ownedDays === 0) return { basis: 'periods', fraction: 0, ownedDays, occupiedDays, finalPeriodDays: 0 };
  const final: Span = [Math.max(start, monthsBefore(input.disposalDate, finalPeriodMonths)), end];
  const reliefDays = days([...lived, final]);
  return { basis: 'periods', fraction: Math.min(1, reliefDays / ownedDays), ownedDays, occupiedDays, finalPeriodDays: reliefDays - occupiedDays };
}

/** The base cost: purchase price + purchase costs + capital improvements; null without a purchase price. */
export function propertyBaseCost(f: { purchasePrice: number | null; purchaseCosts: number | null; capitalImprovements: number | null }): number | null {
  return f.purchasePrice == null ? null : f.purchasePrice + (f.purchaseCosts ?? 0) + (f.capitalImprovements ?? 0);
}

export interface PropertySaleResult {
  /** The projected value on 6 April. */
  value: number;
  price: number;
  /** True if the sale's own price was used. */
  priceEntered: boolean;
  costsRate: number;
  saleCosts: number;
  /** Price less sale costs: what goes to the owners. */
  netProceeds: number;
  /** The base cost; null if not known. */
  cost: number | null;
  /** Net proceeds less cost (negative: a loss); null without a cost. */
  gainBeforeRelief: number | null;
  prr: PrrResult;
  /** The part of the gain (or loss) private residence relief takes away. */
  relief: number;
  /** What's left for capital gains tax (negative: an allowable loss); null without a cost. */
  gain: number | null;
}

/** A property sale: price, costs, proceeds, and the gain after private residence relief. */
export function propertySale(input: { value: number; params: PropertySaleParams; year: number; cost: number | null; prr: PrrResult; rates: RateLookup }): PropertySaleResult {
  const price = input.params.price ?? input.value;
  const costsRate = saleCostsRate(input.params, input.year, input.rates);
  const saleCosts = price * costsRate;
  const netProceeds = price - saleCosts;
  const gainBeforeRelief = input.cost == null ? null : netProceeds - input.cost;
  const relief = gainBeforeRelief == null ? 0 : gainBeforeRelief * input.prr.fraction;
  return {
    value: input.value, price, priceEntered: input.params.price != null, costsRate, saleCosts, netProceeds, cost: input.cost,
    gainBeforeRelief, prr: input.prr, relief, gain: gainBeforeRelief == null ? null : gainBeforeRelief - relief,
  };
}
