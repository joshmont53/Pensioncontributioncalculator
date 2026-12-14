import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ECONOMIC_ASSUMPTIONS, TAX_KEYS, TAX_TABLE, type TaxKeyDef } from '@calc/core/cashflow';

// FAT-53: the calculation code must take every rate, threshold and allowance
// from the settings, never as a number typed into the code. Data files are
// where those numbers belong, so they're left out. Any other number needs a
// reason on the same line: `// not-config: <reason>`. A number that is also a
// published tax figure needs `// not-config(not a tax figure): <reason>`, so a
// real tax figure can't slip in under a general reason.

const ROOT = 'packages/core/src/cashflow';
/** Where tax figures, economic defaults and life tables are meant to live. */
const DATA_FILES = new Set(['taxTables/data.ts', 'taxTables/sources.ts', 'config/economic.ts', 'funding/settings.ts', 'lifeExpectancy/onsCohort.ts', 'statePension/spaTables.ts', 'statePension/rules.ts', 'dbPension/rules.ts', 'dcPension/rules.ts', 'lumpSumAllowance/rules.ts']);
/** Plain arithmetic: nothing, one, halves and percentages. */
const ALLOWED = new Set([0, 1, 2, 100]);

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : []));

/** Numbers written in a line of code, ignoring comments, strings and regular expressions' digit counts. */
function numbersIn(line: string): number[] {
  if (/^\s*(\*|\/\*|\/\/)/.test(line)) return [];
  const code = line
    .replace(/\/\/.*$/, '')
    .replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`/g, "''");
  return [...code.matchAll(/(?<![\w.$])(\d[\d_]*(?:\.\d+)?(?:e-?\d+)?)(?![\w.])/g)].map((m) => Number(m[1].replace(/_/g, '')));
}

/** Every published or default figure: tax table values (other than 0, 1, 2 and 100) and economic defaults. */
const KNOWN = new Map<number, string>();
for (const key of TAX_KEYS) {
  for (const s of (TAX_TABLE[key] as TaxKeyDef).segments) {
    if (typeof s.value === 'number' && !ALLOWED.has(s.value) && !KNOWN.has(s.value)) KNOWN.set(s.value, key);
  }
}
for (const [key, a] of Object.entries(ECONOMIC_ASSUMPTIONS)) {
  for (const d of a.defaults) if ('value' in d && !KNOWN.has(d.value)) KNOWN.set(d.value, key);
}

function problems(file: string, text: string): string[] {
  const out: string[] = [];
  text.split('\n').forEach((line, i) => {
    const where = `${file}:${i + 1}`;
    for (const n of numbersIn(line)) {
      if (ALLOWED.has(n)) continue;
      const known = KNOWN.get(n);
      if (known && !/\/\/ not-config\(not a tax figure\): \S/.test(line)) {
        out.push(`${where}: ${n} is the same as ${known}. Read it from the settings (or mark the line "// not-config(not a tax figure): why")`);
      } else if (!known && !/\/\/ not-config(\([^)]*\))?: \S/.test(line)) {
        out.push(`${where}: ${n} is typed into the code. Read it from the settings, or mark the line "// not-config: why"`);
      }
    }
  });
  return out;
}

describe('no hard-coded values in the calculation code', () => {
  const scanned = files(ROOT).map((f) => relative(ROOT, f)).filter((f) => !DATA_FILES.has(f));

  it('scans the calculation code and leaves out only the data files', () => {
    expect(scanned.length).toBeGreaterThan(20);
    expect(scanned).toContain('taxTables/resolve.ts');
    expect(scanned).toContain('config/resolve.ts');
    for (const f of DATA_FILES) expect(files(ROOT).map((x) => relative(ROOT, x))).toContain(f);
  });

  it('every number is plain arithmetic or has a reason', () => {
    const found = scanned.flatMap((f) => problems(f, readFileSync(join(ROOT, f), 'utf8')));
    expect(found).toEqual([]);
  });

  it('catches a tax figure, a rate and an unexplained number', () => {
    expect(problems('x.ts', 'const pa = 12570;')).toEqual([
      'x.ts:1: 12570 is the same as incomeTax.personalAllowance. Read it from the settings (or mark the line "// not-config(not a tax figure): why")',
    ]);
    expect(problems('x.ts', 'const tax = income * 0.4; // not-config: higher rate')).toHaveLength(1); // a plain reason doesn't cover a tax figure
    expect(problems('x.ts', 'const weeks = 52;')).toHaveLength(1);
    expect(problems('x.ts', 'const weeks = 52; // not-config: weeks in a year')).toEqual([]);
    expect(problems('x.ts', "const s = 'Allowance 12570'; // 0.45 in a comment")).toEqual([]);
    expect(problems('x.ts', 'const half = x / 2 * 100;')).toEqual([]);
    expect(problems('x.ts', 'const big = 1_000_000;')).toHaveLength(1);
  });
});
