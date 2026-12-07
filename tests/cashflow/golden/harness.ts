// Golden-test harness (FAT-43). A golden fixture is a worked example, checked
// by hand or against HMRC, and signed off by the adviser. The runner feeds its
// inputs to the named calculator and compares every expected line to the penny.

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { formatMoney, roundPence } from '@calc/core/cashflow';

export const GoldenFixtureSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/, 'lower-case id, e.g. income-tax-001'),
  title: z.string().min(1),
  /** Plan phase the fixture belongs to, e.g. "0", "2", "3c". */
  phase: z.string().min(1),
  /** Name of a calculator in calculators.ts. */
  calculator: z.string().min(1),
  /** Tax year start year (2026 = 2026/27). */
  taxYear: z.number().int().min(2026),
  input: z.record(z.string(), z.unknown()),
  /** Expected output lines, £ to the penny. */
  expected: z.record(z.string(), z.number()),
  /** How the expected figures were worked out, step by step. */
  workings: z.array(z.string()).min(1),
  /** Where the method or figures come from (HMRC manual, calculator, gov.uk page). */
  source: z.string().min(1),
  /** Adviser sign-off; null until reviewed. */
  signedOff: z.object({ by: z.string().min(1), date: z.iso.date() }).nullable(),
});
export type GoldenFixture = z.infer<typeof GoldenFixtureSchema>;

/** A calculator takes a fixture's input and returns named output lines in £. */
export type GoldenCalculator = (input: Record<string, unknown>, taxYear: number) => Record<string, number>;

export interface LineResult {
  line: string;
  expected: number;
  actual: number | undefined;
  ok: boolean;
}

export const GOLDEN_DIR = join(__dirname);

export function loadFixtures(dir = GOLDEN_DIR): { file: string; fixture: GoldenFixture }[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((file) => {
      const raw = JSON.parse(readFileSync(join(dir, file), 'utf8'));
      const parsed = GoldenFixtureSchema.safeParse(raw);
      if (!parsed.success) {
        const issues = parsed.error.issues.map((i) => `  ${i.path.join('.') || '(root)'}: ${i.message}`).join('\n');
        throw new Error(`Invalid golden fixture ${file}:\n${issues}`);
      }
      if (`${parsed.data.id}.json` !== file) throw new Error(`Golden fixture ${file} has id "${parsed.data.id}"; the file must be named ${parsed.data.id}.json`);
      return { file, fixture: parsed.data };
    });
}

/** Compares every expected line to the penny. Lines the calculator didn't produce count as failures. */
export function compareLines(expected: Record<string, number>, actual: Record<string, number>): LineResult[] {
  return Object.entries(expected).map(([line, exp]) => {
    const act = actual[line];
    return { line, expected: exp, actual: act, ok: act !== undefined && roundPence(act) === roundPence(exp) };
  });
}

/** Readable per-line diff for a failing fixture. */
export function formatDiff(fixture: GoldenFixture, results: LineResult[]): string {
  const failing = results.filter((r) => !r.ok);
  const width = Math.max(4, ...failing.map((r) => r.line.length));
  const col = (s: string, w = 14) => s.padStart(w);
  const rows = failing.map((r) => {
    const actual = r.actual === undefined ? 'missing' : formatMoney(r.actual);
    const diff = r.actual === undefined ? '' : formatMoney(roundPence(r.actual) - roundPence(r.expected));
    return ` ${r.line.padEnd(width)} ${col(formatMoney(r.expected))} ${col(actual)} ${col(diff)}   ✗`;
  });
  const passing = results.length - failing.length;
  return [
    `${fixture.id}: ${fixture.title}`,
    ` ${'line'.padEnd(width)} ${col('expected')} ${col('actual')} ${col('diff')}`,
    ...rows,
    ` (${passing} other line${passing === 1 ? '' : 's'} match)`,
  ].join('\n');
}
