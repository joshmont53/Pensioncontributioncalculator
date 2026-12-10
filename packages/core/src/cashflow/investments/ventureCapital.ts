// VCT, EIS and SEIS (FAT-98): subscription lots, the income tax relief on them, and what a sale does to them.
// Pure; every figure comes from the resolved settings. Design: docs/superpowers/specs/2026-12-10-venture-capital-design.md.
//
//   Lots        each subscription is a lot with its own date (its holding clock), cost and relief. Existing lots
//               are case facts (subscription_lots); new ones come from investment_subscription choices, one a
//               year, dated 6 April, so a lot is never sold in its own year (the year's sales come first).
//   Relief      ventureCapital.<scheme>Rate × the subscription, on up to ventureCapital.<scheme>Limit a year (new
//               lots, in date order), claimed in the subscription year or, for EIS and SEIS carried back, the
//               year before. A tax reduction (ITA 2007 s26, Step 6): never more than the tax due, VCT first, then
//               EIS, then SEIS, oldest first; relief the tax can't absorb is lost.
//   Sales       the holding's value is spread over its lots by the cost still held, and a sale takes the oldest
//               first. A lot sold inside ventureCapital.<scheme>HoldingYears loses relief: the rate × what that
//               part raised, never more than the relief on it (ITA 2007 ss209, 266). A VCT's gains and losses are
//               never chargeable (TCGA 1992 s151A). An EIS or SEIS gain is exempt on a lot held its whole period
//               with relief kept (TCGA 1992 ss150A, 150E), otherwise chargeable; a loss is allowable on the cost
//               less the relief kept.
//   Death       passing on isn't a disposal, so no relief is withdrawn; whoever inherits takes the lots at their
//               value then, with no relief and no clock (no exemption for EIS or SEIS).
//
// Not modelled (FAT-170): EIS and SEIS loss relief against income, EIS deferral relief, SEIS reinvestment relief,
// the knowledge-intensive EIS limit, and relief withdrawn for reasons other than a sale.

import { escalationFactor, type RateLookup } from '../escalation.js';
import { formatMoney as money } from '../money.js';
import type { VentureWrapper } from '../schemas/investments.js';
import type { InvestmentSubscriptionParams } from '../schemas/scenarioEvents.js';
import { settingNumber } from '../tax/settings.js';
import { taxYearLabel } from '../taxYear.js';

export type VentureScheme = VentureWrapper;
/** The order relief is given in when the tax can't cover it all. */
export const VENTURE_SCHEMES: readonly VentureScheme[] = ['vct', 'eis', 'seis'];
const SCHEME_NAMES: Record<VentureScheme, string> = { vct: 'VCT', eis: 'EIS', seis: 'SEIS' };
const PENNY = 0.005; // not-config: half a penny, a rounding tolerance

export interface VentureSettings {
  /** ventureCapital.<scheme>Rate */
  rate: Record<VentureScheme, number>;
  /** ventureCapital.<scheme>Limit: the most relieved in a tax year. */
  limit: Record<VentureScheme, number>;
  /** ventureCapital.<scheme>HoldingYears: sold sooner, relief is withdrawn. */
  holdingYears: Record<VentureScheme, number>;
}

export function ventureSettings(cfg: Parameters<typeof settingNumber>[0]): VentureSettings {
  const n = (k: Parameters<typeof settingNumber>[1]) => settingNumber(cfg, k);
  return {
    rate: { vct: n('ventureCapital.vctRate'), eis: n('ventureCapital.eisRate'), seis: n('ventureCapital.seisRate') },
    limit: { vct: n('ventureCapital.vctLimit'), eis: n('ventureCapital.eisLimit'), seis: n('ventureCapital.seisLimit') },
    holdingYears: { vct: n('ventureCapital.vctHoldingYears'), eis: n('ventureCapital.eisHoldingYears'), seis: n('ventureCapital.seisHoldingYears') },
  };
}

/** A subscription: an existing one (a lot on the holding) or a new one in the projection. */
export interface VentureLot {
  id: string;
  /** The holding's investment id. */
  assetId: string;
  personId: string;
  scheme: VentureScheme;
  /** The subscription date: its holding clock starts then. */
  date: string;
  /** What was subscribed. */
  cost: number;
  /** The part still held (1 to 0): sales take from it. */
  held: number;
  /** The relief rate; null for none. */
  rate: number | null;
  /** The tax year the relief is claimed in; null for none. */
  claimYear: number | null;
  /** The relief to claim: rate × cost for a new lot (before the limit), or what an existing lot records. */
  reliefDue: number;
  /** The relief actually given on the whole lot: null until it's claimed in a projected year. */
  reliefGiven: number | null;
  /** Made in the projection (a scenario choice), so the yearly limit is checked. */
  newInProjection: boolean;
  /**
   * The holding's value with no subscriptions recorded (FAT-98): it takes its share of the value by `cost` (the value
   * then), but its cost for capital gains tax isn't known, so it's taken as nil.
   */
  costUnknown?: boolean;
}

/** A scenario's new subscriptions into a holding (an investment_subscription event). */
export interface InvestmentSubscriptionFacts {
  id: string;
  investmentId: string;
  /** The tax year of the first subscription (2026 = 2026/27). */
  firstYear: number;
  sortOrder: number;
  params: InvestmentSubscriptionParams;
}

/**
 * The lots a new subscription makes: one a year from its first year to its last (once, with no last year), dated
 * 6 April, rising as chosen, at that year's rate. An EIS or SEIS lot carried back is claimed the year before, when
 * that year is projected; otherwise in its own year, with a warning.
 */
export function newSubscriptionLots(
  sub: InvestmentSubscriptionFacts, scheme: VentureScheme, personId: string, firstProjectedYear: number, rates: RateLookup,
  settingsFor: (year: number) => VentureSettings,
): { lots: VentureLot[]; warnings: string[] } {
  const p = sub.params;
  const lots: VentureLot[] = [];
  const warnings: string[] = [];
  for (let y = sub.firstYear; y <= (p.endTaxYear ?? sub.firstYear); y++) {
    const cost = p.amount * escalationFactor({ escalationType: p.increase, escalationRate: p.increaseRate }, sub.firstYear, y, rates);
    const rate = settingsFor(y).rate[scheme];
    let claimYear = y;
    if (p.carryBack && scheme !== 'vct') {
      if (y - 1 >= firstProjectedYear) claimYear = y - 1;
      else warnings.push(`An ${SCHEME_NAMES[scheme]} subscription in ${taxYearLabel(y)} can’t be carried back to ${taxYearLabel(y - 1)}, which isn’t projected: its relief is claimed in ${taxYearLabel(y)}.`);
    }
    lots.push({
      id: `${sub.id}:${y}`, assetId: sub.investmentId, personId, scheme, date: `${y}-04-06`, cost, held: 1, rate, claimYear, // not-config: 6 April, the start of the tax year
      reliefDue: rate * cost, reliefGiven: null, newInProjection: true,
    });
  }
  return { lots, warnings };
}

export interface VentureReliefYear {
  /** The tax reduction: never more than the tax due. */
  reduction: number;
  /** Each lot claimed, with its scheme, date and cost (for the screens), the relief due and given, and what was over the limit. */
  byLot: { lotId: string; scheme: VentureScheme; date: string; cost: number; due: number; given: number; overLimit: number }[];
  byScheme: Record<VentureScheme, { due: number; given: number }>;
  warnings: string[];
}

const byDate = (a: VentureLot, b: VentureLot) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id);

/**
 * A person's relief for a tax year on the lots claimed in it. New lots are relieved on no more than the scheme's yearly
 * limit, in date order (after any existing lots claimed that year); existing lots keep their own relief. The reduction
 * is given VCT, then EIS, then SEIS, oldest first, up to `taxDue`.
 */
export function reliefForYear(claims: readonly VentureLot[], taxDue: number, s: VentureSettings): VentureReliefYear {
  const byLot: VentureReliefYear['byLot'] = [];
  const byScheme = Object.fromEntries(VENTURE_SCHEMES.map((k) => [k, { due: 0, given: 0 }])) as VentureReliefYear['byScheme'];
  const warnings: string[] = [];
  let left = Math.max(0, taxDue);
  for (const scheme of VENTURE_SCHEMES) {
    const lots = claims.filter((l) => l.scheme === scheme).sort(byDate);
    // existing lots claimed this year use up the limit first
    let room = s.limit[scheme] - lots.filter((l) => !l.newInProjection).reduce((t, l) => t + l.cost, 0);
    let over = 0;
    for (const l of [...lots.filter((x) => !x.newInProjection), ...lots.filter((x) => x.newInProjection)]) {
      let due = l.reliefDue;
      let overLimit = 0;
      if (l.newInProjection) {
        const eligible = Math.max(0, Math.min(l.cost, room));
        room -= eligible;
        overLimit = l.cost - eligible;
        due = (l.rate ?? 0) * eligible;
        over += overLimit;
      }
      const given = Math.min(due, left);
      left -= given;
      byLot.push({ lotId: l.id, scheme, date: l.date, cost: l.cost, due, given, overLimit });
      byScheme[scheme].due += due;
      byScheme[scheme].given += given;
    }
    if (over > PENNY) warnings.push(`${money(over)} of ${SCHEME_NAMES[scheme]} subscriptions is over the ${money(s.limit[scheme])} a year limit, so gets no relief.`);
  }
  const reduction = byLot.reduce((t, x) => t + x.given, 0);
  return { reduction, byLot, byScheme, warnings };
}

export interface VentureSalePart {
  lotId: string;
  /** What this lot's part of the sale raised. */
  proceeds: number;
  /** Its cost. */
  cost: number;
  /** Proceeds less cost; negative for a loss. */
  gain: number;
  /** Sold inside the holding period. */
  inPeriod: boolean;
  /** The relief withdrawn. */
  withdrawn: number;
  /** A gain chargeable to capital gains tax (false when exempt, or for a VCT). */
  chargeable: boolean;
  /** An allowable loss (negative), on the cost less the relief kept; 0 when there's none. */
  allowableLoss: number;
}

/** Whole-year anniversary of an ISO date. */
const addYears = (iso: string, years: number) => `${Number(iso.slice(0, 4)) + years}${iso.slice(4)}`; // not-config: positions in an ISO date (YYYY-MM-DD)

/**
 * A sale of `sold` from a holding worth `value`, on `saleDate`: the value is spread over the lots by the cost still held,
 * and the oldest are sold first. Returns each lot's part and the lots after the sale.
 */
export function sellFromLots(
  lots: readonly VentureLot[], value: number, sold: number, saleDate: string, s: VentureSettings,
): { parts: VentureSalePart[]; lots: VentureLot[] } {
  const weight = lots.reduce((t, l) => t + l.cost * l.held, 0);
  const after = lots.map((l) => ({ ...l }));
  const parts: VentureSalePart[] = [];
  if (weight <= 0 || value <= 0) return { parts, lots: after };
  let left = Math.min(sold, value);
  for (const l of [...after].sort(byDate)) {
    if (left <= 0) break;
    if (l.held <= 0) continue;
    const lotValue = value * (l.cost * l.held) / weight;
    const proceeds = Math.min(left, lotValue);
    const fraction = lotValue > 0 ? proceeds / lotValue : 0; // of what's held
    const cost = l.costUnknown ? 0 : l.cost * l.held * fraction;
    const relief = (l.reliefGiven ?? 0) * l.held * fraction; // the relief on the part sold
    const inPeriod = saleDate < addYears(l.date, s.holdingYears[l.scheme]);
    const withdrawn = inPeriod ? Math.min(relief, (l.rate ?? 0) * proceeds) : 0;
    const kept = relief - withdrawn;
    const gain = proceeds - cost;
    let chargeable: boolean;
    let allowableLoss = 0;
    if (l.scheme === 'vct') chargeable = false;
    else {
      chargeable = !(gain >= 0 && !inPeriod && kept > PENNY);
      if (gain < 0) allowableLoss = Math.min(0, proceeds - (cost - kept));
    }
    parts.push({ lotId: l.id, proceeds, cost, gain, inPeriod, withdrawn, chargeable, allowableLoss });
    l.held = Math.max(0, l.held * (1 - fraction));
    if (l.held < 1e-12) l.held = 0; // not-config: floating-point dust
    left -= proceeds;
  }
  return { parts, lots: after };
}

/** On the holder's death: whoever inherits takes the lots at their value then, with no relief and no clock. */
export function rebaseLotsOnDeath(lots: readonly VentureLot[], value: number): VentureLot[] {
  const weight = lots.reduce((t, l) => t + l.cost * l.held, 0);
  return lots
    .filter((l) => l.held > 0)
    .map((l) => ({ ...l, cost: weight > 0 ? value * (l.cost * l.held) / weight : 0, held: 1, rate: null, reliefDue: 0, reliefGiven: 0, costUnknown: false }));
}
