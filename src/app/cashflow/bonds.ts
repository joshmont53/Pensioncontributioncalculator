// Investment bonds and their withdrawals (FAT-93), for the Assets section. No components here, so Vite can hot-reload.

import { BOND_WRAPPER_LABELS, bondStartDate, surrenderGain, type AssetYear, eventParams, isBondWithdrawal, longDate, resolveYearConfig, taxYearLabel, type AssumptionOverride, type Bond, type Person, type ScenarioEvent } from '@calc/core/cashflow';
import { formatMoney } from '../format';
import { ownersText } from './cashAccounts';

const pct = (r: number) => `${Number((r * 100).toFixed(2))}%`; // not-config: as a percentage, to 2 decimal places

export { BOND_WRAPPER_LABELS };

/** The withdrawal allowance's terms from the settings: a share of each premium a policy year, for so many years. */
export interface BondAllowanceTerms {
  rate: number;
  years: number;
  /** "5%", for the wording. */
  rateText: string;
}

/**
 * The allowance terms in a tax year, from the settings with the case's and scenario's overrides (`bonds.allowanceRate`,
 * `bonds.allowanceYears`). With no overrides given, the tax tables' values.
 */
export function bondAllowanceTerms(year: number, overrides: readonly AssumptionOverride[] = [], caseId?: string, scenarioId?: string): BondAllowanceTerms {
  const v = resolveYearConfig(year, { overrides: [...overrides], caseId, scenarioId }).values;
  const rate = Number(v['bonds.allowanceRate']);
  return { rate, years: Number(v['bonds.allowanceYears']), rateText: pct(rate) };
}

/**
 * One line for the list: "£120,000 (1 June 2026) · started 1 July 2020 · premiums £100,000 in 20 segments · £10,000 withdrawn
 * to date · growth at the investment bond return setting · Ann Smith".
 */
export function bondSummary(b: Pick<Bond, 'value' | 'valueAsAt' | 'premiums' | 'withdrawalsToDate' | 'gainsTaxed' | 'growthRate' | 'annualCharge' | 'owners'>, people: Person[]): string {
  const paid = b.premiums.reduce((t, p) => t + p.amount, 0);
  const segments = b.premiums.reduce((t, p) => t + p.segments, 0);
  return [
    `${formatMoney(b.value)} (${longDate(b.valueAsAt)})`,
    // a scenario's new bond (FAT-172) has no premiums: its money comes from transfers
    b.premiums.length === 0 ? 'no premiums: its money comes from transfers' : `started ${longDate(bondStartDate(b))}`,
    b.premiums.length === 0 ? '' : `${b.premiums.length > 1 ? `${b.premiums.length} premiums` : 'premium'} ${formatMoney(paid)} in ${segments} segment${segments === 1 ? '' : 's'}`,
    b.withdrawalsToDate > 0 ? `${formatMoney(b.withdrawalsToDate)} withdrawn to date` : '',
    b.gainsTaxed > 0 ? `${formatMoney(b.gainsTaxed)} of gains already taxed` : '',
    b.growthRate == null ? 'growth at the investment bond return setting' : `growth ${pct(b.growthRate)} a year`,
    b.annualCharge ? `${pct(b.annualCharge)} charges` : '',
    ownersText(b, people),
  ].filter(Boolean).join(' · ');
}

/** A scenario's withdrawal plans from a bond, in the order they were added. */
export function withdrawalsFor(events: readonly ScenarioEvent[], scenarioId: string, bondId: string): ScenarioEvent[] {
  return events.filter((e) => e.scenarioId === scenarioId && e.bondId === bondId && isBondWithdrawal(e.eventType));
}

/** One line for a plan: "Withdraw 5% of the premiums a year, 2027/28 to 2046/47", "Withdraw £10,000 in 2030/31, cashing in whole segments" or "Surrender everything in 2035/36". */
export function withdrawalSummary(e: Pick<ScenarioEvent, 'eventType' | 'params' | 'triggerValue'>): string {
  const p = eventParams(e);
  if (!p.ok) return `Withdrawal: can’t be read (${p.reason})`;
  if (p.eventType !== 'bond_withdrawal' || e.triggerValue == null) return 'Not a withdrawal';
  const x = p.params;
  const first = taxYearLabel(e.triggerValue);
  if (x.basis === 'all') return `Surrender everything in ${first}`;
  const how = x.method === 'segments' ? ', cashing in whole segments' : '';
  const what = x.basis === 'premiums' ? `${pct(x.rate ?? 0)} of the premiums` : formatMoney(x.amount ?? 0);
  if (x.endTaxYear == null || x.endTaxYear === e.triggerValue) return `Withdraw ${what} in ${first}${how}`;
  const rising = x.basis === 'amount' && x.increase !== 'none' ? `, rising ${x.increase === 'cpi' ? 'with CPI' : `${pct(x.increaseRate ?? 0)} a year`}` : '';
  return `Withdraw ${what} a year, ${first} to ${taxYearLabel(x.endTaxYear)}${rising}${how}`;
}

/** The allowance tracker (FAT-96): withdrawn so far, available now and still to come from the premiums held. */
export interface BondAllowanceTracker {
  withdrawn: number;
  available: number;
  toCome: number;
  /** All three: what the allowance gives over the bond's life, less what went with segments cashed in. */
  total: number;
}

export function bondAllowanceTracker(a: AssetYear): BondAllowanceTracker | null {
  const b = a.bond;
  if (!b || b.surrendered || a.closing <= 0) return null;
  const withdrawn = b.withdrawalsToDate;
  const available = b.allowance.carriedForward;
  const toCome = b.allowance.toCome;
  return { withdrawn, available, toCome, total: withdrawn + available + toCome };
}

/** A row of the "gain if cashed in" table (FAT-96): cashing in this many whole segments at the end of the year. */
export interface BondEncashmentRow {
  segments: number;
  of: number;
  /** What they're worth, their share of the premiums, of the withdrawals before and of the gains already taxed. */
  value: number;
  premiums: number;
  withdrawalsBefore: number;
  gainsBefore: number;
  /** The chargeable event gain (ITTOIA 2005 s491), never below nil. */
  gain: number;
}

/**
 * The gain if whole segments were cashed in at the end of the year, at their value then: one segment, half of them and
 * all of them. Segments are equal shares of the bond (agreed for FAT-94), so the gain is the same share of the whole.
 */
export function bondEncashmentRows(a: AssetYear): BondEncashmentRow[] {
  const b = a.bond;
  if (!b || b.surrendered || a.closing <= 0 || b.segments <= 0) return [];
  const n = b.segments;
  const counts = [...new Set([1, Math.floor(n / 2), n])].filter((k) => k >= 1).sort((x, y) => x - y); // not-config(not a tax figure): one, half and all segments
  return counts.map((k) => {
    const x = surrenderGain(k / n, a.closing, { withdrawalsToDate: b.withdrawalsToDate, premiums: b.premiumsPaid, gainsTaxed: b.gainsToDate });
    return { segments: k, of: n, value: x.proceeds, premiums: x.premiums, withdrawalsBefore: x.withdrawalsBefore, gainsBefore: x.gainsBefore, gain: x.gain };
  });
}
