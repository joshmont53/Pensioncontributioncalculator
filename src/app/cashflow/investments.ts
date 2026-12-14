// General investment accounts (FAT-89), stocks and shares ISAs (FAT-167), Lifetime ISAs (FAT-97), VCT, EIS and SEIS
// holdings (FAT-98) and their sales and subscriptions, for the Assets section. No components here, so Vite can hot-reload.

import {
  eventParams, isInvestmentSale, isInvestmentSubscription, isVentureWrapper, lisaSettings, longDate, resolveYearConfig, taxYearLabel, ventureSettings,
  type AssumptionOverride, type IncomeTreatment, type Investment, type LisaSettings, type Person, type ScenarioEvent, type SubscriptionLot, type VentureScheme, type VentureSettings,
} from '@calc/core/cashflow';
import { formatMoney } from '../format';
import { ownersText } from './cashAccounts';
import { PLAN_INCREASE_LABELS } from './dcWithdrawals';

const pct = (r: number) => `${Number((r * 100).toFixed(2))}%`; // not-config: as a percentage, to 2 decimal places

export const INCOME_TREATMENT_LABELS: Record<IncomeTreatment, string> = { reinvest: 'Reinvested', distribute: 'Paid out' };

/**
 * One line for the list: "£100,000 (1 June 2026) · base cost £60,000 · growth at the risk 4 setting · 2% yield,
 * reinvested · 0.5% charges · Ann Smith". An ISA says "tax-free" in place of the base cost.
 */
export function investmentSummary(
  i: Pick<Investment, 'wrapper' | 'value' | 'valueAsAt' | 'baseCost' | 'growthRate' | 'riskLevel' | 'yieldRate' | 'incomeTreatment' | 'annualCharge' | 'owners'>,
  people: Person[],
  /** A VCT, EIS or SEIS holding's existing subscriptions (FAT-98), in place of the base cost. */
  lots: readonly Pick<SubscriptionLot, 'amount'>[] = [],
): string {
  const venture = isVentureWrapper(i.wrapper);
  return [
    `${formatMoney(i.value)} (${longDate(i.valueAsAt)})`,
    venture ? (lots.length === 0 ? 'no subscriptions recorded' : `${lots.length} subscription${lots.length === 1 ? '' : 's'}, ${formatMoney(lots.reduce((t, l) => t + l.amount, 0))}`)
      : i.wrapper === 'lisa' ? 'tax-free, with a bonus on payments in' : i.wrapper === 'isa' ? 'tax-free' : `base cost ${formatMoney(i.baseCost)}`,
    i.growthRate == null ? `growth at the risk ${i.riskLevel} setting` : `growth ${pct(i.growthRate)} a year`,
    i.yieldRate > 0 ? `${pct(i.yieldRate)} yield, ${INCOME_TREATMENT_LABELS[i.incomeTreatment].toLowerCase()}` : 'no yield',
    venture ? (i.wrapper === 'vct' ? 'tax-free dividends' : 'dividends taxed') : '',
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

/** The VCT, EIS and SEIS terms in a tax year (FAT-98), from the settings with the case's and scenario's overrides. */
export function ventureTerms(year: number, overrides: readonly AssumptionOverride[] = [], caseId?: string, scenarioId?: string | null): VentureSettings {
  return ventureSettings(resolveYearConfig(year, { overrides: [...overrides], caseId, scenarioId: scenarioId ?? undefined }));
}

/** "30% income tax relief on up to £200,000 a year, kept if held 5 years." */
export function ventureTermsText(scheme: VentureScheme, t: VentureSettings): string {
  return `${pct(t.rate[scheme])} income tax relief on up to ${formatMoney(t.limit[scheme])} a year, kept if held ${t.holdingYears[scheme]} years.`;
}

/** A holding's existing subscriptions, oldest first. */
export function lotsFor(lots: readonly SubscriptionLot[], investmentId: string): SubscriptionLot[] {
  return lots.filter((l) => l.assetId === investmentId).sort((a, b) => a.subscriptionDate.localeCompare(b.subscriptionDate));
}

/** "15 January 2025 · £10,000 · 30% relief, £3,000 claimed 2024/25 · clock ends 15 January 2030", or "… · no relief". */
export function lotSummary(l: Pick<SubscriptionLot, 'subscriptionDate' | 'amount' | 'reliefRate' | 'reliefAmount' | 'claimTaxYear'>, scheme: VentureScheme, t: VentureSettings): string {
  const head = `${longDate(l.subscriptionDate)} · ${formatMoney(l.amount)}`;
  if (l.reliefRate == null) return `${head} · no relief`;
  const given = l.reliefAmount ?? l.reliefRate * l.amount;
  const ends = `${Number(l.subscriptionDate.slice(0, 4)) + t.holdingYears[scheme]}${l.subscriptionDate.slice(4)}`; // not-config: positions in an ISO date (YYYY-MM-DD)
  return `${head} · ${pct(l.reliefRate)} relief, ${formatMoney(given)} claimed ${l.claimTaxYear == null ? 'in no year' : taxYearLabel(l.claimTaxYear)} · clock ends ${longDate(ends)}`;
}

/** A scenario's new subscriptions to a holding, in the order they were added. */
export function subscriptionsFor(events: readonly ScenarioEvent[], scenarioId: string, investmentId: string): ScenarioEvent[] {
  return events.filter((e) => e.scenarioId === scenarioId && e.investmentId === investmentId && isInvestmentSubscription(e.eventType));
}

/** "Subscribe £20,000 in 2026/27" or "Subscribe £10,000 a year, 2027/28 to 2030/31, rising 3% a year · carried back". */
export function subscriptionSummary(e: Pick<ScenarioEvent, 'eventType' | 'params' | 'triggerValue'>): string {
  const p = eventParams(e);
  if (!p.ok) return `Subscription: can’t be read (${p.reason})`;
  if (p.eventType !== 'investment_subscription' || e.triggerValue == null) return 'Not a subscription';
  const x = p.params;
  const first = taxYearLabel(e.triggerValue);
  const back = x.carryBack ? ' · carried back' : '';
  if (x.endTaxYear == null || x.endTaxYear === e.triggerValue) return `Subscribe ${formatMoney(x.amount)} in ${first}${back}`;
  const rising = x.increase === 'none' ? '' : `, rising ${x.increase === 'cpi' ? 'with CPI' : `${pct(x.increaseRate ?? 0)} a year`}`;
  return `Subscribe ${formatMoney(x.amount)} a year, ${first} to ${taxYearLabel(x.endTaxYear)}${rising}${back}`;
}
