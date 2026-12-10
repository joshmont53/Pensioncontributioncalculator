// General investment accounts (FAT-89), stocks and shares ISAs (FAT-167), Lifetime ISAs (FAT-97) and their sales, for the Assets section. No components here, so Vite can hot-reload.

import { eventParams, isInvestmentSale, lisaSettings, longDate, resolveYearConfig, taxYearLabel, type AssumptionOverride, type IncomeTreatment, type Investment, type LisaSettings, type Person, type ScenarioEvent } from '@calc/core/cashflow';
import { formatMoney } from '../format';
import { ownersText } from './cashAccounts';
import { PLAN_INCREASE_LABELS } from './dcWithdrawals';

const pct = (r: number) => `${Number((r * 100).toFixed(2))}%`; // not-config: as a percentage, to 2 decimal places

export const INCOME_TREATMENT_LABELS: Record<IncomeTreatment, string> = { reinvest: 'Reinvested', distribute: 'Paid out' };

/**
 * One line for the list: "£100,000 (1 June 2026) · base cost £60,000 · growth at the investment return setting · 2% yield,
 * reinvested · 0.5% charges · Ann Smith". An ISA says "tax-free" in place of the base cost.
 */
export function investmentSummary(
  i: Pick<Investment, 'wrapper' | 'value' | 'valueAsAt' | 'baseCost' | 'growthRate' | 'yieldRate' | 'incomeTreatment' | 'annualCharge' | 'owners'>,
  people: Person[],
): string {
  return [
    `${formatMoney(i.value)} (${longDate(i.valueAsAt)})`,
    i.wrapper === 'lisa' ? 'tax-free, with a bonus on payments in' : i.wrapper === 'isa' ? 'tax-free' : `base cost ${formatMoney(i.baseCost)}`,
    i.growthRate == null ? 'growth at the investment return setting' : `growth ${pct(i.growthRate)} a year`,
    i.yieldRate > 0 ? `${pct(i.yieldRate)} yield, ${INCOME_TREATMENT_LABELS[i.incomeTreatment].toLowerCase()}` : 'no yield',
    i.annualCharge ? `${pct(i.annualCharge)} charges` : '',
    ownersText(i, people),
  ].filter(Boolean).join(' · ');
}

/**
 * The Lifetime ISA terms in a tax year (FAT-97), from the settings with the case's and scenario's overrides, for the
 * notes on screen. With no overrides given, the tax tables' values.
 */
export function lisaTerms(year: number, overrides: readonly AssumptionOverride[] = [], caseId?: string, scenarioId?: string | null): LisaSettings {
  return lisaSettings(resolveYearConfig(year, { overrides: [...overrides], caseId, scenarioId: scenarioId ?? undefined }));
}

/** A scenario's sales from an investment, in the order they were added. */
export function salesFor(events: readonly ScenarioEvent[], scenarioId: string, investmentId: string): ScenarioEvent[] {
  return events.filter((e) => e.scenarioId === scenarioId && e.investmentId === investmentId && isInvestmentSale(e.eventType));
}

/** One line for a sale: "Sell £10,000 a year, 2027/28 to 2030/31, rising with CPI" or "Sell everything in 2030/31". */
export function saleSummary(e: Pick<ScenarioEvent, 'eventType' | 'params' | 'triggerValue'>): string {
  const p = eventParams(e);
  if (!p.ok) return `Sale: can’t be read (${p.reason})`;
  if (p.eventType !== 'investment_sale' || e.triggerValue == null) return 'Not a sale';
  const x = p.params;
  const first = taxYearLabel(e.triggerValue);
  // a Lifetime ISA withdrawal's reason (FAT-97), when it isn't "other"
  const why = x.reason === 'first_home' ? ' (first home)' : x.reason === 'terminal_illness' ? ' (terminal illness)' : '';
  if (x.sell === 'all') return `Sell everything in ${first}${why}`;
  const rising = x.increase === 'none' ? '' : `, rising ${x.increase === 'cpi' ? 'with CPI' : `${pct(x.increaseRate ?? 0)} a year`}`;
  if (x.endTaxYear == null || x.endTaxYear === e.triggerValue) return `Sell ${formatMoney(x.amount ?? 0)} in ${first}${why}`;
  return `Sell ${formatMoney(x.amount ?? 0)} a year, ${first} to ${taxYearLabel(x.endTaxYear)}${rising}${why}`;
}

export { PLAN_INCREASE_LABELS };
