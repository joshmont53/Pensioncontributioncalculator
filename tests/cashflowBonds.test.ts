import { describe, expect, it } from 'vitest';
import {
  addYears, allowanceBuiltUp, allowanceYearsBegun, bondAssetId, bondWithdrawalsDue, bondYear, cashReserveId, checkInvariants, formatViolations, initialAllowance,
  policyYearDates, policyYearOf, project, BondSaveSchema, BondWithdrawalParamsSchema,
  type BondAllowanceState, type BondFacts, type CaseFacts, type ProjectPerson, type Projection, type ScenarioChoice,
} from '@calc/core/cashflow';

// FAT-93: investment bonds' 5% allowance (ITTOIA 2005 s507), worked by hand.

const S = { rate: 0.05, years: 20 };
const flat = () => 0;

describe('policy years', () => {
  it('run anniversary to anniversary from the start; 0 before it', () => {
    expect(policyYearOf('2010-07-01', '2010-06-30')).toBe(0);
    expect(policyYearOf('2010-07-01', '2010-07-01')).toBe(1);
    expect(policyYearOf('2010-07-01', '2011-06-30')).toBe(1);
    expect(policyYearOf('2010-07-01', '2011-07-01')).toBe(2);
    expect(policyYearOf('2010-07-01', '2026-04-06')).toBe(16);
    expect(policyYearDates('2010-07-01', 16)).toEqual({ from: '2025-07-01', to: '2026-06-30' });
  });

  it('a bond started on 29 February has its anniversary on 28 February in other years', () => {
    expect(addYears('2016-02-29', 1)).toBe('2017-02-28');
    expect(policyYearOf('2016-02-29', '2017-02-27')).toBe(1);
    expect(policyYearOf('2016-02-29', '2017-02-28')).toBe(2);
    expect(policyYearOf('2016-02-29', '2020-02-29')).toBe(5);
  });

  it('each premium’s allowance counts from the policy year it was paid in, up to 20', () => {
    // a top-up on 1 March 2015 is in policy year 5 (1 July 2014 to 30 June 2015)
    expect(allowanceYearsBegun('2010-07-01', '2015-03-01', '2015-03-01', 20)).toBe(1);
    expect(allowanceYearsBegun('2010-07-01', '2015-03-01', '2026-04-06', 20)).toBe(12);
    expect(allowanceYearsBegun('2010-07-01', '2010-07-01', '2030-04-06', 20)).toBe(20);
    expect(allowanceYearsBegun('2010-07-01', '2010-07-01', '2031-04-06', 20)).toBe(20);
  });
});

const premiums = [{ date: '2010-07-01', amount: 100_000, segments: 100 }, { date: '2015-03-01', amount: 50_000, segments: 50 }];
const bond: Pick<BondFacts, 'premiums' | 'valueAsAt' | 'withdrawalsToDate' | 'allowanceAvailable'> = { premiums, valueAsAt: '2026-03-31', withdrawalsToDate: 0, allowanceAvailable: null };

describe('the allowance on the valuation date', () => {
  it('built up: £100,000 × 5% × 16 years + £50,000 × 5% × 12 years = £110,000', () => {
    expect(allowanceBuiltUp(premiums, '2026-03-31', S)).toBe(110_000);
    expect(initialAllowance(bond, S)).toEqual({ amount: 110_000, source: 'worked out', builtUp: 110_000 });
  });
  it('less the withdrawals to date (assuming no excess), never below 0', () => {
    expect(initialAllowance({ ...bond, withdrawalsToDate: 30_000 }, S).amount).toBe(80_000);
    expect(initialAllowance({ ...bond, withdrawalsToDate: 200_000 }, S).amount).toBe(0);
  });
  it('or the provider’s figure', () => {
    expect(initialAllowance({ ...bond, withdrawalsToDate: 30_000, allowanceAvailable: 12_345 }, S)).toEqual({ amount: 12_345, source: 'provider', builtUp: 110_000 });
  });
});

describe('25 years with irregular withdrawals', () => {
  // Withdrawals on 6 April; policy years from 1 July, so 6 April 2027 is in policy year 17 (A's 17th year, B's 13th).
  // A's 20 years end with policy year 20 (from 1 July 2029); B's with policy year 24 (from 1 July 2033).
  const plan: Record<number, number> = { 2027: 20_000, 2029: 120_000, 2030: 5_000, 2031: 10_000, 2035: 7_500, 2040: 1 };
  const expected: Record<number, { added: number; available: number; used: number; excess: number; carriedForward: number; toCome: number }> = {
    2026: { added: 0, available: 110_000, used: 0, excess: 0, carriedForward: 110_000, toCome: 40_000 },
    2027: { added: 7_500, available: 117_500, used: 20_000, excess: 0, carriedForward: 97_500, toCome: 32_500 },
    2028: { added: 7_500, available: 105_000, used: 0, excess: 0, carriedForward: 105_000, toCome: 25_000 },
    // over the allowance: the excess is a gain and the count starts again
    2029: { added: 7_500, available: 112_500, used: 112_500, excess: 7_500, carriedForward: 0, toCome: 17_500 },
    2030: { added: 7_500, available: 7_500, used: 5_000, excess: 0, carriedForward: 2_500, toCome: 10_000 },
    // A's allowance has run its 20 years: only B's £2,500
    2031: { added: 2_500, available: 5_000, used: 5_000, excess: 5_000, carriedForward: 0, toCome: 7_500 },
    2032: { added: 2_500, available: 2_500, used: 0, excess: 0, carriedForward: 2_500, toCome: 5_000 },
    2033: { added: 2_500, available: 5_000, used: 0, excess: 0, carriedForward: 5_000, toCome: 2_500 },
    2034: { added: 2_500, available: 7_500, used: 0, excess: 0, carriedForward: 7_500, toCome: 0 },
    // nothing more built up, but what's carried forward is still there
    2035: { added: 0, available: 7_500, used: 7_500, excess: 0, carriedForward: 0, toCome: 0 },
    2040: { added: 0, available: 0, used: 0, excess: 1, carriedForward: 0, toCome: 0 },
    2050: { added: 0, available: 0, used: 0, excess: 0, carriedForward: 0, toCome: 0 },
  };

  it('builds up, carries forward, and starts again after an excess', () => {
    let state: BondAllowanceState = { available: initialAllowance(bond, S).amount, asAt: bond.valueAsAt, withdrawalsToDate: 0, gainsTaxed: 0 };
    let value = 1_000_000;
    let excesses = 0;
    for (let year = 2026; year <= 2050; year++) {
      const due = plan[year] ? [{ withdrawalId: `w${year}`, amount: plan[year], method: 'across' as const }] : [];
      const r = bondYear({ premiums }, { value, allowance: state, segments: { segments: 150, premiums: 150_000, share: 1 } }, year, due, { growth: 0, charge: 0 }, S);
      const e = expected[year];
      if (e) {
        const { added, available, used, excess, carriedForward, toCome } = r.allowance;
        expect({ added, available, used, excess, carriedForward, toCome }, `${year}`).toEqual(e);
      }
      expect(r.allowance.broughtForward, `${year} brought forward`).toBe(state.available);
      excesses += r.allowance.excess;
      value = r.closing;
      state = r.state;
    }
    // every withdrawal is counted, and the excesses are the gains to date
    expect(state.withdrawalsToDate).toBe(20_000 + 120_000 + 5_000 + 10_000 + 7_500 + 1);
    expect(state.gainsTaxed).toBe(excesses);
    expect(excesses).toBe(7_500 + 5_000 + 1);
    expect(value).toBe(1_000_000 - state.withdrawalsToDate);
  });

  it('the allowance built up plus what’s still to come is always 100% of the premiums', () => {
    for (let year = 2026; year <= 2050; year++) {
      const r = bondYear({ premiums }, { value: 0, allowance: { available: 0, asAt: '2010-06-30', withdrawalsToDate: 0, gainsTaxed: 0 }, segments: { segments: 150, premiums: 150_000, share: 1 } }, year, [], { growth: 0, charge: 0 }, S);
      expect(r.allowance.added + r.allowance.toCome, `${year}`).toBeCloseTo(150_000, 6);
    }
  });
});

describe('a year of a bond', () => {
  const start = { value: 100_000, allowance: { available: 5_000, asAt: '2026-04-06', withdrawalsToDate: 0, gainsTaxed: 0 }, segments: { segments: 1, premiums: 100_000, share: 1 } };

  it('withdrawals on 6 April, then growth on what’s left, then charges on the value after growth', () => {
    const r = bondYear({ premiums: [{ date: '2020-04-06', amount: 100_000, segments: 1 }] }, start, 2026, [{ withdrawalId: 'w', amount: 4_000, method: 'across' as const }], { growth: 0.05, charge: 0.01 }, S);
    expect(r.withdrawn).toBe(4_000);
    expect(r.invested).toBe(96_000);
    expect(r.growth).toBeCloseTo(4_800, 9);
    expect(r.charges).toBeCloseTo(1_008, 9);
    expect(r.closing).toBeCloseTo(99_792, 9);
    expect(r.allowance).toMatchObject({ policyYear: 7, policyYearFrom: '2026-04-06', policyYearTo: '2027-04-05', available: 5_000, used: 4_000, carriedForward: 1_000, excess: 0 });
  });

  it('a withdrawal is capped at the value, and flagged', () => {
    const r = bondYear({ premiums: [{ date: '2020-04-06', amount: 100_000, segments: 1 }] }, { ...start, value: 3_000 }, 2026, [{ withdrawalId: 'w', amount: 4_000, method: 'across' as const }], { growth: 0.05, charge: 0 }, S);
    expect(r.withdrawals).toEqual([{ withdrawalId: 'w', requested: 4_000, taken: 3_000, capped: true, method: 'across' }]);
    expect(r.closing).toBe(0);
  });

  it('two withdrawals in a year are one policy year’s: together against the allowance', () => {
    const r = bondYear({ premiums: [{ date: '2020-04-06', amount: 100_000, segments: 1 }] }, start, 2026, [{ withdrawalId: 'a', amount: 3_000, method: 'across' as const }, { withdrawalId: 'b', amount: 3_000, method: 'across' as const }], { growth: 0, charge: 0 }, S);
    expect(r.allowance).toMatchObject({ used: 5_000, excess: 1_000, carriedForward: 0 });
  });

  it('the settings are read each year: a different rate builds up at that rate', () => {
    const r = bondYear({ premiums: [{ date: '2020-04-06', amount: 100_000, segments: 1 }] }, start, 2027, [], { growth: 0, charge: 0 }, { rate: 0.04, years: 20 });
    expect(r.allowance.added).toBe(4_000);
  });
});

describe('withdrawals due', () => {
  const amount = (over: object) => ({ basis: 'amount' as const, amount: 10_000, rate: null, endTaxYear: null, increase: 'none' as const, increaseRate: null, method: 'across' as const, ...over });
  it('an amount once, or each year to the last, rising as chosen; a share of the premiums paid', () => {
    const plans = [
      { id: 'once', bondId: 'b', firstYear: 2027, sortOrder: 0, params: amount({}) },
      { id: 'rising', bondId: 'b', firstYear: 2026, sortOrder: 0, params: amount({ endTaxYear: 2030, increase: 'fixed', increaseRate: 0.02 }) },
      { id: 'five', bondId: 'b', firstYear: 2026, sortOrder: 1, params: { basis: 'premiums' as const, amount: null, rate: 0.05, endTaxYear: 2045, increase: 'none' as const, increaseRate: null, method: 'across' as const } },
    ];
    expect(bondWithdrawalsDue(plans, 2026, 150_000, flat)).toEqual([{ withdrawalId: 'rising', amount: 10_000, method: 'across' as const }, { withdrawalId: 'five', amount: 7_500, method: 'across' as const }]);
    const y27 = bondWithdrawalsDue(plans, 2027, 150_000, flat);
    expect(y27.map((d) => d.withdrawalId)).toEqual(['rising', 'five', 'once']);
    expect(y27[0].amount).toBeCloseTo(10_200, 9);
    expect(bondWithdrawalsDue(plans, 2031, 150_000, flat)).toEqual([{ withdrawalId: 'five', amount: 7_500, method: 'across' as const }]);
    expect(bondWithdrawalsDue(plans, 2046, 150_000, flat)).toEqual([]);
  });
});

describe('the withdrawal plan and bond inputs', () => {
  const p = (over: object) => BondWithdrawalParamsSchema.safeParse({ basis: 'amount', amount: 5_000, rate: null, endTaxYear: null, increase: 'none', increaseRate: null, ...over }).success;
  it('an amount, or a share of the premiums (which doesn’t increase)', () => {
    expect(p({})).toBe(true);
    expect(p({ amount: null })).toBe(false);
    expect(p({ basis: 'premiums', amount: null, rate: 0.05 })).toBe(true);
    expect(p({ basis: 'premiums', amount: null, rate: null })).toBe(false);
    expect(p({ basis: 'premiums', amount: null, rate: 1.01 })).toBe(false);
    expect(p({ basis: 'premiums', amount: null, rate: 0.05, increase: 'cpi' })).toBe(false);
    expect(p({ increase: 'fixed', increaseRate: 0.02 })).toBe(true);
  });
  it('a bond needs a premium, none after the valuation date', () => {
    const b = { caseId: CASE, clientId: CASE, name: 'Bond', wrapper: 'onshore_bond', value: 1, valueAsAt: '2026-06-01', owners: [{ personId: CASE, share: 1 }] };
    expect(BondSaveSchema.safeParse({ ...b, premiums: [{ date: '2020-01-01', amount: 100 }] }).success).toBe(true);
    expect(BondSaveSchema.safeParse({ ...b, premiums: [] }).success).toBe(false);
    expect(BondSaveSchema.safeParse({ ...b, premiums: [{ date: '2026-06-02', amount: 100 }] }).success).toBe(false);
    expect(BondSaveSchema.safeParse({ ...b, premiums: [{ date: '2020-01-01', amount: 100, segments: 0 }] }).success).toBe(false);
  });
});

// --- in the projection ---

const CASE = '00000000-0000-4000-8000-0000000000c1';
const person = (id: string, firstName: string, over: Partial<ProjectPerson> = {}): ProjectPerson => ({
  id, firstName, lastName: 'Smith', dateOfBirth: '1960-04-06', sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null, ...over,
});
const ann = person('p1', 'Ann');
const bob = person('p2', 'Bob', { sex: 'male' });
const makeBond = (id: string, over: Partial<BondFacts> = {}): BondFacts => ({
  id, name: `Bond ${id}`, wrapper: 'onshore_bond', value: 100_000, valueAsAt: '2026-06-01', growthRate: 0, annualCharge: null,
  premiums: [{ date: '2020-07-01', amount: 100_000, segments: 20 }], withdrawalsToDate: 0, gainsTaxed: 0, allowanceAvailable: null,
  owners: [{ personId: 'p1', share: 1 }], ...over,
});
const withdrawal = (id: string, bondId: string, firstYear: number, params: object): ScenarioChoice => ({
  id, eventType: 'bond_withdrawal', statePensionId: null, dbPensionId: null, bondId, triggerKind: 'tax_year', triggerValue: firstYear,
  params: { basis: 'amount', amount: null, rate: null, endTaxYear: null, increase: 'none', increaseRate: null, ...params },
});
const facts = (bonds: BondFacts[], over: Partial<CaseFacts> = {}): CaseFacts => ({
  caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people: [ann],
  profiles: [{ personId: 'p1', ageAtDeath: 90 }, { personId: 'p2', ageAtDeath: 90 }], incomes: [], bonds, ...over,
});
const run = (f: CaseFacts, events: ScenarioChoice[] = []): Projection => {
  const p = project(f, { id: '00000000-0000-4000-8000-0000000000d1', caseId: CASE, isBase: true, events }, { overrides: [] });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const yr = (p: Projection, year: number) => p.years.find((x) => x.year === year)!;
const asset = (p: Projection, year: number, id: string) => yr(p, year).assets.find((a) => a.assetId === bondAssetId(id));
const reserve = (p: Projection, year: number, pid = 'p1') => yr(p, year).assets.find((a) => a.assetId === cashReserveId(pid))!;
const who = (p: Projection, year: number, pid = 'p1') => yr(p, year).people.find((x) => x.personId === pid)!;

describe('in the projection', () => {
  it('5% of the premiums a year: paid to the cash reserve, set against the allowance, never income', () => {
    // started 1 July 2020: 6 April 2026 is in policy year 6, so £30,000 built up by the valuation date (1 June 2026), none
    // withdrawn; £5,000 a year from 2026/27 leaves £25,000, then +£5,000 −£5,000 each year
    const p = run(facts([makeBond('b')]), [withdrawal('w', 'b', 2026, { basis: 'premiums', rate: 0.05, endTaxYear: 2030 })]);
    expect(asset(p, 2026, 'b')).toMatchObject({ opening: 100_000, transfersOut: 5_000, withdrawals: 0, closing: 95_000 });
    expect(asset(p, 2026, 'b')!.bond!.allowance).toMatchObject({ policyYear: 6, broughtForward: 30_000, added: 0, used: 5_000, carriedForward: 25_000, excess: 0 });
    expect(asset(p, 2027, 'b')!.bond!.allowance).toMatchObject({ policyYear: 7, broughtForward: 25_000, added: 5_000, carriedForward: 25_000 });
    expect(reserve(p, 2026).transfersIn).toBe(5_000);
    expect(who(p, 2026).bondWithdrawals).toEqual([{ bondId: 'b', assetId: bondAssetId('b'), withdrawalId: 'w', amount: 5_000 }]);
    expect(who(p, 2026).grossIncome).toBe(0);
    expect(asset(p, 2030, 'b')!.bond).toMatchObject({ withdrawalsToDate: 25_000, gainsToDate: 0 });
    expect(asset(p, 2031, 'b')).toMatchObject({ transfersOut: 0 });
  });

  it('over the allowance: the excess is recorded as a gain, and the allowance starts again', () => {
    // the provider says £8,000 is available; £10,000 taken: £2,000 over
    const p = run(facts([makeBond('b', { withdrawalsToDate: 22_000, gainsTaxed: 500, allowanceAvailable: 8_000 })]), [withdrawal('w', 'b', 2026, { amount: 10_000 })]);
    expect(asset(p, 2026, 'b')!.bond!.allowance).toMatchObject({ available: 8_000, used: 8_000, excess: 2_000, carriedForward: 0 });
    expect(asset(p, 2026, 'b')!.bond).toMatchObject({ withdrawalsToDate: 32_000, gainsToDate: 2_500 });
    expect(asset(p, 2027, 'b')!.bond!.allowance).toMatchObject({ broughtForward: 0, added: 5_000, available: 5_000 });
    expect(yr(p, 2026).lines.find((l) => l.id === '2026:note:bond-allowance:b')!.explanation).toContain('£2,000.00 over the allowance');
  });

  it('joint: each owner gets their share; on the first death the survivor carries on, on the second the bond ends and is paid out', () => {
    // Ann dies in 2027/28 (age 67), Bob in 2029/30 (age 69); 5% growth, no withdrawals
    const f = facts([makeBond('j', { growthRate: 0.05, owners: [{ personId: 'p1', share: 0.6 }, { personId: 'p2', share: 0.4 }] })], {
      people: [ann, bob], profiles: [{ personId: 'p1', ageAtDeath: 67 }, { personId: 'p2', ageAtDeath: 90 }],
    });
    const p = run(f, [withdrawal('w', 'j', 2026, { amount: 1_000 })]);
    expect(reserve(p, 2026, 'p1').transfersIn).toBe(600);
    expect(reserve(p, 2026, 'p2').transfersIn).toBe(400);
    expect(asset(p, 2028, 'j')!.bond!.owners).toEqual([{ personId: 'p2', share: 1 }]);
    expect(asset(p, 2028, 'j')!.closing).toBeGreaterThan(0);
  });

  it('the bond ends on the last owner’s death and its value goes to the surviving client, the same year', () => {
    // Ann owns it alone and dies in 2027/28; Bob isn’t a life assured, so the bond ends and its value goes to his cash
    // reserve at the end of that year, as her other assets pass
    const f = facts([makeBond('b', { growthRate: 0.05 })], { people: [ann, bob], profiles: [{ personId: 'p1', ageAtDeath: 67 }, { personId: 'p2', ageAtDeath: 90 }] });
    const p = run(f);
    const end = asset(p, 2027, 'b')!;
    expect(end.bond!.endedOnDeath).toBe(true);
    expect(end.bond!.paidOutOnDeath).toBeCloseTo(110_250, 6);
    expect(end).toMatchObject({ closing: 0 });
    expect(end.transfersOut).toBeCloseTo(110_250, 6);
    expect(reserve(p, 2027, 'p2').transfersIn).toBeGreaterThanOrEqual(110_250 - 1e-6);
    expect(who(p, 2027, 'p2').bondWithdrawals).toBeUndefined(); // a transfer on death, not a withdrawal
    expect(asset(p, 2028, 'b')).toBeUndefined();
  });

  it('warns when a withdrawal asks for more than there is, and takes what’s left', () => {
    const p = run(facts([makeBond('b', { value: 3_000 })]), [withdrawal('w', 'b', 2026, { amount: 4_000 })]);
    expect(asset(p, 2026, 'b')).toMatchObject({ transfersOut: 3_000, closing: 0 });
    expect(p.warnings.some((w) => w.includes('asks for £4,000.00') && w.includes('only £3,000.00 is left'))).toBe(true);
  });

  it('a bond that started after 6 April has no withdrawal that year', () => {
    const p = run(facts([makeBond('b', { premiums: [{ date: '2026-05-01', amount: 100_000, segments: 1 }] })]), [withdrawal('w', 'b', 2026, { amount: 1_000, endTaxYear: 2027 })]);
    expect(asset(p, 2026, 'b')!.transfersOut).toBe(0);
    expect(asset(p, 2027, 'b')!.transfersOut).toBe(1_000);
    expect(p.warnings.some((w) => w.includes('started on 1 May 2026'))).toBe(true);
  });

  it('uses the investment return setting when the bond has no rate of its own', () => {
    const p = run(facts([makeBond('b', { growthRate: null })]));
    expect(asset(p, 2026, 'b')).toMatchObject({ growth: 5_000, closing: 105_000 });
    expect(asset(p, 2026, 'b')!.bond!.rateSource).toBe('setting');
  });
});
