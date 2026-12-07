// DC pension withdrawal plans (FAT-68), for the Pensions section. No components here, so Vite can hot-reload.

import { eventParams, isDcWithdrawal, type DcWithdrawalType, type PlanIncreaseType, type ScenarioEvent } from '@calc/core/cashflow';
import { formatMoney } from '../format';

export const DC_WITHDRAWAL_LABELS: Record<DcWithdrawalType, string> = {
  dc_drawdown: 'Drawdown',
  dc_ufpls: 'UFPLS (lump sums)',
  dc_tfc_only: 'Tax-free cash only',
  dc_small_pot: 'Small pot lump sum',
};

export const PLAN_INCREASE_LABELS: Record<PlanIncreaseType, string> = { none: 'None (level)', cpi: 'CPI', fixed: 'A fixed rate' };

const pct = (r: number) => `${Number((r * 100).toFixed(2))}%`; // not-config: as a percentage, to 2 decimal places

/** A scenario's withdrawal plans for a pot, in the order they were added. */
export function plansFor(events: readonly ScenarioEvent[], scenarioId: string, dcPensionId: string): ScenarioEvent[] {
  return events.filter((e) => e.scenarioId === scenarioId && e.dcPensionId === dcPensionId && isDcWithdrawal(e.eventType));
}

const rising = (increase: PlanIncreaseType, rate: number | null) =>
  increase === 'cpi' ? ', rising with CPI' : increase === 'fixed' ? `, rising ${pct(rate ?? 0)} a year` : '';
const until = (endAge: number | null) => (endAge == null ? '' : ` to ${endAge}`);

/** One line for a plan: "Drawdown from 60: crystallise the whole pot, then £20,000 a year to 75, rising with CPI". */
export function planSummary(e: Pick<ScenarioEvent, 'eventType' | 'params' | 'triggerValue'>): string {
  const p = eventParams(e);
  if (!p.ok) return `${isDcWithdrawal(e.eventType) ? DC_WITHDRAWAL_LABELS[e.eventType] : 'Plan'}: can’t be read (${p.reason})`;
  const from = `from ${e.triggerValue}`;
  switch (p.eventType) {
    case 'dc_drawdown': {
      const x = p.params;
      const crystallise = x.crystallise === 'all' ? 'crystallise the whole pot' : x.crystallise === 'amount' ? `crystallise ${formatMoney(x.crystalliseAmount ?? 0)}` : null;
      const income = x.annualIncome > 0 ? `${formatMoney(x.annualIncome)} a year${until(x.endAge)}${rising(x.increase, x.increaseRate)}` : 'no income';
      return `Drawdown ${from}: ${crystallise ? `${crystallise}, then ${income}` : income}`;
    }
    case 'dc_ufpls': {
      const x = p.params;
      return `UFPLS ${from}: ${formatMoney(x.annualAmount)} a year${until(x.endAge)}${rising(x.increase, x.increaseRate)}, a quarter tax-free`;
    }
    case 'dc_tfc_only': {
      const x = p.params;
      return `Tax-free cash ${from}: crystallise ${x.crystallise === 'all' ? 'the whole pot' : formatMoney(x.crystalliseAmount ?? 0)} and take the tax-free cash`;
    }
    case 'dc_small_pot':
      return `Small pot lump sum at ${e.triggerValue}: the whole pot in one payment, a quarter of it tax-free`;
    default:
      return 'Not a withdrawal plan';
  }
}
