// FAT-173: transfers between DC pensions, at the start of the tax year, after the opening values and before
// withdrawals and growth. Design: docs/superpowers/specs/2026-12-10-transfers-design.md, section 2.
//
// Each transfer takes from its source's opening value less what earlier transfers that year took (in the events'
// order), and every arrival lands after all the departures: "sources first, then receivers". So a chain in one year
// (A to B, then B to C) moves B's opening value on, and A's money stays in B. No tax: the money moves within pensions,
// the crystallised and uncrystallised parts kept apart. An exit charge and an adviser fee taken from the transfer
// leave the money; a fee paid from cash comes off the holder's cash reserve.

import type { DcPensionFacts } from '../dcPension/fund.js';
import { DC_PCLS_FRACTION } from '../dcPension/rules.js';
import { formatMoney } from '../money.js';
import type { TransferParams } from '../schemas/scenarioEvents.js';
import { taxYearLabel } from '../taxYear.js';

/** A pot's two parts. */
export type Parts = { crystallised: number; uncrystallised: number };

/** A transfer the projection uses: from one pot to another of the same person, in a tax year. */
export interface DcTransferFacts {
  id: string;
  /** DC pension ids. */
  sourceId: string;
  targetId: string;
  year: number;
  sortOrder: number;
  params: TransferParams;
  /** A block transfer the projection accepts (see `transferChecks`): the receiver keeps the source's protections. */
  block?: boolean;
}

/** What a transfer did to one pot in a year: money out to another pot, or in from one. */
export interface DcTransferYear {
  eventId: string;
  direction: 'out' | 'in';
  /** The other pot. */
  otherAssetId: string;
  otherLabel: string;
  /** What left the source, and what arrived (less the exit charge and any fee taken from it). */
  gross: number;
  arrives: number;
  /** Of what's on this pot's side (`gross` out, `arrives` in), how much is crystallised and uncrystallised. */
  crystallised: number;
  uncrystallised: number;
  exitCharge: number;
  adviserFee: number;
  feeFrom: 'transfer' | 'cash';
  monthsOutOfMarket: number;
  /** A block transfer, keeping protected tax-free cash and a protected pension age (FAT-173 Task 3). */
  block: boolean;
}

/** A pot's transfer flows for the year, by part; `outOfMarket` is the money in × the months out ÷ 12, earning no growth. */
export interface DcTransferFlows {
  in: Parts;
  out: Parts;
  outOfMarket: Parts;
}

/** A pot as the year's transfers see it. */
export interface DcTransferPot {
  /** The DC pension's id, and its id in the projection's assets. */
  id: string;
  assetId: string;
  label: string;
  personId: string;
  opening: Parts;
}

/** A transfer's charge and fee, for the household totals and the holder's cash reserve. */
export interface TransferFee {
  eventId: string;
  personId: string;
  exitCharge: number;
  fromTransfer: number;
  fromCash: number;
}

export interface DcTransfersYear {
  /** By DC pension id. */
  flows: Map<string, DcTransferFlows>;
  entries: Map<string, DcTransferYear[]>;
  fees: TransferFee[];
  warnings: string[];
}

const MONTHS = 12; // not-config: months in a year
const PENNY = 0.005; // not-config: half a penny, for money comparisons
const zero = (): Parts => ({ crystallised: 0, uncrystallised: 0 });
const total = (p: Parts) => p.crystallised + p.uncrystallised;
const charge = (moved: number, c: TransferParams['exitCharge']) => (c == null ? 0 : c.basis === 'rate' ? moved * c.value : c.value);

/**
 * A transfer's exit charge and adviser fee, a share of what leaves (`moved`) or an amount. The exit charge comes
 * first, and can't be more than what leaves; a fee taken from the transfer can't be more than what's left after it
 * (`capped` then). A fee paid from cash is paid in full.
 */
export function transferCosts(
  moved: number, p: Pick<TransferParams, 'exitCharge' | 'adviserFee' | 'feeFrom'>,
): { exitCharge: number; adviserFee: number; fromTransfer: number; fromCash: number; arrives: number; capped: boolean } {
  const wantedExit = charge(moved, p.exitCharge);
  const exitCharge = Math.min(wantedExit, moved);
  const fee = charge(moved, p.adviserFee);
  const fromCash = p.feeFrom === 'cash' ? fee : 0;
  const fromTransfer = p.feeFrom === 'cash' ? 0 : Math.min(fee, moved - exitCharge);
  const capped = wantedExit > exitCharge + PENNY || (p.feeFrom !== 'cash' && fee > fromTransfer + PENNY);
  return { exitCharge, adviserFee: fromTransfer + fromCash, fromTransfer, fromCash, arrives: moved - exitCharge - fromTransfer, capped };
}

/** `amount` of a pot, taken from each part in proportion to it. */
export function splitParts(available: Parts, amount: number): Parts {
  const all = total(available);
  if (all <= 0) return zero();
  const crystallised = (amount * available.crystallised) / all;
  return { crystallised, uncrystallised: amount - crystallised };
}

const scale = (p: Parts, k: number): Parts => ({ crystallised: p.crystallised * k, uncrystallised: p.uncrystallised * k });
const add = (a: Parts, b: Parts) => { a.crystallised += b.crystallised; a.uncrystallised += b.uncrystallised; };

/** The year's transfers between the pots given (each a living holder's, not inherited), in the events' order. */
export function dcTransfersForYear(year: number, events: readonly DcTransferFacts[], pots: readonly DcTransferPot[]): DcTransfersYear {
  const out: DcTransfersYear = { flows: new Map(), entries: new Map(), fees: [], warnings: [] };
  const byId = new Map(pots.map((p) => [p.id, p]));
  const left = new Map(pots.map((p) => [p.id, { ...p.opening }]));
  const flows = (id: string) => {
    let f = out.flows.get(id);
    if (!f) out.flows.set(id, (f = { in: zero(), out: zero(), outOfMarket: zero() }));
    return f;
  };
  const entry = (id: string, e: DcTransferYear) => out.entries.set(id, [...(out.entries.get(id) ?? []), e]);
  const ordered = events.filter((e) => e.year === year).map((e, i) => ({ e, i })).sort((a, b) => a.e.sortOrder - b.e.sortOrder || a.i - b.i).map((x) => x.e);
  const arrivals: { target: DcTransferPot; parts: Parts; months: number }[] = [];
  for (const t of ordered) {
    const src = byId.get(t.sourceId);
    const tgt = byId.get(t.targetId);
    if (!src || !tgt) continue;
    const there = left.get(src.id)!;
    const available = total(there);
    const wanted = t.params.amount === 'all' ? available : t.params.amount;
    const moved = Math.min(wanted, available);
    if (t.params.amount !== 'all' && wanted > available + PENNY) {
      out.warnings.push(`The transfer from ${src.label} to ${tgt.label} in ${taxYearLabel(year)} asks for ${formatMoney(wanted)}, but only ${formatMoney(available)} is left: ${formatMoney(moved)} is moved.`);
    }
    if (moved <= 0) continue;
    const parts = splitParts(there, moved);
    there.crystallised -= parts.crystallised;
    there.uncrystallised -= parts.uncrystallised;
    const costs = transferCosts(moved, t.params);
    if (costs.capped) {
      out.warnings.push(`The exit charge and adviser fee on the transfer from ${src.label} to ${tgt.label} in ${taxYearLabel(year)} come to more than the ${formatMoney(moved)} moved: ${formatMoney(costs.exitCharge + costs.fromTransfer)} is taken.`);
    }
    const arrived = scale(parts, costs.arrives / moved);
    add(flows(src.id).out, parts);
    arrivals.push({ target: tgt, parts: arrived, months: t.params.monthsOutOfMarket });
    const common = {
      eventId: t.id, gross: moved, arrives: costs.arrives, exitCharge: costs.exitCharge, adviserFee: costs.adviserFee, feeFrom: t.params.feeFrom,
      monthsOutOfMarket: t.params.monthsOutOfMarket, block: t.block ?? false,
    };
    entry(src.id, { ...common, direction: 'out', otherAssetId: tgt.assetId, otherLabel: tgt.label, ...parts });
    entry(tgt.id, { ...common, direction: 'in', otherAssetId: src.assetId, otherLabel: src.label, ...arrived });
    out.fees.push({ eventId: t.id, personId: src.personId, exitCharge: costs.exitCharge, fromTransfer: costs.fromTransfer, fromCash: costs.fromCash });
  }
  // receivers last: every departure above came from opening values
  for (const a of arrivals) {
    const f = flows(a.target.id);
    add(f.in, a.parts);
    add(f.outOfMarket, scale(a.parts, a.months / MONTHS));
  }
  return out;
}

const percent = (rate: number) => `${Number((rate * 100).toFixed(2))}%`; // not-config: rate as a percentage, to 2 decimal places

/**
 * What a transfer between pensions keeps and loses, with a warning for each loss (never silent). A block transfer
 * (everything, into a new plan in the scenario with no other money transferred in) keeps protected tax-free cash and a
 * protected pension age; otherwise they're lost on the money moved, protected tax-free cash being a rate above the
 * standard share (`DC_PCLS_FRACTION`). A guaranteed annuity rate is always lost. Money into a pot with its own
 * protection gets that protection in the projection, which may overstate it: a warning says so.
 */
export function transferChecks(
  t: DcTransferFacts,
  source: Pick<DcPensionFacts, 'provider' | 'tfcRate' | 'protectedPensionAge' | 'hasGuaranteedAnnuityRate'>,
  target: Pick<DcPensionFacts, 'provider' | 'tfcRate' | 'protectedPensionAge' | 'scenarioId'>,
  all: readonly DcTransferFacts[],
  holder: string,
): { block: boolean; warnings: string[] } {
  const warnings: string[] = [];
  const what = `${holder}’s transfer from ${source.provider} to ${target.provider} in ${taxYearLabel(t.year)}`;
  const otherIn = all.some((o) => o.id !== t.id && o.targetId === t.targetId);
  const block = t.params.blockTransfer && t.params.amount === 'all' && target.scenarioId != null && !otherIn;
  if (t.params.blockTransfer && !block) {
    const why = target.scenarioId == null ? `${target.provider} isn’t a new plan in this scenario` : `${target.provider} has other money transferred in`;
    warnings.push(`The transfer from ${source.provider} to ${target.provider} is marked as a block transfer, but ${why}: it’s treated as an ordinary transfer.`);
  }
  if (!block && source.tfcRate != null && source.tfcRate > DC_PCLS_FRACTION) {
    warnings.push(`${what} loses its protected tax-free cash of ${percent(source.tfcRate)}: the money moved gets the standard ${percent(DC_PCLS_FRACTION)}.`);
  }
  if (!block && source.protectedPensionAge != null) warnings.push(`${what} loses its protected pension age of ${source.protectedPensionAge}.`);
  if (source.hasGuaranteedAnnuityRate) warnings.push(`${what} loses the guaranteed annuity rate on ${source.provider}.`);
  if (!block && (target.tfcRate != null || target.protectedPensionAge != null)) {
    warnings.push(`${target.provider} has its own protected tax-free cash or pension age: the projection applies it to the money transferred in from ${source.provider} too, which may overstate it.`);
  }
  return { block, warnings };
}

/** Contributions to a pot fully transferred out go where the money went (following a chain), from the transfer's year. */
export function redirectedPot(potId: string, year: number, redirects: readonly { from: string; to: string; year: number }[]): string {
  const seen = new Set<string>();
  let at = potId;
  for (;;) {
    seen.add(at);
    const r = redirects.filter((x) => x.from === at && x.year <= year).sort((a, b) => a.year - b.year)[0];
    if (!r || seen.has(r.to)) return at;
    at = r.to;
  }
}
