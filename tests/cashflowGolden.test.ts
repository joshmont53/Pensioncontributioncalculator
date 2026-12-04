import { describe, expect, it } from 'vitest';
import { CALCULATORS } from './cashflow/golden/calculators';
import { compareLines, formatDiff, GoldenFixtureSchema, loadFixtures, type GoldenFixture } from './cashflow/golden/harness';

// FAT-43: runs every golden fixture in tests/cashflow/golden/ through the
// calculator it names and compares each expected line to the penny.

const fixtures = loadFixtures();

describe('golden fixtures', () => {
  it('there is at least one fixture', () => {
    expect(fixtures.length).toBeGreaterThan(0);
  });

  it.each(fixtures.map(({ fixture }) => [fixture.id, fixture] as const))('%s', (_id, fixture) => {
    const calculator = CALCULATORS[fixture.calculator];
    if (!calculator) throw new Error(`${fixture.id}: unknown calculator "${fixture.calculator}" (see tests/cashflow/golden/calculators.ts)`);
    const results = compareLines(fixture.expected, calculator(fixture.input, fixture.taxYear));
    if (results.some((r) => !r.ok)) throw new Error(`\n${formatDiff(fixture, results)}`);
  });

  it('reports which fixtures still need adviser sign-off', () => {
    const unsigned = fixtures.filter(({ fixture }) => !fixture.signedOff).map(({ fixture }) => fixture.id);
    if (unsigned.length) console.info(`Golden fixtures awaiting sign-off: ${unsigned.join(', ')}`);
    expect(Array.isArray(unsigned)).toBe(true);
  });
});

describe('golden harness', () => {
  const fixture: GoldenFixture = {
    id: 'demo-001', title: 'Deliberately wrong', phase: '0', calculator: 'incomeTax.computeTax', taxYear: 2026,
    input: { nonDividendIncome: 60000 },
    expected: { personalAllowance: 12570, higherRateTax: 3892.8, totalTax: 11432, notProduced: 1 },
    workings: ['n/a'], source: 'test', signedOff: null,
  };

  it('a failing fixture shows a readable per-line diff', () => {
    const results = compareLines(fixture.expected, CALCULATORS[fixture.calculator](fixture.input, 2026));
    expect(formatDiff(fixture, results)).toBe(
      [
        'demo-001: Deliberately wrong',
        ' line                expected         actual           diff',
        ' higherRateTax      £3,892.80      £3,892.00         -£0.80   ✗',
        ' notProduced            £1.00        missing                  ✗',
        ' (2 other lines match)',
      ].join('\n'),
    );
  });

  it('compares to the penny: sub-penny float noise passes, a 1p difference fails', () => {
    expect(compareLines({ a: 0.3 }, { a: 0.1 + 0.2 })[0].ok).toBe(true);
    expect(compareLines({ a: 100 }, { a: 100.004 })[0].ok).toBe(true);
    expect(compareLines({ a: 100 }, { a: 100.01 })[0].ok).toBe(false);
  });

  it('rejects a malformed fixture with a clear message', () => {
    const bad = GoldenFixtureSchema.safeParse({ ...fixture, id: 'Bad Id', workings: [], signedOff: { by: 'x', date: 'yesterday' } });
    expect(bad.success).toBe(false);
    expect(bad.error!.issues.map((i) => i.path.join('.'))).toEqual(['id', 'workings', 'signedOff.date']);
  });
});
