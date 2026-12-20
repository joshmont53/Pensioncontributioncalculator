// Income screen helpers (FAT-56). No components, so Vite can hot-reload.

import { isCapitalInflow, MAX_TAX_YEAR, PAYMENTS_PER_YEAR, taxYearLabel, type IncomeWithDetails, type Person } from '@calc/core/cashflow';
import { ESCALATION_LABELS, PER_FREQUENCY } from './labels';
import { formatMoney, formatRate } from '../format';

/** How many tax years the first/last year dropdowns offer after the case's first year. */
const YEARS_OFFERED = 70;

/** Tax years an income can start or end in: the case's first year onwards (plus a saved year outside that). */
export function incomeYearChoices(caseStartTaxYear: number, keep: (number | null)[] = []): number[] {
  const last = Math.min(caseStartTaxYear + YEARS_OFFERED, MAX_TAX_YEAR);
  const years = new Set<number>();
  for (let y = caseStartTaxYear; y <= last; y++) years.add(y);
  for (const k of keep) if (k != null) years.add(k);
  return [...years].sort((a, b) => a - b);
}

/**
 * A person's regular income a year, for their group's total on the Income page (FAT-186): each income running in
 * `year`, a year's payments plus any bonus, in today's money. One-offs, money received and rent (which may be set as
 * a yield, so has no amount) are left out.
 */
export function annualIncomeTotal(incomes: IncomeWithDetails[], year: number): number {
  return incomes
    .filter((i) => i.frequency !== 'one_off' && !isCapitalInflow(i.incomeType) && i.incomeType !== 'rental')
    .filter((i) => (i.startTaxYear == null || i.startTaxYear <= year) && (i.endTaxYear == null || i.endTaxYear >= year))
    .reduce((t, i) => t + i.amount * PAYMENTS_PER_YEAR[i.frequency] + (i.employment?.bonusAmount ?? 0), 0);
}

/**
 * Reads a typed £ amount: "55,000", "£1,234.50". Blank → undefined (so the
 * schema says "Enter …"); anything that isn't a number → NaN (also rejected).
 */
export function parseMoney(text: string): number | undefined {
  const cleaned = text.replace(/[£,\s]/g, '');
  if (cleaned === '') return undefined;
  return /^-?\d*\.?\d+$/.test(cleaned) ? Number(cleaned) : Number.NaN;
}

/** Reads a typed percentage as a decimal fraction: "3" or "3%" → 0.03. Same rules as parseMoney. */
export function parsePercent(text: string): number | undefined {
  const cleaned = text.replace(/[%\s]/g, '');
  if (cleaned === '') return undefined;
  if (!/^-?\d*\.?\d+$/.test(cleaned)) return Number.NaN;
  return Math.round(Number(cleaned) * 10_000) / 1_000_000; // numeric(9,6) in the database
}

/** A fraction as typed into the box: 0.03 → "3". */
export const percentInput = (rate: number | null) => (rate == null ? '' : String(Number((rate * 100).toFixed(4))));

/** "2026/27 onwards", "2026/27 to 2035/36", "until 2035/36", "in 2028/29" (one-off) or "every year" (no years). */
export function incomeYearsText(i: Pick<IncomeWithDetails, 'frequency' | 'startTaxYear' | 'endTaxYear'>, caseStartTaxYear: number): string {
  if (i.frequency === 'one_off') return `in ${taxYearLabel(i.startTaxYear ?? caseStartTaxYear)}`;
  if (i.startTaxYear != null && i.endTaxYear != null) return `${taxYearLabel(i.startTaxYear)} to ${taxYearLabel(i.endTaxYear)}`;
  if (i.startTaxYear != null) return `${taxYearLabel(i.startTaxYear)} onwards`;
  if (i.endTaxYear != null) return `until ${taxYearLabel(i.endTaxYear)}`;
  return 'every year';
}

/**
 * "£4,000 a month · 2026/27 onwards · rises with salary growth". An income that ends at retirement (FAT-199) says so
 * with `retirementEnd`: "£62,000 a year · ends at retirement (60 in this scenario) · rises with salary growth".
 */
export function incomeSummary(i: IncomeWithDetails, caseStartTaxYear: number, retirementEnd?: string): string {
  // rent as a yield follows the property's value (FAT-163); its escalation is for the expenses
  if (i.rental?.grossYield != null) {
    return [`${formatRate(i.rental.grossYield)} gross yield on the property’s value`, incomeYearsText(i, caseStartTaxYear), 'rises with the property’s value'].join(' · ');
  }
  const years = i.endAtRetirement && retirementEnd
    ? `${i.startTaxYear != null ? `from ${taxYearLabel(i.startTaxYear)}, ` : ''}${retirementEnd}`
    : incomeYearsText(i, caseStartTaxYear);
  const parts = [`${formatMoney(i.amount)} ${i.frequency === 'one_off' ? '' : PER_FREQUENCY[i.frequency]}`.trim(), years];
  // a one-off in a later year is uprated to that year; "no increase" is only worth saying for regular income
  if (i.escalationType !== 'none' || i.frequency !== 'one_off') parts.push(riseText(i));
  return parts.join(' · ');
}

/** "no increase", "rises 3% a year", "rises with CPI". */
export function riseText(i: Pick<IncomeWithDetails, 'escalationType' | 'escalationRate'>): string {
  if (i.escalationType === 'none') return 'no increase';
  if (i.escalationType === 'fixed') return `rises ${formatRate(i.escalationRate ?? 0)} a year`;
  return `rises with ${ESCALATION_LABELS[i.escalationType].replace(/^[A-Z][a-z]/, (s) => s.toLowerCase())}`;
}

/**
 * People who can receive an income: the household's current clients (only
 * clients are modelled), plus anyone an existing income already names.
 */
export function incomeRecipients(people: Person[], keepPersonId?: string | null): Person[] {
  return people.filter((p) => (p.isClient && !p.archivedAt) || p.id === keepPersonId);
}

/** "From Flat 2 · 1 void month a year · £2,400 expenses a year" (FAT-78). */
export function rentalText(
  r: { voidMonths: number | null; annualExpenses: number; rentARoom?: boolean; grossYield?: number | null },
  propertyName: string, expensesRise?: string,
): string {
  return [
    `From ${propertyName}`,
    r.rentARoom ? 'a room in the owners’ home (rent-a-room)' : '',
    r.voidMonths == null ? 'void months from the setting' : `${r.voidMonths} void month${r.voidMonths === 1 ? '' : 's'} a year`,
    r.annualExpenses > 0 ? `${formatMoney(r.annualExpenses)} expenses a year${r.grossYield != null && expensesRise ? `, ${expensesRise}` : ''}` : 'no expenses',
  ].filter(Boolean).join(' · ');
}
