import { describe, expect, it } from 'vitest';
import { bondAssetId, BondSaveSchema, CashAccountSaveSchema, dcPensionAssetId, DcPensionSaveSchema, InvestmentSaveSchema, scenarioFacts } from '@calc/core/cashflow';
import { scenarioProjection } from '../src/app/cashflow/projection';
import { fakeRepository, makeBond, makeCase, makeClient, makeContribution, makeDcPension, makeIncome, makePerson, makeProfile, makeScenario, makeScenarioEvent } from './cashflow/fakeRepository';

// FAT-172: a scenario can create plans (a pension, cash account, ISA, GIA or bond). They start at nil: their money comes
// from transfers (FAT-173 onwards). Design: docs/superpowers/specs/2026-12-10-transfers-design.md, section 1.

const CASE = '00000000-0000-4000-8000-0000000000c1';
const CLIENT = '00000000-0000-4000-8000-0000000000c2';
const SCENARIO = '00000000-0000-4000-8000-0000000000c3';
const ANN = '00000000-0000-4000-8000-0000000000c4';
const NIL = 'A new plan in a scenario starts at nil: its money comes from transfers';
const base = { caseId: CASE, clientId: CLIENT, valueAsAt: '2026-06-01' };
const owners = [{ personId: ANN, share: 1 }];
const messages = (r: { success: boolean; error?: { issues: { message: string }[] } }) => (r.success ? [] : r.error!.issues.map((i) => i.message));

describe('saving a plan a scenario creates', () => {
  it('a case plan has no scenario', () => {
    const r = DcPensionSaveSchema.parse({ ...base, personId: ANN, provider: 'Aviva', fundValue: 50_000 });
    expect(r.scenarioId).toBeNull();
  });

  it('a pension starts at nil', () => {
    expect(DcPensionSaveSchema.parse({ ...base, personId: ANN, provider: 'New SIPP', fundValue: 0, scenarioId: SCENARIO }).scenarioId).toBe(SCENARIO);
    expect(messages(DcPensionSaveSchema.safeParse({ ...base, personId: ANN, provider: 'New SIPP', fundValue: 1_000, scenarioId: SCENARIO }))).toContain(NIL);
  });

  it('a cash account starts at nil', () => {
    expect(CashAccountSaveSchema.safeParse({ ...base, name: 'Saver', balance: 0, owners, scenarioId: SCENARIO }).success).toBe(true);
    expect(messages(CashAccountSaveSchema.safeParse({ ...base, name: 'Saver', balance: 10, owners, scenarioId: SCENARIO }))).toContain(NIL);
  });

  it('an investment starts at nil, with no base cost, and isn’t a VCT, EIS or SEIS', () => {
    expect(InvestmentSaveSchema.safeParse({ ...base, name: 'New ISA', wrapper: 'isa', value: 0, owners, scenarioId: SCENARIO }).success).toBe(true);
    expect(InvestmentSaveSchema.safeParse({ ...base, name: 'New GIA', wrapper: 'gia', value: 0, baseCost: 0, owners, scenarioId: SCENARIO }).success).toBe(true);
    expect(messages(InvestmentSaveSchema.safeParse({ ...base, name: 'New GIA', wrapper: 'gia', value: 0, baseCost: 500, owners, scenarioId: SCENARIO }))).toContain(NIL);
    expect(messages(InvestmentSaveSchema.safeParse({ ...base, name: 'New VCT', wrapper: 'vct', value: 0, owners, scenarioId: SCENARIO })))
      .toContain('A scenario can’t create a VCT, EIS or SEIS holding: their shares can’t be transferred');
  });

  it('a bond has no premiums in a scenario, and needs one otherwise', () => {
    expect(BondSaveSchema.safeParse({ ...base, name: 'New bond', wrapper: 'onshore_bond', value: 0, owners, scenarioId: SCENARIO }).success).toBe(true);
    expect(messages(BondSaveSchema.safeParse({ ...base, name: 'New bond', wrapper: 'onshore_bond', value: 0, owners, scenarioId: SCENARIO, premiums: [{ date: '2020-01-01', amount: 1_000 }] }))).toContain(NIL);
    expect(messages(BondSaveSchema.safeParse({ ...base, name: 'Old bond', wrapper: 'onshore_bond', value: 1_000, owners }))).toContain('Enter the premium paid');
  });
});

describe('the fake repository, like the database', () => {
  const household = makeClient({ name: 'Smith household' });
  const ann = makePerson(household.id, { firstName: 'Ann', isClient: true });
  const model = makeCase(household.id);
  const consolidate = makeScenario(model.id, { name: 'Consolidate', isBase: false });
  const sipp = makeDcPension(model, ann.id, { provider: 'New SIPP', fundValue: 0, scenarioId: consolidate.id });
  const paid = makeContribution(model, { personId: ann.id, method: 'relief_at_source', assetId: sipp.id, employeeBasis: 'amount', employeeValue: 100, employeeAmountIsNet: true });
  const draw = makeScenarioEvent(consolidate, { eventType: 'dc_drawdown', params: {}, personId: ann.id, dcPensionId: sipp.id, triggerKind: 'age', triggerValue: 60 });
  const fake = () => fakeRepository({ clients: [household], people: [ann], cases: [model], scenarios: [consolidate], dcPensions: [sipp], contributions: [paid], scenarioEvents: [draw] });

  it('keeps a plan’s scenario', async () => {
    const { repo } = fake();
    await expect(repo.dcPensions.save(sipp.id, { ...sipp, scenarioId: null })).rejects.toThrow('A plan’s scenario can’t change.');
  });

  it('duplicating a scenario copies its plans, with their contributions and its events', async () => {
    const { repo, db } = fake();
    const copy = await repo.scenarios.duplicate(consolidate.id, { name: 'Consolidate (copy)' });
    const copied = db.dcPensions.find((x) => x.scenarioId === copy.id)!;
    expect(copied.provider).toBe('New SIPP');
    expect(copied.id).not.toBe(sipp.id);
    expect(db.contributions.filter((x) => x.assetId === copied.id)).toHaveLength(1);
    expect(db.scenarioEvents.find((x) => x.scenarioId === copy.id)!.dcPensionId).toBe(copied.id);
    expect(db.scenarioEvents.find((x) => x.scenarioId === consolidate.id)!.dcPensionId).toBe(sipp.id);
  });
});

describe('a scenario’s own plans in its projection', () => {
  const household = makeClient({ name: 'Smith household' });
  const ann = makePerson(household.id, { firstName: 'Ann', isClient: true, dateOfBirth: '1970-06-15', sex: 'female' });
  const model = makeCase(household.id, { startTaxYear: 2026, valuationDate: '2026-06-01' });
  const base = makeScenario(model.id, { name: 'Base', isBase: true });
  const consolidate = makeScenario(model.id, { name: 'Consolidate', isBase: false, sortOrder: 1 });
  const old = makeDcPension(model, ann.id, { provider: 'Old pot', fundValue: 50_000, growthRate: 0 });
  const sipp = makeDcPension(model, ann.id, { provider: 'New SIPP', fundValue: 0, growthRate: 0, scenarioId: consolidate.id });
  const bond = makeBond(model, ann.id, { name: 'New bond', value: 0, premiums: [], scenarioId: consolidate.id });
  const paid = makeContribution(model, { personId: ann.id, method: 'relief_at_source', assetId: sipp.id, employeeBasis: 'amount', employeeValue: 100, employeeAmountIsNet: true, frequency: 'monthly' });
  const draw = makeScenarioEvent(consolidate, { eventType: 'dc_drawdown', personId: ann.id, dcPensionId: sipp.id, triggerKind: 'age', triggerValue: 60,
    params: { crystallise: 'all', crystalliseAmount: null, annualIncome: 1_000, endAge: null, increase: 'none', increaseRate: null } });
  const run = (scenario: typeof base) => scenarioProjection({
    caseRecord: model, scenario, people: [ann], profiles: [makeProfile(model, ann.id, { ageAtDeath: 85 })], statePensions: [], dbPensions: [],
    // pay to make the contributions from: one nothing can pay for is cut back (FAT-105)
    incomes: [makeIncome(model, ann.id, { amount: 30_000, employment: {} })],
    dcPensions: [old, sipp], bonds: [bond], contributions: [paid], events: [draw], overrides: [],
  });
  const asset = (p: ReturnType<typeof run>, year: number, id: string) => p.years.find((y) => y.year === year)!.assets.find((a) => a.assetId === id);

  it('the base doesn’t see it, or warn about it', () => {
    const p = run(base);
    expect(asset(p, 2026, dcPensionAssetId(old.id))).toBeTruthy();
    expect(asset(p, 2026, dcPensionAssetId(sipp.id))).toBeUndefined();
    expect(asset(p, 2026, bondAssetId(bond.id))).toBeUndefined();
    expect(p.warnings.filter((w) => /New SIPP|New bond|isn’t projected/.test(w))).toEqual([]);
  });

  it('its scenario has it from nil, with the contributions into it', () => {
    const p = run(consolidate);
    const first = asset(p, 2026, dcPensionAssetId(sipp.id))!;
    expect(first.opening).toBe(0);
    // £100 a month net, relief at source: £1,500 gross a year
    expect(first.contributions).toBeCloseTo(1_500, 6);
    expect(asset(p, 2026, bondAssetId(bond.id))?.closing ?? 0).toBe(0);
  });

  it('its withdrawal plan on the new plan is used', () => {
    const p = run(consolidate);
    // Ann is 60 on 6 April 2031
    expect(asset(p, 2030, dcPensionAssetId(sipp.id))!.withdrawals).toBe(0);
    expect(asset(p, 2031, dcPensionAssetId(sipp.id))!.withdrawals).toBeGreaterThan(0);
  });

  it('scenarioFacts drops other scenarios’ plans and what points at them', () => {
    const f = scenarioFacts({ dcPensions: [old, sipp], bonds: [bond], contributions: [paid], subscriptionLots: [] }, base.id);
    expect(f.dcPensions.map((x) => x.id)).toEqual([old.id]);
    expect(f.bonds).toEqual([]);
    expect(f.contributions).toEqual([]);
    expect(scenarioFacts({ dcPensions: [old, sipp], contributions: [paid] }, consolidate.id).dcPensions).toHaveLength(2);
  });
});
