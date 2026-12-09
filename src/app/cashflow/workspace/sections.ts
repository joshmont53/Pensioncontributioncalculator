import { sortScenarios } from '../scenarios';
import type { Scenario } from '@calc/core/cashflow';

// The workspace's fact sections (FAT-153). No components here, so Vite can hot-reload.

export type FactSection = 'people' | 'income' | 'pensions' | 'contributions' | 'expenditure' | 'assets' | 'liabilities' | 'protection' | 'goals';

/** Sections that exist now open an editor (Assets: cash accounts from FAT-73, property from FAT-78, general investment accounts from FAT-89; ISAs and other assets in Phase 5. Liabilities: student loans from FAT-86; mortgages and other loans in Phase 4); the rest are placeholders naming when they arrive (see the plan in data-model.md §6). */
export const FACT_SECTIONS: { key: FactSection; label: string; later?: { when: string; what: string } }[] = [
  { key: 'people', label: 'People' },
  { key: 'income', label: 'Income' },
  { key: 'pensions', label: 'Pensions' },
  { key: 'contributions', label: 'Contributions' },
  { key: 'expenditure', label: 'Expenditure', later: { when: 'Phase 4', what: 'Spending, gifts and one-off costs, and how they are shared between the clients.' } },
  { key: 'assets', label: 'Assets' },
  { key: 'liabilities', label: 'Liabilities' },
  { key: 'protection', label: 'Protection', later: { when: 'Phase 4', what: 'Life cover, critical illness and income protection policies. Payouts are modelled in Phase 8.' } },
  { key: 'goals', label: 'Goals', later: { when: 'Not scheduled yet', what: 'Goals aren’t in a phase of the plan yet.' } },
];

export const isFactSection = (v: string | null): v is FactSection => FACT_SECTIONS.some((s) => s.key === v);

/** Sections that can open on a page of their own (in a new tab). */
export type PageSection = 'people' | 'income' | 'pensions' | 'contributions' | 'assets' | 'liabilities';

/** The scenario a case opens on: its base, else its first current scenario, else its first. */
export function openingScenario(scenarios: Scenario[]): Scenario | null {
  const current = sortScenarios(scenarios.filter((s) => !s.archivedAt));
  return current.find((s) => s.isBase) ?? current[0] ?? sortScenarios(scenarios)[0] ?? null;
}
