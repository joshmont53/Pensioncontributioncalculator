// Helpers for the case screens (no components, so Vite can hot-reload).

export const casePath = (id: string) => `/cash-flow/cases/${id}`;

/** "Model 2026" → "Model 2027" (the last year in the name, plus one); otherwise "<name> (copy)". */
export function suggestCloneName(name: string): string {
  const years = [...name.matchAll(/\b(19|20)\d{2}\b/g)];
  const last = years.at(-1);
  if (!last || last.index === undefined) return `${name} (copy)`;
  const next = String(Number(last[0]) + 1);
  return name.slice(0, last.index) + next + name.slice(last.index + last[0].length);
}

/** Tax years to offer around a valuation date's tax year: two before, three after. */
export function taxYearChoices(around: number): number[] {
  return Array.from({ length: 6 }, (_, i) => around - 2 + i);
}
