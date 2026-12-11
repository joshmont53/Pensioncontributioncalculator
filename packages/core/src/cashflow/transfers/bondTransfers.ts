// Transfers between investment bonds (FAT-175), in a scenario. Always the whole bond:
// - 'surrender': moving provider. A full surrender, a chargeable event (ITTOIA 2005 s484, FAT-94, taxed in FAT-95); what
//   the provider pays out, less any adviser fee from it, is a new premium on the receiving bond.
// - 'assign_to_spouse': not for money, so not a chargeable event (s514). The receiving bond, new in the scenario and the
//   other client's, takes the policy whole: its value, premiums, segments, withdrawals to date and allowance history.

import type { TransferMethod } from '../schemas/scenarioEvents.js';

export const BOND_TRANSFER_KINDS = ['bond_surrender', 'bond_assign'] as const;
export type BondTransferKind = (typeof BOND_TRANSFER_KINDS)[number];

/** The kind of a move between bonds, from its method; null if it has none a bond can use. */
export function bondTransferKind(method: TransferMethod | null): BondTransferKind | null {
  return method === 'surrender' ? 'bond_surrender' : method === 'assign_to_spouse' ? 'bond_assign' : null;
}
