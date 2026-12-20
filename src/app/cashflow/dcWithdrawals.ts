// DC pension withdrawal plans (FAT-68), for the Pensions section. No components here, so Vite can hot-reload.

import { eventParams, isDcAnnuity, isDcWithdrawal, taxYearLabel, type BoughtAnnuity, type DcAnnuityParams, type DcWithdrawalType, type PlanIncreaseType, type ScenarioEvent } from '@calc/core/cashflow';
import { formatMoney } from '../format';

export const DC_WITHDRAWAL_LABELS: Record<DcWithdrawalType, string> = {
  dc_drawdown: 'Drawdown',
  dc_ufpls: 'UFPLS (lump sums)',
  dc_tfc_only: 'Tax-free cash only',
  dc_small_pot: 'Small pot lump sum',
};

export const PLAN_INCREASE_LABELS: Record<PlanIncreaseType, string> = { none: 'None (level)', cpi: 'CPI', fixed: 'A fixed rate' };

const pct = (r: number) => `${Number((r * 100).toFixed(2))}%`; // not-config: as a percentage, to 2 decimal places

/** A scenario's withdrawal plans for a pot, its annuity purchase (FAT-200) included, in the order they were added. */
export function plansFor(events: readonly ScenarioEvent[], scenarioId: string, dcPensionId: string): ScenarioEvent[] {
  return events.filter((e) => e.scenarioId === scenarioId && e.dcPensionId === dcPensionId && (isDcWithdrawal(e.eventType) || isDcAnnuity(e.eventType)));
}

/** How a bought annuity rises (FAT-200), as on the board: "RPI", "level", "2% a year". */
export const ANNUITY_INCREASE_LABELS: Record<DcAnnuityParams['increase'], string> = { none: 'Level', rpi: 'RPI', cpi: 'CPI', fixed: 'Fixed rate' };

/** When an annuity is bought: "at 70" or "in 2036/37". */
export const annuityWhen = (e: Pick<ScenarioEvent, 'triggerKind' | 'triggerValue'>) =>
  e.triggerKind === 'tax_year' ? `in ${taxYearLabel(e.triggerValue ?? 0)}` : `at ${e.triggerValue}`;

/**
 * One line for an annuity purchase (FAT-200), as on the board: "Annuitise at 70: all of it, 25% tax-free cash, 5.9%
 * from Settings, RPI, monthly in advance · about £14,160 a year". The rate and amount come from the projection when known.
 */
export function annuitySummary(e: Pick<ScenarioEvent, 'params' | 'triggerKind' | 'triggerValue'>, p: DcAnnuityParams, bought: BoughtAnnuity | null): string {
  const part = p.portion === 'all' ? 'all of it' : p.portion === 'amount' ? `${formatMoney(p.portionAmount ?? 0)} of it` : `${pct(p.portionPercent ?? 0)} of it`;
  const tfc = p.taxFreeCash === 'max' ? '25% tax-free cash' : p.taxFreeCash === 'amount' ? `${formatMoney(p.taxFreeCashAmount ?? 0)} tax-free cash` : 'no tax-free cash';
  const rate = p.rate != null ? `${pct(p.rate)} quoted` : bought ? `${pct(bought.rate)} from Settings` : 'the Settings rate';
  const rises = p.increase === 'fixed' ? `rising ${pct(p.increaseRate ?? 0)}` : ANNUITY_INCREASE_LABELS[p.increase];
  const paid = `${p.frequency === 'monthly' ? 'monthly' : 'yearly'} in ${p.timing}`;
  const extras = [p.guaranteeYears > 0 ? `${p.guaranteeYears}-year guarantee` : '', p.jointLifeRate != null ? `${pct(p.jointLifeRate)} joint life` : ''].filter(Boolean);
  const amount = bought ? ` · about ${formatMoney(Math.round(bought.annualAmount))} a year` : '';
  return `Annuitise ${annuityWhen(e)}: ${[part, tfc, rate, rises, paid, ...extras].join(', ')}${amount}`;
}

/** "the drawdown from 60 ends after 2050/51": what an annuity of the whole pot does to the scenario's other plans. */
export function plansEndingAt(others: readonly ScenarioEvent[], year: number): string[] {
  return others.map((e) => {
    const p = eventParams(e);
    const name = p.ok && isDcWithdrawal(p.eventType) ? `the ${DC_WITHDRAWAL_LABELS[p.eventType].toLowerCase()} from ${e.triggerValue}` : 'a plan';
    return `${name} ends after ${taxYearLabel(year - 1)}`;
  });
}

const rising = (increase: PlanIncreaseType, rate: number | null) =>
  increase === 'cpi' ? ', rising with CPI' : increase === 'fixed' ? `, rising ${pct(rate ?? 0)} a year` : '';
const until = (endAge: number | null) => (endAge == null ? '' : ` to ${endAge}`);

/** One line for a plan: "Drawdown from 60: crystallise the whole pot, then £20,000 a year to 75, rising with CPI". */
export function planSummary(e: Pick<ScenarioEvent, 'eventType' | 'params' | 'triggerValue'> & Partial<Pick<ScenarioEvent, 'triggerKind'>>, bought: BoughtAnnuity | null = null): string {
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
    case 'dc_annuity':
      return annuitySummary({ ...e, triggerKind: e.triggerKind ?? 'age' }, p.params, bought);
    default:
      return 'Not a withdrawal plan';
  }
}
