// Cash account helpers for the Assets section (FAT-73). No components here, so Vite can hot-reload.

import { longDate, type CashAccount, type CashAccountType, type Person } from '@calc/core/cashflow';
import { formatMoney } from '../format';
import { fullName } from './clients';

const pct = (r: number) => `${Number((r * 100).toFixed(2))}%`; // not-config: as a percentage, to 2 decimal places

export const CASH_ACCOUNT_TYPE_LABELS: Record<CashAccountType, string> = {
  current: 'Current account',
  easy_access: 'Easy access savings',
  notice: 'Notice account',
  fixed_term: 'Fixed term',
};

/** Who owns it: "Ann Smith", or "Joint: Ann Smith 60%, Bob Smith 40%". */
export function ownersText(a: Pick<CashAccount, 'owners'>, people: Person[]): string {
  const name = (id: string) => {
    const p = people.find((x) => x.id === id);
    return p ? fullName(p) : 'Someone no longer in the household';
  };
  if (a.owners.length === 1) return name(a.owners[0].personId);
  return `Joint: ${a.owners.map((o) => `${name(o.personId)} ${pct(o.share)}`).join(', ')}`;
}

/** One line for the list: "Easy access savings · £20,000 (1 June 2026) · interest at the cash interest setting · taxable · Joint: Ann Smith 50%, Bob Smith 50%". */
export function cashAccountSummary(a: Pick<CashAccount, 'accountType' | 'balance' | 'valueAsAt' | 'interestRate' | 'isCashIsa' | 'owners'> & Partial<Pick<CashAccount, 'isPremiumBonds'>>, people: Person[]): string {
  const pb = a.isPremiumBonds === true;
  return [
    pb ? 'Premium Bonds' : a.isCashIsa ? `Cash ISA (${CASH_ACCOUNT_TYPE_LABELS[a.accountType].toLowerCase()})` : CASH_ACCOUNT_TYPE_LABELS[a.accountType],
    `${formatMoney(a.balance)} (${longDate(a.valueAsAt)})`,
    a.interestRate == null ? `${pb ? 'prizes' : 'interest'} at the cash interest setting` : `${pb ? 'prize rate' : 'interest'} ${pct(a.interestRate)} a year`,
    pb ? 'prizes tax-free' : a.isCashIsa ? 'tax-free' : 'interest taxed as savings income',
    ownersText(a, people),
  ].join(' · ');
}
