import { scenarioPath, sortScenarios } from '../scenarios';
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

// FAT-185: the sidebar's sections, as on the Sidebar board: Plan, then Facts.
// Each opens as a full page in the workspace; sections from later phases
// open a page that names when they arrive.

export type SectionKey =
  | 'cashflow' | 'goals' | 'compare' | 'stress-tests'
  | 'people' | 'income' | 'pensions' | 'contributions' | 'spending' | 'assets' | 'transfers' | 'liabilities' | 'protection';

/** Fact sections that are built, each with a page of its own. */
export type BuiltSection = 'people' | 'income' | 'pensions' | 'contributions' | 'assets' | 'liabilities';

export interface Section { key: SectionKey; label: string; group: 'plan' | 'facts'; later?: { when: string; what: string } }

export const SECTIONS: Section[] = [
  { key: 'cashflow', label: 'Cash flow', group: 'plan' },
  { key: 'goals', label: 'Goals', group: 'plan', later: { when: 'Phase 7b', what: 'Goals with a verdict for each scenario: are they met, partly met or missed.' } },
  { key: 'compare', label: 'Compare scenarios', group: 'plan', later: { when: 'Phase 7', what: 'Scenarios side by side: income, wealth, tax and what is left at the end.' } },
  { key: 'stress-tests', label: 'Stress tests', group: 'plan', later: { when: 'Phase 8c', what: 'Market falls, high inflation, early death and care costs, and Monte Carlo runs from each plan’s risk level.' } },
  { key: 'people', label: 'People', group: 'facts' },
  { key: 'income', label: 'Income', group: 'facts' },
  { key: 'pensions', label: 'Pensions', group: 'facts' },
  { key: 'contributions', label: 'Contributions', group: 'facts' },
  { key: 'spending', label: 'Spending', group: 'facts', later: { when: 'Phase 4', what: 'Spending, gifts and one-off costs, and how they are shared between the clients.' } },
  { key: 'assets', label: 'Assets', group: 'facts' },
  { key: 'transfers', label: 'Transfers', group: 'facts', later: { when: 'Next in this update', what: 'Transfers get a page of their own, one scenario at a time. Until then, set them up on each plan under Pensions and Assets.' } },
  { key: 'liabilities', label: 'Liabilities', group: 'facts' },
  { key: 'protection', label: 'Protection', group: 'facts', later: { when: 'Phase 4', what: 'Life cover, critical illness and income protection policies. Payouts are modelled in Phase 8.' } },
];

/** The address segment after the scenario: none for the cash flow (the scenario's own address). */
export const sectionSegment = (key: SectionKey): string => (key === 'cashflow' ? '' : key);

export function sectionPath(caseId: string, scenarioId: string, key: SectionKey): string {
  const segment = sectionSegment(key);
  return segment ? `${scenarioPath(caseId, scenarioId)}/${segment}` : scenarioPath(caseId, scenarioId);
}

/** A section from a later phase, by its address segment; null for anything else. */
export function laterSection(segment: string): Section | null {
  return SECTIONS.find((s) => s.later && sectionSegment(s.key) === segment) ?? null;
}

/** The section an old `?panel=` address meant (the slide-over before FAT-185); null if none. */
export function sectionForPanel(panel: string | null): SectionKey | null {
  if (panel === 'expenditure') return 'spending';
  const ok: string[] = ['people', 'income', 'pensions', 'contributions', 'assets', 'liabilities', 'goals', 'protection'];
  return panel && ok.includes(panel) ? (panel as SectionKey) : null;
}
