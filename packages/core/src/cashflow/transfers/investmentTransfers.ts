// Transfers between investments, and between a cash ISA and an ISA (FAT-174), in a scenario. Which moves are allowed and
// how each is treated:
// - ISA to ISA (a cash ISA too): keeps the wrapper, no use of the allowance.
// - Lifetime ISA to Lifetime ISA: free. To an ISA: the Lifetime ISA withdrawal charge before the charge-free age.
// - GIA to GIA: in specie (no disposal; the base cost moves in proportion) or in cash (a sale, with CGT).
// - GIA to ISA, "Bed and ISA": a sale with CGT, then a subscription capped at what's left of the ISA allowance.
// - Cash to cash (FAT-175): ordinary accounts with the same owners, a straight move.
// - Cash into a cash ISA or ISA (FAT-175): a subscription, as Bed and ISA but with no gain.
// - GIA into a DC pension, "Bed and SIPP" (FAT-177): a sale with CGT, then a net relief at source contribution.
// VCT, EIS and SEIS can't be transferred; bonds are in bondTransfers.ts.

import { formatMoney } from '../money.js';
import type { CapitalGainYear } from '../projection/types.js';
import type { InvestmentWrapper } from '../schemas/investments.js';
import type { TransferMethod, TransferParams } from '../schemas/scenarioEvents.js';
import { taxYearLabel } from '../taxYear.js';
import { transferCosts, type TransferFee } from './pensionTransfers.js';

/** A plan as a transfer sees it: an investment's wrapper, or a cash account (a cash ISA or not). */
/** A plan's wrapper as a transfer sees it; 'pension' is a DC pension, only ever the target of a Bed and SIPP (FAT-177). */
export type TransferPlanWrapper = InvestmentWrapper | 'cash_isa' | 'cash' | 'pension';

export const INVESTMENT_TRANSFER_KINDS = ['isa_to_isa', 'lisa_to_lisa', 'lisa_to_isa', 'gia_in_specie', 'gia_cash', 'bed_and_isa', 'cash_to_cash', 'cash_to_isa', 'bed_and_sipp'] as const;
export type InvestmentTransferKind = (typeof INVESTMENT_TRANSFER_KINDS)[number];

const isIsa = (w: TransferPlanWrapper) => w === 'isa' || w === 'cash_isa';

/** The kind of a move from one plan to another, or null if it can't be made. */
export function transferKind(source: TransferPlanWrapper, target: TransferPlanWrapper, method: TransferMethod | null): InvestmentTransferKind | null {
  if (isIsa(source) && isIsa(target)) return 'isa_to_isa';
  if (source === 'lisa') return target === 'lisa' ? 'lisa_to_lisa' : isIsa(target) ? 'lisa_to_isa' : null;
  if (source === 'gia' && target === 'gia') return method === 'cash' ? 'gia_cash' : 'gia_in_specie';
  if (source === 'gia' && target === 'isa') return 'bed_and_isa';
  if (source === 'gia' && target === 'pension') return 'bed_and_sipp';
  if (source === 'cash') return target === 'cash' ? 'cash_to_cash' : isIsa(target) ? 'cash_to_isa' : null;
  return null;
}

const SHARE_TOLERANCE = 0.000001; // not-config: rounding tolerance on ownership shares

/** Whether the owners fit the move: the same people and shares GIA to GIA and cash to cash, the ISA or pension holder one of the GIA's or account's for Bed and ISA, cash into an ISA and Bed and SIPP, the same one owner otherwise. */
export function transferOwnersOk(
  kind: InvestmentTransferKind, source: readonly { personId: string; share: number }[], target: readonly { personId: string; share: number }[],
): boolean {
  if (kind === 'gia_in_specie' || kind === 'gia_cash' || kind === 'cash_to_cash') {
    return source.length === target.length && source.every((o) => target.some((t) => t.personId === o.personId && Math.abs(t.share - o.share) < SHARE_TOLERANCE));
  }
  if (kind === 'bed_and_isa' || kind === 'cash_to_isa' || kind === 'bed_and_sipp') return target.length === 1 && source.some((o) => o.personId === target[0].personId);
  return source.length === 1 && target.length === 1 && source[0].personId === target[0].personId;
}

type Owner = { personId: string; share: number };

/** An investment or cash ISA as the year's transfers see it: its value and base cost at the start of the year (an ISA's cost is 0). */
export interface InvestmentTransferPlan {
  /** The investment's or cash account's id, and its id in the projection's assets. */
  id: string;
  assetId: string;
  label: string;
  wrapper: TransferPlanWrapper;
  owners: Owner[];
  value: number;
  cost: number;
}

/** A scenario's transfer between investments (or a cash ISA and an ISA), in a tax year. */
export interface InvestmentTransferFacts {
  id: string;
  sourceId: string;
  targetId: string;
  year: number;
  sortOrder: number;
  params: TransferParams;
}

/** What a transfer did to one plan in a year. */
export interface InvestmentTransferYear {
  eventId: string;
  direction: 'out' | 'in';
  kind: InvestmentTransferKind;
  otherAssetId: string;
  otherLabel: string;
  /** What left the source, and what arrived in the target (after costs, a Lifetime ISA charge and, for Bed and ISA, the allowance). */
  gross: number;
  arrives: number;
  /** The base cost that left with it (s42 pooling). */
  costMoved: number;
  exitCharge: number;
  adviserFee: number;
  feeFrom: 'transfer' | 'cash';
  lisaCharge: number;
  /** The gain on a sale (GIA in cash, Bed and ISA); 0 otherwise. */
  gain: number;
  /**
   * Bed and ISA: what more is sold from the GIA at the end of the year to pay the capital gains tax the sale causes,
   * into the owner's cash reserve. Set by the projection, once the year's tax is known.
   */
  soldForTax?: number;
  /** Bed and ISA: whose share is sold. */
  ownerId: string | null;
  monthsOutOfMarket: number;
}

/** A plan's transfer flows for the year; `outOfMarket` is the value in × the months out ÷ 12, earning nothing. */
export interface InvestmentTransferFlows {
  outValue: number;
  outCost: number;
  inValue: number;
  inCost: number;
  outOfMarket: number;
}

export interface InvestmentTransfersYear {
  /** By plan id. */
  flows: Map<string, InvestmentTransferFlows>;
  /** New owner shares, for a joint GIA a Bed and ISA sold one owner's share of. */
  owners: Map<string, Owner[]>;
  entries: Map<string, InvestmentTransferYear[]>;
  /** Each person's gains on the sales (GIA in cash, Bed and ISA), for capital gains tax. */
  gains: Map<string, CapitalGainYear[]>;
  /** Each person's subscriptions by transfer: Bed and ISA, and cash paid into an ISA. */
  isaUsed: Map<string, number>;
  /** The part of `isaUsed` paid in from cash (FAT-175). */
  cashIntoIsa: Map<string, number>;
  /**
   * Bed and SIPP (FAT-177), by the pot's holder: the net relief at source contributions the sales pay for, into each pot.
   * The pot itself gets no flow here: the projection makes each one a contribution, which reaches the pot at the end of the year.
   */
  pensionContributions: Map<string, BedAndSippContribution[]>;
  fees: TransferFee[];
  /** Lifetime ISA withdrawal charges taken from the money moved. */
  lisaCharges: number;
  warnings: string[];
}

/** A Bed and SIPP's contribution: what the sale pays in, net of basic rate tax, into which pot. */
export interface BedAndSippContribution {
  eventId: string;
  potId: string;
  net: number;
  /** The GIA it's sold from. */
  fromLabel: string;
}

const MONTHS = 12; // not-config: months in a year
const PENNY = 0.005; // not-config: half a penny, for money comparisons
const HALVINGS = 100; // not-config: bisection steps, far past a penny on any sum of money

/**
 * What must be sold for `target` to arrive after the exit charge and an adviser fee from the transfer (Bed and ISA:
 * the amount is what goes into the ISA), at most `most`. What arrives only grows with what's sold, so it's found by
 * halving the gap.
 */
function grossFor(target: number, params: InvestmentTransferFacts['params'], most: number): number {
  // nothing to pay for (the allowance or relief room used up): nothing is sold
  if (target <= 0) return 0;
  if (transferCosts(most, params).arrives <= target) return most;
  let lo = 0;
  let hi = most;
  for (let i = 0; i < HALVINGS; i++) {
    const mid = (lo + hi) / 2;
    if (transferCosts(mid, params).arrives < target) lo = mid;
    else hi = mid;
  }
  return hi;
}

/**
 * The year's transfers between the plans given (each with only living clients as owners), in the events' order.
 * Departures come from the opening values less earlier departures; arrivals land after. `ctx.allowanceLeft` (each
 * person's ISA allowance still unused) is used up by Bed and ISA subscriptions. `ctx.lisaCharge` is the Lifetime ISA
 * withdrawal charge on an amount moved out by a person (0 from the charge-free age). `ctx.pensionRoom` (FAT-177) is each
 * person's net contribution that still gets basic rate relief: a Bed and SIPP of 'all' contributes it, and every Bed and
 * SIPP uses it up.
 */
export function investmentTransfersForYear(
  year: number, events: readonly InvestmentTransferFacts[], plans: readonly InvestmentTransferPlan[],
  ctx: {
    allowanceLeft: Map<string, number>; lisaCharge: (amount: number, personId: string) => number; holderName: (personId: string) => string;
    pensionRoom?: Map<string, number>;
  },
): InvestmentTransfersYear {
  const out: InvestmentTransfersYear = {
    flows: new Map(), owners: new Map(), entries: new Map(), gains: new Map(), isaUsed: new Map(), cashIntoIsa: new Map(), pensionContributions: new Map(),
    fees: [], lisaCharges: 0, warnings: [],
  };
  const pensionRoom = ctx.pensionRoom ?? new Map<string, number>();
  const byId = new Map(plans.map((p) => [p.id, p]));
  const left = new Map(plans.map((p) => [p.id, { value: p.value, cost: p.cost, owners: p.owners.map((o) => ({ ...o })) }]));
  const flows = (id: string) => {
    let f = out.flows.get(id);
    if (!f) out.flows.set(id, (f = { outValue: 0, outCost: 0, inValue: 0, inCost: 0, outOfMarket: 0 }));
    return f;
  };
  const add = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v);
  const entry = (id: string, e: InvestmentTransferYear) => out.entries.set(id, [...(out.entries.get(id) ?? []), e]);
  const gain = (personId: string, g: CapitalGainYear) => out.gains.set(personId, [...(out.gains.get(personId) ?? []), g]);
  const ordered = events.filter((e) => e.year === year).map((e, i) => ({ e, i })).sort((a, b) => a.e.sortOrder - b.e.sortOrder || a.i - b.i).map((x) => x.e);
  const arrivals: { target: InvestmentTransferPlan; value: number; cost: number; months: number }[] = [];
  for (const t of ordered) {
    const src = byId.get(t.sourceId);
    const tgt = byId.get(t.targetId);
    if (!src || !tgt) continue;
    const kind = transferKind(src.wrapper, tgt.wrapper, t.params.method);
    if (!kind) continue;
    const there = left.get(src.id)!;
    // a subscription into an ISA: Bed and ISA, or cash paid in (FAT-175); or a contribution to a pension, Bed and SIPP
    // (FAT-177). Only the ISA or pension holder's share of a joint plan moves.
    const sipp = kind === 'bed_and_sipp';
    const subscription = kind === 'bed_and_isa' || kind === 'cash_to_isa' || sipp;
    const sale = kind === 'bed_and_isa' || sipp;
    const ownerId = subscription ? tgt.owners[0].personId : null;
    const ownerShare = ownerId ? there.owners.find((o) => o.personId === ownerId)?.share ?? 0 : 1;
    const available = there.value * ownerShare;
    const holder = ownerId ?? src.owners[0].personId;
    const what = `${ctx.holderName(holder)}’s ${kind === 'bed_and_isa' ? 'Bed and ISA' : sipp ? 'Bed and SIPP' : kind === 'cash_to_isa' ? 'payment into an ISA' : 'transfer'} from ${src.label} to ${tgt.label} in ${taxYearLabel(year)}`;
    let gross: number;
    if (sipp) {
      // the amount is the net contribution ('all': the most that gets basic rate relief); an amount over that still goes
      // in, and the contributions code warns that the excess gets no top-up
      const target = t.params.amount === 'all' ? Math.max(0, pensionRoom.get(ownerId!) ?? 0) : t.params.amount;
      gross = grossFor(target, t.params, available);
      if (transferCosts(available, t.params).arrives < target - PENNY) {
        out.warnings.push(`${what} asks for ${formatMoney(target)}, but only ${formatMoney(available)} is left to sell: ${formatMoney(transferCosts(gross, t.params).arrives)} is contributed.`);
      }
    } else if (subscription) {
      // the amount is what goes into the ISA, up to what's left of the allowance ('all': all of that); enough is sold
      // to pay for it and the costs taken from it
      const room = Math.max(0, ctx.allowanceLeft.get(ownerId!) ?? 0);
      const asked = t.params.amount === 'all' ? room : t.params.amount;
      const target = Math.min(asked, room);
      if (asked > room + PENNY) out.warnings.push(`${what} asks for ${formatMoney(asked)}, but only ${formatMoney(room)} of the ISA allowance is left: ${formatMoney(target)} is subscribed.`);
      gross = grossFor(target, t.params, available);
      const short = transferCosts(available, t.params).arrives < target - PENNY;
      if (short) out.warnings.push(`${what} asks for ${formatMoney(target)}, but only ${formatMoney(available)} is left to ${kind === 'bed_and_isa' ? 'sell' : 'move'}: ${formatMoney(transferCosts(gross, t.params).arrives)} is subscribed.`);
    } else {
      const wanted = t.params.amount === 'all' ? available : t.params.amount;
      gross = Math.min(wanted, available);
      if (t.params.amount !== 'all' && wanted > available + PENNY) {
        out.warnings.push(`The transfer from ${src.label} to ${tgt.label} in ${taxYearLabel(year)} asks for ${formatMoney(wanted)}, but only ${formatMoney(available)} is left: ${formatMoney(gross)} is moved.`);
      }
    }
    if (gross <= 0) continue;
    // the pool's cost that goes with it (TCGA 1992 s42)
    const costMoved = there.value > 0 ? there.cost * (gross / there.value) : 0;
    if (ownerId && there.owners.length > 1) {
      // only the ISA owner's share is sold: the shares are each owner's value after the sale
      const after = there.value - gross;
      there.owners = there.owners.map((o) => ({ personId: o.personId, share: after > 0 ? (there.value * o.share - (o.personId === ownerId ? gross : 0)) / after : o.share }));
      out.owners.set(src.id, there.owners.map((o) => ({ ...o })));
    }
    there.value -= gross;
    there.cost -= costMoved;
    const costs = transferCosts(gross, t.params);
    if (costs.capped) {
      out.warnings.push(`The exit charge and adviser fee on the transfer from ${src.label} to ${tgt.label} in ${taxYearLabel(year)} come to more than the ${formatMoney(gross)} moved: ${formatMoney(costs.exitCharge + costs.fromTransfer)} is taken.`);
    }
    let arrives = costs.arrives;
    let lisaCharge = 0;
    if (kind === 'lisa_to_isa') {
      lisaCharge = Math.min(ctx.lisaCharge(gross, holder), arrives);
      arrives -= lisaCharge;
      out.lisaCharges += lisaCharge;
      if (lisaCharge > 0) out.warnings.push(`${what} pays the Lifetime ISA withdrawal charge of ${formatMoney(lisaCharge)}.`);
    }
    // a sale: the exit charge is an incidental cost of disposal (TCGA 1992 s38(1)(c)); the adviser fee isn't
    let gainTotal = 0;
    if (kind === 'gia_cash' || sale) {
      const sellers = ownerId ? [{ personId: ownerId, share: 1 }] : src.owners;
      for (const o of sellers) {
        const g: CapitalGainYear = { investmentId: src.id, assetId: src.assetId, saleId: t.id, proceeds: gross * o.share, cost: (costMoved + costs.exitCharge) * o.share, gain: (gross - costMoved - costs.exitCharge) * o.share };
        gain(o.personId, g);
        gainTotal += g.gain;
      }
    }
    if (sipp) {
      pensionRoom.set(ownerId!, Math.max(0, (pensionRoom.get(ownerId!) ?? 0) - arrives));
      out.pensionContributions.set(ownerId!, [...(out.pensionContributions.get(ownerId!) ?? []), { eventId: t.id, potId: tgt.id, net: arrives, fromLabel: src.label }]);
    } else if (subscription) {
      ctx.allowanceLeft.set(ownerId!, Math.max(0, (ctx.allowanceLeft.get(ownerId!) ?? 0) - arrives));
      add(out.isaUsed, ownerId!, arrives);
      if (kind === 'cash_to_isa') add(out.cashIntoIsa, ownerId!, arrives);
    }
    // in specie the cost moves with the holdings; bought with cash (GIA in cash), the cost is what's paid; an ISA has none
    const inCost = kind === 'gia_in_specie' ? costMoved : kind === 'gia_cash' ? arrives : 0;
    const f = flows(src.id);
    f.outValue += gross;
    f.outCost += costMoved;
    // a Bed and SIPP's money reaches the pot as a contribution, at the end of the year (the projection)
    if (!sipp) arrivals.push({ target: tgt, value: arrives, cost: inCost, months: t.params.monthsOutOfMarket });
    const common = {
      eventId: t.id, kind, gross, arrives, costMoved, exitCharge: costs.exitCharge, adviserFee: costs.adviserFee, feeFrom: t.params.feeFrom,
      lisaCharge, gain: gainTotal, ownerId, monthsOutOfMarket: t.params.monthsOutOfMarket,
    };
    entry(src.id, { ...common, direction: 'out', otherAssetId: tgt.assetId, otherLabel: tgt.label });
    if (!sipp) entry(tgt.id, { ...common, direction: 'in', otherAssetId: src.assetId, otherLabel: src.label });
    // the costs fall on whoever's money moved: the ISA owner for Bed and ISA, otherwise the owners by share
    for (const o of ownerId ? [{ personId: ownerId, share: 1 }] : src.owners) {
      out.fees.push({ eventId: t.id, personId: o.personId, exitCharge: costs.exitCharge * o.share, fromTransfer: costs.fromTransfer * o.share, fromCash: costs.fromCash * o.share });
    }
  }
  // receivers last: every departure above came from opening values
  for (const a of arrivals) {
    const f = flows(a.target.id);
    f.inValue += a.value;
    f.inCost += a.cost;
    f.outOfMarket += (a.value * a.months) / MONTHS;
  }
  return out;
}
