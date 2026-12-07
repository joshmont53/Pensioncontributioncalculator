import { describe, expect, it } from 'vitest';
import {
  checkInvariants, dcPensionAssetId, formatViolations, project, resolveConfig, smallPotBlock, withdrawFromPot,
  type CaseFacts, type DcPensionFacts, type ProjectPerson, type Projection, type ScenarioChoice,
} from '@calc/core/cashflow';

// FAT-160: small pot lump sums (HMRC PTM063700; SI 2009/1171 regulations 11, 11A and 12).
// The whole pot in one payment, no more than £10,000 (a setting) on 6 April of its year; a quarter of the
// uncrystallised part tax-free and the rest taxed as pension income; no Lump Sum Allowance used; not an MPAA
// trigger. At most 3 from personal pensions in a lifetime; workplace and SSAS pots (occupational) aren't counted.

const CASE = '00000000-0000-4000-8000-0000000000c1';
const BASE = { id: '00000000-0000-4000-8000-0000000000d1', caseId: CASE, isBase: true };
// Ann, born 6 April 1966: 60 on 6 April 2026, the projection's first day; ages are on 6 April.
const ann: ProjectPerson = {
  id: 'p1', firstName: 'Ann', lastName: 'Smith', dateOfBirth: '1966-04-06', sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null,
};
const pot = (id: string, fundValue: number, over: Partial<DcPensionFacts> = {}): DcPensionFacts => ({
  id, personId: 'p1', provider: `Pot ${id}`, pensionType: 'personal', fundValue, valueAsAt: '2026-06-01', crystallisedValue: 0,
  growthRate: null, annualCharge: null, protectedPensionAge: null, tfcRate: null, ...over,
});
const facts = (dcPensions: DcPensionFacts[], smallPotsTaken = 0, over: Partial<CaseFacts> = {}): CaseFacts => ({
  caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people: [ann],
  profiles: [{ personId: 'p1', ageAtDeath: 90, smallPotsTaken }], incomes: [], dcPensions, ...over,
});
let n = 0;
const event = (eventType: ScenarioChoice['eventType'], age: number, params: Record<string, unknown>, dcPensionId: string): ScenarioChoice => ({
  id: `e${++n}`, eventType, statePensionId: null, dbPensionId: null, dcPensionId, triggerKind: 'age', triggerValue: age, sortOrder: 0, params,
});
const smallPot = (dcPensionId: string, age = 60) => event('dc_small_pot', age, {}, dcPensionId);

const run = (f: CaseFacts, events: ScenarioChoice[]): Projection => {
  n = 0;
  const p = project(f, { ...BASE, events }, { overrides: [] });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const y = (p: Projection, year: number) => p.years.find((x) => x.year === year)!;
const line = (p: Projection, year: number, id: string) => y(p, year).lines.find((l) => l.id === `${year}:${id}`);
const asset = (p: Projection, year: number, id: string) => y(p, year).assets.find((a) => a.assetId === dcPensionAssetId(id))!;
const person = (p: Projection, year: number) => y(p, year).people.find((x) => x.personId === 'p1')!;
const paid = (p: Projection, year: number, id: string) => asset(p, year, id).withdrawals;

describe('paying a small pot', () => {
  it('pays the whole pot: a quarter tax-free, the rest taxed as pension income', () => {
    const p = run(facts([pot('a', 8_000)]), [smallPot('a')]);
    expect(paid(p, 2026, 'a')).toBe(8_000);
    expect(asset(p, 2026, 'a').closing).toBe(0);
    expect(line(p, 2026, 'income:dc-tax-free-cash:a')?.amount).toBe(2_000);
    expect(line(p, 2026, 'income:dc-pension:a')).toMatchObject({
      amount: 6_000,
      explanation: 'Small pot lump sum of £8,000.00, the whole pot: £6,000.00, the taxable 75% of the uncrystallised part; it doesn’t trigger the money purchase annual allowance. Taxed as pension income, with no National Insurance.',
    });
    expect(line(p, 2026, 'income:dc-tax-free-cash:a')?.explanation).toBe(
      'Small pot lump sum of £8,000.00: 25% of the £8,000.00 uncrystallised, £2,000.00, using none of the Lump Sum Allowance. Not taxed.',
    );
    // £6,000 is under the personal allowance
    expect(person(p, 2026)).toMatchObject({ grossIncome: 8_000, tax: 0 });
    // only once
    expect(paid(p, 2027, 'a')).toBe(0);
  });

  it('a crystallised part is taxed in full', () => {
    // £9,000 with £4,000 crystallised: 25% of the £5,000 uncrystallised tax-free (£1,250); £7,750 taxed
    const p = run(facts([pot('a', 9_000, { crystallisedValue: 4_000 })]), [smallPot('a')]);
    expect(line(p, 2026, 'income:dc-tax-free-cash:a')?.amount).toBe(1_250);
    expect(line(p, 2026, 'income:dc-pension:a')?.amount).toBe(7_750);
    expect(line(p, 2026, 'income:dc-pension:a')?.explanation).toMatch(/and all £4,000.00 crystallised/);
  });

  it('uses none of the Lump Sum Allowance and doesn’t trigger the MPAA', () => {
    // all the LSA used already: a UFPLS would be taxed in full, but a small pot still pays its quarter tax-free
    const p = run(facts([pot('a', 8_000)], 0, { profiles: [{ personId: 'p1', ageAtDeath: 90, lsaUsed: 268_275, lsdbaUsed: 268_275 }] }), [smallPot('a')]);
    expect(line(p, 2026, 'income:dc-tax-free-cash:a')?.amount).toBe(2_000);
    expect(line(p, 2026, 'note:p1:lump-sum-allowance')).toBeUndefined();
    expect(person(p, 2026).mpaa).toBeUndefined();
    expect(p.warnings.filter((w) => /money purchase annual allowance|Lump Sum Allowance/.test(w))).toEqual([]);
  });

  it('is paid last in its year, taking what other plans leave', () => {
    const p = run(facts([pot('a', 8_000)]), [smallPot('a'), event('dc_ufpls', 60, { annualAmount: 2_000, endAge: null, increase: 'none', increaseRate: null }, 'a')]);
    // UFPLS £2,000 (£500 tax-free), then the £6,000 left (£1,500 tax-free)
    expect(paid(p, 2026, 'a')).toBe(8_000);
    expect(line(p, 2026, 'income:dc-tax-free-cash:a')?.amount).toBe(2_000);
  });
});

describe('when it can’t be paid: skipped, with a warning, and the pot stays', () => {
  it('over the limit on 6 April', () => {
    const p = run(facts([pot('a', 12_000)]), [smallPot('a')]);
    expect(paid(p, 2026, 'a')).toBe(0);
    expect(asset(p, 2026, 'a').closing).toBeCloseTo(12_600, 9);
    expect(p.warnings).toContain('Ann Smith’s small pot plan (from 60) for the Pot a pension isn’t used: the pot is worth £12,000.00 on 6 April 2026, more than the £10,000.00 a small pot can be. Choose another withdrawal.');
  });

  it('grown over the limit by its year', () => {
    // £9,800 growing 5% a year: £10,804.50 on 6 April 2028
    const p = run(facts([pot('a', 9_800)]), [smallPot('a', 62)]);
    expect(paid(p, 2028, 'a')).toBe(0);
    expect(p.warnings.some((w) => /worth £10,804.50 on 6 April 2028/.test(w))).toBe(true);
  });

  it('the three personal pots used, counting those before the case', () => {
    const p = run(facts([pot('a', 5_000), pot('b', 5_000)], 2), [smallPot('a'), smallPot('b', 61)]);
    expect(paid(p, 2026, 'a')).toBe(5_000);
    expect(paid(p, 2027, 'b')).toBe(0);
    expect(p.warnings).toContain('Ann Smith’s small pot plan (from 61) for the Pot b pension isn’t used: Ann Smith has already taken the 3 small pots allowed from personal pensions (counting any before the case). Choose another withdrawal.');
  });

  it('workplace and SSAS pots don’t count towards the three', () => {
    const p = run(
      facts([pot('a', 5_000, { pensionType: 'workplace' }), pot('b', 5_000, { pensionType: 'ssas' }), pot('c', 5_000, { pensionType: 'sipp' })], 3),
      [smallPot('a'), smallPot('b'), smallPot('c')],
    );
    expect([paid(p, 2026, 'a'), paid(p, 2026, 'b'), paid(p, 2026, 'c')]).toEqual([5_000, 5_000, 0]);
  });

  it('before the pot can be drawn on: never moved to a later year', () => {
    // Bob, born 6 April 1975: 55 in 2030/31, but the minimum pension age is 57 from 6 April 2028
    const bob: ProjectPerson = { ...ann, id: 'p2', firstName: 'Bob', dateOfBirth: '1975-04-06', sex: 'male' };
    const p = run(
      { ...facts([pot('a', 5_000, { personId: 'p2' })]), people: [bob], profiles: [{ personId: 'p2', ageAtDeath: 90 }] },
      [smallPot('a', 55)],
    );
    expect(p.years.every((x) => asset(p, x.year, 'a').withdrawals === 0)).toBe(true);
    expect(p.warnings.some((w) => /Bob Smith’s small pot plan \(from 55\) for the Pot a pension isn’t used: the pension can’t be drawn on until 6 April 2032/.test(w))).toBe(true);
  });

  it('an age before the projection', () => {
    const p = run(facts([pot('a', 5_000)]), [smallPot('a', 58)]);
    expect(paid(p, 2026, 'a')).toBe(0);
    expect(p.warnings).toContain('Ann Smith’s small pot plan (from 58) for the Pot a pension isn’t used: its start age is before 2026/27. If the pot was paid out, remove it.');
  });
});

describe('the rules on their own', () => {
  const cfg = resolveConfig({ fromYear: 2026, toYear: 2026, overrides: [] }).years[0];
  it('the limit, the count and an empty pot', () => {
    expect(smallPotBlock(10_000, cfg, false, 2)).toBeNull();
    expect(smallPotBlock(10_000.01, cfg, true, 0)).toEqual({ reason: 'over_limit', limit: 10_000 });
    expect(smallPotBlock(5_000, cfg, false, 3)).toEqual({ reason: 'none_left', limit: 10_000 });
    expect(smallPotBlock(5_000, cfg, true, 3)).toBeNull();
    expect(smallPotBlock(0, cfg, true, 0)).toEqual({ reason: 'empty', limit: 10_000 });
  });
  it('withdrawFromPot empties both parts and never asks the Lump Sum Allowance', () => {
    let asked = 0;
    const w = withdrawFromPot({ crystallised: 1_000, uncrystallised: 4_000 }, [{ kind: 'small_pot', planId: 's' }], null, (due) => { asked += due; return 0; });
    expect(w).toMatchObject({ taxFree: 1_000, taxable: 4_000, flows: { withdrawals: { crystallised: 1_000, uncrystallised: 4_000 } } });
    expect(asked).toBe(0);
  });
});
