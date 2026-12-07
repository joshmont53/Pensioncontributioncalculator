// When the money purchase annual allowance (MPAA) is triggered (FAT-70). Pure.
//
// It's triggered by the first flexible access to a money purchase pension:
// flexi-access drawdown income, or an uncrystallised funds pension lump sum
// (Finance Act 2004 s227G; HMRC PTM056520). Not by tax-free cash alone
// (crystallising into drawdown with no income), the State Pension, a defined
// benefit pension, a lifetime annuity, or a small pot lump sum (not modelled
// yet: FAT-160). Withdrawals come off on 6 April, so a trigger in the
// projection is on 6 April of its tax year and applies from that year.
// Phase 4 checks contributions against the MPAA; this only says when it applies.

import type { DcWithdrawalYear } from './withdrawals.js';

export const MPAA_SOURCE = {
  title: 'HMRC Pensions Tax Manual PTM056520: money purchase annual allowance, triggering events',
  url: 'https://www.gov.uk/hmrc-internal-manuals/pensions-tax-manual/ptm056520',
  checked: '2026-12-07',
};

/** Since when the MPAA applies to a person, and what triggered it. */
export interface MpaaStatus {
  triggeredOn: string;
  /** "before the projection", or the withdrawal that triggered it. */
  how: string;
}

/** The flexible access in a pot's year that triggers the MPAA, if any: the first drawdown income or UFPLS paid. */
export function mpaaTrigger(w: DcWithdrawalYear): { kind: 'drawdown' | 'ufpls'; planId: string } | null {
  const r = w.steps.find((s) => (s.step.kind === 'drawdown' || s.step.kind === 'ufpls') && s.amount > 0);
  return r ? { kind: r.step.kind as 'drawdown' | 'ufpls', planId: r.step.planId } : null;
}
