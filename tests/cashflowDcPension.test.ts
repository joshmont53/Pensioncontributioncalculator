import { describe, expect, it } from 'vitest';
import {
  checkInvariants, dcPensionAssetId, formatViolations, growDcPot, pensionAccessFrom, project,
  type AssetYear, type CaseFacts, type DcPensionFacts, type ProjectPerson, type Projection,
} from '@calc/core/cashflow';

// FAT-67: defined contribution pension funds, year by year.

const CASE = '00000000-0000-4000-8000-0000000000c1';
const SCENARIO = { id: '00000000-0000-4000-8000-0000000000d1', caseId: CASE };

// Ann, born 15 June 1975: 57 on 15 June 2032.
const ann: ProjectPerson = {
  id: 'p1', firstName: 'Ann', lastName: 'Smith', dateOfBirth: '1975-06-15', sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null,
};
const bob: ProjectPerson = { ...ann, id: 'p2', firstName: 'Bob', dateOfBirth: '1974-01-01', sex: 'male' };
const pot = (over: Partial<DcPensionFacts> = {}): DcPensionFacts => ({
  id: 'dc1', personId: 'p1', provider: 'Acme SIPP', fundValue: 200_000, valueAsAt: '2026-06-01', crystallisedValue: 0,
  growthRate: null, annualCharge: null, protectedPensionAge: null, ...over,
});
const facts = (over: Partial<CaseFacts> = {}): CaseFacts => ({
  caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people: [ann], profiles: [{ personId: 'p1', ageAtDeath: 90 }], incomes: [],
  dcPensions: [pot()], ...over,
});
const run = (f: CaseFacts): Projection => {
  const p = project(f, SCENARIO, { overrides: [] });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const asset = (p: Projection, year: number, id = dcPensionAssetId('dc1')): AssetYear | undefined =>
  p.years.find((y) => y.year === year)!.assets.find((a) => a.assetId === id);
const lines = (p: Projection, year: number) => p.years.find((y) => y.year === year)!.lines;

describe('growth and charges', () => {
  it('grows at the pension fund return setting (5%) with nothing taken off when there’s no charge', () => {
    const p = run(facts());
    expect(asset(p, 2026)).toMatchObject({ opening: 200_000, growth: 10_000, charges: 0, closing: 210_000, personId: 'p1', label: 'Acme SIPP' });
    expect(asset(p, 2027)!.closing).toBeCloseTo(200_000 * 1.05 ** 2, 9);
    expect(asset(p, 2026)!.dcPension).toMatchObject({ growthRate: 0.05, growthSource: 'setting', chargeRate: 0 });
  });

  it('uses the pot’s own rate, then takes the charge off the fund after growth', () => {
    const p = run(facts({ dcPensions: [pot({ growthRate: 0.06, annualCharge: 0.0075 })] }));
    // 200,000 + 6% = 212,000; charge 0.75% of 212,000 = 1,590; closing 210,410
    expect(asset(p, 2026)).toMatchObject({ opening: 200_000, growth: 12_000, charges: 1_590, closing: 210_410 });
    expect(asset(p, 2027)!.closing).toBeCloseTo(210_410 * 1.06 * 0.9925, 9);
    expect(lines(p, 2026).find((l) => l.id === '2026:asset:dc-pension:dc1:growth')!.explanation).toBe('6% (the pot’s own rate) on £200,000.00.');
    expect(lines(p, 2026).find((l) => l.id === '2026:asset:dc-pension:dc1:charges')!.explanation).toBe('0.75% a year on the fund after growth, £212,000.00.');
  });

  it('a fall: −20% a year with a 1% charge, never below nothing', () => {
    const p = run(facts({ dcPensions: [pot({ growthRate: -0.2, annualCharge: 0.01 })] }));
    // 200,000 − 40,000 = 160,000; less 1,600 = 158,400
    expect(asset(p, 2026)).toMatchObject({ growth: -40_000, charges: 1_600, closing: 158_400 });
    for (const y of p.years) expect(asset(p, y.year)!.closing).toBeGreaterThan(0);
  });
});

describe('crystallised and uncrystallised parts', () => {
  it('each part grows at the same rate, and together they make the pot', () => {
    const p = run(facts({ dcPensions: [pot({ fundValue: 250_000, crystallisedValue: 40_000, growthRate: 0.04, annualCharge: 0.005 })] }));
    const d = asset(p, 2026)!.dcPension!;
    // crystallised 40,000 × 1.04 = 41,600, less 0.5% = 41,392; uncrystallised 210,000 × 1.04 = 218,400, less 0.5% = 217,308
    expect(d.crystallised).toMatchObject({ opening: 40_000, growth: 1_600, charges: 208, closing: 41_392 });
    expect(d.uncrystallised).toMatchObject({ opening: 210_000, growth: 8_400, charges: 1_092, closing: 217_308 });
    expect(asset(p, 2026)!.closing).toBeCloseTo(41_392 + 217_308, 9);
    expect(asset(p, 2027)!.dcPension!.crystallised.opening).toBeCloseTo(41_392, 9);
  });

  it('the invariant catches parts that don’t add up', () => {
    const p = run(facts());
    asset(p, 2026)!.dcPension!.crystallised.closing += 1;
    expect(checkInvariants(p).map((v) => v.invariant)).toContain('dc-pension-parts');
  });

  it('growDcPot on its own', () => {
    const r = growDcPot({ crystallised: 1_000, uncrystallised: 3_000 }, 0.1, 0.01);
    expect(r.crystallised.closing).toBeCloseTo(1_089, 9);
    expect(r.uncrystallised.closing).toBeCloseTo(3_267, 9);
  });
});

describe('the minimum pension age', () => {
  const nmpa = (y: number) => (y >= 2028 ? 57 : 55);
  it('57 for someone born after 5 April 1973', () => {
    expect(pensionAccessFrom('1975-06-15', null, nmpa, 2026, 2060)).toEqual({ from: '2032-06-15', age: 57, protected: false });
  });
  it('55 before 6 April 2028 isn’t enough if they’re not 57 by then: they wait until 57', () => {
    // 55 on 1 March 2027, but 56 on 6 April 2028
    expect(pensionAccessFrom('1972-03-01', null, nmpa, 2026, 2060).from).toBe('2029-03-01');
  });
  it('57 by 6 April 2028: can already draw', () => {
    expect(pensionAccessFrom('1971-04-05', null, nmpa, 2026, 2060).from).toBe('2026-04-06');
  });
  it('a protected pension age of 55', () => {
    expect(pensionAccessFrom('1975-06-15', 55, nmpa, 2026, 2060)).toEqual({ from: '2030-06-15', age: 55, protected: true });
  });

  it('the projection marks the date and counts the pot as liquid only from that tax year', () => {
    const p = run(facts());
    expect(lines(p, 2032).find((l) => l.label === 'Can draw on DC pension')!.explanation)
      .toBe('Ann Smith can take money from their Acme SIPP pension from 15 June 2032, at 57 (the normal minimum pension age).');
    expect(asset(p, 2031)!.liquid).toBe(false);
    expect(asset(p, 2032)!.liquid).toBe(true);
    expect(asset(p, 2026)!.dcPension!.accessibleFrom).toBe('2032-06-15');
  });
});

describe('on death: passes to the surviving client (until Phase 8)', () => {
  // Ann reaches 80 on 15 June 2055: her final modelled year is 2055/56
  const couple = facts({ people: [ann, bob], profiles: [{ personId: 'p1', ageAtDeath: 80 }, { personId: 'p2', ageAtDeath: 95 }] });
  const inherited = dcPensionAssetId('dc1', 'p2');

  it('moves the whole pot, both parts, to an inherited pot that keeps growing', () => {
    const p = run(couple);
    const own = asset(p, 2055)!;
    const passed = asset(p, 2055, inherited)!;
    const before = own.opening + own.growth;
    expect(own.transfersOut).toBeCloseTo(before, 6);
    expect(own.closing).toBeCloseTo(0, 9);
    expect(passed).toMatchObject({ opening: 0, personId: 'p2', label: 'Acme SIPP (inherited from Ann Smith)', liquid: true });
    expect(passed.transfersIn).toBeCloseTo(before, 6);
    expect(passed.dcPension!.inheritedFrom).toBe('p1');
    // next year: only the inherited pot, growing at 5%
    expect(asset(p, 2056)).toBeUndefined();
    expect(asset(p, 2056, inherited)!.closing).toBeCloseTo(before * 1.05, 6);
    expect(lines(p, 2055).find((l) => l.id === '2055:asset:dc-pension:dc1:to-survivor')!.label).toBe('Acme SIPP passes to Bob Smith');
  });

  it('with no one left, the projection ends with the pot', () => {
    const p = run(facts({ profiles: [{ personId: 'p1', ageAtDeath: 80 }] }));
    expect(p.years.at(-1)!.year).toBe(2055);
    expect(asset(p, 2055)!.transfersOut).toBe(0);
  });
});

describe('what isn’t projected, and notes', () => {
  it('says the value is taken as at 6 April of the first year', () => {
    const p = run(facts({ dcPensions: [pot({ crystallisedValue: 50_000 })] }));
    expect(lines(p, 2026).find((l) => l.id === '2026:note:p1:dc-value:dc1')!.explanation)
      .toBe('The fund value of £200,000.00 (1 June 2026), £50,000.00 of it crystallised, is taken as the value on 6 April 2026.');
  });

  it('warns when the value is from another tax year', () => {
    const p = run(facts({ dcPensions: [pot({ valueAsAt: '2025-11-01' })] }));
    expect(p.warnings).toContain('Ann Smith’s Acme SIPP pension value is at 1 November 2025, outside 2026/27; it’s used as the value on 6 April 2026, so update it if it has changed.');
  });

  it('leaves out a pot belonging to someone who isn’t a client', () => {
    const child: ProjectPerson = { ...ann, id: 'p3', firstName: 'Cat', isClient: false };
    const p = run(facts({ people: [ann, child], dcPensions: [pot({ personId: 'p3' })] }));
    expect(p.warnings).toContain('The Acme SIPP pension of Cat Smith, who isn’t a client, isn’t projected.');
    expect(asset(p, 2026)).toBeUndefined();
  });

  it('household money isn’t touched: growth stays in the pot', () => {
    const p = run(facts());
    expect(p.years[0].household).toMatchObject({ externalIncome: 0, assetContributions: 0, assetWithdrawals: 0 });
  });
});
