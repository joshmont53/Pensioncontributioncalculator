// Defined benefit pension helpers for the Pensions section (FAT-64). No components here, so Vite can hot-reload.

import { addMonths, longDate, taxYearLabel, taxYearOf, type DbIndexation, type DbPension, type Person } from '@calc/core/cashflow';
import { formatMoney } from '../format';

export const INDEXATION_LABELS: Record<DbIndexation, string> = { cpi: 'CPI', rpi: 'RPI', fixed: 'A fixed rate', none: 'None' };

const pct = (r: number) => `${Number((r * 100).toFixed(2))}%`;

/** "CPI, capped at 2.5%", "3% a year", "none". */
export function indexationText(type: DbIndexation, rate: number | null, cap: number | null): string {
  if (type === 'none') return 'none';
  if (type === 'fixed') return `${pct(rate ?? 0)} a year`;
  return cap == null ? INDEXATION_LABELS[type] : `${INDEXATION_LABELS[type]}, capped at ${pct(cap)}`;
}

/** The age it's taken: "62", "62 and 6 months", or the normal retirement age. */
export function dbStartAge(d: Pick<DbPension, 'normalRetirementAge' | 'startAgeYears' | 'startAgeMonths'>): string {
  if (d.startAgeYears == null) return String(d.normalRetirementAge);
  return d.startAgeMonths ? `${d.startAgeYears} and ${d.startAgeMonths} month${d.startAgeMonths === 1 ? '' : 's'}` : String(d.startAgeYears);
}

/** The day it starts (null if being paid, or no date of birth). */
export function dbStartDate(d: DbPension, person: Pick<Person, 'dateOfBirth'>): string | null {
  if (d.inPayment || !person.dateOfBirth) return null;
  const months = d.startAgeYears == null ? d.normalRetirementAge * 12 : d.startAgeYears * 12 + d.startAgeMonths;
  return addMonths(person.dateOfBirth, months);
}

/** One line for the list. */
export function dbPensionSummary(d: DbPension, person: Pick<Person, 'dateOfBirth'>): string {
  if (d.inPayment) {
    return [`Being paid: ${formatMoney(d.annualPension)} a year (${longDate(d.pensionAsAt)})`, `increases ${indexationText(d.increaseType, d.increaseRate, d.increaseCap)}`].join(' · ');
  }
  const start = dbStartDate(d, person);
  const parts = [
    `${formatMoney(d.annualPension)} a year at ${d.normalRetirementAge} (${longDate(d.pensionAsAt)})`,
    start ? `taken at ${dbStartAge(d)} on ${longDate(start)}` : `taken at ${dbStartAge(d)}`,
    `revalued ${indexationText(d.revaluationType, d.revaluationRate, d.revaluationCap)}`,
    `increases ${indexationText(d.increaseType, d.increaseRate, d.increaseCap)}`,
    d.taxFreeCash === 'maximum' ? 'the most tax-free cash' : d.taxFreeCash === 'amount' ? `${formatMoney(d.taxFreeCashAmount ?? 0)} tax-free cash` : null,
  ];
  return parts.filter(Boolean).join(' · ');
}

/** "From 2032/33" for the Income section's rows, or "Being paid". */
export function dbFirstYear(d: DbPension, person: Pick<Person, 'dateOfBirth'>, caseStartTaxYear: number): string {
  const start = dbStartDate(d, person);
  if (!start) return d.inPayment ? 'Being paid' : 'Needs a date of birth';
  const y = taxYearOf(start);
  return y < caseStartTaxYear ? 'Started before the projection' : `From ${taxYearLabel(y)}`;
}
