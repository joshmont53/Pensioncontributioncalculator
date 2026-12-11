import {
  CONTRIBUTION_METHOD_LABELS, PAYMENTS_PER_YEAR,
  type Annuity, type Contribution, type DbPension, type DcPension, type StatePension,
} from '@calc/core/cashflow';
import { formatMoney } from '../format';

// The Pensions page's rows and group totals, as the FactPensions board (FAT-187).

const pct = (r: number) => `${Number((r * 100).toFixed(2))}%`;

/** A person's group total: "£150,000 + State Pension", "Defined benefit + annuity". Pots new in a scenario aren't counted. */
export function pensionGroupTotal(r: { dc: DcPension[]; db: DbPension[]; state: StatePension[]; annuities: Annuity[] }): string {
  const pots = r.dc.filter((d) => d.scenarioId == null).reduce((t, d) => t + d.fundValue, 0);
  const parts = [
    pots > 0 ? formatMoney(pots) : null,
    r.db.length > 0 ? 'defined benefit' : null,
    r.state.length > 0 ? 'State Pension' : null,
    r.annuities.length > 0 ? 'annuity' : null,
  ].filter((x): x is string => x != null);
  const text = parts.join(' + ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A State Pension's value a year, when it's a weekly amount (a forecast, or the basic and additional being paid). */
export function statePensionValue(sp: StatePension): string {
  const weekly = sp.forecastWeekly ?? (sp.basicWeekly != null ? sp.basicWeekly + (sp.additionalWeekly ?? 0) : null);
  return weekly == null ? '' : `${formatMoney(Math.round(weekly * PAYMENTS_PER_YEAR.weekly))} a year`;
}

/** "£12,000 a year" for a scheme or an annuity. */
export const perYear = (amount: number) => `${formatMoney(amount)} a year`;

/**
 * A contribution, as a tag on its pot: "Contributions: 14.5% of salary", or
 * "Contributions: £4,000 a year net, relief at source".
 */
export function contributionTag(c: Contribution): string {
  const values = [[c.employeeBasis, c.employeeValue], [c.employerBasis, c.employerValue]] as const;
  const given = values.filter(([b, v]) => b != null && v != null) as unknown as [string, number][];
  if (given.length > 0 && given.every(([b]) => b === 'percent')) {
    return `Contributions: ${pct(given.reduce((t, [, v]) => t + v, 0))} of salary`;
  }
  const a = given.filter(([b]) => b === 'amount').reduce((t, [, v]) => t + v, 0) * PAYMENTS_PER_YEAR[c.frequency];
  const net = c.employeeAmountIsNet ? ' net' : '';
  return `Contributions: ${formatMoney(a)}${c.frequency === 'one_off' ? '' : ' a year'}${net}, ${CONTRIBUTION_METHOD_LABELS[c.method].toLowerCase()}`;
}
