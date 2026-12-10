import type { Scenario } from '@calc/core/cashflow';

// Helpers for the scenario screens (no components, so Vite can hot-reload).

/** Same comparison as the database index scenarios_unique_name_per_case. */
const key = (name: string) => name.trim().toLowerCase();

/** True if a current (not archived) scenario other than `exceptId` already has this name. */
export function scenarioNameTaken(name: string, scenarios: Scenario[], exceptId?: string): boolean {
  return scenarios.some((s) => !s.archivedAt && s.id !== exceptId && key(s.name) === key(name));
}

/** "Retire at 60" → "Retire at 60 (copy)", or "(copy 2)", "(copy 3)"… if taken. */
export function suggestDuplicateName(name: string, scenarios: Scenario[]): string {
  const stem = `${name} (copy`;
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? `${stem})` : `${stem} ${n})`;
    if (!scenarioNameTaken(candidate, scenarios)) return candidate;
  }
}

/** Base first, then by sort order, then oldest first (as the repository lists them). */
export function sortScenarios(scenarios: Scenario[]): Scenario[] {
  return [...scenarios].sort(
    (a, b) => Number(b.isBase) - Number(a.isBase) || a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt),
  );
}

export const scenarioPath = (caseId: string, scenarioId: string) => `/cash-flow/cases/${caseId}/scenarios/${scenarioId}`;
/** A tax year's drill-down in a scenario (FAT-60). */
export const yearPath = (caseId: string, scenarioId: string, year: number) => `${scenarioPath(caseId, scenarioId)}/years/${year}`;
/** A fact section of the workspace on a page of its own (FAT-153), e.g. …/people. */
export const sectionPath = (caseId: string, scenarioId: string, section: 'people' | 'income' | 'pensions' | 'contributions' | 'assets' | 'liabilities') => `${scenarioPath(caseId, scenarioId)}/${section}`;

/** The badge on a plan the open scenario created (FAT-172). */
export const newInText = (scenarioName: string) => `New in ${scenarioName}`;
