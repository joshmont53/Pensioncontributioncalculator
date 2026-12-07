import { describe, expect, it } from 'vitest';
import {
  AllowanceAccount, NO_ALLOWANCE_FACTS, checkInvariants, dcPensionAssetId, formatViolations, personalAllowances, project, resolveConfig, ufplsBarred,
  type AllowanceFacts, type CaseFacts, type DbPensionFacts, type DcPensionFacts, type ProjectPerson, type Projection, type ScenarioChoice,
} from '@calc/core/cashflow';

// FAT-69: the Lump Sum Allowance (LSA) and Lump Sum and Death Benefit Allowance
// (LSDBA), tracked per person across all their pensions, with what was used
// before the model and any protection. Standard allowances £268,275 and
// £1,073,100 (settings, 2026/27 on).

const LSA = 268_275;
const LSDBA = 1_073_100;
const standard = { lsa: LSA, lsdba: LSDBA };
const cfg2026 = resolveConfig({ fromYear: 2026, toYear: 2026, overrides: [] }).years[0];
const allow = (over: Partial<AllowanceFacts>): AllowanceFacts => ({ ...NO_ALLOWANCE_FACTS, ...over });

describe('each protection’s allowances', () => {
  it.each([
    ['none', {}, LSA, LSDBA],
    ['fp2012', {}, 450_000, 1_800_000],
    ['fp2014', {}, 375_000, 1_500_000],
    ['fp2016', {}, 312_500, 1_250_000],
    // IP: a quarter of the protected amount up to the cap; the LSDBA is the protected amount, up to the cap
    ['ip2014', { protectedAmount: 1_400_000 }, 350_000, 1_400_000],
    ['ip2014', { protectedAmount: 1_600_000 }, 375_000, 1_500_000],
    ['ip2016', { protectedAmount: 1_200_000 }, 300_000, 1_200_000],
    ['ip2016', { protectedAmount: 1_300_000 }, 312_500, 1_250_000],
    // primary, enhanced and other: from the certificate
    ['primary', { protectedLsa: 500_000, protectedLsdba: 1_600_000 }, 500_000, 1_600_000],
    ['enhanced', { protectedLsa: 640_000, protectedLsdba: 1_800_000 }, 640_000, 1_800_000],
    ['other', { protectedLsa: 300_000, protectedLsdba: 1_200_000 }, 300_000, 1_200_000],
  ] as const)('%s %o: LSA £%d, LSDBA £%d', (protection, figures, lsa, lsdba) => {
    expect(personalAllowances(allow({ pensionProtection: protection, ...figures }), standard)).toMatchObject({ lsa, lsdba });
  });

  it('never lowers them below the standard ones', () => {
    // IP2016 on £1,050,000: a quarter is £262,500, under £268,275; the LSDBA would be under £1,073,100
    const a = personalAllowances(allow({ pensionProtection: 'ip2016', protectedAmount: 1_050_000 }), standard);
    expect(a).toMatchObject({ lsa: LSA, lsdba: LSDBA });
    expect(a.basis).toMatch(/never lowers them/);
  });

  it('follows the standard allowances from the settings', () => {
    expect(personalAllowances(NO_ALLOWANCE_FACTS, { lsa: 300_000, lsdba: 1_200_000 })).toMatchObject({ lsa: 300_000, lsdba: 1_200_000 });
    expect(new AllowanceAccount(NO_ALLOWANCE_FACTS).allowances(cfg2026)).toMatchObject({ lsa: LSA, lsdba: LSDBA });
  });

  it('bars UFPLS only for primary or enhanced protection with a protected lump sum over £375,000', () => {
    expect(ufplsBarred(allow({ pensionProtection: 'enhanced', protectedLsa: 400_000, protectedLsdba: 1_600_000 }))).toBe(true);
    expect(ufplsBarred(allow({ pensionProtection: 'primary', protectedLsa: 375_000.01, protectedLsdba: 1_600_000 }))).toBe(true);
    expect(ufplsBarred(allow({ pensionProtection: 'primary', protectedLsa: 375_000, protectedLsdba: 1_600_000 }))).toBe(false);
    expect(ufplsBarred(allow({ pensionProtection: 'other', protectedLsa: 500_000, protectedLsdba: 1_600_000 }))).toBe(false);
    expect(ufplsBarred(allow({ pensionProtection: 'fp2012' }))).toBe(false);
  });
});

describe('the allowance account', () => {
  it('pays tax-free cash up to what’s left of both allowances, using the same amount of each', () => {
    const a = new AllowanceAccount(allow({ lsaUsed: 100_000, lsdbaUsed: 100_000 }));
    expect(a.left(cfg2026)).toBe(168_275);
    expect(a.take(cfg2026, 2026, 100_000)).toBe(100_000);
    expect(a.take(cfg2026, 2026, 100_000)).toBe(68_275);
    expect(a.take(cfg2026, 2026, 5_000)).toBe(0);
    expect([a.lsaUsed, a.lsdbaUsed, a.left(cfg2026)]).toEqual([LSA, 268_275, 0]);
    expect(a.paidIn.get(2026)).toBe(168_275);
    expect(a.overIn.get(2026)).toBe(36_725);
  });

  it('the LSDBA binds when more of it was used (death benefits before the model)', () => {
    const a = new AllowanceAccount(allow({ lsaUsed: 0, lsdbaUsed: 1_000_000 }));
    expect(a.left(cfg2026)).toBe(73_100);
  });
});

// Projections. Ann, born 6 April 1966: 60 on 6 April 2026, the projection's first day; ages are on 6 April.
const CASE = '00000000-0000-4000-8000-0000000000c1';
const BASE = { id: '00000000-0000-4000-8000-0000000000d1', caseId: CASE, isBase: true };
const ann: ProjectPerson = {
  id: 'p1', firstName: 'Ann', lastName: 'Smith', dateOfBirth: '1966-04-06', sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null,
};
const pot = (id: string, fundValue: number, over: Partial<DcPensionFacts> = {}): DcPensionFacts => ({
  id, personId: 'p1', provider: `Pot ${id}`, fundValue, valueAsAt: '2026-06-01', crystallisedValue: 0,
  growthRate: null, annualCharge: null, protectedPensionAge: null, tfcRate: null, ...over,
});
const db = (over: Partial<DbPensionFacts> = {}): DbPensionFacts => ({
  id: 'db1', personId: 'p1', schemeName: 'Acme', annualPension: 40_000, pensionAsAt: '2026-06-01', inPayment: false, normalRetirementAge: 65,
  startAgeYears: null, startAgeMonths: 0, revaluationType: 'fixed', revaluationRate: 0.025, revaluationCap: null,
  increaseType: 'fixed', increaseRate: 0.03, increaseCap: null, earlyRetirementFactor: 0.04, lateRetirementFactor: 0.06,
  commutationFactor: 12, taxFreeCash: 'maximum', taxFreeCashAmount: null, ...over,
});
const facts = (dcPensions: DcPensionFacts[], profile: Partial<AllowanceFacts> = {}, over: Partial<CaseFacts> = {}): CaseFacts => ({
  caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people: [ann],
  profiles: [{ personId: 'p1', ageAtDeath: 90, ...profile }], incomes: [], dcPensions, ...over,
});
let n = 0;
const event = (eventType: ScenarioChoice['eventType'], age: number, params: Record<string, unknown>, dcPensionId: string): ScenarioChoice => ({
  id: `e${++n}`, eventType, statePensionId: null, dbPensionId: null, dcPensionId, triggerKind: 'age', triggerValue: age, sortOrder: 0, params,
});
const tfcOnly = (dcPensionId: string, age: number) => event('dc_tfc_only', age, { crystallise: 'all', crystalliseAmount: null }, dcPensionId);
const ufpls = (dcPensionId: string, age: number, annualAmount: number) =>
  event('dc_ufpls', age, { annualAmount, endAge: null, increase: 'none', increaseRate: null }, dcPensionId);

const run = (f: CaseFacts, events: ScenarioChoice[] = []): Projection => {
  const p = project(f, { ...BASE, events }, { overrides: [] });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const y = (p: Projection, year: number) => p.years.find((x) => x.year === year)!;
const line = (p: Projection, year: number, id: string) => y(p, year).lines.find((l) => l.id === `${year}:${id}`);
const dc = (p: Projection, year: number, id: string) => y(p, year).assets.find((a) => a.assetId === dcPensionAssetId(id))!.dcPension!;
const person = (p: Projection, year: number) => y(p, year).people.find((x) => x.personId === 'p1')!;

describe('used up across two DC pensions', () => {
  it('in later years: the second pot’s tax-free cash is cut to what’s left, and the rest goes into drawdown', () => {
    n = 0;
    // 60 in 2026/27: £1,000,000 crystallised, £250,000 tax-free (under £268,275). 65 in 2031/32: £200,000 crystallised, £50,000 due, £18,275 left.
    const p = run(facts([pot('a', 1_000_000), pot('b', 200_000)]), [tfcOnly('a', 60), tfcOnly('b', 65)]);
    expect(line(p, 2026, 'income:dc-tax-free-cash:a')?.amount).toBeCloseTo(250_000, 9);
    const b = dc(p, 2031, 'b');
    const value = 200_000 * 1.05 ** 5; // the pot grows 5% a year until then
    expect(b.uncrystallised.withdrawals).toBeCloseTo(18_275, 6);
    expect(b.crystallisedInYear).toBeCloseTo(value - 18_275, 6);
    expect(line(p, 2031, 'income:dc-tax-free-cash:b')?.amount).toBeCloseTo(18_275, 6);
    expect(line(p, 2031, 'asset:dc-pension:b:crystallised:e2')?.explanation).toMatch(
      /^£255,256.31 crystallised: 25% tax-free cash would be £63,814.08, but only £18,275.00 of the Lump Sum Allowance was left, so that’s paid; £236,981.31 into drawdown\.$/,
    );
    expect(line(p, 2031, 'note:p1:lump-sum-allowance')?.explanation).toBe(
      '£18,275.00 of tax-free cash this year; £45,539.08 more was due, but the allowance didn’t cover it. '
      + 'Used so far, counting £0.00 and £0.00 before the projection: £268,275.00 of the £268,275.00 Lump Sum Allowance and £268,275.00 of the £1,073,100.00 Lump Sum and Death Benefit Allowance '
      + '(the standard allowances (£268,275.00 and £1,073,100.00)). £0.00 left.',
    );
    expect(p.warnings).toContain('Ann Smith’s Lump Sum Allowance runs out in 2031/32: from then, crystallising a DC pension pays tax-free cash only up to what’s left (the rest goes into drawdown), and an UFPLS is taxed on the part it doesn’t cover.');
  });

  it('in the same year: in the order the pots are listed', () => {
    n = 0;
    const p = run(facts([pot('a', 1_000_000), pot('b', 200_000)]), [tfcOnly('a', 60), tfcOnly('b', 60)]);
    expect(line(p, 2026, 'income:dc-tax-free-cash:a')?.amount).toBe(250_000);
    expect(line(p, 2026, 'income:dc-tax-free-cash:b')?.amount).toBeCloseTo(18_275, 9);
    expect(dc(p, 2026, 'b').crystallisedInYear).toBeCloseTo(181_725, 9);
    expect(line(p, 2026, 'note:p1:lump-sum-allowance')?.amount).toBeCloseTo(LSA, 9);
    // tax-free cash isn't taxed, and nothing more was paid out
    expect(person(p, 2026)).toMatchObject({ grossIncome: LSA, tax: 0 });
  });

  it('none is paid once it’s all used: the whole amount goes into drawdown', () => {
    n = 0;
    const p = run(facts([pot('a', 200_000)], { lsaUsed: LSA, lsdbaUsed: LSA }), [tfcOnly('a', 60)]);
    expect(line(p, 2026, 'income:dc-tax-free-cash:a')).toBeUndefined();
    expect(dc(p, 2026, 'a').crystallisedInYear).toBe(200_000);
    expect(line(p, 2026, 'asset:dc-pension:a:crystallised:e1')?.explanation).toMatch(/only £0.00 of the Lump Sum Allowance was left, so none is paid; £200,000.00 into drawdown/);
  });
});

describe('used before the model', () => {
  it('counts against the allowance from the start', () => {
    n = 0;
    const p = run(facts([pot('a', 200_000)], { lsaUsed: 250_000, lsdbaUsed: 250_000 }), [tfcOnly('a', 60)]);
    expect(line(p, 2026, 'income:dc-tax-free-cash:a')?.amount).toBeCloseTo(18_275, 9);
    expect(line(p, 2026, 'note:p1:lump-sum-allowance')?.explanation).toMatch(/counting £250,000.00 and £250,000.00 before the projection: £268,275.00 of the £268,275.00/);
  });

  it('the LSDBA binds when more of it was used', () => {
    n = 0;
    // £1,000,000 of the LSDBA used: £73,100 left, though all the LSA is
    const p = run(facts([pot('a', 400_000)], { lsaUsed: 0, lsdbaUsed: 1_000_000 }), [tfcOnly('a', 60)]);
    expect(line(p, 2026, 'income:dc-tax-free-cash:a')?.amount).toBeCloseTo(73_100, 9);
    expect(dc(p, 2026, 'a').crystallisedInYear).toBeCloseTo(326_900, 9);
  });
});

describe('UFPLS over the allowance', () => {
  it('is taxed on the tax-free quarter the allowance doesn’t cover', () => {
    n = 0;
    // £3,275 left; £20,000 UFPLS: £5,000 due tax-free, £3,275 paid tax-free, £16,725 taxed
    const p = run(facts([pot('a', 200_000)], { lsaUsed: 265_000, lsdbaUsed: 265_000 }), [ufpls('a', 60, 20_000)]);
    expect(line(p, 2026, 'income:dc-tax-free-cash:a')?.amount).toBeCloseTo(3_275, 9);
    expect(line(p, 2026, 'income:dc-pension:a')?.amount).toBeCloseTo(16_725, 9);
    expect(line(p, 2026, 'income:dc-pension:a')?.explanation).toBe(
      'UFPLS of £20,000.00: £16,725.00, the 75% plus the £1,725.00 of its tax-free 25% the Lump Sum Allowance didn’t cover. Taxed as pension income, with no National Insurance.',
    );
    // income tax: (16,725 − 12,570) × 20% = 831
    expect(person(p, 2026).tax).toBeCloseTo(831, 9);
  });

  it('is taxed in full once the allowance is used up, every year', () => {
    n = 0;
    const p = run(facts([pot('a', 200_000)], { lsaUsed: LSA, lsdbaUsed: LSA }), [ufpls('a', 60, 20_000)]);
    for (const year of [2026, 2027]) {
      expect(line(p, year, 'income:dc-tax-free-cash:a')).toBeUndefined();
      expect(line(p, year, 'income:dc-pension:a')?.amount).toBe(20_000);
      expect(person(p, year).tax).toBeCloseTo((20_000 - 12_570) * 0.2, 9);
    }
  });

  it('isn’t paid at all with enhanced protection over £375,000: the plan is left out, with a warning', () => {
    n = 0;
    const p = run(facts([pot('a', 200_000)], { pensionProtection: 'enhanced', protectedLsa: 400_000, protectedLsdba: 1_600_000 }), [ufpls('a', 60, 20_000)]);
    expect(dc(p, 2026, 'a').uncrystallised.withdrawals).toBe(0);
    expect(p.warnings).toContain('Ann Smith’s UFPLS plan (from 60) for the Pot a pension isn’t used: an UFPLS can’t be paid to someone with primary or enhanced protection whose protected lump sum is over £375,000.00.');
  });
});

describe('with a DB pension', () => {
  // £40,000 a year at 65 (6 April 2031), revalued 2.5% a year for 5 years
  const full = 40_000 * 1.025 ** 5;

  it('DC tax-free cash first, then the DB pension’s is capped at what’s left, so less pension is given up', () => {
    n = 0;
    const p = run(facts([pot('a', 1_000_000)], {}, { dbPensions: [db()] }), [tfcOnly('a', 60)]);
    expect(line(p, 2031, 'income:db-tax-free-cash:db1')?.amount).toBeCloseTo(18_275, 6);
    expect(line(p, 2031, 'income:db-pension:db1')?.amount).toBeCloseTo(full - 18_275 / 12, 6);
    expect(line(p, 2031, 'income:db-tax-free-cash:db1')?.explanation).toMatch(/^The most allowed, £[\d,.]+, capped at the £18,275.00 of the Lump Sum Allowance left: £18,275.00 for £1,522.92 a year of pension/);
    expect(p.warnings.some((w) => /Acme tax-free cash is capped at the £18,275.00 left of their Lump Sum Allowance in 2031\/32/.test(w))).toBe(true);
  });

  it('with none left, no tax-free cash and no pension given up', () => {
    n = 0;
    const p = run(facts([], { lsaUsed: LSA, lsdbaUsed: LSA }, { dbPensions: [db()] }));
    expect(line(p, 2031, 'income:db-tax-free-cash:db1')).toBeUndefined();
    expect(line(p, 2031, 'income:db-pension:db1')?.amount).toBeCloseTo(full, 6);
    expect(p.warnings).toContain('Ann Smith’s Acme pension pays no tax-free cash: their Lump Sum Allowance is used up by 2031/32, so no pension is given up for it.');
  });

  it('in the same year, the DC pot crystallised on 6 April comes before a DB pension starting later in the year', () => {
    n = 0;
    // DB taken at 60 and 5 months (6 September 2026), early; DC crystallised at 60 on 6 April 2026
    const p = run(facts([pot('a', 1_000_000)], {}, { dbPensions: [db({ startAgeYears: 60, startAgeMonths: 5 })] }), [tfcOnly('a', 60)]);
    expect(line(p, 2026, 'income:dc-tax-free-cash:a')?.amount).toBe(250_000);
    expect(line(p, 2026, 'income:db-tax-free-cash:db1')?.amount).toBeCloseTo(18_275, 9);
    expect(line(p, 2026, 'note:p1:lump-sum-allowance')?.amount).toBeCloseTo(LSA, 9);
  });

  it('two DB pensions use it in start date order, whatever order they’re listed in', () => {
    n = 0;
    // "Later" starts at 65 (2031); "Earlier" at 62 (2028) and takes its full cash first
    const later = db({ id: 'db2', schemeName: 'Later', annualPension: 60_000 });
    const earlier = db({ id: 'db1', schemeName: 'Earlier', annualPension: 30_000, startAgeYears: 62 });
    const p = run(facts([], {}, { dbPensions: [later, earlier] }));
    const first = line(p, 2028, 'income:db-tax-free-cash:db1')!.amount;
    expect(first).toBeLessThan(LSA);
    expect(line(p, 2031, 'income:db-tax-free-cash:db2')?.amount).toBeCloseTo(LSA - first, 6);
  });
});

describe('each protection, in a projection', () => {
  it.each([
    ['fp2012', {}, 450_000],
    ['fp2014', {}, 375_000],
    ['fp2016', {}, 312_500],
    ['ip2014', { protectedAmount: 1_400_000 }, 350_000],
    ['ip2016', { protectedAmount: 1_300_000 }, 312_500],
    ['primary', { protectedLsa: 500_000, protectedLsdba: 1_600_000 }, 500_000],
    ['enhanced', { protectedLsa: 640_000, protectedLsdba: 1_800_000 }, 640_000],
    ['other', { protectedLsa: 300_000, protectedLsdba: 1_200_000 }, 300_000],
  ] as const)('%s: crystallising £4,000,000 pays £%d tax-free (of £1,000,000 due)', (protection, figures, lsa) => {
    n = 0;
    const p = run(facts([pot('a', 4_000_000)], { pensionProtection: protection, ...figures }), [tfcOnly('a', 60)]);
    expect(line(p, 2026, 'income:dc-tax-free-cash:a')?.amount).toBeCloseTo(lsa, 9);
    expect(dc(p, 2026, 'a').crystallisedInYear).toBeCloseTo(4_000_000 - lsa, 9);
  });
});
