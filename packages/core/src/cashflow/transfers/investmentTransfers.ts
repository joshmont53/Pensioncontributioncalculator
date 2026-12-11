// Transfers between investments, and between a cash ISA and an ISA (FAT-174), in a scenario. Which moves are allowed and
// how each is treated:
// - ISA to ISA (a cash ISA too): keeps the wrapper, no use of the allowance.
// - Lifetime ISA to Lifetime ISA: free. To an ISA: the Lifetime ISA withdrawal charge before the charge-free age.
// - GIA to GIA: in specie (no disposal; the base cost moves in proportion) or in cash (a sale, with CGT).
// - GIA to ISA, "Bed and ISA": a sale with CGT, then a subscription capped at what's left of the ISA allowance.
// VCT, EIS and SEIS can't be transferred; cash to cash and bonds are FAT-175.

import type { InvestmentWrapper } from '../schemas/investments.js';
import type { TransferMethod } from '../schemas/scenarioEvents.js';

/** A plan as a transfer sees it: an investment's wrapper, or a cash account (a cash ISA or not). */
export type TransferPlanWrapper = InvestmentWrapper | 'cash_isa' | 'cash';

export const INVESTMENT_TRANSFER_KINDS = ['isa_to_isa', 'lisa_to_lisa', 'lisa_to_isa', 'gia_in_specie', 'gia_cash', 'bed_and_isa'] as const;
export type InvestmentTransferKind = (typeof INVESTMENT_TRANSFER_KINDS)[number];

const isIsa = (w: TransferPlanWrapper) => w === 'isa' || w === 'cash_isa';

/** The kind of a move from one plan to another, or null if it can't be made. */
export function transferKind(source: TransferPlanWrapper, target: TransferPlanWrapper, method: TransferMethod | null): InvestmentTransferKind | null {
  if (isIsa(source) && isIsa(target)) return 'isa_to_isa';
  if (source === 'lisa') return target === 'lisa' ? 'lisa_to_lisa' : isIsa(target) ? 'lisa_to_isa' : null;
  if (source === 'gia' && target === 'gia') return method === 'cash' ? 'gia_cash' : 'gia_in_specie';
  if (source === 'gia' && target === 'isa') return 'bed_and_isa';
  return null;
}

const SHARE_TOLERANCE = 0.000001; // not-config: rounding tolerance on ownership shares

/** Whether the owners fit the move: the same people and shares GIA to GIA, the ISA owner one of the GIA's for Bed and ISA, the same one owner otherwise. */
export function transferOwnersOk(
  kind: InvestmentTransferKind, source: readonly { personId: string; share: number }[], target: readonly { personId: string; share: number }[],
): boolean {
  if (kind === 'gia_in_specie' || kind === 'gia_cash') {
    return source.length === target.length && source.every((o) => target.some((t) => t.personId === o.personId && Math.abs(t.share - o.share) < SHARE_TOLERANCE));
  }
  if (kind === 'bed_and_isa') return target.length === 1 && source.some((o) => o.personId === target[0].personId);
  return source.length === 1 && target.length === 1 && source[0].personId === target[0].personId;
}
