// Cash accounts in the projection (FAT-73).
//
// Each year the account earns interest on its balance on 6 April at its own
// rate, or the cash interest setting (economic.cashReturn) if it has none. The
// interest stays in the account (deposits and withdrawals come in Phase 5),
// and each owner's share of it is their savings income for the year: taxed as
// savings income (FAT-72), or tax-free in a cash ISA.
//
// On an owner's death their share passes to the other owners still living, in
// proportion to their shares (joint accounts), or else to the surviving
// client. Estate rules and inheritance tax come in Phase 8.

import type { RateLookup } from '../escalation.js';
import type { CashAccount, CashOwner } from '../schemas/cashAccounts.js';

/** Premium Bonds (FAT-107) are a cash account whose interest is tax-free prizes at the rate entered (ITTOIA 2005 s693). */
export type CashAccountFacts = Pick<CashAccount, 'id' | 'name' | 'accountType' | 'balance' | 'valueAsAt' | 'interestRate' | 'isCashIsa' | 'owners'> & Partial<Pick<CashAccount, 'isPremiumBonds'>> & {
  /** "Keep at least this much here" (FAT-113): not drawn below it in a shortfall unless floors are given up. Absent: £0. */
  keepAtLeast?: number | null;
  /** A fixed-term account's end date (FAT-113): held back from a shortfall until then. */
  endDate?: string | null;
};

/** The interest rate for a year: the account's own, or the cash interest setting. */
export function cashInterestRate(facts: Pick<CashAccountFacts, 'interestRate'>, year: number, rates: RateLookup): number {
  return facts.interestRate ?? rates('economic.cashReturn', year);
}

/** A year of interest on an opening balance, and each owner's share of it. */
export function cashInterest(opening: number, rate: number, owners: readonly CashOwner[]): { interest: number; shares: { personId: string; amount: number }[] } {
  const interest = opening * rate;
  return { interest, shares: owners.map((o) => ({ personId: o.personId, amount: interest * o.share })) };
}

/**
 * The owners after one of them dies: their share goes to the other owners
 * who `live` on, in proportion to their shares, or else all to `survivor`.
 * Null if no one can take it (the owners are left as they were).
 */
export function passShare(owners: readonly CashOwner[], deceased: string, live: (personId: string) => boolean, survivor: string | null): CashOwner[] | null {
  const share = owners.find((o) => o.personId === deceased)?.share ?? 0;
  if (share <= 0) return null;
  const rest = owners.filter((o) => o.personId !== deceased);
  const heirs = rest.filter((o) => live(o.personId));
  const heirsTotal = heirs.reduce((t, o) => t + o.share, 0);
  if (heirs.length > 0 && heirsTotal > 0) {
    return rest.map((o) => (live(o.personId) ? { personId: o.personId, share: o.share + share * (o.share / heirsTotal) } : o));
  }
  if (!survivor) return null;
  const existing = rest.find((o) => o.personId === survivor);
  return existing
    ? rest.map((o) => (o.personId === survivor ? { personId: o.personId, share: o.share + share } : o))
    : [...rest, { personId: survivor, share }];
}
