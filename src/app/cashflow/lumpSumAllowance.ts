// Each person's pension allowances (lump sum allowances, FAT-69; the MPAA trigger, FAT-70), for the Pensions section. No components here, so Vite can hot-reload.

import { CERTIFICATE_PROTECTIONS, IP_PROTECTIONS, longDate, type CasePersonProfile, type PensionProtection } from '@calc/core/cashflow';
import { formatMoney } from '../format';

export const PROTECTION_LABELS: Record<PensionProtection, string> = {
  none: 'None',
  fp2012: 'Fixed protection 2012',
  fp2014: 'Fixed protection 2014',
  fp2016: 'Fixed protection 2016',
  ip2014: 'Individual protection 2014',
  ip2016: 'Individual protection 2016',
  primary: 'Primary protection',
  enhanced: 'Enhanced protection',
  other: 'Other (from a certificate)',
};

export const isIp = (p: PensionProtection) => (IP_PROTECTIONS as readonly string[]).includes(p);
export const isCertificate = (p: PensionProtection) => (CERTIFICATE_PROTECTIONS as readonly string[]).includes(p);

export type AllowanceFields = Pick<
  CasePersonProfile, 'lsaUsed' | 'lsdbaUsed' | 'pensionProtection' | 'protectedAmount' | 'protectedLsa' | 'protectedLsdba' | 'mpaaTriggeredOn' | 'smallPotsTaken'
>;

/** The tag on a client's row on the People page (FAT-186). */
export function mpaaTag(p: AllowanceFields | undefined): string {
  return p?.mpaaTriggeredOn ? `MPAA triggered ${longDate(p.mpaaTriggeredOn)}` : 'MPAA not triggered';
}

/** One line for the row: "Fixed protection 2016, £25,000 of the LSA and £100,000 of the LSDBA used before · MPAA triggered 1 May 2022". */
export function allowanceSummary(p: AllowanceFields | undefined): string {
  if (!p) return 'Standard allowances, none used yet';
  const protection =
    p.pensionProtection === 'none' ? 'Standard allowances'
      : isIp(p.pensionProtection) ? `${PROTECTION_LABELS[p.pensionProtection]} on ${formatMoney(p.protectedAmount ?? 0)}`
        : isCertificate(p.pensionProtection) ? `${PROTECTION_LABELS[p.pensionProtection].replace(' (from a certificate)', ' protection')}: ${formatMoney(p.protectedLsa ?? 0)} and ${formatMoney(p.protectedLsdba ?? 0)}`
          : PROTECTION_LABELS[p.pensionProtection];
  const used = p.lsaUsed === 0 && p.lsdbaUsed === 0
    ? 'none used yet'
    : `${formatMoney(p.lsaUsed)} of the LSA and ${formatMoney(p.lsdbaUsed)} of the LSDBA used before`;
  const pots = p.smallPotsTaken > 0 ? ` · ${p.smallPotsTaken} small pot${p.smallPotsTaken === 1 ? '' : 's'} taken` : '';
  return `${protection}, ${used}${p.mpaaTriggeredOn ? ` · MPAA triggered ${longDate(p.mpaaTriggeredOn)}` : ''}${pots}`;
}
