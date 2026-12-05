// What the year drill-down shows (FAT-60), worked out from one projected
// year. Every figure comes from the engine: income amounts from its audit
// lines, tax from each person's tax detail. No components here, so Vite can
// hot-reload the screens.

import type { IncomeType, IncomeWithDetails, Person, ProjectionYear } from '@calc/core/cashflow';
import { formatPounds, formatRate } from './format';
import { INCOME_TYPE_LABELS, TAX_TREATMENT } from './labels';

export interface IncomeSourceRow {
  /** The audit line this row shows. */
  lineId: string;
  personId: string;
  incomeType: IncomeType;
  category: string;
  description: string;
  amount: number;
  treatment: (typeof TAX_TREATMENT)[IncomeType];
  escalation: string;
}

/** How an income rose this year, e.g. "Salary growth 3.5%". */
export function escalationText(income: Pick<IncomeWithDetails, 'escalationType' | 'escalationRate'>, economic: ProjectionYear['economic']): string {
  switch (income.escalationType) {
    case 'none': return '—';
    case 'cpi': return `CPI ${formatRate(economic.cpi)}`;
    case 'rpi': return `RPI ${formatRate(economic.rpi)}`;
    case 'earnings': return `Average earnings ${formatRate(economic.earnings)}`;
    case 'salary': return `Salary growth ${formatRate(economic.salaryGrowth)}`;
    case 'fixed': return `Fixed ${formatRate(income.escalationRate ?? 0)}`;
  }
}

/** The year's incomes, one row per income line, in the order of the clients. */
export function incomeSourceRows(year: ProjectionYear, incomes: IncomeWithDetails[]): IncomeSourceRow[] {
  const order = new Map(year.people.map((p, i) => [p.personId, i]));
  return year.lines
    .filter((l) => l.category === 'income' && l.incomeId && l.personId)
    .map((l) => {
      const income = incomes.find((i) => i.id === l.incomeId);
      if (!income) throw new Error(`Income ${l.incomeId} isn’t loaded`);
      return {
        lineId: l.id,
        personId: l.personId!,
        incomeType: income.incomeType,
        category: INCOME_TYPE_LABELS[income.incomeType],
        description: income.description ?? '—',
        amount: l.amount,
        treatment: TAX_TREATMENT[income.incomeType],
        escalation: escalationText(income, year.economic),
      };
    })
    .sort((a, b) => (order.get(a.personId) ?? 0) - (order.get(b.personId) ?? 0));
}

/**
 * What makes up a person's non-savings income, e.g. "Employment £60,000 +
 * Trading profit £19,000 = £79,000 non-savings income". `k` divides for
 * today's money.
 */
export function nonSavingsText(year: ProjectionYear, rows: IncomeSourceRow[], personId: string, k = 1): string | null {
  const mine = rows.filter((r) => r.personId === personId);
  const sum = (types: IncomeType[]) => mine.filter((r) => types.includes(r.incomeType)).reduce((t, r) => t + r.amount, 0);
  const allowance = year.lines.find((l) => l.personId === personId && l.label === 'Trading allowance')?.amount ?? 0;
  const parts: [string, number][] = [
    ['Employment', sum(['employment'])],
    ['Trading profit', sum(['self_employment']) - allowance],
    ['Partnership', sum(['partnership'])],
    ['Other', sum(['other_taxable'])],
  ];
  const used = parts.filter(([, v]) => v > 0);
  if (used.length === 0) return null;
  const total = used.reduce((t, [, v]) => t + v, 0);
  return `${used.map(([label, v]) => `${label} ${formatPounds(v / k)}`).join(' + ')} = ${formatPounds(total / k)} non-savings income`;
}

/** "Ann aged 45, Bob aged 48": living clients this year. */
export function agesText(year: ProjectionYear, people: Pick<Person, 'id' | 'firstName' | 'isClient'>[]): string {
  return people
    .filter((p) => p.isClient)
    .map((p) => ({ p, py: year.people.find((x) => x.personId === p.id) }))
    .filter(({ py }) => py?.alive && py.age != null)
    .map(({ p, py }) => `${p.firstName} aged ${py!.age}`)
    .join(', ');
}
