// Transfers between investment bonds (FAT-175), in a scenario. Always the whole bond:
// - 'surrender': moving provider. A full surrender, a chargeable event (ITTOIA 2005 s484, FAT-94, taxed in FAT-95); what
//   the provider pays out, less any adviser fee from it, is a new premium on the receiving bond.
// - 'assign_to_spouse': not for money, so not a chargeable event (s514). The receiving bond, new in the scenario and the
//   other client's, takes the policy whole: its value, premiums, segments, withdrawals to date and allowance history.

import { formatMoney } from '../money.js';
import type { TransferMethod } from '../schemas/scenarioEvents.js';
import { taxYearLabel } from '../taxYear.js';
import type { InvestmentTransferFacts } from './investmentTransfers.js';
import { transferCosts, type TransferFee } from './pensionTransfers.js';

export const BOND_TRANSFER_KINDS = ['bond_surrender', 'bond_assign'] as const;
export type BondTransferKind = (typeof BOND_TRANSFER_KINDS)[number];

/** The kind of a move between bonds, from its method; null if it has none a bond can use. */
export function bondTransferKind(method: TransferMethod | null): BondTransferKind | null {
  return method === 'surrender' ? 'bond_surrender' : method === 'assign_to_spouse' ? 'bond_assign' : null;
}

type Owner = { personId: string; share: number };

/** A bond as the year's transfers see it: its value and segments held on 6 April. */
export interface BondTransferPlan {
  /** The bond's id, and its id in the projection's assets. */
  id: string;
  assetId: string;
  label: string;
  owners: Owner[];
  value: number;
  segments: number;
}

/** What a transfer did to one bond in a year. */
export interface BondTransferYear {
  eventId: string;
  direction: 'out' | 'in';
  kind: BondTransferKind;
  otherAssetId: string;
  otherLabel: string;
  /** What left the bond, and what arrived (after the exit charge and any fee from the transfer). */
  gross: number;
  arrives: number;
  exitCharge: number;
  adviserFee: number;
  feeFrom: 'transfer' | 'cash';
  /** A surrender: the segments the new premium buys. */
  segments: number;
  monthsOutOfMarket: number;
}

export interface BondTransfersYear {
  /** Each bond surrendered: its value, the exit charge the provider keeps, and the fee taken from what it pays out. */
  surrenders: Map<string, { eventId: string; gross: number; exitCharge: number; fromTransfer: number; targetId: string }>;
  /** Each receiving bond's new premiums on 6 April, from the bonds surrendered into it. */
  premiums: Map<string, { eventId: string; amount: number; segments: number; months: number; from: string }[]>;
  /** Each bond assigned: the bond that takes it over. */
  assignments: Map<string, { eventId: string; targetId: string }>;
  entries: Map<string, BondTransferYear[]>;
  fees: TransferFee[];
  warnings: string[];
}

/**
 * The year's transfers between the bonds given (each owned by living clients), in the events' order. A bond moves
 * once a year, its value on 6 April: a surrender's exit charge and a fee from it come off what's paid into the
 * receiving bond; an assignment has no exit charge, and its adviser fee is paid from cash. Money paid into a bond
 * lands after every departure, so a bond surrendered the same year doesn't take it with it.
 */
export function bondTransfersForYear(
  year: number, events: readonly InvestmentTransferFacts[], bonds: readonly BondTransferPlan[], ctx: { holderName: (personId: string) => string },
): BondTransfersYear {
  const out: BondTransfersYear = { surrenders: new Map(), premiums: new Map(), assignments: new Map(), entries: new Map(), fees: [], warnings: [] };
  const byId = new Map(bonds.map((b) => [b.id, b]));
  const moved = new Set<string>();
  const entry = (id: string, e: BondTransferYear) => out.entries.set(id, [...(out.entries.get(id) ?? []), e]);
  const ordered = events.filter((e) => e.year === year).map((e, i) => ({ e, i })).sort((a, b) => a.e.sortOrder - b.e.sortOrder || a.i - b.i).map((x) => x.e);
  for (const t of ordered) {
    const src = byId.get(t.sourceId);
    const tgt = byId.get(t.targetId);
    const kind = bondTransferKind(t.params.method);
    if (!src || !tgt || !kind) continue;
    if (moved.has(src.id)) {
      out.warnings.push(`The transfer from ${src.label} to ${tgt.label} in ${taxYearLabel(year)} isn’t used: ${src.label} has already been moved that year.`);
      continue;
    }
    if (src.value <= 0) continue;
    moved.add(src.id);
    const what = `${ctx.holderName(src.owners[0].personId)}’s ${kind === 'bond_surrender' ? 'surrender' : 'assignment'} of ${src.label} to ${tgt.label} in ${taxYearLabel(year)}`;
    const gross = src.value;
    let exitCharge = 0;
    let fromTransfer = 0;
    let fromCash = 0;
    let arrives = gross;
    let segments = src.segments;
    let months = 0;
    if (kind === 'bond_surrender') {
      const costs = transferCosts(gross, t.params);
      if (costs.capped) out.warnings.push(`The exit charge and adviser fee on ${what} come to more than the ${formatMoney(gross)} moved: ${formatMoney(costs.exitCharge + costs.fromTransfer)} is taken.`);
      ({ exitCharge, fromTransfer, fromCash, arrives } = costs);
      segments = t.params.segments ?? src.segments;
      months = t.params.monthsOutOfMarket;
      out.surrenders.set(src.id, { eventId: t.id, gross, exitCharge, fromTransfer, targetId: tgt.id });
      out.premiums.set(tgt.id, [...(out.premiums.get(tgt.id) ?? []), { eventId: t.id, amount: arrives, segments, months, from: src.id }]);
    } else {
      // not for money (ITTOIA 2005 s514): the policy moves whole, so nothing comes out of it
      if (t.params.exitCharge) out.warnings.push(`${what} has no exit charge: the one entered isn’t used.`);
      fromCash = transferCosts(gross, { exitCharge: null, adviserFee: t.params.adviserFee, feeFrom: 'cash' }).fromCash;
      if (fromCash > 0 && t.params.feeFrom !== 'cash') {
        out.warnings.push(`${what} can’t take the adviser fee from the bond (that would be a withdrawal): the ${formatMoney(fromCash)} is paid from cash.`);
      }
      out.assignments.set(src.id, { eventId: t.id, targetId: tgt.id });
    }
    const common = {
      eventId: t.id, kind, gross, arrives, exitCharge, adviserFee: fromTransfer + fromCash, feeFrom: (fromCash > 0 ? 'cash' : 'transfer') as 'cash' | 'transfer', segments, monthsOutOfMarket: months,
    };
    entry(src.id, { ...common, direction: 'out', otherAssetId: tgt.assetId, otherLabel: tgt.label });
    entry(tgt.id, { ...common, direction: 'in', otherAssetId: src.assetId, otherLabel: src.label });
    // the costs fall on the owners by their shares
    for (const o of src.owners) {
      if (exitCharge + fromTransfer + fromCash > 0) out.fees.push({ eventId: t.id, personId: o.personId, exitCharge: exitCharge * o.share, fromTransfer: fromTransfer * o.share, fromCash: fromCash * o.share });
    }
  }
  return out;
}
