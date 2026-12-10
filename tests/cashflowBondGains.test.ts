import { describe, expect, it } from 'vitest';
import {
  bondAssetId, bondWithdrawalsDue, bondYear, cashReserveId, checkInvariants, formatViolations, project, surrenderGain, BondWithdrawalParamsSchema,
  type BondAllowanceState, type BondFacts, type BondSegmentState, type CaseFacts, type ProjectPerson, type Projection, type ScenarioChoice,
} from '@calc/core/cashflow';

// FAT-94: chargeable events and their gains (ITTOIA 2005 s484, s491, s507), worked by hand. Segments are equal shares of
// the bond (agreed 10 Dec 2026).

const S = { rate: 0.05, years: 20 };
const flat = () => 0;
// one premium of £100,000 on 1 July 2010 in 100 segments: 6 April 2027 is in policy year 17, still within the 20 years
const premiums = [{ date: '2010-07-01', amount: 100_000, segments: 100 }];
const seg = (segments = 100, premiumsHeld = 100_000, share = 1): BondSegmentState => ({ segments, premiums: premiumsHeld, share });
const state = (over: Partial<BondAllowanceState> = {}): BondAllowanceState => ({ available: 5_000, asAt: '2027-04-06', withdrawalsToDate: 20_000, gainsTaxed: 0, ...over });
const year = (value: number, due: Parameters<typeof bondYear>[3], allowance = state(), segments = seg(), y = 2027) =>
  bondYear({ premiums }, { value, allowance, segments }, y, due, { growth: 0, charge: 0 }, S);

describe('the s491 gain on a surrender', () => {
  it('proceeds + earlier withdrawals − premiums − earlier gains, for the share surrendered', () => {
    expect(surrenderGain(1, 150_000, { withdrawalsToDate: 20_000, premiums: 100_000, gainsTaxed: 5_000 }))
      .toEqual({ proceeds: 150_000, withdrawalsBefore: 20_000, premiums: 100_000, gainsBefore: 5_000, gain: 65_000, deficiency: 0 });
    const x = surrenderGain(0.07, 150_000, { withdrawalsToDate: 20_000, premiums: 100_000, gainsTaxed: 0 });
    expect(x.proceeds).toBeCloseTo(10_500, 9);
    expect(x.gain).toBeCloseTo(10_500 + 1_400 - 7_000, 9);
  });

  it('a loss is no gain; up to the earlier gains it’s a deficiency', () => {
    // £85,000 + £10,000 − £100,000 − £10,000 = −£15,000: a deficiency of £10,000, the earlier gains
    expect(surrenderGain(1, 85_000, { withdrawalsToDate: 10_000, premiums: 100_000, gainsTaxed: 10_000 })).toMatchObject({ gain: 0, deficiency: 10_000 });
    // no earlier gains, no deficiency
    expect(surrenderGain(1, 85_000, { withdrawalsToDate: 10_000, premiums: 100_000, gainsTaxed: 0 })).toMatchObject({ gain: 0, deficiency: 0 });
  });
});

describe('chargeable events in a year', () => {
  it('a full surrender: one gain on everything, and the bond ends', () => {
    const r = year(150_000, [{ withdrawalId: 's', amount: 0, method: 'all' }]);
    expect(r.withdrawals).toEqual([{ withdrawalId: 's', requested: 150_000, taken: 150_000, capped: false, method: 'all', segments: 100 }]);
    expect(r.events).toHaveLength(1);
    // £150,000 + £20,000 withdrawn before − £100,000 = £70,000
    expect(r.events[0]).toMatchObject({ kind: 'surrender', date: '2027-04-06', segments: 100, segmentsOf: 100, proceeds: 150_000, withdrawalsBefore: 20_000, premiums: 100_000, gainsBefore: 0, gain: 70_000, startDate: '2010-07-01' });
    expect(r).toMatchObject({ ended: true, closing: 0, growth: 0 });
    expect(r.segments.segments).toBe(0);
  });

  it('a part withdrawal over the allowance in the surrender year is no excess event: the surrender’s gain takes it in (s498)', () => {
    const r = year(150_000, [{ withdrawalId: 's', amount: 0, method: 'all' }, { withdrawalId: 'w', amount: 30_000, method: 'across' }]);
    expect(r.events.map((e) => e.kind)).toEqual(['surrender']);
    // £120,000 + (£20,000 + £30,000) − £100,000: £70,000, the same as surrendering without the withdrawal
    expect(r.events[0]).toMatchObject({ proceeds: 120_000, withdrawalsBefore: 50_000, gain: 70_000 });
    expect(r.allowance.excess).toBe(0);
    expect(r.withdrawn).toBe(150_000);
  });

  it('an excess event, then a surrender: the excess isn’t taxed twice', () => {
    const y1 = year(150_000, [{ withdrawalId: 'w', amount: 30_000, method: 'across' }], state({ withdrawalsToDate: 0 }));
    // £30,000 against £5,000 available: £25,000 over, at the end of policy year 17 (30 June 2027)
    expect(y1.events).toEqual([expect.objectContaining({ kind: 'excess', date: '2027-06-30', proceeds: 30_000, allowance: 5_000, gain: 25_000, previousExcessDate: null })]);
    expect(y1.state).toMatchObject({ withdrawalsToDate: 30_000, gainsTaxed: 25_000, available: 0, previousExcessDate: '2027-06-30' });
    const y2 = bondYear({ premiums }, { value: y1.closing, allowance: y1.state, segments: y1.segments }, 2028, [{ withdrawalId: 's', amount: 0, method: 'all' }], { growth: 0, charge: 0 }, S);
    // £120,000 + £30,000 − £100,000 − £25,000 = £25,000; with the excess, £50,000 in all: £150,000 − £100,000
    expect(y2.events[0]).toMatchObject({ kind: 'surrender', gain: 25_000, gainsBefore: 25_000, previousExcessDate: '2027-06-30' });
    expect(y1.events[0].gain + y2.events[0].gain).toBe(50_000);
  });

  it('cashing in whole segments: enough to cover the amount, each an equal share of the bond', () => {
    // £1,500 a segment: £10,000 needs 7 (£10,500)
    const r = year(150_000, [{ withdrawalId: 'g', amount: 10_000, method: 'segments' }]);
    expect(r.withdrawals).toEqual([{ withdrawalId: 'g', requested: 10_000, taken: expect.closeTo(10_500, 9), capped: false, method: 'segments', segments: 7 }]);
    // 7% of everything: £10,500 + £1,400 withdrawn before − £7,000 premiums = £4,900
    expect(r.events).toHaveLength(1);
    expect(r.events[0].kind).toBe('segments');
    expect(r.events[0].segments).toBe(7);
    expect(r.events[0].gain).toBeCloseTo(4_900, 9);
    // the 93 left keep 93% of the premiums, the withdrawals to date and the allowance
    expect(r.segments.segments).toBe(93);
    expect(r.segments.premiums).toBeCloseTo(93_000, 9);
    expect(r.segments.share).toBeCloseTo(0.93, 12);
    expect(r.state.withdrawalsToDate).toBeCloseTo(18_600, 9);
    expect(r.state.available).toBeCloseTo(4_650, 9);
    expect(r.allowance.surrendered).toBeCloseTo(350, 9);
    expect(r.closing).toBeCloseTo(139_500, 9);
    expect(r.ended).toBe(false);
    // next year, the allowance still building up is 93% of the premium's
    const next = bondYear({ premiums }, { value: r.closing, allowance: r.state, segments: r.segments }, 2028, [], { growth: 0, charge: 0 }, S);
    expect(next.allowance.added).toBeCloseTo(4_650, 9);
  });

  it('segments first, then a part withdrawal against what’s left of the allowance', () => {
    const r = year(150_000, [{ withdrawalId: 'w', amount: 5_000, method: 'across' }, { withdrawalId: 'g', amount: 10_000, method: 'segments' }]);
    expect(r.withdrawals.map((w) => w.withdrawalId)).toEqual(['g', 'w']);
    // the allowance left after 7 segments go: £4,650; £5,000 taken across the 93: £350 over
    expect(r.allowance.excess).toBeCloseTo(350, 9);
    expect(r.events.map((e) => e.kind)).toEqual(['segments', 'excess']);
  });

  it('cashing in every segment ends the bond, with no excess event', () => {
    const r = year(150_000, [{ withdrawalId: 'g', amount: 1_000_000, method: 'segments' }]);
    expect(r.withdrawals[0]).toMatchObject({ taken: 150_000, segments: 100, capped: true });
    expect(r.ended).toBe(true);
    expect(r.events[0]).toMatchObject({ kind: 'segments', gain: 70_000 });
  });

  it('no event within the allowance', () => {
    expect(year(150_000, [{ withdrawalId: 'w', amount: 5_000, method: 'across' }]).events).toEqual([]);
  });

  it('the plans: surrender everything once; a method for the others (across by default, as before FAT-94)', () => {
    const p = (over: object) => BondWithdrawalParamsSchema.safeParse({ basis: 'amount', amount: 5_000, rate: null, endTaxYear: null, increase: 'none', increaseRate: null, ...over });
    expect(p({}).data?.method).toBe('across');
    expect(p({ method: 'segments' }).success).toBe(true);
    expect(p({ basis: 'all', amount: null }).success).toBe(true);
    expect(p({ basis: 'all' }).success).toBe(false);
    expect(p({ basis: 'all', amount: null, endTaxYear: 2030 }).success).toBe(false);
    expect(p({ basis: 'all', amount: null, method: 'segments' }).success).toBe(false);
    const plans = [
      { id: 'all', bondId: 'b', firstYear: 2030, sortOrder: 0, params: { basis: 'all' as const, amount: null, rate: null, endTaxYear: null, increase: 'none' as const, increaseRate: null, method: 'across' as const } },
      { id: 'seg', bondId: 'b', firstYear: 2030, sortOrder: 1, params: { basis: 'premiums' as const, amount: null, rate: 0.05, endTaxYear: null, increase: 'none' as const, increaseRate: null, method: 'segments' as const } },
    ];
    expect(bondWithdrawalsDue(plans, 2030, 100_000, flat)).toEqual([
      { withdrawalId: 'all', amount: 0, method: 'all' }, { withdrawalId: 'seg', amount: 5_000, method: 'segments' },
    ]);
  });
});

// in the projection
const CASE = '00000000-0000-4000-8000-0000000000c1';
const person = (id: string, firstName: string, over: Partial<ProjectPerson> = {}): ProjectPerson => ({
  id, firstName, lastName: 'Smith', dateOfBirth: '1960-04-06', sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null, ...over,
});
const ann = person('p1', 'Ann');
const bob = person('p2', 'Bob', { sex: 'male' });
const makeBond = (id: string, over: Partial<BondFacts> = {}): BondFacts => ({
  id, name: `Bond ${id}`, wrapper: 'offshore_bond', value: 150_000, valueAsAt: '2026-06-01', growthRate: 0, annualCharge: null,
  premiums, withdrawalsToDate: 20_000, gainsTaxed: 0, allowanceAvailable: 5_000, owners: [{ personId: 'p1', share: 1 }], ...over,
});
const plan = (id: string, bondId: string, firstYear: number, params: object): ScenarioChoice => ({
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
const yr = (p: Projection, y: number) => p.years.find((x) => x.year === y)!;
const asset = (p: Projection, y: number, id = 'b') => yr(p, y).assets.find((a) => a.assetId === bondAssetId(id));
const who = (p: Projection, y: number, pid = 'p1') => yr(p, y).people.find((x) => x.personId === pid)!;

describe('in the projection', () => {
  it('a surrender: the proceeds to cash, the gain to the owner, and nothing after', () => {
    const p = run(facts([makeBond('b')]), [plan('s', 'b', 2028, { basis: 'all' })]);
    expect(asset(p, 2028)).toMatchObject({ opening: 150_000, transfersOut: 150_000, closing: 0 });
    expect(asset(p, 2028)!.bond).toMatchObject({ surrendered: true, segments: 0 });
    expect(yr(p, 2028).assets.find((a) => a.assetId === cashReserveId('p1'))!.transfersIn).toBe(150_000);
    expect(who(p, 2028).bondGains).toEqual([{
      bondId: 'b', assetId: bondAssetId('b'), wrapper: 'offshore_bond', kind: 'surrender', date: '2028-04-06', share: 1, gain: 70_000, deficiency: 0,
      startDate: '2010-07-01', previousExcessDate: null, years: 17,
    }]);
    expect(who(p, 2028).grossIncome).toBe(0); // the gain isn't cash: its tax is in the owner's tax (FAT-95)
    expect(yr(p, 2028).lines.find((l) => l.id === '2028:note:bond-gain:b:0')!.explanation)
      .toContain('£150,000.00 paid out + £20,000.00 withdrawn before − £100,000.00 premiums − £0.00 earlier gains');
    expect(asset(p, 2029)).toBeUndefined();
  });

  it('joint: an excess gain is shared by the owners’ shares', () => {
    const f = facts([makeBond('b', { owners: [{ personId: 'p1', share: 0.6 }, { personId: 'p2', share: 0.4 }] })], { people: [ann, bob] });
    const p = run(f, [plan('w', 'b', 2026, { amount: 15_000 })]);
    // £15,000 against the £5,000 the provider gave: £10,000 over, at the end of policy year 16 (30 June 2026)
    expect(asset(p, 2026)!.bond!.events).toEqual([expect.objectContaining({ kind: 'excess', gain: 10_000, date: '2026-06-30' })]);
    // N: 16 complete policy years from 1 July 2010 to the end of policy year 16
    expect(who(p, 2026, 'p1').bondGains).toEqual([expect.objectContaining({ kind: 'excess', share: 0.6, gain: 6_000, years: 16 })]);
    expect(who(p, 2026, 'p2').bondGains).toEqual([expect.objectContaining({ kind: 'excess', share: 0.4, gain: 4_000 })]);
  });

  it('cashing in segments each year from a premiums plan', () => {
    const p = run(facts([makeBond('b')]), [plan('g', 'b', 2026, { basis: 'premiums', rate: 0.05, endTaxYear: 2027, method: 'segments' })]);
    // 5% of £100,000 = £5,000; £1,500 a segment: 4 segments, £6,000
    const y26 = asset(p, 2026)!;
    expect(y26.transfersOut).toBe(6_000);
    expect(y26.bond).toMatchObject({ segments: 96, segmentsBought: 100, premiumsPaid: 96_000 });
    // 4% of everything: £6,000 + £800 − £4,000 = £2,800
    expect(y26.bond!.events[0].gain).toBeCloseTo(2_800, 9);
    // next year, 5% of the premiums of the 96 left: £4,800; still £1,500 a segment (no growth): 4 more
    expect(asset(p, 2027)!.transfersOut).toBe(6_000);
    expect(asset(p, 2027)!.bond!.segments).toBe(92);
  });

  it('the last life assured’s death: the deceased’s gain in their final year, on the value then', () => {
    // Ann owns it alone and dies in 2027/28; Bob isn’t a life assured: the bond ends and its value goes to him at the end of that year
    const f = facts([makeBond('b', { growthRate: 0.1 })], { people: [ann, bob], profiles: [{ personId: 'p1', ageAtDeath: 67 }, { personId: 'p2', ageAtDeath: 90 }] });
    const p = run(f);
    const end = asset(p, 2027)!;
    expect(end.bond!.paidOutOnDeath).toBeCloseTo(181_500, 6);
    expect(end.closing).toBe(0);
    const e = end.bond!.events;
    expect(e).toHaveLength(1);
    // £181,500 + £20,000 − £100,000 = £101,500
    expect(e[0]).toMatchObject({ kind: 'death', date: '2028-04-05' });
    expect(e[0].gain).toBeCloseTo(101_500, 6);
    expect(who(p, 2027, 'p1').bondGains![0].gain).toBeCloseTo(101_500, 6);
    expect(who(p, 2027, 'p2').bondGains).toBeUndefined();
    // the gain, its tax and the payout are all in 2027/28; nothing after
    expect(who(p, 2027, 'p1').taxDetail!.bondGains!.gains).toBeCloseTo(101_500, 6);
    expect(asset(p, 2028)).toBeUndefined();
  });

  it('no gain when the first of two owners dies: the survivor carries on', () => {
    const f = facts([makeBond('b', { owners: [{ personId: 'p1', share: 0.5 }, { personId: 'p2', share: 0.5 }] })], {
      people: [ann, bob], profiles: [{ personId: 'p1', ageAtDeath: 67 }, { personId: 'p2', ageAtDeath: 90 }],
    });
    const p = run(f);
    expect(p.years.flatMap((y) => y.people.flatMap((x) => x.bondGains ?? []))).toEqual([]);
  });
});
