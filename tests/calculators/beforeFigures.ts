import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// FAT-157 moved both calculators to one page. tests/fixtures/calculators-before
// holds the snapshots recorded against the old input and results pages, unchanged.
// For the same inputs, every figure the old page showed must still be on the new page.

/** The old page's visible text for each recorded case, by test name. */
export function beforeTexts(file: 'pension' | 'studentLoan'): Map<string, string> {
  const raw = readFileSync(join(__dirname, '..', 'fixtures', 'calculators-before', `${file}.snap`), 'utf8');
  const out = new Map<string, string>();
  for (const m of raw.matchAll(/exports\[`(.+?) 1`\] = `\n"([\s\S]*?)"\n`;/g)) out.set(m[1], m[2]);
  return out;
}

/** Money ("£1,234"), percentages ("20%", "3.25%") and years ("2048", "2024/25") in a page's text. */
export function figures(text: string): Set<string> {
  return new Set(text.match(/£[\d,]+(?:\.\d+)?|\d+(?:\.\d+)?%|\b(?:19|20)\d\d(?:\/\d\d)?\b/g) ?? []);
}

/** The figures the old page showed that the new page doesn't. */
export function missingFigures(before: string, after: string): string[] {
  const now = figures(after);
  return [...figures(before)].filter((f) => !now.has(f));
}
