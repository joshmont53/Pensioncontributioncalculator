// Annuity helpers for the Pensions section (FAT-65). No components here, so Vite can hot-reload.

import { longDate, taxYearLabel, taxYearOf, type Annuity, type Person } from '@calc/core/cashflow';
import { formatMoney } from '../format';
import { fullName } from './clients';
import { indexationText } from './dbPensions';

/** One line for the list: "£6,000 a year (1 June 2026) · increases RPI, capped at 5% · until 31 October 2031 · 5-year guarantee · 50% to Bob Smith". */
export function annuitySummary(a: Annuity, people: Pick<Person, 'id' | 'firstName' | 'lastName'>[] = []): string {
  const joint = a.jointLifePersonId ? people.find((p) => p.id === a.jointLifePersonId) : null;
  return [
    `${formatMoney(a.annualAmount)} a year (${longDate(a.amountAsAt)})`,
    a.increaseType === 'none' ? 'level' : `increases ${indexationText(a.increaseType, a.increaseRate, a.increaseCap)}`,
    a.endDate ? `until ${longDate(a.endDate)}` : 'for life',
    a.guaranteeYears ? `${a.guaranteeYears}-year guarantee` : null,
    a.jointLifeRate != null ? `${Number((a.jointLifeRate * 100).toFixed(2))}% to ${joint ? fullName(joint) : 'someone no longer in the household'}` : null,
  ].filter(Boolean).join(' · ');
}

/** For the Income section's rows: "Being paid", "Being paid, to 2031/32", or "Ended before the projection". */
export function annuityPeriod(a: Pick<Annuity, 'endDate'>, caseStartTaxYear: number): string {
  if (!a.endDate) return 'Being paid';
  const y = taxYearOf(a.endDate);
  return y < caseStartTaxYear ? 'Ended before the projection' : `Being paid, to ${taxYearLabel(y)}`;
}
