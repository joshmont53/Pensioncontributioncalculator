import { describe, expect, it } from 'vitest';
import {
  cashReserveId, checkInvariants, DcPensionSaveSchema, dcPensionAssetId, eventParams, formatViolations, project, ScenarioEventSaveSchema, transferCosts,
  type AssetYear, type CaseFacts, type DcPensionFacts, type ProjectPerson, type Projection, type ScenarioChoice,
} from '@calc/core/cashflow';
import { fakeRepository, makeCase, makeClient, makeDcPension, makePerson, makeScenario, makeScenarioEvent } from './cashflow/fakeRepository';

// FAT-173: a scenario can transfer a DC pension, all of it or an amount, into another of the same person's pensions
// (an existing plan or one the scenario creates). Design: docs/superpowers/specs/2026-12-10-transfers-design.md, section 2.

const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000a2';

describe('the transfer event', () => {
  it('reads a full transfer with the defaults', () => {
    expect(eventParams({ eventType: 'transfer', params: { amount: 'all' } })).toEqual({
      ok: true, eventType: 'transfer',
      params: { amount: 'all', exitCharge: null, adviserFee: null, feeFrom: 'transfer', monthsOutOfMarket: 0, redirectContributions: true, blockTransfer: false },
    });
  });

  it('reads an amount with charges, a fee from cash and months out of the market', () => {
    const r = eventParams({ eventType: 'transfer', params: { amount: 20_000, exitCharge: { basis: 'rate', value: 0.02 }, adviserFee: { basis: 'amount', value: 1_500 }, feeFrom: 'cash', monthsOutOfMarket: 3 } });
    expect(r.ok && r.params).toMatchObject({ amount: 20_000, exitCharge: { basis: 'rate', value: 0.02 }, adviserFee: { basis: 'amount', value: 1_500 }, feeFrom: 'cash', monthsOutOfMarket: 3 });
  });

  it('refuses a block transfer of an amount, 13 months out, a negative fee and a plan into itself', () => {
    expect(eventParams({ eventType: 'transfer', params: { amount: 10_000, blockTransfer: true } }).ok).toBe(false);
    expect(eventParams({ eventType: 'transfer', params: { amount: 'all', monthsOutOfMarket: 13 } }).ok).toBe(false);
    expect(eventParams({ eventType: 'transfer', params: { amount: 'all', adviserFee: { basis: 'amount', value: -1 } } }).ok).toBe(false);
    expect(eventParams({ eventType: 'transfer', params: { amount: 0 } }).ok).toBe(false);
    const save = { caseId: A, scenarioId: A, eventType: 'transfer', triggerValue: 2027, params: { amount: 'all' } } as const;
    expect(ScenarioEventSaveSchema.safeParse({ ...save, assetId: A, targetAssetId: B }).success).toBe(true);
    const self = ScenarioEventSaveSchema.safeParse({ ...save, assetId: A, targetAssetId: A });
    expect(self.success ? [] : self.error.issues.map((i) => i.message)).toContain('A plan can’t be transferred into itself');
  });

  it('saves a DC pension’s guaranteed annuity rate, false by default', () => {
    const pot = { caseId: A, clientId: A, personId: B, provider: 'Old plan', fundValue: 50_000, valueAsAt: '2026-06-01' };
    expect(DcPensionSaveSchema.parse(pot).hasGuaranteedAnnuityRate).toBe(false);
    expect(DcPensionSaveSchema.parse({ ...pot, hasGuaranteedAnnuityRate: true }).hasGuaranteedAnnuityRate).toBe(true);
  });
});

describe('transfers in the fake repository', () => {
  const household = makeClient();
  const ann = makePerson(household.id, { firstName: 'Ann', isClient: true });
  const model = makeCase(household.id);
  const consolidate = makeScenario(model.id, { name: 'Consolidate', isBase: false });
  const old = makeDcPension(model, ann.id, { provider: 'Old plan' });
  const sipp = makeDcPension(model, ann.id, { provider: 'New SIPP', fundValue: 0, scenarioId: consolidate.id });
  const move = makeScenarioEvent(consolidate, { eventType: 'transfer', assetId: old.id, targetAssetId: sipp.id, triggerKind: 'tax_year', triggerValue: 2027, params: { amount: 'all' } });
  const fake = () => fakeRepository({ clients: [household], people: [ann], cases: [model], scenarios: [consolidate], dcPensions: [old, sipp], scenarioEvents: [move] });

  it('a duplicated scenario’s transfer points at its copied plan', async () => {
    const f = fake();
    const copy = await f.repo.scenarios.duplicate(consolidate.id, { name: 'Consolidate 2' });
    const copied = (await f.repo.dcPensions.listByCase(model.id)).find((d) => d.scenarioId === copy.id)!;
    const events = (await f.repo.scenarioEvents.listByCase(model.id)).filter((e) => e.scenarioId === copy.id && e.eventType === 'transfer');
    expect(events.map((e) => [e.assetId, e.targetAssetId])).toEqual([[old.id, copied.id]]);
  });

  it('deleting the receiving plan deletes the transfers into it', async () => {
    const f = fake();
    await f.repo.dcPensions.delete(sipp.id);
    expect(await f.repo.scenarioEvents.listByCase(model.id)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The engine (FAT-173 Task 2): moving money between pots

const CASE = '00000000-0000-4000-8000-0000000000c1';
const SCEN = { id: '00000000-0000-4000-8000-0000000000d2', caseId: CASE, isBase: false };
// Ann, born 6 April 1966: 60 on 6 April 2026.
const annP: ProjectPerson = {
  id: 'p1', firstName: 'Ann', lastName: 'Smith', dateOfBirth: '1966-04-06', sex: 'female', taxResidency: 'ruk', isClient: true, dateOfDeath: null, archivedAt: null,
};
const pot = (id: string, over: Partial<DcPensionFacts> = {}): DcPensionFacts => ({
  id, personId: 'p1', provider: id, fundValue: 100_000, valueAsAt: '2026-06-01', crystallisedValue: 0,
  growthRate: 0.05, annualCharge: 0.01, protectedPensionAge: null, tfcRate: null, ...over,
});
const newPlan = (id: string, over: Partial<DcPensionFacts> = {}) => pot(id, { fundValue: 0, annualCharge: 0.005, scenarioId: SCEN.id, ...over });
const facts = (pots: DcPensionFacts[], over: Partial<CaseFacts> = {}): CaseFacts => ({
  caseRecord: { id: CASE, startTaxYear: 2026, valuationDate: '2026-06-01' }, people: [annP], profiles: [{ personId: 'p1', ageAtDeath: 90 }], incomes: [],
  dcPensions: pots, ...over,
});
let seq = 0;
const transfer = (from: string, to: string, year: number, params: Record<string, unknown>, sortOrder = 0): ScenarioChoice => ({
  id: `t${++seq}`, eventType: 'transfer', statePensionId: null, dbPensionId: null, assetId: from, targetAssetId: to, triggerKind: 'tax_year', triggerValue: year, sortOrder, params,
});
const run = (f: CaseFacts, events: ScenarioChoice[]): Projection => {
  const p = project(f, { ...SCEN, events }, { overrides: [] });
  const v = checkInvariants(p);
  if (v.length) throw new Error(formatViolations(v));
  return p;
};
const yr = (p: Projection, year: number) => p.years.find((x) => x.year === year)!;
const potYear = (p: Projection, year: number, id: string): AssetYear => yr(p, year).assets.find((a) => a.assetId === dcPensionAssetId(id))!;

describe('transfer costs', () => {
  it('takes a 2% exit charge and a 1% fee from what leaves', () => {
    expect(transferCosts(60_000, { exitCharge: { basis: 'rate', value: 0.02 }, adviserFee: { basis: 'rate', value: 0.01 }, feeFrom: 'transfer' }))
      .toEqual({ exitCharge: 1_200, adviserFee: 600, fromTransfer: 600, fromCash: 0, arrives: 58_200, capped: false });
  });
  it('a fee from cash leaves the transfer whole, less the exit charge', () => {
    expect(transferCosts(60_000, { exitCharge: { basis: 'rate', value: 0.02 }, adviserFee: { basis: 'rate', value: 0.01 }, feeFrom: 'cash' }))
      .toEqual({ exitCharge: 1_200, adviserFee: 600, fromTransfer: 0, fromCash: 600, arrives: 58_800, capped: false });
  });
  it('can’t take more than what leaves', () => {
    expect(transferCosts(1_000, { exitCharge: { basis: 'amount', value: 800 }, adviserFee: { basis: 'amount', value: 500 }, feeFrom: 'transfer' }))
      .toEqual({ exitCharge: 800, adviserFee: 200, fromTransfer: 200, fromCash: 0, arrives: 0, capped: true });
  });
});

describe('moving money', () => {
  it('moves everything at the start of the year, before growth, less a fee taken from it', () => {
    const p = run(facts([pot('old'), newPlan('sipp')]), [transfer('old', 'sipp', 2026, { amount: 'all', adviserFee: { basis: 'rate', value: 0.01 } })]);
    const old = potYear(p, 2026, 'old');
    const sipp = potYear(p, 2026, 'sipp');
    expect(old).toMatchObject({ opening: 100_000, transfersOut: 100_000, growth: 0, closing: 0 });
    expect(sipp.transfersIn).toBeCloseTo(99_000, 9);
    expect(sipp.growth).toBeCloseTo(4_950, 9);
    expect(sipp.charges).toBeCloseTo(519.75, 9);
    expect(sipp.closing).toBeCloseTo(103_430.25, 9);
    expect(yr(p, 2026).household).toMatchObject({ adviserFees: 1_000, transferCharges: 0, adviserFeesFromCash: 0 });
    expect(sipp.dcPension!.transfers).toEqual([expect.objectContaining({ direction: 'in', otherAssetId: dcPensionAssetId('old'), otherLabel: 'old', gross: 100_000, arrives: 99_000, adviserFee: 1_000, feeFrom: 'transfer' })]);
    expect(old.dcPension!.transfers).toEqual([expect.objectContaining({ direction: 'out', otherLabel: 'sipp', gross: 100_000, arrives: 99_000 })]);
  });

  it('keeps the parts apart', () => {
    const p = run(facts([pot('old', { crystallisedValue: 40_000 }), newPlan('sipp')]), [transfer('old', 'sipp', 2026, { amount: 50_000 })]);
    const d = potYear(p, 2026, 'sipp').dcPension!;
    expect(d.crystallised.transfersIn).toBeCloseTo(20_000, 9);
    expect(d.uncrystallised.transfersIn).toBeCloseTo(30_000, 9);
    expect(potYear(p, 2026, 'old').dcPension!.crystallised.transfersOut).toBeCloseTo(20_000, 9);
  });

  it('months out of the market earn no growth', () => {
    const p = run(facts([pot('old'), newPlan('sipp')]), [transfer('old', 'sipp', 2026, { amount: 'all', monthsOutOfMarket: 3 })]);
    expect(potYear(p, 2026, 'sipp').growth).toBeCloseTo(3_750, 9);
  });

  it('a fee from cash comes off the reserve, and every invariant holds even when it can’t be paid', () => {
    const p = run(facts([pot('old'), newPlan('sipp')]), [transfer('old', 'sipp', 2026, { amount: 'all', adviserFee: { basis: 'amount', value: 3_000 }, feeFrom: 'cash' })]);
    const y = yr(p, 2026);
    expect(y.household).toMatchObject({ adviserFeesFromCash: 3_000, adviserFees: 0 });
    expect(y.household.outgoings).toBe(3_000);
    expect(y.people.find((x) => x.personId === 'p1')!.adviserFeesFromCash).toBe(3_000);
    expect(potYear(p, 2026, 'sipp').transfersIn).toBe(100_000);
    // no income and an empty reserve: the fee is an unfunded shortfall
    expect(y.household.unfundedShortfall).toBe(3_000);
    expect(y.assets.find((a) => a.assetId === cashReserveId('p1'))!.closing).toBe(0);
  });

  it('two transfers asking for more than the pot: the second takes what’s left, with a warning', () => {
    const p = run(facts([pot('old', { fundValue: 70_000 }), newPlan('x'), newPlan('y')]), [
      transfer('old', 'x', 2026, { amount: 50_000 }, 0),
      transfer('old', 'y', 2026, { amount: 50_000 }, 1),
    ]);
    expect(potYear(p, 2026, 'x').transfersIn).toBe(50_000);
    expect(potYear(p, 2026, 'y').transfersIn).toBe(20_000);
    expect(p.warnings).toContain('The transfer from old to y in 2026/27 asks for £50,000.00, but only £20,000.00 is left: £20,000.00 is moved.');
  });

  it('a chain in one year moves the middle pot’s opening value only', () => {
    const p = run(facts([pot('a'), pot('b', { fundValue: 60_000 }), pot('c', { fundValue: 0 })]), [
      transfer('a', 'b', 2026, { amount: 'all' }, 0),
      transfer('b', 'c', 2026, { amount: 'all' }, 1),
    ]);
    expect(potYear(p, 2026, 'b')).toMatchObject({ transfersIn: 100_000, transfersOut: 60_000 });
    expect(potYear(p, 2026, 'c').transfersIn).toBe(60_000);
  });

  it('consolidates three pots into one new plan', () => {
    const p = run(facts([pot('a'), pot('b', { fundValue: 60_000 }), pot('c', { fundValue: 40_000 }), newPlan('n')]), [
      transfer('a', 'n', 2026, { amount: 'all' }, 0), transfer('b', 'n', 2026, { amount: 'all' }, 1), transfer('c', 'n', 2026, { amount: 'all' }, 2),
    ]);
    const n = potYear(p, 2026, 'n');
    expect(n.transfersIn).toBe(200_000);
    expect(n.dcPension!.transfers!.map((t) => t.direction)).toEqual(['in', 'in', 'in']);
  });

  it('into an existing pot: it carries on, with the money added', () => {
    const p = run(facts([pot('old', { fundValue: 40_000 }), pot('main', { annualCharge: 0.005 })]), [transfer('old', 'main', 2027, { amount: 'all' })]);
    const m26 = potYear(p, 2026, 'main');
    const old27 = potYear(p, 2027, 'old');
    const m27 = potYear(p, 2027, 'main');
    expect(m27.opening).toBeCloseTo(m26.closing, 9);
    expect(m27.transfersIn).toBeCloseTo(old27.opening, 9);
    const invested = m27.opening + m27.transfersIn;
    expect(m27.growth).toBeCloseTo(invested * 0.05, 6);
    expect(m27.charges).toBeCloseTo(invested * 1.05 * 0.005, 6);
    expect(old27.closing).toBe(0);
  });
});
